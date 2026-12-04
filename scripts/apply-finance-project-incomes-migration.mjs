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

function hasProjectIncomeSchema(txTableSql, scheduleTableSql) {
  return (
    typeof txTableSql === "string" &&
    /\bproject_id\b/i.test(txTableSql) &&
    /\bproject_income_id\b/i.test(txTableSql) &&
    typeof scheduleTableSql === "string"
  );
}

async function main() {
  const rel = "migrations/0012_finance_project_incomes.sql";
  const conn = {
    accountId: requireEnv("CLOUDFLARE_ACCOUNT_ID"),
    dbId: requireEnv("D1_DATABASE_ID", "CLOUDFLARE_D1_DATABASE_ID"),
    token: requireEnv("CLOUDFLARE_API_TOKEN"),
    baseUrl: (
      process.env.D1_HTTP_BASE_URL?.trim() ||
      "https://api.cloudflare.com/client/v4"
    ).replace(/\/+$/, ""),
  };

  let txTableSql;
  let scheduleTableSql;
  try {
    const [txCheck, scheduleCheck] = await runD1Statements(conn, [
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'finance_transactions' LIMIT 1",
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'finance_project_incomes' LIMIT 1",
    ]);
    txTableSql = txCheck?.results?.[0]?.sql;
    scheduleTableSql = scheduleCheck?.results?.[0]?.sql;
  } catch (err) {
    console.error(`Schema check FAILED for ${rel}: ${err.message}`);
    process.exit(1);
  }
  if (typeof txTableSql !== "string") {
    console.error(`Schema check FAILED for ${rel}: finance_transactions not found`);
    process.exit(1);
  }
  if (hasProjectIncomeSchema(txTableSql, scheduleTableSql)) {
    console.log(`SKIP migration ${rel}: already applied`);
    return;
  }

  const statements = splitSql(await readFile(resolve(root, rel), "utf8"));
  console.log(`Applying ${statements.length} statements from ${rel} to D1 as one request…`);
  try {
    await runD1Statements(conn, statements);
  } catch (err) {
    console.error(`Batch FAILED for ${rel} (rolled back by D1): ${err.message}`);
    process.exit(1);
  }
  console.log(`PASS migration ${rel} applied`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
