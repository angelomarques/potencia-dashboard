import { expect, test } from "@playwright/test";

test.describe("Public /mcps page", () => {
  test("renders all 8 MCP servers publicly without auth redirect", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });

    const response = await page.goto("/mcps", { waitUntil: "networkidle" });
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/mcps$/);
    await expect(page.getByTestId("public-mcps-page")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Potencia Dashboard MCP Servers/i }),
    ).toBeVisible();

    for (const id of [
      "kanban",
      "leads",
      "content",
      "cms",
      "finance",
      "analytics",
      "daisy",
      "downloads",
    ]) {
      await expect(page.getByTestId(`mcp-card-${id}`)).toBeVisible();
    }

    // Verify Website CMS MCP card details and expandable tools (9 tools)
    const cmsCard = page.getByTestId("mcp-card-cms");
    await expect(cmsCard).toContainText("/api/cms/mcp");
    await expect(cmsCard).toContainText("/api/cms/public");
    await expect(cmsCard.locator("pre")).toContainText('"potencia-cms"');
    await cmsCard.getByRole("button", { name: /Show all 9/i }).click();
    await expect(
      cmsCard.getByText("create_studio_item_from_article"),
    ).toBeVisible();

    // Verify Content Studio MCP card details and expandable tools (12 tools)
    const contentCard = page.getByTestId("mcp-card-content");
    await expect(contentCard).toContainText("/api/content/mcp");
    await expect(contentCard.locator("pre")).toContainText('"potencia-content"');
    await contentCard.getByRole("button", { name: /Show all 12/i }).click();
    await expect(contentCard.getByText("list_content_attachments")).toBeVisible();

    // Switch config tabs on Downloads MCP (has Antigravity, Cursor / HTTP, and Stdio Proxy)
    const downloadsCard = page.getByTestId("mcp-card-downloads");
    await expect(downloadsCard.locator("pre")).toContainText('"serverUrl"');
    await downloadsCard.getByRole("tab", { name: "Cursor / HTTP" }).click();
    await expect(downloadsCard.locator("pre")).toContainText('"url"');
    await downloadsCard.getByRole("tab", { name: "Stdio Proxy" }).click();
    await expect(downloadsCard.locator("pre")).toContainText(
      "downloads-mcp-stdio.mjs",
    );

    // Expand tools on Finance MCP (23 tools)
    const financeCard = page.getByTestId("mcp-card-finance");
    await financeCard.getByRole("button", { name: /Show all 23/i }).click();
    await expect(financeCard.getByText("list_project_incomes")).toBeVisible();

    // Search filters servers and tools
    const searchInput = page.getByLabel("Search MCP servers and tools");
    await searchInput.fill("rollbackToVersion");
    await expect(page.getByTestId("mcp-card-downloads")).toBeVisible();
    await expect(page.getByTestId("mcp-card-kanban")).toHaveCount(0);
    await expect(page.getByTestId("mcp-card-finance")).toHaveCount(0);

    // Clear search and filter by category
    await page.getByLabel("Clear search").click();
    await expect(page.getByTestId("mcp-card-kanban")).toBeVisible();

    await page.getByRole("button", { name: "Content", exact: true }).click();
    await expect(page.getByTestId("mcp-card-content")).toBeVisible();
    await expect(page.getByTestId("mcp-card-kanban")).toHaveCount(0);

    await page.getByRole("button", { name: "Design", exact: true }).click();
    await expect(page.getByTestId("mcp-card-daisy")).toBeVisible();
    await expect(page.getByTestId("mcp-card-content")).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
