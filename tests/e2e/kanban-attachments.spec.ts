import { expect, test } from "@playwright/test";

const e2eCookie = process.env.E2E_COOKIE_HEADER?.trim();

// Valid 1x1 red PNG
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test.describe("kanban card media attachments", () => {
  test("unauthenticated attachment routes return 401", async ({ request }) => {
    const listRes = await request.get("/api/cards/card_welcome/attachments");
    expect(listRes.status()).toBe(401);

    const postRes = await request.post("/api/cards/card_welcome/attachments", {
      data: { uploadKey: "x", filename: "a.png" },
    });
    expect(postRes.status()).toBe(401);

    const contentRes = await request.get(
      "/api/cards/card_welcome/attachments/att_1/content",
    );
    expect(contentRes.status()).toBe(401);
  });

  test.describe("signed-in", () => {
    test.skip(!e2eCookie, "E2E_COOKIE_HEADER not set");
    test.use({
      extraHTTPHeaders: e2eCookie ? { Cookie: e2eCookie } : {},
    });

    test("attaches multiple bug report screenshots and after-fix proof to a card", async ({
      page,
    }) => {
      const unique = Date.now().toString().slice(-6);
      const cardTitle = `Bug media e2e ${unique}`;

      await page.goto("/projects/lawa");
      await expect(page.getByTestId("project-kanban")).toBeVisible();

      // Open New Card dialog
      await page.getByRole("button", { name: /New Card/i }).click();
      await expect(page.getByRole("dialog")).toBeVisible();

      await page.getByLabel("Title").fill(cardTitle);
      await page
        .getByLabel("Description")
        .fill("Client reported layout glitches on checkout");

      // Attach 2 screenshots at once to Bug Report / Before
      await page.getByTestId("attachments-file-input").setInputFiles([
        {
          name: "bug-screen-1.png",
          mimeType: "image/png",
          buffer: TINY_PNG,
        },
        {
          name: "bug-screen-2.png",
          mimeType: "image/png",
          buffer: TINY_PNG,
        },
      ]);

      const stagedCaptions = page.getByTestId("staged-attachment-caption");
      await expect(stagedCaptions).toHaveCount(2);
      await stagedCaptions.nth(0).fill("Header clipped on mobile");
      await stagedCaptions.nth(1).fill("Submit button misaligned");

      await page
        .getByRole("button", { name: /Create Card & Upload \(2\)/i })
        .click();
      await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });

      // Verify card appears with 2 reports badge
      const cardHeading = page.getByRole("heading", { name: cardTitle });
      await expect(cardHeading).toBeVisible({ timeout: 15_000 });
      await cardHeading.click();

      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByTestId("attachment-item-report")).toHaveCount(2, {
        timeout: 15_000,
      });
      await expect(page.getByText("Header clipped on mobile")).toBeVisible();
      await expect(page.getByText("Submit button misaligned")).toBeVisible();

      // Switch to After Fix / Solution tab and upload 1 resolution screenshot
      await page.getByTestId("attachments-tab-resolution").click();
      await page.getByTestId("attachments-file-input").setInputFiles([
        {
          name: "after-fix-1.png",
          mimeType: "image/png",
          buffer: TINY_PNG,
        },
      ]);
      await page
        .getByTestId("staged-attachment-caption")
        .first()
        .fill("Verified fixed after CSS flex update");
      await page.getByTestId("attachments-upload-staged-btn").click();
      await expect(page.getByTestId("attachment-item-resolution")).toHaveCount(
        1,
        { timeout: 15_000 },
      );

      // Close dialog, reload page, and confirm persistence
      await page.getByRole("button", { name: "Cancel" }).click();
      await page.reload();
      await expect(page.getByRole("heading", { name: cardTitle })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText("2 reports").first()).toBeVisible();
      await expect(page.getByText("1 fix proof").first()).toBeVisible();
    });
  });
});
