/**
 * Rasterize official Potencia marks from public/icon.svg and public/logo.svg
 * into Expo launcher slots under apps/mobile/assets/.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, "../../..");
const ASSETS_DIR = join(__dirname, "../assets");

/** @typedef {'legacy' | 'splash' | 'adaptiveForeground' | 'adaptiveBackground' | 'adaptiveMonochrome' | 'favicon'} LauncherSlot */

/** @type {ReadonlyArray<{ slot: LauncherSlot; path: string; sizePx: number; mark: string; background: string }>} */
export const LAUNCHER_ICON_SLOTS = [
  {
    slot: "legacy",
    path: "icon.png",
    sizePx: 1024,
    mark: "public/icon.svg",
    background: "#ffffff",
  },
  {
    slot: "adaptiveBackground",
    path: "android-icon-background.png",
    sizePx: 1024,
    mark: "none",
    background: "#2f7a45",
  },
  {
    slot: "adaptiveForeground",
    path: "android-icon-foreground.png",
    sizePx: 1024,
    mark: "public/logo.svg",
    background: "transparent",
  },
  {
    slot: "adaptiveMonochrome",
    path: "android-icon-monochrome.png",
    sizePx: 1024,
    mark: "public/logo.svg",
    background: "transparent",
  },
  {
    slot: "splash",
    path: "splash-icon.png",
    sizePx: 1024,
    mark: "public/logo.svg",
    background: "transparent",
  },
  {
    slot: "favicon",
    path: "favicon.png",
    sizePx: 48,
    mark: "public/logo.svg",
    background: "#ffffff",
  },
];

const PRIMARY = "#2f7a45";
const LEGACY_SIZE = 1024;
const FAVICON_SIZE = 48;
/** Android adaptive safe zone: glyph uses ~66% of canvas (~17% pad per side). */
const SAFE_ZONE_FRACTION = 0.66;
const FAVICON_MARK_FRACTION = 0.72;

/**
 * @param {string} svg
 * @param {number} widthPx
 */
function rasterizeSvgToPng(svg, widthPx) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: widthPx },
  });
  return resvg.render().asPng();
}

/**
 * @param {string} fill
 * @param {number} canvasPx
 * @param {number} markFraction
 */
async function logoMarkOnCanvas(fill, canvasPx, markFraction) {
  const rawLogo = readFileSync(join(REPO_ROOT, "public/logo.svg"), "utf8");
  const logoSvg = rawLogo.replaceAll("currentColor", fill);
  const markWidth = Math.round(canvasPx * markFraction);
  const markPng = rasterizeSvgToPng(logoSvg, markWidth);
  const meta = await sharp(markPng).metadata();
  const w = meta.width ?? markWidth;
  const h = meta.height ?? markWidth;
  const left = Math.round((canvasPx - w) / 2);
  const top = Math.round((canvasPx - h) / 2);

  return sharp({
    create: {
      width: canvasPx,
      height: canvasPx,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: markPng, left, top }])
    .png()
    .toBuffer();
}

async function writeLegacyIcon() {
  const iconSvg = readFileSync(join(REPO_ROOT, "public/icon.svg"), "utf8");
  const png = rasterizeSvgToPng(iconSvg, LEGACY_SIZE);
  const buf = await sharp(png)
    .resize(LEGACY_SIZE, LEGACY_SIZE, { fit: "contain", background: "#ffffff" })
    .png()
    .toBuffer();
  writeFileSync(join(ASSETS_DIR, "icon.png"), buf);
}

async function writeAdaptiveBackground() {
  const buf = await sharp({
    create: {
      width: LEGACY_SIZE,
      height: LEGACY_SIZE,
      channels: 3,
      background: PRIMARY,
    },
  })
    .png()
    .toBuffer();
  writeFileSync(join(ASSETS_DIR, "android-icon-background.png"), buf);
}

async function writeAdaptiveForeground() {
  const buf = await logoMarkOnCanvas("#ffffff", LEGACY_SIZE, SAFE_ZONE_FRACTION);
  writeFileSync(join(ASSETS_DIR, "android-icon-foreground.png"), buf);
}

async function writeAdaptiveMonochrome() {
  const buf = await logoMarkOnCanvas("#ffffff", LEGACY_SIZE, SAFE_ZONE_FRACTION);
  writeFileSync(join(ASSETS_DIR, "android-icon-monochrome.png"), buf);
}

async function writeSplashIcon() {
  const buf = await logoMarkOnCanvas("#ffffff", LEGACY_SIZE, SAFE_ZONE_FRACTION);
  writeFileSync(join(ASSETS_DIR, "splash-icon.png"), buf);
}

async function writeFavicon() {
  const rawLogo = readFileSync(join(REPO_ROOT, "public/logo.svg"), "utf8");
  const logoSvg = rawLogo.replaceAll("currentColor", "#000000");
  const markWidth = Math.round(FAVICON_SIZE * FAVICON_MARK_FRACTION);
  const markPng = rasterizeSvgToPng(logoSvg, markWidth);
  const meta = await sharp(markPng).metadata();
  const w = meta.width ?? markWidth;
  const h = meta.height ?? markWidth;
  const left = Math.round((FAVICON_SIZE - w) / 2);
  const top = Math.round((FAVICON_SIZE - h) / 2);

  const buf = await sharp({
    create: {
      width: FAVICON_SIZE,
      height: FAVICON_SIZE,
      channels: 3,
      background: "#ffffff",
    },
  })
    .composite([{ input: markPng, left, top }])
    .png()
    .toBuffer();
  writeFileSync(join(ASSETS_DIR, "favicon.png"), buf);
}

async function main() {
  mkdirSync(ASSETS_DIR, { recursive: true });
  await writeLegacyIcon();
  await writeAdaptiveBackground();
  await writeAdaptiveForeground();
  await writeAdaptiveMonochrome();
  await writeSplashIcon();
  await writeFavicon();

  for (const { path, sizePx } of LAUNCHER_ICON_SLOTS) {
    const meta = await sharp(join(ASSETS_DIR, path)).metadata();
    const ok = meta.width === sizePx && meta.height === sizePx;
    console.log(
      `${path}: ${meta.width}x${meta.height}${ok ? "" : " (EXPECTED " + sizePx + ")"}`,
    );
    if (!ok) {
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});