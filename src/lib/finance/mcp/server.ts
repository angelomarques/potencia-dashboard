import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { formatBrl } from "@/lib/finance/money";
import type { FinanceMcpActor } from "@/lib/finance/mcp/auth";
import {
  parseBudgetItems,
  parseCategoryName,
  parseFinanceQuery,
  parseGoalItems,
  parseInstitutionWrite,
  parseProjectIncomeDraft,
  parseTransactionDraft,
  parseTransactionPatch,
  parseYearMonth,
} from "@/lib/finance/parse";
import {
  createCategory,
  createInstitution,
  createProjectIncome,
  createTransactions,
  deleteCategory,
  deleteInstitution,
  deleteProjectIncome,
  deleteTransaction,
  draftOf,
  getTransaction,
  listBudgetsForYear,
  listGoalsForYear,
  listInstitutions,
  listProjectIncomes,
  loadFinanceScreen,
  markTransactionPaid,
  replaceBudgets,
  replaceIncomeGoals,
  updateCategory,
  updateInstitution,
  updateTransaction,
  upsertBudget,
  upsertIncomeGoal,
} from "@/lib/finance/repo";
import {
  ENTRY_KINDS,
  FINANCE_SCOPES,
  PAYMENT_METHODS,
  RECURRENCES,
  REVENUE_STREAMS,
  TRANSFER_DIRECTIONS,
  TX_STATUSES,
  TX_TYPES,
  type FinanceReport,
  type FinanceTransaction,
} from "@/lib/finance/types";

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

const ok = (data: Record<string, unknown>): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  structuredContent: data,
});

const fail = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

function presentTransaction(tx: FinanceTransaction) {
  return {
    ...tx,
    amountBrl: formatBrl(tx.amountCents),
    owedBackBrl: formatBrl(tx.owedBackCents),
  };
}

function presentReport(report: FinanceReport) {
  return {
    query: report.query,
    overview: {
      ...report.overview,
      incomeBrl: formatBrl(report.overview.incomeCents),
      receivedIncomeBrl: formatBrl(report.overview.receivedIncomeCents),
      expenseBrl: formatBrl(report.overview.expenseCents),
      paidExpenseBrl: formatBrl(report.overview.paidExpenseCents),
      pendingExpenseBrl: formatBrl(report.overview.pendingExpenseCents),
      netBrl: formatBrl(report.overview.netCents),
      realizedNetBrl: formatBrl(report.overview.realizedNetCents),
      priorBalanceBrl: formatBrl(report.overview.priorBalanceCents),
      overallBalanceBrl: formatBrl(report.overview.overallBalanceCents),
      realizedOverallBalanceBrl: formatBrl(report.overview.realizedOverallBalanceCents),
    },
    scopeBreakdown: report.scopeBreakdown,
    categoryRows: report.categoryRows,
    categoryTotal: report.categoryTotal,
    institutions: report.institutions,
    institutionTotal: report.institutionTotal,
    incomeGoals: report.incomeGoals,
    billSummaries: report.billSummaries,
    pendingBills: report.pendingBills.map(presentTransaction),
    ledger: report.ledger.map(presentTransaction),
  };
}

const scopeSchema = z.enum(["all", ...FINANCE_SCOPES]).optional();

