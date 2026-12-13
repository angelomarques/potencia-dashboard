import { expect, test } from "@playwright/test";

const e2eCookie = process.env.E2E_COOKIE_HEADER?.trim();

test.describe("project finance recurring income", () => {
  test.describe("signed-in", () => {
    test.skip(!e2eCookie, "E2E_COOKIE_HEADER not set");
    test.use({
      extraHTTPHeaders: e2eCookie ? { Cookie: e2eCookie } : {},
    });

    test("schedules recurring project income from a project page and surfaces it across months in Finances", async ({
      page,
      request,
    }) => {
      const suffix = Date.now().toString().slice(-6);
      const description = `E2E Retainer ${suffix}`;

      const projectsRes = await request.get("/api/projects");
      expect(projectsRes.status()).toBe(200);
      const projects = (await projectsRes.json()).projects as {
        slug: string;
        name: string;
        appId: string;
      }[];
      expect(projects.length).toBeGreaterThan(0);
      const project = projects[0]!;

      let createdScheduleId: string | null = null;

      try {
        await page.goto(`/projects/${project.slug}`);
        await expect(page.getByTestId("project-finance-button")).toBeVisible();
        await page.getByTestId("project-finance-button").click();
        await expect(page.getByTestId("project-finance-dialog")).toBeVisible();

        await page.getByTestId("project-income-description").fill(description);
        await page.getByTestId("project-income-amount").fill("2500,00");
        await page.getByTestId("project-income-months").fill("3");
        await page.getByTestId("project-income-start").fill("2026-08-10");

        const createResponsePromise = page.waitForResponse(
          (res) =>
            res.url().includes("/api/finance/project-incomes") &&
            res.request().method() === "POST",
        );
        await page.getByTestId("project-income-submit").click();
        const createRes = await createResponsePromise;
        expect(createRes.status()).toBe(201);
        const created = (await createRes.json()) as {
          schedule: { id: string };
          transactions: { id: string; occurredOn: string }[];
        };
        createdScheduleId = created.schedule.id;
        expect(created.transactions).toHaveLength(3);

        await expect(
          page.getByTestId(`project-income-item-${createdScheduleId}`),
        ).toBeVisible();

        // Check month 1 (2026-08) and month 2 (2026-09) in /financas filtered by project
        for (const [index, month] of ["2026-08", "2026-09"].entries()) {
          await page.goto(`/financas?month=${month}&project=${project.slug}`);
          await expect(page.getByTestId("finance-screen")).toBeVisible();
          await expect(
            page.getByTestId(`finance-project-income-${createdScheduleId}`),
          ).toBeVisible();
          await expect(page.getByTestId("finance-transactions")).toContainText(description);
          await expect(page.getByTestId("finance-transactions")).toContainText(
            `${index + 1}/3`,
          );
          await expect(page.getByTestId("finance-income")).toContainText("R$ 2.500,00");
        }
      } finally {
        if (createdScheduleId) {
          await request.delete(`/api/finance/project-incomes/${createdScheduleId}`);
        }
      }
    });
  });
});
