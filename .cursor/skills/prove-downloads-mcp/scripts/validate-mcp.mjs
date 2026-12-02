#!/usr/bin/env node
/**
 * End-to-end prove for Downloads MCP (/api/downloads/mcp), public API
 * (/api/downloads/public), and live R2 presigned PUT/HEAD/GET/DELETE.
 *
 * Expects the dashboard dev server already running at BASE (default
 * http://localhost:43215) against the local D1 mock, and Cloudflare creds in env
 * (CLOUDFLARE_ACCOUNT_ID + DOWNLOADS_R2_API_TOKEN or CLOUDFLARE_API_TOKEN).
 *
 * NEVER prints secret values. NEVER modifies or deletes
 * `potencia-dashboard/potencia-dashboard.apk`.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import axios from "axios";
import {
  DeleteObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE = (process.env.BASE || "http://localhost:43215").replace(/\/+$/, "");
const OUT = process.env.OUT || "docs/pr-evidence/downloads-mcp";
const BUCKET = process.env.DOWNLOADS_R2_BUCKET || "potencia-downloads";
const PUBLIC_BASE = (
  process.env.DOWNLOADS_PUBLIC_BASE_URL ||
  "https://pub-26586a5abfd04c41acdf4d8edec27840.r2.dev"
).replace(/\/+$/, "");
const LEGACY_APK_KEY = "potencia-dashboard/potencia-dashboard.apk";

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || "";
const CF_TOKEN =
  process.env.DOWNLOADS_R2_API_TOKEN?.trim() ||
  process.env.CLOUDFLARE_API_TOKEN?.trim() ||
  "";

if (!ACCOUNT_ID || !CF_TOKEN) {
  console.error(
    "Missing required env: CLOUDFLARE_ACCOUNT_ID and DOWNLOADS_R2_API_TOKEN (or CLOUDFLARE_API_TOKEN)",
  );
  process.exit(1);
}

const adminEmail =
  process.env.PROVE_ADMIN_EMAIL?.trim() ||
  process.env.DOWNLOADS_ADMIN_EMAILS?.split(",")[0]?.trim() ||
  process.env.DAISY_OWNER_EMAIL?.trim() ||
  "angelo-prove@example.com";
const nonAdminEmail =
  process.env.PROVE_NONADMIN_EMAIL?.trim() ||
  `nonadmin-${crypto.randomBytes(4).toString("hex")}@example.com`;
const localPassword = "local-prove-password-12345";

fs.mkdirSync(OUT, { recursive: true });

const results = [];
const transcript = [];
const createdR2Keys = new Set();
const runId = crypto.randomUUID().slice(0, 8);
const proveSlug = `prove-${runId}`;
const throwawayKey = `_prove/${crypto.randomUUID()}/x.bin`;

function check(name, ok, detail = "") {
  const safeDetail = redactString(String(detail));
  results.push({ name, ok: Boolean(ok), detail: safeDetail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${safeDetail ? ` — ${safeDetail}` : ""}`);
}

function redactString(value) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const withoutAccount = accountId ? value.split(accountId).join("<ACCOUNT_ID>") : value;
  return withoutAccount
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer REDACTED")
    .replace(/kbn_[A-Za-z0-9_-]+/g, "kbn_REDACTED")
    .replace(/(X-Amz-Signature=)[^&'"\s]+/gi, "$1REDACTED")
    .replace(/(X-Amz-Credential=)[^&'"\s]+/gi, "$1REDACTED")
    .replace(/(X-Amz-Security-Token=)[^&'"\s]+/gi, "$1REDACTED");
}

function redactValue(val) {
  if (typeof val === "string") return redactString(val);
  if (Array.isArray(val)) return val.map(redactValue);
  if (val && typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === "dataBase64" && typeof v === "string") {
        out[k] = `<${v.length} base64 chars>`;
      } else if (k.toLowerCase() === "authorization") {
        out[k] = "Bearer REDACTED";
      } else {
        out[k] = redactValue(v);
      }
    }
    return out;
  }
  return val;
}

async function createR2ClientFromCfToken() {
  let accessKeyId = process.env.DOWNLOADS_R2_API_TOKEN_ID?.trim() || "";
  if (!accessKeyId) {
    const verify = await axios.get(
      "https://api.cloudflare.com/client/v4/user/tokens/verify",
      {
        headers: { Authorization: `Bearer ${CF_TOKEN}` },
        timeout: 10_000,
        validateStatus: () => true,
      },
    );
    accessKeyId = verify.data?.result?.id?.trim() || "";
    if (verify.status < 200 || verify.status >= 300 || !accessKeyId) {
      throw new Error(
        `Failed to verify Cloudflare token for R2 S3 credentials (HTTP ${verify.status})`,
      );
    }
  }
  const secretAccessKey = crypto
    .createHash("sha256")
    .update(CF_TOKEN)
    .digest("hex");

  return new S3Client({
    region: "auto",
    endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

async function signUpOrSignInAndMintToken(email, name, tokenLabel) {
  const signUp = await axios.post(
    `${BASE}/api/auth/sign-up/email`,
    { email, password: localPassword, name },
    {
      headers: { "Content-Type": "application/json", Origin: BASE },
      validateStatus: () => true,
    },
  );
  let setCookie = signUp.headers["set-cookie"] || [];
  if (signUp.status < 200 || signUp.status >= 300 || setCookie.length === 0) {
    const signIn = await axios.post(
      `${BASE}/api/auth/sign-in/email`,
      { email, password: localPassword },
      {
        headers: { "Content-Type": "application/json", Origin: BASE },
        validateStatus: () => true,
      },
    );
    setCookie = signIn.headers["set-cookie"] || [];
    if (signIn.status < 200 || signIn.status >= 300 || setCookie.length === 0) {
      throw new Error(
        `Auth failed for ${email}: sign-up HTTP ${signUp.status}, sign-in HTTP ${signIn.status}`,
      );
    }
  }

  const cookieHeader = setCookie
    .map((c) => c.split(";")[0])
    .filter(Boolean)
    .join("; ");

  const tokenRes = await axios.post(
    `${BASE}/api/kanban/mcp/tokens`,
    { name: tokenLabel },
    {
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader,
        Origin: BASE,
      },
      validateStatus: () => true,
    },
  );
  if (tokenRes.status !== 201 || typeof tokenRes.data?.token !== "string") {
    throw new Error(
      `Failed to mint kbn_ token for ${email}: HTTP ${tokenRes.status}`,
    );
  }
  return tokenRes.data.token;
}

async function rawJsonRpc(body, token) {
  return axios.post(`${BASE}/api/downloads/mcp`, body, {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    validateStatus: () => true,
  });
}

async function headR2(s3, key) {
  try {
    const res = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return {
      exists: true,
      size: res.ContentLength ?? 0,
      etag: res.ETag?.replace(/^"|"$/g, "") ?? null,
      contentType: res.ContentType ?? null,
    };
  } catch (err) {
    const code = err?.$metadata?.httpStatusCode;
    if (err?.name === "NotFound" || code === 404) {
      return { exists: false };
    }
    throw err;
  }
}

async function listBucketObjects(s3) {
  const objects = [];
  let token;
  do {
    const res = await s3.send(
      new ListObjectsV2Command({
        Bucket: BUCKET,
        ContinuationToken: token,
      }),
    );
    for (const item of res.Contents || []) {
      objects.push({
        key: item.Key,
        size: item.Size,
        etag: item.ETag?.replace(/^"|"$/g, "") ?? null,
      });
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return objects;
}

const s3 = await createR2ClientFromCfToken();
let adminClient = null;
let slugCreated = false;

try {
  // Capture baseline APK state BEFORE running anything
  const baselineObjects = await listBucketObjects(s3);
  const baselineApk = baselineObjects.find((o) => o.key === LEGACY_APK_KEY);
  check(
    "baseline: legacy APK object present in R2 bucket",
    Boolean(baselineApk),
    baselineApk
      ? `size=${baselineApk.size} etag=${baselineApk.etag}`
      : "missing legacy APK!",
  );

  // Sign up local admin + non-admin users and mint kbn_ tokens
  const adminToken = await signUpOrSignInAndMintToken(
    adminEmail,
    "Angelo Prove",
    `prove-admin-${runId}`,
  );
  const nonAdminToken = await signUpOrSignInAndMintToken(
    nonAdminEmail,
    "Non Admin Prove",
    `prove-guest-${runId}`,
  );
  check(
    "auth: minted kbn_ tokens for admin and non-admin",
    adminToken.startsWith("kbn_") && nonAdminToken.startsWith("kbn_"),
  );

  // 1. 401 without token
  const noAuthRes = await rawJsonRpc(
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    null,
  );
  transcript.push({
    step: "auth:no-token",
    status: noAuthRes.status,
    body: redactValue(noAuthRes.data),
  });
  check("auth: no token -> 401", noAuthRes.status === 401, `status=${noAuthRes.status}`);

  // 2. 403 for non-admin user
  const nonAdminRes = await rawJsonRpc(
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    nonAdminToken,
  );
  transcript.push({
    step: "auth:non-admin",
    status: nonAdminRes.status,
    body: redactValue(nonAdminRes.data),
  });
  check(
    "auth: non-admin user -> 403",
    nonAdminRes.status === 403,
    `status=${nonAdminRes.status}`,
  );

  // 3. Explicit initialize JSON-RPC call
  const initRes = await rawJsonRpc(
    {
      jsonrpc: "2.0",
      id: 3,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "prove-downloads-mcp", version: "1.0.0" },
      },
    },
    adminToken,
  );
  transcript.push({
    step: "rpc:initialize",
    status: initRes.status,
    body: redactValue(initRes.data),
  });
  check(
    "mcp: initialize succeeds",
    initRes.status === 200 && Boolean(initRes.data?.result?.serverInfo?.name),
    initRes.data?.result?.serverInfo?.name || `status=${initRes.status}`,
  );

  // Connect official Streamable HTTP MCP client for all tool calls
  adminClient = new Client({ name: "prove-downloads-mcp", version: "1.0.0" });
  await adminClient.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}/api/downloads/mcp`), {
      requestInit: {
        headers: { Authorization: `Bearer ${adminToken}` },
      },
    }),
  );

  const callTool = async (name, args = {}) => {
    const r = await adminClient.callTool({ name, arguments: args });
    const text =
      Array.isArray(r.content) && typeof r.content[0]?.text === "string"
        ? r.content[0].text
        : "";
    const isError = Boolean(r.isError);
    let json = null;
    if (!isError && text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    transcript.push({
      tool: name,
      args: redactValue(args),
      isError,
      result: redactValue(json ?? text),
    });
    return { isError, text, json };
  };

  // 4. tools/list
  const { tools } = await adminClient.listTools();
  const toolNames = tools.map((t) => t.name).sort();
  const expectedTools = [
    "create_download",
    "create_upload_url",
    "delete_download",
    "get_download",
    "list_downloads",
    "update_download",
    "upload_file_base64",
  ];
  check(
    "mcp: tools/list has all 7 tools",
    JSON.stringify(toolNames) === JSON.stringify(expectedTools),
    toolNames.join(", "),
  );

  // 5. create_upload_url + real presigned PUT via axios
  const v1Payload = Buffer.from(`potencia-downloads-prove-v1-${runId}\n`, "utf8");
  const v1Sha256 = crypto.createHash("sha256").update(v1Payload).digest("hex");
  const presign = await callTool("create_upload_url", {
    slug: proveSlug,
    version: "1.0.0",
    fileName: "prove-v1.zip",
    contentType: "application/zip",
    contentLength: v1Payload.byteLength,
  });
  check(
    "create_upload_url returns key + signed URL + headers",
    !presign.isError &&
      presign.json?.key === `downloads/${proveSlug}/1.0.0/prove-v1.zip` &&
      typeof presign.json?.uploadUrl === "string",
    presign.json?.key || presign.text,
  );
  const v1Key = presign.json?.key;
  if (v1Key) createdR2Keys.add(v1Key);

  const putV1 = await axios.put(presign.json.uploadUrl, v1Payload, {
    headers: {
      ...presign.json.headers,
      "Content-Length": String(v1Payload.byteLength),
    },
    validateStatus: () => true,
  });
  check(
    "presigned PUT of v1 file succeeds (200)",
    putV1.status >= 200 && putV1.status < 300,
    `HTTP ${putV1.status}`,
  );

  // 6. create_download
  const created = await callTool("create_download", {
    slug: proveSlug,
    title: `Prove Artifact ${runId}`,
    description: "Temporary artifact created by prove-downloads-mcp.",
    platform: "other",
    version: "1.0.0",
    uploadKey: v1Key,
    sha256: v1Sha256,
    published: true,
    sortOrder: 99,
  });
  slugCreated = !created.isError;
  check(
    "create_download HEADs R2 and stores authoritative size",
    !created.isError &&
      created.json?.download?.sizeBytes === v1Payload.byteLength &&
      created.json?.download?.slug === proveSlug,
    created.json?.download?.publicUrl || created.text,
  );

  // 7. get_download
  const got = await callTool("get_download", { slug: proveSlug });
  check(
    "get_download returns record and 1 version",
    !got.isError &&
      got.json?.download?.version === "1.0.0" &&
      got.json?.versions?.length === 1,
  );

  // 8. list_downloads
  const listed = await callTool("list_downloads", { includeUnpublished: true });
  check(
    "list_downloads includes prove slug",
    !listed.isError &&
      listed.json?.downloads?.some((d) => d.slug === proveSlug),
  );

  // 9. Public API includes it
  const pub1 = await axios.get(`${BASE}/api/downloads/public`, {
    validateStatus: () => true,
  });
  fs.writeFileSync(
    path.join(OUT, "public-api.json"),
    JSON.stringify(pub1.data, null, 2),
  );
  const pubItem = pub1.data?.downloads?.find((d) => d.slug === proveSlug);
  check(
    "GET /api/downloads/public includes prove slug",
    pub1.status === 200 && Boolean(pubItem),
    pubItem ? `${pubItem.version} ${pubItem.sizeLabel}` : `HTTP ${pub1.status}`,
  );

  // 10. Public URL serves exact bytes
  const pubDownload = await axios.get(pubItem.url, {
    responseType: "arraybuffer",
    validateStatus: () => true,
  });
  const downloadedBuf = Buffer.from(pubDownload.data);
  check(
    "R2 public URL serves uploaded v1 bytes",
    pubDownload.status === 200 && downloadedBuf.equals(v1Payload),
    `HTTP ${pubDownload.status}, bytes=${downloadedBuf.byteLength}`,
  );

  // 11. upload_file_base64 for version 2
  const v2Payload = Buffer.from(`potencia-downloads-prove-v2-updated-${runId}\n`, "utf8");
  const v2Sha256 = crypto.createHash("sha256").update(v2Payload).digest("hex");
  const upV2 = await callTool("upload_file_base64", {
    slug: proveSlug,
    version: "2.0.0",
    fileName: "prove-v2.zip",
    contentType: "application/zip",
    dataBase64: v2Payload.toString("base64"),
  });
  const v2Key = upV2.json?.uploadKey;
  if (v2Key) createdR2Keys.add(v2Key);
  check(
    "upload_file_base64 uploads v2 object",
    !upV2.isError && v2Key === `downloads/${proveSlug}/2.0.0/prove-v2.zip`,
    v2Key || upV2.text,
  );

  // 12. update_download replace + bump
  const bumped = await callTool("update_download", {
    slug: proveSlug,
    version: "2.0.0",
    uploadKey: v2Key,
    sha256: v2Sha256,
  });
  check(
    "update_download replaces file and bumps version to 2.0.0",
    !bumped.isError &&
      bumped.json?.download?.version === "2.0.0" &&
      bumped.json?.download?.sizeBytes === v2Payload.byteLength,
  );

  // 13. same-version replace rejected
  const sameVer = await callTool("update_download", {
    slug: proveSlug,
    version: "2.0.0",
    uploadKey: v2Key,
  });
  check(
    "update_download rejects same-version replace",
    sameVer.isError === true,
    sameVer.text,
  );

  // 14. update_download published: false -> excluded from public API
  const unpub = await callTool("update_download", {
    slug: proveSlug,
    published: false,
  });
  const pubAfterUnpub = await axios.get(`${BASE}/api/downloads/public`, {
    validateStatus: () => true,
  });
  check(
    "update_download published:false excludes slug from public API",
    !unpub.isError &&
      pubAfterUnpub.status === 200 &&
      !pubAfterUnpub.data?.downloads?.some((d) => d.slug === proveSlug),
  );

  // 15. rollbackToVersion -> 1.0.0
  const rollback = await callTool("update_download", {
    slug: proveSlug,
    rollbackToVersion: "1.0.0",
  });
  check(
    "update_download rollbackToVersion restores 1.0.0",
    !rollback.isError &&
      rollback.json?.download?.version === "1.0.0" &&
      rollback.json?.download?.r2Key === v1Key,
  );

  // 16. delete_download confirm:true deleteFiles:true
  const deleted = await callTool("delete_download", {
    slug: proveSlug,
    confirm: true,
    deleteFiles: true,
  });
  if (!deleted.isError) slugCreated = false;
  check(
    "delete_download confirm:true deleteFiles:true succeeds",
    !deleted.isError && deleted.json?.deleted === true,
    JSON.stringify(deleted.json?.deletedKeys || []),
  );

  // 17. HEAD of all prove keys is 404
  const headV1 = await headR2(s3, v1Key);
  const headV2 = await headR2(s3, v2Key);
  check(
    "R2 HEAD of deleted prove keys returns 404",
    !headV1.exists && !headV2.exists,
    `v1=${headV1.exists} v2=${headV2.exists}`,
  );
  if (!headV1.exists) createdR2Keys.delete(v1Key);
  if (!headV2.exists) createdR2Keys.delete(v2Key);

  // 18. Separate raw throwaway key _prove/<uuid>/x.bin presigned PUT/HEAD/public GET/DELETE
  const rawPayload = Buffer.from(`raw-r2-prove-${runId}`, "utf8");
  const rawPresignedUrl = await getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: throwawayKey,
      ContentType: "application/octet-stream",
      ContentDisposition: 'attachment; filename="x.bin"',
    }),
    {
      expiresIn: 300,
      signableHeaders: new Set(["content-type", "content-disposition"]),
    },
  );
  createdR2Keys.add(throwawayKey);
  const rawPut = await axios.put(rawPresignedUrl, rawPayload, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="x.bin"',
      "Content-Length": String(rawPayload.byteLength),
    },
    validateStatus: () => true,
  });
  const rawHead = await headR2(s3, throwawayKey);
  const rawPublicGet = await axios.get(`${PUBLIC_BASE}/${throwawayKey}`, {
    responseType: "arraybuffer",
    validateStatus: () => true,
  });
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: throwawayKey }));
  const rawHeadAfter = await headR2(s3, throwawayKey);
  if (!rawHeadAfter.exists) createdR2Keys.delete(throwawayKey);

  check(
    "raw throwaway _prove/<uuid>/x.bin presigned PUT -> HEAD -> public GET -> DELETE -> 404",
    rawPut.status >= 200 &&
      rawPut.status < 300 &&
      rawHead.exists &&
      rawHead.size === rawPayload.byteLength &&
      rawPublicGet.status === 200 &&
      Buffer.from(rawPublicGet.data).equals(rawPayload) &&
      !rawHeadAfter.exists,
    `put=${rawPut.status} head=${rawHead.exists} get=${rawPublicGet.status} afterDel=${rawHeadAfter.exists}`,
  );

  // 19. Verify legacy APK object is still untouched in the bucket
  const finalObjects = await listBucketObjects(s3);
  const finalApk = finalObjects.find((o) => o.key === LEGACY_APK_KEY);
  const apkUntouched =
    Boolean(baselineApk) &&
    Boolean(finalApk) &&
    finalApk.size === baselineApk.size &&
    finalApk.etag === baselineApk.etag;
  check(
    "bucket check: legacy APK untouched (same size and etag)",
    apkUntouched,
    finalApk
      ? `size=${finalApk.size} etag=${finalApk.etag} totalObjects=${finalObjects.length}`
      : "missing legacy APK!",
  );
} catch (err) {
  check("unexpected error", false, err instanceof Error ? err.message : String(err));
} finally {
  // Always attempt cleanup of anything this script created (NEVER the legacy APK!)
  if (slugCreated && adminClient) {
    try {
      await adminClient.callTool({
        name: "delete_download",
        arguments: { slug: proveSlug, confirm: true, deleteFiles: true },
      });
    } catch {
      // best effort
    }
  }
  for (const key of createdR2Keys) {
    if (key === LEGACY_APK_KEY) continue;
    try {
      await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
    } catch {
      // best effort
    }
  }
  if (adminClient) {
    await adminClient.close().catch(() => {});
  }
}

fs.writeFileSync(
  path.join(OUT, "mcp-transcript.json"),
  JSON.stringify(transcript, null, 2),
);
fs.writeFileSync(
  path.join(OUT, "validation-report.json"),
  JSON.stringify(
    {
      at: new Date().toISOString(),
      base: BASE,
      bucket: BUCKET,
      proveSlug,
      allPass: results.length > 0 && results.every((r) => r.ok),
      results,
    },
    null,
    2,
  ),
);

const allPassed = results.length > 0 && results.every((r) => r.ok);
console.log(allPassed ? "ALL PASS" : "SOME FAILED");
process.exit(allPassed ? 0 : 1);
