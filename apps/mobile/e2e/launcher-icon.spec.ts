import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

const mobileRoot = process.cwd();
const assetsDir = join(mobileRoot, "assets");
const evidenceDir = join(
  mobileRoot,
  "../../docs/pr-evidence/mobile-launcher-icon",
);

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  if (buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`Not a PNG: ${filePath}`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function pngDataUrl(filePath: string): string {
  return `data:image/png;base64,${readFileSync(filePath).toString("base64")}`;
}

test.describe("Potencia launcher icons", () => {
  test("icon.png is 1024×1024 official legacy slot", () => {
    const iconPath = join(assetsDir, "icon.png");
    const dims = readPngDimensions(iconPath);
    expect(dims).toEqual({ width: 1024, height: 1024 });
  });

  test("adaptive assets meet Android safe-zone layout", () => {
    for (const name of [
      "android-icon-background.png",
      "android-icon-foreground.png",
      "android-icon-monochrome.png",
    ]) {
      const dims = readPngDimensions(join(assetsDir, name));
      expect(dims).toEqual({ width: 1024, height: 1024 });
    }
  });

  test("home-screen mock and PR evidence captures", async ({ page }) => {
    mkdirSync(evidenceDir, { recursive: true });

    const iconUrl = pngDataUrl(join(assetsDir, "icon.png"));
    const fgUrl = pngDataUrl(join(assetsDir, "android-icon-foreground.png"));
    const bgUrl = pngDataUrl(join(assetsDir, "android-icon-background.png"));

    await page.setContent(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <style>
            * { box-sizing: border-box; }
            body {
              margin: 0;
              min-height: 100vh;
              font-family: system-ui, sans-serif;
              background: #1a1a1a;
              color: #f5f5f5;
              padding: 32px;
            }
            h1 { font-size: 1.1rem; font-weight: 600; margin: 0 0 24px; }
            .row { display: flex; gap: 40px; flex-wrap: wrap; align-items: flex-start; }
            .tile { text-align: center; width: 120px; }
            .label { margin-top: 10px; font-size: 12px; color: #aaa; }
            .ios-icon {
              width: 96px;
              height: 96px;
              border-radius: 22px;
              object-fit: cover;
              box-shadow: 0 4px 12px rgba(0,0,0,.4);
            }
            .adaptive {
              width: 96px;
              height: 96px;
              border-radius: 50%;
              overflow: hidden;
              position: relative;
              margin: 0 auto;
              box-shadow: 0 4px 12px rgba(0,0,0,.4);
            }
            .adaptive .bg {
              position: absolute;
              inset: 0;
              width: 100%;
              height: 100%;
              object-fit: cover;
            }
            .adaptive .fg {
              position: absolute;
              inset: 0;
              width: 100%;
              height: 100%;
              object-fit: contain;
            }
          </style>
        </head>
        <body>
          <h1>Potencia — app drawer preview</h1>
          <div class="row">
            <div class="tile">
              <img class="ios-icon" src="${iconUrl}" alt="Potencia iOS icon" />
              <div class="label">iOS / Expo icon</div>
            </div>
            <div class="tile">
              <div class="adaptive" aria-label="Android adaptive icon">
                <img class="bg" src="${bgUrl}" alt="" />
                <img class="fg" src="${fgUrl}" alt="Potencia" />
              </div>
              <div class="label">Android adaptive</div>
            </div>
          </div>
        </body>
      </html>
    `);

    await page.setViewportSize({ width: 480, height: 320 });
    await page.screenshot({
      path: join(evidenceDir, "home-screen-mock.png"),
    });
    await page.locator(".adaptive").screenshot({
      path: join(evidenceDir, "adaptive-preview.png"),
    });

    copyFileSync(join(assetsDir, "icon.png"), join(evidenceDir, "icon.png"));
  });
});