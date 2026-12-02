import { z } from "zod";
import { addMonths, todayInSaoPaulo } from "./money";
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
  type TransactionDraft,
} from "./types";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const YEAR_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR = /^\d{4}$/;
const MAX_INSTALLMENTS = 36;

const draftObject = z.object({
  occurredOn: z.string().regex(DATE, "Data inválida"),
  description: z.string().trim().min(1, "Descrição obrigatória").max(300),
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
  recurrenceEndOn: z.string().regex(DATE, "Data final inválida").nullable().optional(),
  owedBackCents: z.number().int().nonnegative().max(1_000_000_000_000).optional(),
  owedBackPending: z.boolean().optional(),
  scope: z.enum(FINANCE_SCOPES).optional(),
  revenueStream: z.enum(REVENUE_STREAMS).nullable().optional(),
  transferDirection: z.enum(TRANSFER_DIRECTIONS).nullable().optional(),
  entryKind: z.enum(ENTRY_KINDS).optional(),
  parentId: z.string().trim().min(1).nullable().optional(),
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
  const expandInstallments = input.expandInstallments === true;

  if (entryKind === "bill" && input.type !== "expense") {
    throw new FinanceError("Fatura precisa ser uma despesa", 400);
  }
  if (entryKind === "bill" && parentId != null) {
    throw new FinanceError("Uma fatura não pode pertencer a outra fatura", 400);
  }
  if (parentId != null && (entryKind !== "transaction" || input.type !== "expense")) {
    throw new FinanceError("Somente lançamentos de despesa podem pertencer a uma fatura", 400);
  }
  if (input.type === "expense" && entryKind === "transaction" && !categoryId) {
    throw new FinanceError("Informe a categoria da despesa", 400);
  }
  if (input.type === "income" && !revenueStream) {
    throw new FinanceError(
      "Receita precisa de uma fonte: salário, freelance ou investimentos",
      400,
    );
  }
  if (input.type === "transfer" && !transferDirection) {
    throw new FinanceError("Transferência precisa de direção: entrada ou saída", 400);
  }
  if ((installmentIndex == null) !== (installmentCount == null)) {
    throw new FinanceError("Informe a parcela e o total, como 1 de 3", 400);
  }
  if (
    installmentIndex != null &&
    installmentCount != null &&
    installmentIndex > installmentCount
  ) {
    throw new FinanceError("A parcela não pode passar do total", 400);
  }
  if (expandInstallments && (installmentCount == null || installmentCount < 2)) {
    throw new FinanceError("Para gerar parcelas, informe um total de 2 a 36", 400);
  }
  if (input.recurrenceEndOn && input.recurrenceEndOn < input.occurredOn) {
    throw new FinanceError("A data final fica antes do lançamento", 400);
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
    expandInstallments,
  };
}

function zodMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Dados inválidos";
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

const nameSchema = z.string().trim().min(1, "Nome obrigatório").max(80);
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
  const parsed = z.string().regex(YEAR_MONTH, "Mês inválido").safeParse(input);
  if (!parsed.success) throw new FinanceError(zodMessage(parsed.error), 400);
  return parsed.data;
}

export function parseBudgetItems(
  input: unknown,
): { yearMonth: string; items: { categoryId: string; amountCents: number }[] } {
  const parsed = z
    .object({
      yearMonth: z.string().regex(YEAR_MONTH, "Mês inválido"),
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

export function parseFinanceQuery(input: {
  month?: string | null;
  year?: string | null;
  scope?: string | null;
  asOf?: string | null;
}): FinanceQuery {
  const month = input.month?.trim() || "";
  const year = input.year?.trim() || "";
  const asOfRaw = input.asOf?.trim() || "";
  const asOf = DATE.test(asOfRaw) ? asOfRaw : todayInSaoPaulo();
  let scope: FinanceScope | "all" = "all";
  if (input.scope === "personal" || input.scope === "company") scope = input.scope;
  if (month) {
    if (!YEAR_MONTH.test(month)) throw new FinanceError("Mês inválido", 400);
    return { period: { kind: "month", yearMonth: month }, scope, asOf };
  }
  if (year) {
    if (!YEAR.test(year)) throw new FinanceError("Ano inválido", 400);
    return { period: { kind: "year", year }, scope, asOf };
  }
  return {
    period: { kind: "month", yearMonth: asOf.slice(0, 7) },
    scope,
    asOf,
  };
}
