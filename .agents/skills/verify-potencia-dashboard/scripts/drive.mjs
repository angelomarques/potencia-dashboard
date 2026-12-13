#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../../..");
const port = process.env.VERIFY_PORT || "43210";
const baseUrl = (process.env.VERIFY_URL || `http://127.0.0.1:${port}`).replace(/\/$/, "");
const feature = process.argv[2];
const runId = process.env.VERIFY_RUN_ID || new Date().toISOString().replace(/[:.]/g, "-");

const FEATURES = new Set([
  "auth-gate",
  "projects-kanban",
  "youtube-manager",
  "help-center",
  "financas",
]);

if (!feature || !FEATURES.has(feature)) {
  console.error(`Usage: drive.mjs <${[...FEATURES].join("|")}>`);
  process.exit(2);
}

const outDir = path.join(rootDir, ".verify-artifacts", "potencia-dashboard", runId, feature);
fs.mkdirSync(outDir, { recursive: true });

async function saveAria(page, filePath) {
  const snap = await page.locator("body").ariaSnapshot();
  fs.writeFileSync(filePath, snap + "\n", "utf8");
}

function cookieHeaderToPlaywright(cookieHeader, url) {
  const u = new URL(url);
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const idx = part.indexOf("=");
      if (idx <= 0) return null;
      return {
        name: part.slice(0, idx).trim(),
        value: part.slice(idx + 1).trim(),
        domain: u.hostname,
        path: "/",
      };
    })
    .filter(Boolean);
}

async function ensureAuthenticated(context, page) {
  const cookieHeader = process.env.E2E_COOKIE_HEADER?.trim();
  if (cookieHeader) {
    const cookies = cookieHeaderToPlaywright(cookieHeader, baseUrl);
    await context.addCookies(cookies);
    return true;
  }
  const email = process.env.VERIFY_EMAIL?.trim();
  const password = process.env.VERIFY_PASSWORD?.trim();
  if (email && password) {
    await page.goto(`${baseUrl}/sign-in`, { waitUntil: "networkidle" });
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign In" }).click();
    await page.waitForURL(/\/(home|projects)/, { timeout: 15_000 });
    return true;
  }
  return false;
}

const report = {
  app: "potencia-dashboard",
  feature,
  baseUrl,
  runId,
  timestamp: new Date().toISOString(),
  checks: [],
  consoleErrors: [],
  pageErrors: [],
  passed: false,
};

function record(name, ok, detail = "") {
  report.checks.push({ name, ok, detail });
  const tag = ok ? "PASS" : "FAIL";
  console.log(`[${tag}] ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`Check failed: ${name} (${detail})`);
}

process.env.NO_PROXY = process.env.NO_PROXY
  ? `${process.env.NO_PROXY},localhost,127.0.0.1`
  : "localhost,127.0.0.1";
process.env.no_proxy = process.env.NO_PROXY;

const browser = await chromium.launch({
  headless: true,
  args: ["--proxy-bypass-list=localhost;127.0.0.1"],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();

page.on("console", (msg) => {
  if (msg.type() === "error") report.consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => {
  report.pageErrors.push(String(err));
});

try {
  if (feature === "auth-gate") {
    // 1. Protected routes redirect to /sign-in
    for (const route of ["/home", "/projects", "/youtube", "/help-center", "/financas"]) {
      await page.goto(`${baseUrl}${route}`, { waitUntil: "networkidle" });
      const landed = page.url();
      record(`redirect ${route}`, landed.includes("/sign-in"), `landed at ${landed}`);
    }

    // 2. Unauthenticated API guard
    const apiRes = await context.request.get(`${baseUrl}/api/projects`);
    record("api /api/projects 401", apiRes.status() === 401, `status=${apiRes.status()}`);

    // 3. Sign-in form handles and screenshot
    await page.goto(`${baseUrl}/sign-in`, { waitUntil: "networkidle" });
    await page.getByLabel("Email").waitFor({ state: "visible" });
    await page.getByLabel("Password").waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Sign In" }).waitFor({ state: "visible" });
    await page.screenshot({ path: path.join(outDir, "sign-in-before.png"), fullPage: true });

    // 4. Drive real user action: fill email/password and verify form state + sign-up link
    await page.getByLabel("Email").fill("verify@potencia.local");
    await page.getByLabel("Password").fill("not-a-real-password");
    const emailVal = await page.getByLabel("Email").inputValue();
    record("sign-in form accepts input", emailVal === "verify@potencia.local", `email=${emailVal}`);

    await saveAria(page, path.join(outDir, "aria.txt"));
    await page.screenshot({ path: path.join(outDir, "sign-in-after.png"), fullPage: true });
  } else {
    const authed = await ensureAuthenticated(context, page);
    if (!authed) {
      record(
        "auth precondition",
        false,
        "Set E2E_COOKIE_HEADER or VERIFY_EMAIL + VERIFY_PASSWORD to drive authenticated features",
      );
    }

    if (feature === "projects-kanban") {
      await page.goto(`${baseUrl}/projects`, { waitUntil: "networkidle" });
      await page.getByTestId("projects-home").waitFor({ state: "visible", timeout: 15_000 });
      await page.screenshot({ path: path.join(outDir, "projects.png"), fullPage: true });
      await saveAria(page, path.join(outDir, "aria.txt"));
      record("projects home visible", true, page.url());
    } else if (feature === "youtube-manager") {
      await page.goto(`${baseUrl}/youtube`, { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(outDir, "youtube.png"), fullPage: true });
      await saveAria(page, path.join(outDir, "aria.txt"));
      record("youtube page loaded", !page.url().includes("/sign-in"), page.url());
    } else if (feature === "help-center") {
      await page.goto(`${baseUrl}/help-center`, { waitUntil: "networkidle" });
      const bodyText = await page.locator("body").innerText();
      record(
        "help-center loaded without HogQL timeout",
        bodyText.includes("Help Center Inbox") && !bodyText.includes("Query has hit the max execution time"),
        page.url(),
      );
      await page.screenshot({ path: path.join(outDir, "help-center.png"), fullPage: true });
      await saveAria(page, path.join(outDir, "aria.txt"));
    } else if (feature === "financas") {
      await page.goto(`${baseUrl}/financas`, { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(outDir, "financas.png"), fullPage: true });
      await saveAria(page, path.join(outDir, "aria.txt"));
      record("financas page loaded", !page.url().includes("/sign-in"), page.url());
    }
  }

  report.passed = true;
} catch (err) {
  report.error = err instanceof Error ? err.message : String(err);
  process.exitCode = 1;
} finally {
  fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  await browser.close();
  console.log(`Artifacts: ${outDir}`);
}
