import { expect, test } from "@playwright/test";

const e2eCookie = process.env.E2E_COOKIE_HEADER?.trim();

const billPayload = {
  occurredOn: "2026-06-15",
  description: "",
  type: "expense" as const,
  entryKind: "bill" as const,
  amountCents: 50_000,
  paymentMethod: "credit_card" as const,
  status: "pending" as const,
  scope: "personal" as const,
};

test.describe("finance bill children reveal", () => {
  test("unauthenticated /financas redirects to sign-in", async ({ page }) => {
    await page.goto("/financas");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test.describe("signed-in", () => {
    test.skip(!e2eCookie, "E2E_COOKIE_HEADER not set");
    test.use({
      extraHTTPHeaders: e2eCookie ? { Cookie: e2eCookie } : {},
    });

    test("expands pending bill and ledger row to show child transactions", async ({
      page,
      request,
    }) => {
      const suffix = Date.now().toString().slice(-8);
      const billDescription = `E2E Bill ${suffix}`;
      const childDescription = `E2E Child ${suffix}`;
      const categoryName = `E2E Cat ${suffix}`;
      const month = "2026-06";

      const catRes = await request.post("/api/finance/categories", {
        data: { name: categoryName },
      });
      expect(catRes.status()).toBe(201);
      const categoryId = (await catRes.json()).category.id as string;

      const billRes = await request.post("/api/finance/transactions", {
        data: { ...billPayload, description: billDescription },
      });
      expect(billRes.status()).toBe(201);
      const bill = (await billRes.json()).transactions[0] as { id: string };
      const billId = bill.id;

      const childRes = await request.post("/api/finance/transactions", {
        data: {
          occurredOn: "2026-06-10",
          description: childDescription,
          type: "expense",
          entryKind: "transaction",
          parentId: billId,
          categoryId,
          amountCents: 1_234,
          paymentMethod: "credit_card",
          status: "pending",
          scope: "personal",
          recurrence: "none",
        },
      });
      expect(childRes.status()).toBe(201);
      const child = (await childRes.json()).transactions[0] as { id: string };
      const childId = child.id;

      try {
        await page.goto(`/financas?month=${month}`);
        await expect(page.getByTestId("finance-pending-bills")).toBeVisible();

        await expect(page.getByTestId(`finance-bill-child-${childId}`)).toHaveCount(0);

        const pendingToggle = page
          .getByTestId("finance-pending-bills")
          .getByTestId(`finance-bill-toggle-${billId}`);
        await expect(pendingToggle).toHaveAttribute("aria-expanded", "false");
        await pendingToggle.click();
        await expect(pendingToggle).toHaveAttribute("aria-expanded", "true");

        const pendingChild = page
          .getByTestId("finance-pending-bills")
          .getByTestId(`finance-bill-child-${childId}`);
        await expect(pendingChild).toBeVisible();
        await expect(pendingChild).toContainText(childDescription);
        await expect(pendingChild).toContainText("R$ 12,34");

        await pendingToggle.click();
        await expect(pendingToggle).toHaveAttribute("aria-expanded", "false");
        await expect(
          page.getByTestId("finance-pending-bills").getByTestId(`finance-bill-child-${childId}`),
        ).toHaveCount(0);

        const ledgerRow = page.getByTestId(`finance-tx-${billId}`);
        const ledgerToggle = ledgerRow.getByTestId(`finance-bill-toggle-${billId}`);
        await ledgerToggle.click();
        await expect(ledgerToggle).toHaveAttribute("aria-expanded", "true");
        await expect(ledgerRow.getByTestId(`finance-bill-child-${childId}`)).toBeVisible();
        await expect(
          page.getByTestId("finance-pending-bills").getByTestId(`finance-bill-child-${childId}`),
        ).toHaveCount(0);
      } finally {
        await request.delete(`/api/finance/transactions/${childId}`);
        await request.delete(`/api/finance/transactions/${billId}`);
        await request.delete(`/api/finance/categories/${categoryId}`);
      }
    });
  });
});