export function createFinanceMcpServer(actor: FinanceMcpActor): McpServer {
  const server = new McpServer(
    { name: "potencia-finance", version: "1.0.0" },
    {
      instructions:
        "Potencia finance tracker for the signed-in owner. Amounts are integer centavos (R$ 12,34 = 1234). " +
        "Totals are computed from the ledger. Use list/create/update/delete_transaction, mark_transaction_paid, " +
        "category and institution tools, set_budget, set_income_goal, get_overview, get_month_summary, and get_year_summary.",
    },
  );

  const userId = actor.userId;

  server.registerTool(
    "list_transactions",
    {
      description: "List ledger rows for a month or year. Defaults to the current month in America/Sao_Paulo.",
      inputSchema: {
        month: z.string().optional().describe("YYYY-MM"),
        year: z.string().optional().describe("YYYY. Used when month is omitted."),
        scope: scopeSchema.describe("personal, company, or all"),
        project: z.string().optional().describe("Filter by project slug or id"),
      },
    },
    async ({ month, year, scope, project }) => {
      try {
        const screen = await loadFinanceScreen(
          userId,
          parseFinanceQuery({ month, year, scope, project }),
        );
        return ok({
          transactions: screen.report.ledger.map(presentTransaction),
          billSummaries: screen.report.billSummaries,
        });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "create_transaction",
    {
      description:
        "Create one ledger row, or a monthly installment series when expandInstallments is true. Amount is centavos.",
      inputSchema: {
        occurredOn: z.string().describe("YYYY-MM-DD"),
        description: z.string(),
        categoryId: z.string().nullable().optional(),
        type: z.enum(TX_TYPES),
        amountCents: z.number().int().nonnegative(),
        institutionId: z.string().nullable().optional(),
        paymentMethod: z.enum(PAYMENT_METHODS),
        status: z.enum(TX_STATUSES),
        notes: z.string().nullable().optional(),
        installmentIndex: z.number().int().nullable().optional(),
        installmentCount: z.number().int().nullable().optional(),
        recurrence: z.enum(RECURRENCES).optional(),
        recurrenceEndOn: z.string().nullable().optional(),
        owedBackCents: z.number().int().nonnegative().optional(),
        owedBackPending: z.boolean().optional(),
        scope: z.enum(FINANCE_SCOPES).optional(),
        revenueStream: z.enum(REVENUE_STREAMS).nullable().optional(),
        transferDirection: z.enum(TRANSFER_DIRECTIONS).nullable().optional(),
        entryKind: z.enum(ENTRY_KINDS).optional().describe("transaction (default) or bill"),
        parentId: z.string().nullable().optional().describe("Parent bill id for itemized bill items"),
        projectId: z.string().nullable().optional().describe("Linked project id or slug"),
        expandInstallments: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const created = await createTransactions(userId, parseTransactionDraft(args));
        return ok({ transactions: created.map(presentTransaction) });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "update_transaction",
    {
      description: "Update one ledger row owned by this user. Omitted fields stay as they are.",
      inputSchema: {
        id: z.string(),
        occurredOn: z.string().optional(),
        description: z.string().optional(),
        categoryId: z.string().nullable().optional(),
        type: z.enum(TX_TYPES).optional(),
        amountCents: z.number().int().nonnegative().optional(),
        institutionId: z.string().nullable().optional(),
        paymentMethod: z.enum(PAYMENT_METHODS).optional(),
        status: z.enum(TX_STATUSES).optional(),
        notes: z.string().nullable().optional(),
        installmentIndex: z.number().int().nullable().optional(),
        installmentCount: z.number().int().nullable().optional(),
        recurrence: z.enum(RECURRENCES).optional(),
        recurrenceEndOn: z.string().nullable().optional(),
        owedBackCents: z.number().int().nonnegative().optional(),
        owedBackPending: z.boolean().optional(),
        scope: z.enum(FINANCE_SCOPES).optional(),
        revenueStream: z.enum(REVENUE_STREAMS).nullable().optional(),
        transferDirection: z.enum(TRANSFER_DIRECTIONS).nullable().optional(),
        entryKind: z.enum(ENTRY_KINDS).optional(),
        parentId: z.string().nullable().optional(),
        projectId: z.string().nullable().optional(),
      },
    },
    async ({ id, ...patch }) => {
      try {
        const existing = await getTransaction(userId, id);
        if (!existing) return fail("Transaction not found");
        const updated = await updateTransaction(
          userId,
          id,
          parseTransactionPatch(draftOf(existing), patch),
        );
        return ok({ transaction: presentTransaction(updated) });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "delete_transaction",
    {
      description: "Delete one ledger row owned by this user.",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      try {
        await deleteTransaction(userId, id);
        return ok({ deleted: id });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "mark_transaction_paid",
    {
      description:
        "Mark a ledger row completed, optionally updating amountCents to the actual settled amount. Already completed rows stay completed.",
      inputSchema: {
        id: z.string(),
        amountCents: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional actual amount in centavos if different from the estimated amount."),
      },
    },
    async ({ id, amountCents }) => {
      try {
        const tx = await markTransactionPaid(userId, id, amountCents);
        return ok({ transaction: presentTransaction(tx) });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "list_categories",
    {
      description: "List expense categories for this user, seeding the starter set on first use.",
      inputSchema: {},
    },
    async () => {
      try {
        const screen = await loadFinanceScreen(userId, parseFinanceQuery({}));
        return ok({ categories: screen.categories });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "create_category",
    {
      description: "Create an expense category.",
      inputSchema: { name: z.string() },
    },
    async ({ name }) => {
      try {
        const category = await createCategory(userId, parseCategoryName(name));
        return ok({ category });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "update_category",
    {
      description: "Rename a category.",
      inputSchema: { id: z.string(), name: z.string() },
    },
    async ({ id, name }) => {
      try {
        const category = await updateCategory(userId, id, parseCategoryName(name));
        return ok({ category });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "delete_category",
    {
      description: "Delete a category that has no ledger rows. Budgets for it are removed.",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      try {
        await deleteCategory(userId, id);
        return ok({ deleted: id });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "list_institutions",
    {
      description: "List banks and wallets, including the short role note.",
      inputSchema: {},
    },
    async () => {
      try {
        await loadFinanceScreen(userId, parseFinanceQuery({}));
        return ok({ institutions: await listInstitutions(userId) });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "create_institution",
    {
      description: "Create a bank or wallet with a short role note.",
      inputSchema: {
        name: z.string(),
        roleNote: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const parsed = parseInstitutionWrite(args);
        const institution = await createInstitution(userId, parsed.name, parsed.roleNote);
        return ok({ institution });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "update_institution",
    {
      description: "Rename an institution or change its role note.",
      inputSchema: {
        id: z.string(),
        name: z.string(),
        roleNote: z.string().optional(),
      },
    },
    async ({ id, name, roleNote }) => {
      try {
        const parsed = parseInstitutionWrite({ name, roleNote });
        const institution = await updateInstitution(userId, id, parsed.name, parsed.roleNote);
        return ok({ institution });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "delete_institution",
    {
      description: "Delete an institution that has no ledger rows.",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      try {
        await deleteInstitution(userId, id);
        return ok({ deleted: id });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "list_budgets",
    {
      description: "List monthly category budgets for a year.",
      inputSchema: { year: z.string().describe("YYYY") },
    },
    async ({ year }) => {
      try {
        if (!/^\d{4}$/.test(year)) return fail("Invalid year");
        return ok({ budgets: await listBudgetsForYear(userId, year) });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "set_budget",
    {
      description:
        "Set one category budget for a month, in centavos. Zero removes that cell. Pass items to replace the whole month.",
      inputSchema: {
        categoryId: z.string().optional(),
        yearMonth: z.string().describe("YYYY-MM"),
        amountCents: z.number().int().nonnegative().optional(),
        items: z
          .array(
            z.object({
              categoryId: z.string(),
              amountCents: z.number().int().nonnegative(),
            }),
          )
          .optional(),
      },
    },
    async (args) => {
      try {
        if (args.items) {
          const parsed = parseBudgetItems({ yearMonth: args.yearMonth, items: args.items });
          await replaceBudgets(userId, parsed.yearMonth, parsed.items);
          return ok({ yearMonth: parsed.yearMonth, replaced: true });
        }
        if (!args.categoryId || args.amountCents == null) {
          return fail("Provide categoryId and amountCents, or items for the month");
        }
        await upsertBudget(
          userId,
          args.categoryId,
          parseYearMonth(args.yearMonth),
          args.amountCents,
        );
        return ok({ categoryId: args.categoryId, yearMonth: args.yearMonth, amountCents: args.amountCents });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "list_income_goals",
    {
      description: "List monthly income targets for a year.",
      inputSchema: { year: z.number().int() },
    },
    async ({ year }) => {
      try {
        return ok({ goals: await listGoalsForYear(userId, year) });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "set_income_goal",
    {
      description:
        "Set one monthly income target by stream, in centavos. Zero removes it. Pass items to replace the year.",
      inputSchema: {
        year: z.number().int(),
        month: z.number().int().min(1).max(12).optional(),
        stream: z.enum(REVENUE_STREAMS).optional(),
        amountCents: z.number().int().nonnegative().optional(),
        items: z
          .array(
            z.object({
              month: z.number().int().min(1).max(12),
              stream: z.enum(REVENUE_STREAMS),
              amountCents: z.number().int().nonnegative(),
            }),
          )
          .optional(),
      },
    },
    async (args) => {
      try {
        if (args.items) {
          const parsed = parseGoalItems({ year: args.year, items: args.items });
          await replaceIncomeGoals(userId, parsed.year, parsed.items);
          return ok({ year: parsed.year, replaced: true });
        }
        if (!args.month || !args.stream || args.amountCents == null) {
          return fail("Provide month, stream, and amountCents, or items for the year");
        }
        await upsertIncomeGoal(userId, args.year, args.month, args.stream, args.amountCents);
        return ok({
          year: args.year,
          month: args.month,
          stream: args.stream,
          amountCents: args.amountCents,
        });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  async function overview(input: {
    month?: string;
    year?: string;
    scope?: "all" | "personal" | "company";
    asOf?: string;
  }) {
    const screen = await loadFinanceScreen(userId, parseFinanceQuery(input));
    return ok({
      storageConfigured: screen.storageConfigured,
      categories: screen.categories,
      institutions: screen.institutions,
      report: presentReport(screen.report),
    });
  }

  server.registerTool(
    "get_overview",
    {
      description:
        "Computed overview for a month or year: income, paid and pending expenses, net, savings rate, budget use, categories, institutions, and income goals.",
      inputSchema: {
        month: z.string().optional(),
        year: z.string().optional(),
        scope: scopeSchema,
        asOf: z.string().optional().describe("YYYY-MM-DD used for goal status"),
      },
    },
    async (args) => {
      try {
        return await overview(args);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "get_month_summary",
    {
      description: "Month summary computed from the ledger. Same payload as get_overview for that month.",
      inputSchema: {
        month: z.string().describe("YYYY-MM"),
        scope: scopeSchema,
        asOf: z.string().optional(),
      },
    },
    async (args) => {
      try {
        return await overview(args);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "get_year_summary",
    {
      description: "Year summary computed from the ledger, including the 12 income-goal months.",
      inputSchema: {
        year: z.string().describe("YYYY"),
        scope: scopeSchema,
        asOf: z.string().optional(),
      },
    },
    async (args) => {
      try {
        return await overview(args);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "list_project_incomes",
    {
      description:
        "List recurring monthly income schedules linked to projects, with received vs. pending progress.",
      inputSchema: {
        project: z.string().optional().describe("Optional project slug or id to filter by"),
      },
    },
    async ({ project }) => {
      try {
        const schedules = await listProjectIncomes(userId, project);
        return ok({
          projectIncomes: schedules.map((item) => ({
            ...item,
            amountBrl: formatBrl(item.amountCents),
            totalAmountBrl: formatBrl(item.totalAmountCents),
            receivedBrl: formatBrl(item.receivedCents),
            pendingBrl: formatBrl(item.pendingCents),
          })),
        });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "create_project_income",
    {
      description:
        "Link a project to recurring monthly income for a fixed number of months and automatically generate the monthly pending income transactions.",
      inputSchema: {
        projectId: z.string().describe("Project id (e.g. app_lawa) or slug (e.g. lawa)"),
        description: z.string().nullable().optional(),
        amountCents: z.number().int().positive().describe("Monthly income amount in centavos"),
        startOn: z.string().describe("First payment date YYYY-MM-DD"),
        monthCount: z.number().int().min(1).max(120).describe("Number of monthly installments"),
        scope: z.enum(FINANCE_SCOPES).optional().describe("Default: company"),
        revenueStream: z.enum(REVENUE_STREAMS).optional().describe("Default: freelance"),
        institutionId: z.string().nullable().optional(),
        paymentMethod: z.enum(PAYMENT_METHODS).optional().describe("Default: pix"),
        notes: z.string().nullable().optional(),
      },
    },
    async (args) => {
      try {
        const created = await createProjectIncome(userId, parseProjectIncomeDraft(args));
        return ok({
          schedule: {
            ...created.schedule,
            amountBrl: formatBrl(created.schedule.amountCents),
            totalAmountBrl: formatBrl(created.schedule.totalAmountCents),
          },
          transactions: created.transactions.map(presentTransaction),
        });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "delete_project_income",
    {
      description:
        "Delete a project recurring income schedule and cancel its remaining pending monthly transactions (already received transactions are preserved).",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      try {
        const result = await deleteProjectIncome(userId, id);
        return ok({ deleted: id, ...result });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  return server;
}
