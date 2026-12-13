import { z } from "zod";
import { addMonths, CENTS_LIMIT, todayInSaoPaulo } from "./money";
import {
  ENTRY_KINDS,
  FINANCE_SCOPES,
  FinanceError,
  PAYMENT_METHODS,
  RECURRENCES,
  REVENUE_STREAMS,
  TRANSFER_DIRECTIONS,
  TX_STATUSES,
  TX_TYPES,
  type FinanceQuery,
  type FinanceScope,
  type ProjectIncomeDraft,
  type TransactionDraft,
} from "./types";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const YEAR_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR = /^\d{4}$/;
const MAX_INSTALLMENTS = 120;
export const MAX_PROJECT_INCOME_MONTHS = 120;

const draftObject = z.object({
  occurredOn: z.string().regex(DATE, "Invalid date"),
  description: z.string().trim().min(1, "Description is required").max(300),
  categoryId: z.string().trim().min(1).nullable().optional(),
  type: z.enum(TX_TYPES),
  amountCents: z.number().int().nonnegative().max(1_000_000_000_000),
  institutionId: z.string().trim().min(1).nullable().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  status: z.enum(TX_STATUSES),
  notes: z.string().trim().max(2000).nullable().optional(),
  installmentIndex: z.number().int().min(1).max(MAX_INSTALLMENTS).nullable().optional(),
  installmentCount: z.number().int().min(1).max(MAX_INSTALLMENTS).nullable().optional(),
  recurrence: z.enum(RECURRENCES).optional(),
  recurrenceEndOn: z.string().regex(DATE, "Invalid end date").nullable().optional(),
  owedBackCents: z.number().int().nonnegative().max(1_000_000_000_000).optional(),
  owedBackPending: z.boolean().optional(),
  scope: z.enum(FINANCE_SCOPES).optional(),
  revenueStream: z.enum(REVENUE_STREAMS).nullable().optional(),
  transferDirection: z.enum(TRANSFER_DIRECTIONS).nullable().optional(),
  entryKind: z.enum(ENTRY_KINDS).optional(),
  parentId: z.string().trim().min(1).nullable().optional(),
  projectId: z.string().trim().min(1).nullable().optional(),
  expandInstallments: z.boolean().optional(),
});

function emptyToNull(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalize(input: z.infer<typeof draftObject>): TransactionDraft {
  const categoryId = emptyToNull(input.categoryId);
  const institutionId = emptyToNull(input.institutionId);
  const notes = emptyToNull(input.notes);
  const revenueStream = input.type === "income" ? input.revenueStream ?? null : null;
  const transferDirection =
    input.type === "transfer" ? input.transferDirection ?? null : null;
  const installmentIndex = input.installmentIndex ?? null;
  const installmentCount = input.installmentCount ?? null;
  const owedBackCents = input.owedBackCents ?? 0;
  const owedBackPending = owedBackCents > 0 && input.owedBackPending === true;
  const entryKind = input.entryKind ?? "transaction";
  const parentId = emptyToNull(input.parentId);
  const projectId = emptyToNull(input.projectId);
  const expandInstallments = input.expandInstallments === true;

  if (entryKind === "bill" && input.type !== "expense") {
    throw new FinanceError("A bill must be an expense", 400);
  }
  if (entryKind === "bill" && parentId != null) {
    throw new FinanceError("A bill cannot belong to another bill", 400);
  }
  if (parentId != null && (entryKind !== "transaction" || input.type !== "expense")) {
    throw new FinanceError("Only expense transactions can belong to a bill", 400);
  }
  if (input.type === "expense" && entryKind === "transaction" && !categoryId) {
    throw new FinanceError("Select a category for the expense", 400);
  }
  if (input.type === "income" && !revenueStream) {
    throw new FinanceError(
      "Income requires a source: salary, freelance, or investments",
      400,
    );
  }
  if (input.type === "transfer" && !transferDirection) {
    throw new FinanceError("Transfer requires a direction: in or out", 400);
  }
  if ((installmentIndex == null) !== (installmentCount == null)) {
    throw new FinanceError("Provide both installment number and total, e.g. 1 of 3", 400);
  }
  if (
    installmentIndex != null &&
    installmentCount != null &&
    installmentIndex > installmentCount
  ) {
    throw new FinanceError("Installment number cannot exceed the total", 400);
  }
  if (expandInstallments && (installmentCount == null || installmentCount < 2)) {
    throw new FinanceError(`To generate installments, enter a total between 2 and ${MAX_INSTALLMENTS}`, 400);
  }
  if (input.recurrenceEndOn && input.recurrenceEndOn < input.occurredOn) {
    throw new FinanceError("End date cannot be before the transaction date", 400);
  }

  return {
    occurredOn: input.occurredOn,
    description: input.description.trim(),
    categoryId,
    type: input.type,
    amountCents: input.amountCents,
    institutionId,
    paymentMethod: input.paymentMethod,
    status: input.status,
    notes,
    installmentIndex: expandInstallments ? 1 : installmentIndex,
    installmentCount,
    recurrence: expandInstallments ? "monthly" : input.recurrence ?? "none",
    recurrenceEndOn: expandInstallments
      ? addMonths(input.occurredOn, (installmentCount ?? 1) - 1)
      : input.recurrenceEndOn ?? null,
    owedBackCents,
    owedBackPending,
    scope: input.scope ?? "personal",
    revenueStream,
    transferDirection,
    entryKind,
    parentId,
    projectId,
    expandInstallments,
  };
}

function zodMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid data";
}

