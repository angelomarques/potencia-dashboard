#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { splitSql, runD1Statements } from "./d1-migrate-lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

function requireEnv(name, ...alts) {
  for (const n of [name, ...alts]) {
    const v = process.env[n]?.trim();
    if (v) return v;
  }
  throw new Error(`Missing env: ${[name, ...alts].join(" / ")}`);
}

// Idempotent seed for the existing legacy Potencia Android APK in bucket `potencia-downloads`.
// Keeps the legacy R2 key untouched (`potencia-dashboard/potencia-dashboard.apk`).
export function buildSeedStatements(nowMs = Date.now()) {
  const ts = Math.trunc(nowMs);
  return [
    `INSERT INTO downloads (
      id, slug, title, description, platform, version, r2_key, file_name,
      size_bytes, content_type, etag, sha256, published, sort_order,
      created_by, created_at, updated_at, file_updated_at
    )
    SELECT
      'dl_potencia_dashboard',
      'potencia-dashboard',
      'Potencia',
      'Aplicativo Android do painel Potencia Dashboard para instalação direta no celular.',
      'android',
      '1.0.1',
      'potencia-dashboard/potencia-dashboard.apk',
      'potencia-dashboard.apk',
      32176031,
      'application/vnd.android.package-archive',
      '4c156faa1f6aba32cca0cdabf58aaa53',
      NULL,
      1,
      0,
      NULL,
      ${ts},
      ${ts},
      ${ts}
    WHERE NOT EXISTS (
      SELECT 1 FROM downloads WHERE slug = 'potencia-dashboard'
    )`,
    `INSERT INTO download_versions (
      id, download_id, version, r2_key, file_name, size_bytes,
      content_type, etag, sha256, created_at, created_by
    )
    SELECT
      'dlv_potencia_dashboard_1_0_1',
      d.id,
      '1.0.1',
      'potencia-dashboard/potencia-dashboard.apk',
      'potencia-dashboard.apk',
      32176031,
      'application/vnd.android.package-archive',
      '4c156faa1f6aba32cca0cdabf58aaa53',
      NULL,
      d.created_at,
      NULL
    FROM downloads d
    WHERE d.slug = 'potencia-dashboard'
      AND NOT EXISTS (
        SELECT 1 FROM download_versions v
        WHERE v.download_id = d.id AND v.version = '1.0.1'
      )`,
  ];
}

async function main() {
  const rel = "migrations/0010_downloads.sql";
  const conn = {
    accountId: requireEnv("CLOUDFLARE_ACCOUNT_ID"),
    dbId: requireEnv("D1_DATABASE_ID", "CLOUDFLARE_D1_DATABASE_ID"),
    token: requireEnv("CLOUDFLARE_API_TOKEN"),
    baseUrl: (
      process.env.D1_HTTP_BASE_URL?.trim() ||
      "https://api.cloudflare.com/client/v4"
    ).replace(/\/+$/, ""),
  };

  const schemaStatements = splitSql(
    await readFile(resolve(root, rel), "utf8"),
  );
  console.log(
    `Applying ${schemaStatements.length} schema statements from ${rel} to D1 as one request…`,
  );
  try {
    await runD1Statements(conn, schemaStatements);
  } catch (err) {
    console.error(
      `Batch FAILED for ${rel} (rolled back by D1): ${err.message}`,
    );
    process.exit(1);
  }
  console.log(`PASS migration ${rel} applied`);

  const seedStatements = buildSeedStatements();
  console.log(
    `Applying ${seedStatements.length} idempotent seed statements for potencia-dashboard APK…`,
  );
  try {
    await runD1Statements(conn, seedStatements);
  } catch (err) {
    console.error(`Seed FAILED (rolled back by D1): ${err.message}`);
    process.exit(1);
  }
  console.log("PASS seed potencia-dashboard applied (idempotent)");
}

if (
  process.argv[1] &&
  import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href
) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
