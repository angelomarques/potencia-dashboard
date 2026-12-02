#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../../..");
const port = process.env.VERIFY_MOBILE_PORT || "19006";
const baseUrl = (process.env.VERIFY_MOBILE_URL || `http://127.0.0.1:${port}`).replace(/\/$/, "");
const feature = process.argv[2];
const runId = process.env.VERIFY_RUN_ID || new Date().toISOString().replace(/[:.]/g, "-");

const FEATURES = new Set([
  "sign-in-shell",
  "projects-home",
  "financas",
  "youtube-queue",
  "account-and-push",
]);

if (!feature || !FEATURES.has(feature)) {
  console.error(`Usage: drive.mjs <${[...FEATURES].join("|")}>`);
  process.exit(2);
}

const outDir = path.join(rootDir, ".verify-artifacts", "potencia-mobile", runId, feature);
fs.mkdirSync(outDir, { recursive: true });

async function saveAria(page, filePath) {
  const snap = await page.locator("body").ariaSnapshot();
  fs.writeFileSync(filePath, snap + "\n", "utf8");
}

async function ensureAuthenticated(page) {
  const cookieHeader = process.env.E2E_COOKIE_HEADER?.trim();
  const userJson = process.env.VERIFY_USER_JSON?.trim();
  if (cookieHeader && userJson) {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.evaluate(
      ({ cookie, user }) => {
        localStorage.setItem("potencia.session.cookie", cookie);
        localStorage.setItem("potencia.session.user", user);
      },
      { cookie: cookieHeader, user: userJson },
    );
    await page.reload({ waitUntil: "networkidle" });
    return true;
  }

  const email = process.env.VERIFY_EMAIL?.trim();
  const password = process.env.VERIFY_PASSWORD?.trim();
  if (email && password) {
    await page.goto(`${baseUrl}/sign-in`, { waitUntil: "networkidle" });
    await page.getByText("Potencia", { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
    const inputs = page.locator("input");
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(password);
    await page.getByText("Sign in", { exact: true }).click();
    await page.getByText("Projects", { exact: true }).first().waitFor({ state: "visible", timeout: 20_000 });
    return true;
  }
  return false;
}

const report = {
  app: "potencia-mobile",
  feature,
  baseUrl,
  viewport: { width: 390, height: 844 },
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
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();

page.on("console", (msg) => {
  if (msg.type() === "error") report.consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => {
  report.pageErrors.push(String(err));
});

try {
  if (feature === "sign-in-shell") {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.getByText("Potencia", { exact: true }).waitFor({ state: "visible", timeout: 45_000 });
    await page.getByText("Email", { exact: true }).waitFor({ state: "visible" });
    await page.getByText("Password", { exact: true }).waitFor({ state: "visible" });
    await page.getByText("Sign in", { exact: true }).waitFor({ state: "visible" });
    record("sign-in screen rendered", true, page.url());

    await page.screenshot({ path: path.join(outDir, "before.png"), fullPage: true });

    const inputs = page.locator("input");
    const count = await inputs.count();
    record("two text inputs present", count >= 2, `count=${count}`);

    await inputs.nth(0).fill("mobile-verify@potencia.local");
    await inputs.nth(1).fill("placeholder-secret");
    const emailVal = await inputs.nth(0).inputValue();
    record("email input accepts value", emailVal === "mobile-verify@potencia.local", `email=${emailVal}`);

    await saveAria(page, path.join(outDir, "aria.txt"));
    await page.screenshot({ path: path.join(outDir, "after.png"), fullPage: true });
  } else {
    const authed = await ensureAuthenticated(page);
    if (!authed) {
      record(
        "auth precondition",
        false,
        "Set VERIFY_EMAIL + VERIFY_PASSWORD (or E2E_COOKIE_HEADER + VERIFY_USER_JSON) with a running API",
      );
    }

    if (feature === "projects-home") {
      await page.getByText("Projects", { exact: true }).first().waitFor({ state: "visible", timeout: 20_000 });
      await page.screenshot({ path: path.join(outDir, "projects-home.png"), fullPage: true });
      await saveAria(page, path.join(outDir, "aria.txt"));
      record("projects home rendered", true, page.url());
    } else if (feature === "financas") {
      await page.getByText("Finanças", { exact: true }).last().click();
      await page.getByTestId("finance-title").waitFor({ state: "visible", timeout: 20_000 });
      await page.screenshot({ path: path.join(outDir, "financas-visao.png"), fullPage: true });
      await page.getByTestId("finance-tab-lancamentos").click();
      await page.getByTestId("finance-ledger").waitFor({ state: "visible", timeout: 10_000 });
      await page.screenshot({ path: path.join(outDir, "financas-lancamentos.png"), fullPage: true });
      await saveAria(page, path.join(outDir, "aria.txt"));
      record("financas tab rendered", true, page.url());
    } else if (feature === "youtube-queue") {
      await page.getByText("YouTube", { exact: true }).last().click();
      await page.getByText("Channel name", { exact: true }).waitFor({ state: "visible", timeout: 20_000 });
      await page.screenshot({ path: path.join(outDir, "youtube.png"), fullPage: true });
      await saveAria(page, path.join(outDir, "aria.txt"));
      record("youtube tab rendered", true, page.url());
    } else if (feature === "account-and-push") {
      await page.getByText("Account", { exact: true }).last().click();
      await page.getByText("Send test notification", { exact: true }).waitFor({ state: "visible", timeout: 20_000 });
      await page.screenshot({ path: path.join(outDir, "account.png"), fullPage: true });
      await saveAria(page, path.join(outDir, "aria.txt"));
      record("account tab rendered", true, page.url());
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