export function parseTransactionDraft(input: unknown): TransactionDraft {
  const parsed = draftObject.safeParse(input);
  if (!parsed.success) throw new FinanceError(zodMessage(parsed.error), 400);
  return normalize(parsed.data);
}

export function parseTransactionPatch(
  existing: TransactionDraft,
  patch: unknown,
): TransactionDraft {
  const parsed = draftObject.partial().safeParse(patch);
  if (!parsed.success) throw new FinanceError(zodMessage(parsed.error), 400);
  const merged = {
    ...existing,
    ...parsed.data,
    expandInstallments: false,
  };
  return parseTransactionDraft(merged);
}

export function draftFromTransaction(
  tx: Omit<TransactionDraft, "expandInstallments">,
): TransactionDraft {
  return { ...tx, expandInstallments: false };
}

const nameSchema = z.string().trim().min(1, "Name is required").max(80);
const noteSchema = z.string().trim().max(500);

export function parseCategoryName(input: unknown): string {
  const parsed = nameSchema.safeParse(input);
  if (!parsed.success) throw new FinanceError(zodMessage(parsed.error), 400);
  return parsed.data;
}

export function parseInstitutionWrite(input: unknown): { name: string; roleNote: string } {
  const parsed = z
    .object({
      name: nameSchema,
      roleNote: noteSchema.optional(),
    })
    .safeParse(input);
  if (!parsed.success) throw new FinanceError(zodMessage(parsed.error), 400);
  return { name: parsed.data.name, roleNote: parsed.data.roleNote ?? "" };
}

export function parseYearMonth(input: unknown): string {
  const parsed = z.string().regex(YEAR_MONTH, "Invalid month").safeParse(input);
  if (!parsed.success) throw new FinanceError(zodMessage(parsed.error), 400);
  return parsed.data;
}

export function parseBudgetItems(
  input: unknown,
): { yearMonth: string; items: { categoryId: string; amountCents: number }[] } {
  const parsed = z
    .object({
      yearMonth: z.string().regex(YEAR_MONTH, "Invalid month"),
      items: z
        .array(
          z.object({
            categoryId: z.string().min(1),
            amountCents: z.number().int().nonnegative().max(1_000_000_000_000),
          }),
        )
        .max(100),
    })
    .safeParse(input);
  if (!parsed.success) throw new FinanceError(zodMessage(parsed.error), 400);
  return parsed.data;
}

export function parseGoalItems(input: unknown): {
  year: number;
  items: { month: number; stream: (typeof REVENUE_STREAMS)[number]; amountCents: number }[];
} {
  const parsed = z
    .object({
      year: z.number().int().min(2000).max(2100),
      items: z
        .array(
          z.object({
            month: z.number().int().min(1).max(12),
            stream: z.enum(REVENUE_STREAMS),
            amountCents: z.number().int().nonnegative().max(1_000_000_000_000),
          }),
        )
        .max(36),
    })
    .safeParse(input);
  if (!parsed.success) throw new FinanceError(zodMessage(parsed.error), 400);
  return parsed.data;
}

export function parsePayAmount(input: unknown): number | undefined {
  if (input === undefined) return undefined;
  const parsed = z
    .object({
      amountCents: z.number().int().nonnegative().max(CENTS_LIMIT).optional(),
    })
    .safeParse(input);
  if (!parsed.success) throw new FinanceError("Invalid amount", 400);
  return parsed.data.amountCents;
}

const projectIncomeObject = z.object({
  projectId: z.string().trim().min(1, "Select a project"),
  description: z.string().trim().max(300).nullable().optional(),
  amountCents: z
    .number()
    .int()
    .positive("Monthly amount must be greater than zero")
    .max(CENTS_LIMIT),
  startOn: z.string().regex(DATE, "Invalid start date"),
  monthCount: z
    .number()
    .int()
    .min(1, "Enter at least 1 month")
    .max(MAX_PROJECT_INCOME_MONTHS, `Maximum ${MAX_PROJECT_INCOME_MONTHS} months`),
  scope: z.enum(FINANCE_SCOPES).optional(),
  revenueStream: z.enum(REVENUE_STREAMS).optional(),
  institutionId: z.string().trim().min(1).nullable().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export function parseProjectIncomeDraft(input: unknown): ProjectIncomeDraft {
  const parsed = projectIncomeObject.safeParse(input);
  if (!parsed.success) throw new FinanceError(zodMessage(parsed.error), 400);
  return {
    projectId: parsed.data.projectId,
    description: emptyToNull(parsed.data.description),
    amountCents: parsed.data.amountCents,
    startOn: parsed.data.startOn,
    monthCount: parsed.data.monthCount,
    scope: parsed.data.scope ?? "company",
    revenueStream: parsed.data.revenueStream ?? "freelance",
    institutionId: emptyToNull(parsed.data.institutionId),
    paymentMethod: parsed.data.paymentMethod ?? "pix",
    notes: emptyToNull(parsed.data.notes),
  };
}

export function parseFinanceQuery(input: {
  month?: string | null;
  year?: string | null;
  scope?: string | null;
  asOf?: string | null;
  project?: string | null;
}): FinanceQuery {
  const month = input.month?.trim() || "";
  const year = input.year?.trim() || "";
  const asOfRaw = input.asOf?.trim() || "";
  const asOf = DATE.test(asOfRaw) ? asOfRaw : todayInSaoPaulo();
  const projectRaw = input.project?.trim() || "";
  const projectId = projectRaw.length > 0 ? projectRaw : null;
  let scope: FinanceScope | "all" = "all";
  if (input.scope === "personal" || input.scope === "company") scope = input.scope;
  if (month) {
    if (!YEAR_MONTH.test(month)) throw new FinanceError("Invalid month", 400);
    return {
      period: { kind: "month", yearMonth: month },
      scope,
      asOf,
      ...(projectId ? { projectId } : {}),
    };
  }
  if (year) {
    if (!YEAR.test(year)) throw new FinanceError("Invalid year", 400);
    return {
      period: { kind: "year", year },
      scope,
      asOf,
      ...(projectId ? { projectId } : {}),
    };
  }
  return {
    period: { kind: "month", yearMonth: asOf.slice(0, 7) },
    scope,
    asOf,
    ...(projectId ? { projectId } : {}),
  };
}
