import "server-only";
import { randomUUID } from "node:crypto";
import { d1Batch, d1BatchQuery, d1Query } from "@/lib/db/d1-http";
import { captureServerEvent } from "@/lib/posthog/capture";
import { addMonths, CENTS_LIMIT } from "./money";
import {
  STARTER_CATEGORIES,
  STARTER_INSTITUTIONS,
  starterCategoryId,
  starterInstitutionId,
} from "./defaults";
import { draftFromTransaction } from "./parse";
import { buildFinanceReport } from "./summary";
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
  type FinanceBudget,
  type FinanceCategory,
  type FinanceIncomeGoal,
  type FinanceInstitution,
  type FinanceProjectIncome,
  type FinanceProjectSummary,
  type FinanceQuery,
  type FinanceScreen,
  type FinanceTransaction,
  type PriorYearBalance,
  type ProjectIncomeDraft,
  type Recurrence,
  type RevenueStream,
  type TransactionDraft,
} from "./types";

type TxRow = {
  id: string;
  occurred_on: string;
  description: string;
  category_id: string | null;
  type: string;
  amount_cents: number;
  institution_id: string | null;
  payment_method: string;
  status: string;
  notes: string | null;
  installment_index: number | null;
  installment_count: number | null;
  recurrence: string;
  recurrence_end_on: string | null;
  owed_back_cents: number;
  owed_back_pending: number;
  scope: string;
  revenue_stream: string | null;
  transfer_direction: string | null;
  entry_kind: string;
  parent_id: string | null;
  project_id: string | null;
  project_income_id: string | null;
  created_at: number;
  updated_at: number;
};

export function financeStorageConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
      process.env.D1_DATABASE_ID?.trim() &&
      process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );
}

function asEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new FinanceError(`Invalid ${label}`, 500);
}

function mapTransaction(row: TxRow): FinanceTransaction {
  return {
    id: row.id,
    occurredOn: row.occurred_on,
    description: row.description,
    categoryId: row.category_id,
    type: asEnum(row.type, TX_TYPES, "type"),
    amountCents: Number(row.amount_cents),
    institutionId: row.institution_id,
    paymentMethod: asEnum(row.payment_method, PAYMENT_METHODS, "payment method"),
    status: asEnum(row.status, TX_STATUSES, "status"),
    notes: row.notes,
    installmentIndex: row.installment_index == null ? null : Number(row.installment_index),
    installmentCount: row.installment_count == null ? null : Number(row.installment_count),
    recurrence: asEnum(row.recurrence, RECURRENCES, "recurrence"),
    recurrenceEndOn: row.recurrence_end_on,
    owedBackCents: Number(row.owed_back_cents),
    owedBackPending: Number(row.owed_back_pending) === 1,
    scope: asEnum(row.scope, FINANCE_SCOPES, "scope"),
    revenueStream:
      row.revenue_stream == null
        ? null
        : asEnum(row.revenue_stream, REVENUE_STREAMS, "revenue stream"),
    transferDirection:
      row.transfer_direction == null
        ? null
        : asEnum(row.transfer_direction, TRANSFER_DIRECTIONS, "transfer direction"),
    entryKind: asEnum(row.entry_kind, ENTRY_KINDS, "entry kind"),
    parentId: row.parent_id,
    projectId: row.project_id ?? null,
    projectIncomeId: row.project_income_id ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

const TX_COLUMNS = `
  id, occurred_on, description, category_id, type, amount_cents, institution_id,
  payment_method, status, notes, installment_index, installment_count, recurrence,
  recurrence_end_on, owed_back_cents, owed_back_pending, scope, revenue_stream,
  transfer_direction, entry_kind, parent_id, project_id, project_income_id,
  created_at, updated_at
`;

async function countForUser(table: string, userId: string): Promise<number> {
  const { results } = await d1Query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`,
    [userId],
  );
  return Number(results[0]?.n ?? 0);
}

export async function ensureFinanceDefaults(userId: string): Promise<void> {
  const now = Date.now();
  if ((await countForUser("finance_categories", userId)) === 0) {
    await d1Batch(
      STARTER_CATEGORIES.map((category, index) => ({
        sql: `INSERT OR IGNORE INTO finance_categories
          (id, user_id, name, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
        params: [starterCategoryId(userId, category.slug), userId, category.name, index, now, now],
      })),
    );
  }
  if ((await countForUser("finance_institutions", userId)) === 0) {
    await d1Batch(
      STARTER_INSTITUTIONS.map((institution, index) => ({
        sql: `INSERT OR IGNORE INTO finance_institutions
          (id, user_id, name, role_note, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
        params: [
          starterInstitutionId(userId, institution.slug),
          userId,
          institution.name,
          institution.roleNote,
          index,
          now,
          now,
        ],
      })),
    );
  }
}

export async function findUserIdByEmail(email: string): Promise<string | null> {
  const { results } = await d1Query<{ id: string }>(
    `SELECT id FROM user WHERE lower(email) = lower(?) LIMIT 1`,
    [email.trim()],
  );
  return results[0]?.id ?? null;
}

type CategoryRow = {
  id: string;
  name: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

type InstitutionRow = {
  id: string;
  name: string;
  role_note: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

type BudgetRow = {
  id: string;
  category_id: string;
  year_month: string;
  amount_cents: number;
};

type GoalRow = {
  id: string;
  year: number;
  month: number;
  stream: string;
  amount_cents: number;
};

type PriorBalanceRow = {
  scope: string;
  estimated_cents: number;
  realized_cents: number;
};

const CATEGORIES_SQL = `SELECT id, name, sort_order, created_at, updated_at
  FROM finance_categories WHERE user_id = ? ORDER BY sort_order, name`;

const INSTITUTIONS_SQL = `SELECT id, name, role_note, sort_order, created_at, updated_at
  FROM finance_institutions WHERE user_id = ? ORDER BY sort_order, name`;

const TRANSACTIONS_FOR_YEAR_SQL = `SELECT ${TX_COLUMNS} FROM finance_transactions
  WHERE user_id = ?
    AND (
      (parent_id IS NULL AND occurred_on >= ? AND occurred_on <= ?)
      OR parent_id IN (
        SELECT id FROM finance_transactions
        WHERE user_id = ? AND entry_kind = 'bill' AND occurred_on >= ? AND occurred_on <= ?
      )
    )
  ORDER BY occurred_on DESC, created_at DESC`;

const BUDGETS_FOR_YEAR_SQL = `SELECT id, category_id, year_month, amount_cents
  FROM finance_budgets WHERE user_id = ? AND year_month LIKE ?`;

const GOALS_FOR_YEAR_SQL = `SELECT id, year, month, stream, amount_cents
  FROM finance_income_goals WHERE user_id = ? AND year = ?`;

function mapCategory(row: CategoryRow): FinanceCategory {
  return {
    id: row.id,
    name: row.name,
    sortOrder: Number(row.sort_order),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapInstitution(row: InstitutionRow): FinanceInstitution {
  return {
    id: row.id,
    name: row.name,
    roleNote: row.role_note,
    sortOrder: Number(row.sort_order),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapBudget(row: BudgetRow): FinanceBudget {
  return {
    id: row.id,
    categoryId: row.category_id,
    yearMonth: row.year_month,
    amountCents: Number(row.amount_cents),
  };
}

function mapGoal(row: GoalRow): FinanceIncomeGoal {
  return {
    id: row.id,
    year: Number(row.year),
    month: Number(row.month),
    stream: asEnum(row.stream, REVENUE_STREAMS, "revenue stream"),
    amountCents: Number(row.amount_cents),
  };
}

function mapPriorYearBalance(rows: PriorBalanceRow[]): PriorYearBalance {
  const balance: PriorYearBalance = {
    estimated: { personal: 0, company: 0 },
    realized: { personal: 0, company: 0 },
  };
  for (const row of rows) {
    const scope = asEnum(row.scope, FINANCE_SCOPES, "scope");
    balance.estimated[scope] = Number(row.estimated_cents);
    balance.realized[scope] = Number(row.realized_cents);
  }
  return balance;
}

export async function listCategories(userId: string): Promise<FinanceCategory[]> {
  const { results } = await d1Query<CategoryRow>(CATEGORIES_SQL, [userId]);
  return results.map(mapCategory);
}

export async function listInstitutions(userId: string): Promise<FinanceInstitution[]> {
  const { results } = await d1Query<InstitutionRow>(INSTITUTIONS_SQL, [userId]);
  return results.map(mapInstitution);
}

export async function listFinanceProjects(): Promise<FinanceProjectSummary[]> {
  const { results } = await d1Query<{
    id: string;
    slug: string;
    name: string;
  }>(`SELECT id, slug, name FROM apps ORDER BY created_at ASC, name ASC`);
  return results.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
  }));
}

async function resolveProject(
  projectIdOrSlug: string,
): Promise<FinanceProjectSummary> {
  const key = projectIdOrSlug.trim();
  const { results } = await d1Query<{ id: string; slug: string; name: string }>(
    `SELECT id, slug, name FROM apps WHERE id = ? OR slug = ? LIMIT 1`,
    [key, key.toLowerCase()],
  );
  const row = results[0];
  if (!row) throw new FinanceError("Project not found", 400);
  return { id: row.id, slug: row.slug, name: row.name };
}

async function assertOwned(
  table: "finance_categories" | "finance_institutions",
  userId: string,
  id: string | null,
  missing: string,
): Promise<void> {
  if (!id) return;
  const { results } = await d1Query<{ id: string }>(
    `SELECT id FROM ${table} WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  if (!results[0]) throw new FinanceError(missing, 400);
}

async function assertDraftRefs(
  userId: string,
  draft: TransactionDraft,
  existingId?: string,
): Promise<{
  parentStatus: FinanceTransaction["status"] | null;
  projectId: string | null;
}> {
  await assertOwned(
    "finance_categories",
    userId,
    draft.categoryId,
    "Category not found",
  );
  await assertOwned(
    "finance_institutions",
    userId,
    draft.institutionId,
    "Institution not found",
  );
  let resolvedProjectId: string | null = null;
  if (draft.projectId) {
    const project = await resolveProject(draft.projectId);
    resolvedProjectId = project.id;
  }
  if (!draft.parentId) return { parentStatus: null, projectId: resolvedProjectId };
  if (existingId && draft.parentId === existingId) {
    throw new FinanceError("An entry cannot belong to itself", 400);
  }
  const { results } = await d1Query<{ entry_kind: string; status: string }>(
    `SELECT entry_kind, status FROM finance_transactions WHERE id = ? AND user_id = ?`,
    [draft.parentId, userId],
  );
  const parent = results[0];
  if (!parent) throw new FinanceError("Parent bill not found", 400);
  if (parent.entry_kind !== "bill") {
    throw new FinanceError("Parent entry must be a bill", 400);
  }
  return {
    parentStatus: asEnum(parent.status, TX_STATUSES, "status"),
    projectId: resolvedProjectId,
  };
}

function draftsForWrite(draft: TransactionDraft): TransactionDraft[] {
  if (!draft.expandInstallments || !draft.installmentCount || draft.installmentCount < 2) {
    return [{ ...draft, expandInstallments: false }];
  }
  const count = draft.installmentCount;
  const end = addMonths(draft.occurredOn, count - 1);
  return Array.from({ length: count }, (_, index) => ({
    ...draft,
    occurredOn: addMonths(draft.occurredOn, index),
    installmentIndex: index + 1,
    installmentCount: count,
    recurrence: "monthly" as Recurrence,
    recurrenceEndOn: end,
    expandInstallments: false,
  }));
}

async function insertDraft(
  userId: string,
  draft: TransactionDraft,
  now: number,
  projectIncomeId: string | null = null,
): Promise<string> {
  const id = `txn_${randomUUID()}`;
  await d1Query(
    `INSERT INTO finance_transactions (
      id, user_id, occurred_on, description, category_id, type, amount_cents,
      institution_id, payment_method, status, notes, installment_index,
      installment_count, recurrence, recurrence_end_on, owed_back_cents,
      owed_back_pending, scope, revenue_stream, transfer_direction,
      entry_kind, parent_id, project_id, project_income_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      userId,
      draft.occurredOn,
      draft.description,
      draft.categoryId,
      draft.type,
      draft.amountCents,
      draft.institutionId,
      draft.paymentMethod,
      draft.status,
      draft.notes,
      draft.installmentIndex,
      draft.installmentCount,
      draft.recurrence,
      draft.recurrenceEndOn,
      draft.owedBackCents,
      draft.owedBackPending ? 1 : 0,
      draft.scope,
      draft.revenueStream,
      draft.transferDirection,
      draft.entryKind,
      draft.parentId,
      draft.projectId,
      projectIncomeId,
      now,
      now,
    ],
  );
  return id;
}

export async function listTransactionsForYear(
  userId: string,
  year: string,
): Promise<FinanceTransaction[]> {
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const { results } = await d1Query<TxRow>(TRANSACTIONS_FOR_YEAR_SQL, [
    userId,
    start,
    end,
    userId,
    start,
    end,
  ]);
  return results.map(mapTransaction);
}

function buildPriorYearBalanceStatement(
  userId: string,
  year: string,
  projectId: string | null = null,
): { sql: string; params: unknown[] } {
  const cutoff = `${year}-01-01`;
  const projectClause = projectId ? " AND project_id = ?" : "";
  const childProjectClause = projectId ? " AND c.project_id = ?" : "";
  const p = projectId ? [projectId] : [];
  return {
    sql: `WITH prior_bills AS (
       SELECT id, scope, status, amount_cents
       FROM finance_transactions
       WHERE user_id = ? AND entry_kind = 'bill' AND occurred_on < ?${projectClause}
     ),
     bill_children_totals AS (
       SELECT parent_id, COALESCE(SUM(amount_cents), 0) AS children_total_cents
       FROM finance_transactions
       WHERE user_id = ? AND parent_id IN (SELECT id FROM prior_bills)${projectClause}
       GROUP BY parent_id
     ),
     effective_prior AS (
       SELECT scope, type, status, amount_cents
       FROM finance_transactions
       WHERE user_id = ? AND parent_id IS NULL AND entry_kind <> 'bill' AND occurred_on < ?${projectClause}
       UNION ALL
       SELECT c.scope, c.type, b.status, c.amount_cents
       FROM finance_transactions c
       JOIN prior_bills b ON c.parent_id = b.id
       WHERE c.user_id = ?${childProjectClause}
       UNION ALL
       SELECT b.scope, 'expense' AS type, b.status,
         MAX(0, b.amount_cents - COALESCE(t.children_total_cents, 0)) AS amount_cents
       FROM prior_bills b
       LEFT JOIN bill_children_totals t ON t.parent_id = b.id
       WHERE b.amount_cents > COALESCE(t.children_total_cents, 0)
     )
     SELECT scope,
       COALESCE(SUM(CASE
         WHEN type = 'income' THEN amount_cents
         WHEN type = 'opening_balance' AND status = 'completed' THEN amount_cents
         WHEN type = 'expense' THEN -amount_cents
         ELSE 0
       END), 0) AS estimated_cents,
       COALESCE(SUM(CASE
         WHEN status = 'completed' AND type IN ('income', 'opening_balance') THEN amount_cents
         WHEN status = 'completed' AND type = 'expense' THEN -amount_cents
         ELSE 0
       END), 0) AS realized_cents
     FROM effective_prior
     GROUP BY scope`,
    params: [userId, cutoff, ...p, userId, ...p, userId, cutoff, ...p, userId, ...p],
  };
}

function buildProjectIncomesStatement(
  userId: string,
  filterProjectId: string | null = null,
): { sql: string; params: unknown[] } {
  const whereProject = filterProjectId ? " AND pi.project_id = ?" : "";
  const params = filterProjectId ? [userId, userId, filterProjectId] : [userId, userId];
  return {
    sql: `SELECT
       pi.id,
       pi.project_id,
       a.slug AS project_slug,
       a.name AS project_name,
       pi.description,
       pi.amount_cents,
       pi.start_on,
       pi.month_count,
       pi.scope,
       pi.revenue_stream,
       pi.institution_id,
       pi.payment_method,
       pi.notes,
       COALESCE(SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END), 0) AS received_count,
       COALESCE(SUM(CASE WHEN t.status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
       COALESCE(SUM(CASE WHEN t.status = 'completed' THEN t.amount_cents ELSE 0 END), 0) AS received_cents,
       COALESCE(SUM(CASE WHEN t.status = 'pending' THEN t.amount_cents ELSE 0 END), 0) AS pending_cents,
       pi.created_at,
       pi.updated_at
     FROM finance_project_incomes pi
     JOIN apps a ON a.id = pi.project_id
     LEFT JOIN finance_transactions t
       ON t.project_income_id = pi.id AND t.user_id = ?
     WHERE pi.user_id = ?${whereProject}
     GROUP BY pi.id
     ORDER BY pi.start_on DESC, pi.created_at DESC`,
    params,
  };
}

export async function getBalanceBeforeYear(
  userId: string,
  year: string,
  projectId: string | null = null,
): Promise<PriorYearBalance> {
  const stmt = buildPriorYearBalanceStatement(userId, year, projectId);
  const { results } = await d1Query<PriorBalanceRow>(stmt.sql, stmt.params);
  return mapPriorYearBalance(results);
}

export async function getTransaction(
  userId: string,
  id: string,
): Promise<FinanceTransaction | null> {
  const { results } = await d1Query<TxRow>(
    `SELECT ${TX_COLUMNS} FROM finance_transactions WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  return results[0] ? mapTransaction(results[0]) : null;
}

export async function createTransactions(
  userId: string,
  draft: TransactionDraft,
): Promise<FinanceTransaction[]> {
  const refs = await assertDraftRefs(userId, draft);
  const effectiveDraft: TransactionDraft = {
    ...draft,
    status: refs.parentStatus ?? draft.status,
    projectId: refs.projectId,
  };
  const now = Date.now();
  const ids: string[] = [];
  for (const row of draftsForWrite(effectiveDraft)) {
    ids.push(await insertDraft(userId, row, now));
  }
  const created: FinanceTransaction[] = [];
  for (const id of ids) {
    const tx = await getTransaction(userId, id);
    if (tx) created.push(tx);
  }
  captureServerEvent("finance_transaction_created", userId, {
    type: effectiveDraft.type,
    scope: effectiveDraft.scope,
    count: created.length,
  });
  return created;
}

export async function updateTransaction(
  userId: string,
  id: string,
  draft: TransactionDraft,
): Promise<FinanceTransaction> {
  const existing = await getTransaction(userId, id);
  if (!existing) throw new FinanceError("Transaction not found", 404);
  const refs = await assertDraftRefs(userId, draft, id);
  if (existing.entryKind === "bill" && draft.entryKind === "transaction") {
    const { results } = await d1Query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM finance_transactions WHERE parent_id = ? AND user_id = ?`,
      [id, userId],
    );
    if (Number(results[0]?.n ?? 0) > 0) {
      throw new FinanceError("This bill still has linked items", 409);
    }
  }
  const nextDraft: TransactionDraft = {
    ...draft,
    status: refs.parentStatus ?? draft.status,
    projectId: refs.projectId,
  };
  const now = Date.now();
  const updateStmt = {
    sql: `UPDATE finance_transactions SET
      occurred_on = ?, description = ?, category_id = ?, type = ?, amount_cents = ?,
      institution_id = ?, payment_method = ?, status = ?, notes = ?,
      installment_index = ?, installment_count = ?, recurrence = ?, recurrence_end_on = ?,
      owed_back_cents = ?, owed_back_pending = ?, scope = ?, revenue_stream = ?,
      transfer_direction = ?, entry_kind = ?, parent_id = ?, project_id = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    params: [
      nextDraft.occurredOn,
      nextDraft.description,
      nextDraft.categoryId,
      nextDraft.type,
      nextDraft.amountCents,
      nextDraft.institutionId,
      nextDraft.paymentMethod,
      nextDraft.status,
      nextDraft.notes,
      nextDraft.installmentIndex,
      nextDraft.installmentCount,
      nextDraft.recurrence,
      nextDraft.recurrenceEndOn,
      nextDraft.owedBackCents,
      nextDraft.owedBackPending ? 1 : 0,
      nextDraft.scope,
      nextDraft.revenueStream,
      nextDraft.transferDirection,
      nextDraft.entryKind,
      nextDraft.parentId,
      nextDraft.projectId,
      now,
      id,
      userId,
    ],
  };
  if (nextDraft.entryKind === "bill") {
    await d1Batch([
      updateStmt,
      {
        sql: `UPDATE finance_transactions SET status = ?, updated_at = ?
              WHERE parent_id = ? AND user_id = ? AND status <> ?`,
        params: [nextDraft.status, now, id, userId, nextDraft.status],
      },
    ]);
  } else {
    await d1Query(updateStmt.sql, updateStmt.params);
  }
  const updated = await getTransaction(userId, id);
  if (!updated) throw new FinanceError("Transaction not found", 404);
  captureServerEvent("finance_transaction_updated", userId, {
    type: updated.type,
    scope: updated.scope,
  });
  return updated;
}

export function draftOf(tx: FinanceTransaction): TransactionDraft {
  return draftFromTransaction({
    occurredOn: tx.occurredOn,
    description: tx.description,
    categoryId: tx.categoryId,
    type: tx.type,
    amountCents: tx.amountCents,
    institutionId: tx.institutionId,
    paymentMethod: tx.paymentMethod,
    status: tx.status,
    notes: tx.notes,
    installmentIndex: tx.installmentIndex,
    installmentCount: tx.installmentCount,
    recurrence: tx.recurrence,
    recurrenceEndOn: tx.recurrenceEndOn,
    owedBackCents: tx.owedBackCents,
    owedBackPending: tx.owedBackPending,
    scope: tx.scope,
    revenueStream: tx.revenueStream,
    transferDirection: tx.transferDirection,
    entryKind: tx.entryKind,
    parentId: tx.parentId,
    projectId: tx.projectId,
  });
}

export async function deleteTransaction(userId: string, id: string): Promise<void> {
  const existing = await getTransaction(userId, id);
  if (!existing) throw new FinanceError("Transaction not found", 404);
  await d1Query(`DELETE FROM finance_transactions WHERE id = ? AND user_id = ?`, [
    id,
    userId,
  ]);
  captureServerEvent("finance_transaction_deleted", userId, { type: existing.type });
}

export async function markTransactionPaid(
  userId: string,
  id: string,
  actualAmountCents?: number,
): Promise<FinanceTransaction> {
  if (actualAmountCents !== undefined) {
    if (
      typeof actualAmountCents !== "number" ||
      !Number.isSafeInteger(actualAmountCents) ||
      actualAmountCents < 0 ||
      actualAmountCents > CENTS_LIMIT
    ) {
      throw new FinanceError("Invalid amount", 400);
    }
  }
  const existing = await getTransaction(userId, id);
  if (!existing) throw new FinanceError("Transaction not found", 404);
  if (existing.parentId != null) {
    throw new FinanceError(
      "This entry belongs to a bill. Mark the parent bill as paid.",
      400,
    );
  }
  const now = Date.now();
  if (existing.status === "completed") {
    if (existing.entryKind === "bill") {
      await d1Query(
        `UPDATE finance_transactions SET status = 'completed', updated_at = ?
         WHERE parent_id = ? AND user_id = ? AND status = 'pending'`,
        [now, id, userId],
      );
    }
    return existing;
  }
  const parentUpdate =
    actualAmountCents !== undefined
      ? {
          sql: `UPDATE finance_transactions SET status = 'completed', amount_cents = ?, updated_at = ?
                WHERE id = ? AND user_id = ? AND status = 'pending'`,
          params: [actualAmountCents, now, id, userId],
        }
      : {
          sql: `UPDATE finance_transactions SET status = 'completed', updated_at = ?
                WHERE id = ? AND user_id = ? AND status = 'pending'`,
          params: [now, id, userId],
        };
  if (existing.entryKind === "bill") {
    await d1Batch([
      parentUpdate,
      {
        sql: `UPDATE finance_transactions SET status = 'completed', updated_at = ?
              WHERE parent_id = ? AND user_id = ? AND status = 'pending'`,
        params: [now, id, userId],
      },
    ]);
  } else {
    await d1Query(parentUpdate.sql, parentUpdate.params);
  }
  const updated = await getTransaction(userId, id);
  if (!updated) throw new FinanceError("Transaction not found", 404);
  captureServerEvent("finance_transaction_paid", userId, { type: updated.type });
  return updated;
}

export async function createCategory(userId: string, name: string): Promise<FinanceCategory> {
  const now = Date.now();
  const sortOrder = await countForUser("finance_categories", userId);
  const id = `cat_${randomUUID()}`;
  await d1Query(
    `INSERT INTO finance_categories (id, user_id, name, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, userId, name, sortOrder, now, now],
  );
  captureServerEvent("finance_category_changed", userId, { action: "create" });
  return { id, name, sortOrder, createdAt: now, updatedAt: now };
}

export async function updateCategory(
  userId: string,
  id: string,
  name: string,
): Promise<FinanceCategory> {
  const { results } = await d1Query<{
    id: string;
    name: string;
    sort_order: number;
    created_at: number;
  }>(
    `SELECT id, name, sort_order, created_at FROM finance_categories WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  const row = results[0];
  if (!row) throw new FinanceError("Category not found", 404);
  const now = Date.now();
  await d1Query(
    `UPDATE finance_categories SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    [name, now, id, userId],
  );
  captureServerEvent("finance_category_changed", userId, { action: "update" });
  return {
    id,
    name,
    sortOrder: Number(row.sort_order),
    createdAt: Number(row.created_at),
    updatedAt: now,
  };
}

export async function deleteCategory(userId: string, id: string): Promise<void> {
  const { results } = await d1Query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM finance_transactions WHERE category_id = ? AND user_id = ?`,
    [id, userId],
  );
  if (Number(results[0]?.n ?? 0) > 0) {
    throw new FinanceError("Category still has transactions", 409);
  }
  const { results: owned } = await d1Query<{ id: string }>(
    `SELECT id FROM finance_categories WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  if (!owned[0]) throw new FinanceError("Category not found", 404);
  await d1Query(`DELETE FROM finance_budgets WHERE category_id = ? AND user_id = ?`, [
    id,
    userId,
  ]);
  await d1Query(`DELETE FROM finance_categories WHERE id = ? AND user_id = ?`, [id, userId]);
  captureServerEvent("finance_category_changed", userId, { action: "delete" });
}

export async function createInstitution(
  userId: string,
  name: string,
  roleNote: string,
): Promise<FinanceInstitution> {
  const now = Date.now();
  const sortOrder = await countForUser("finance_institutions", userId);
  const id = `ins_${randomUUID()}`;
  await d1Query(
    `INSERT INTO finance_institutions
      (id, user_id, name, role_note, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, name, roleNote, sortOrder, now, now],
  );
  captureServerEvent("finance_institution_changed", userId, { action: "create" });
  return { id, name, roleNote, sortOrder, createdAt: now, updatedAt: now };
}

export async function updateInstitution(
  userId: string,
  id: string,
  name: string,
  roleNote: string,
): Promise<FinanceInstitution> {
  const { results } = await d1Query<{ sort_order: number; created_at: number }>(
    `SELECT sort_order, created_at FROM finance_institutions WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  const row = results[0];
  if (!row) throw new FinanceError("Institution not found", 404);
  const now = Date.now();
  await d1Query(
    `UPDATE finance_institutions SET name = ?, role_note = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [name, roleNote, now, id, userId],
  );
  captureServerEvent("finance_institution_changed", userId, { action: "update" });
  return {
    id,
    name,
    roleNote,
    sortOrder: Number(row.sort_order),
    createdAt: Number(row.created_at),
    updatedAt: now,
  };
}

export async function deleteInstitution(userId: string, id: string): Promise<void> {
  const { results } = await d1Query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM finance_transactions WHERE institution_id = ? AND user_id = ?`,
    [id, userId],
  );
  if (Number(results[0]?.n ?? 0) > 0) {
    throw new FinanceError("Institution still has transactions", 409);
  }
  const { results: owned } = await d1Query<{ id: string }>(
    `SELECT id FROM finance_institutions WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  if (!owned[0]) throw new FinanceError("Institution not found", 404);
  await d1Query(`DELETE FROM finance_institutions WHERE id = ? AND user_id = ?`, [
    id,
    userId,
  ]);
  captureServerEvent("finance_institution_changed", userId, { action: "delete" });
}

export async function listBudgetsForYear(
  userId: string,
  year: string,
): Promise<FinanceBudget[]> {
  const { results } = await d1Query<BudgetRow>(BUDGETS_FOR_YEAR_SQL, [userId, `${year}-%`]);
  return results.map(mapBudget);
}

export async function replaceBudgets(
  userId: string,
  yearMonth: string,
  items: { categoryId: string; amountCents: number }[],
): Promise<void> {
  for (const item of items) {
    await assertOwned(
      "finance_categories",
      userId,
      item.categoryId,
      "Category not found",
    );
  }
  const now = Date.now();
  const statements: { sql: string; params: unknown[] }[] = [
    {
      sql: `DELETE FROM finance_budgets WHERE user_id = ? AND year_month = ?`,
      params: [userId, yearMonth],
    },
  ];
  for (const item of items) {
    if (item.amountCents === 0) continue;
    statements.push({
      sql: `INSERT INTO finance_budgets
        (id, user_id, category_id, year_month, amount_cents, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [`bud_${randomUUID()}`, userId, item.categoryId, yearMonth, item.amountCents, now, now],
    });
  }
  await d1Batch(statements);
  captureServerEvent("finance_budget_set", userId, { yearMonth, count: items.length });
}

export async function upsertBudget(
  userId: string,
  categoryId: string,
  yearMonth: string,
  amountCents: number,
): Promise<void> {
  await assertOwned("finance_categories", userId, categoryId, "Category not found");
  if (amountCents === 0) {
    await d1Query(
      `DELETE FROM finance_budgets WHERE user_id = ? AND category_id = ? AND year_month = ?`,
      [userId, categoryId, yearMonth],
    );
  } else {
    const now = Date.now();
    await d1Query(
      `INSERT INTO finance_budgets
        (id, user_id, category_id, year_month, amount_cents, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, category_id, year_month)
       DO UPDATE SET amount_cents = excluded.amount_cents, updated_at = excluded.updated_at`,
      [`bud_${randomUUID()}`, userId, categoryId, yearMonth, amountCents, now, now],
    );
  }
  captureServerEvent("finance_budget_set", userId, { yearMonth });
}

export async function listGoalsForYear(
  userId: string,
  year: number,
): Promise<FinanceIncomeGoal[]> {
  const { results } = await d1Query<GoalRow>(GOALS_FOR_YEAR_SQL, [userId, year]);
  return results.map(mapGoal);
}

export async function replaceIncomeGoals(
  userId: string,
  year: number,
  items: { month: number; stream: RevenueStream; amountCents: number }[],
): Promise<void> {
  const now = Date.now();
  const statements: { sql: string; params: unknown[] }[] = [
    {
      sql: `DELETE FROM finance_income_goals WHERE user_id = ? AND year = ?`,
      params: [userId, year],
    },
  ];
  for (const item of items) {
    if (item.amountCents === 0) continue;
    statements.push({
      sql: `INSERT INTO finance_income_goals
        (id, user_id, year, month, stream, amount_cents, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        `goal_${randomUUID()}`,
        userId,
        year,
        item.month,
        item.stream,
        item.amountCents,
        now,
        now,
      ],
    });
  }
  await d1Batch(statements);
  captureServerEvent("finance_income_goal_set", userId, { year, count: items.length });
}

export async function upsertIncomeGoal(
  userId: string,
  year: number,
  month: number,
  stream: RevenueStream,
  amountCents: number,
): Promise<void> {
  if (amountCents === 0) {
    await d1Query(
      `DELETE FROM finance_income_goals
       WHERE user_id = ? AND year = ? AND month = ? AND stream = ?`,
      [userId, year, month, stream],
    );
  } else {
    const now = Date.now();
    await d1Query(
      `INSERT INTO finance_income_goals
        (id, user_id, year, month, stream, amount_cents, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, year, month, stream)
       DO UPDATE SET amount_cents = excluded.amount_cents, updated_at = excluded.updated_at`,
      [`goal_${randomUUID()}`, userId, year, month, stream, amountCents, now, now],
    );
  }
  captureServerEvent("finance_income_goal_set", userId, { year, month, stream });
}

type ProjectIncomeRow = {
  id: string;
  project_id: string;
  project_slug: string;
  project_name: string;
  description: string;
  amount_cents: number;
  start_on: string;
  month_count: number;
  scope: string;
  revenue_stream: string;
  institution_id: string | null;
  payment_method: string;
  notes: string | null;
  received_count: number | null;
  pending_count: number | null;
  received_cents: number | null;
  pending_cents: number | null;
  created_at: number;
  updated_at: number;
};

function mapProjectIncome(row: ProjectIncomeRow): FinanceProjectIncome {
  const amountCents = Number(row.amount_cents);
  const monthCount = Number(row.month_count);
  return {
    id: row.id,
    projectId: row.project_id,
    projectSlug: row.project_slug,
    projectName: row.project_name,
    description: row.description,
    amountCents,
    startOn: row.start_on,
    endOn: addMonths(row.start_on, monthCount - 1),
    monthCount,
    totalAmountCents: amountCents * monthCount,
    scope: asEnum(row.scope, FINANCE_SCOPES, "scope"),
    revenueStream: asEnum(row.revenue_stream, REVENUE_STREAMS, "revenue stream"),
    institutionId: row.institution_id,
    paymentMethod: asEnum(row.payment_method, PAYMENT_METHODS, "payment method"),
    notes: row.notes,
    receivedCount: Number(row.received_count ?? 0),
    pendingCount: Number(row.pending_count ?? 0),
    receivedCents: Number(row.received_cents ?? 0),
    pendingCents: Number(row.pending_cents ?? 0),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export async function listProjectIncomes(
  userId: string,
  projectIdOrSlug?: string | null,
): Promise<FinanceProjectIncome[]> {
  let filterProjectId: string | null = null;
  if (projectIdOrSlug && projectIdOrSlug.trim()) {
    const key = projectIdOrSlug.trim();
    const { results: matched } = await d1Query<{ id: string }>(
      `SELECT id FROM apps WHERE id = ? OR slug = ? LIMIT 1`,
      [key, key.toLowerCase()],
    );
    if (!matched[0]) return [];
    filterProjectId = matched[0].id;
  }

  const whereProject = filterProjectId ? " AND pi.project_id = ?" : "";
  const params = filterProjectId ? [userId, userId, filterProjectId] : [userId, userId];

  const { results } = await d1Query<ProjectIncomeRow>(
    `SELECT
       pi.id,
       pi.project_id,
       a.slug AS project_slug,
       a.name AS project_name,
       pi.description,
       pi.amount_cents,
       pi.start_on,
       pi.month_count,
       pi.scope,
       pi.revenue_stream,
       pi.institution_id,
       pi.payment_method,
       pi.notes,
       COALESCE(SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END), 0) AS received_count,
       COALESCE(SUM(CASE WHEN t.status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
       COALESCE(SUM(CASE WHEN t.status = 'completed' THEN t.amount_cents ELSE 0 END), 0) AS received_cents,
       COALESCE(SUM(CASE WHEN t.status = 'pending' THEN t.amount_cents ELSE 0 END), 0) AS pending_cents,
       pi.created_at,
       pi.updated_at
     FROM finance_project_incomes pi
     JOIN apps a ON a.id = pi.project_id
     LEFT JOIN finance_transactions t
       ON t.project_income_id = pi.id AND t.user_id = ?
     WHERE pi.user_id = ?${whereProject}
     GROUP BY pi.id
     ORDER BY pi.start_on DESC, pi.created_at DESC`,
    params,
  );
  return results.map(mapProjectIncome);
}

export async function createProjectIncome(
  userId: string,
  draft: ProjectIncomeDraft,
): Promise<{ schedule: FinanceProjectIncome; transactions: FinanceTransaction[] }> {
  const project = await resolveProject(draft.projectId);
  await assertOwned(
    "finance_institutions",
    userId,
    draft.institutionId,
    "Institution not found",
  );
  const now = Date.now();
  const scheduleId = `pinc_${randomUUID()}`;
  const description = draft.description || `${project.name} — Monthly income`;
  const endOn = addMonths(draft.startOn, draft.monthCount - 1);
  const recurrence: Recurrence = draft.monthCount > 1 ? "monthly" : "none";
  const recurrenceEndOn = draft.monthCount > 1 ? endOn : null;

  const txIds: string[] = [];
  const statements: { sql: string; params: unknown[] }[] = [
    {
      sql: `INSERT INTO finance_project_incomes (
        id, user_id, project_id, description, amount_cents, start_on, month_count,
        scope, revenue_stream, institution_id, payment_method, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        scheduleId,
        userId,
        project.id,
        description,
        draft.amountCents,
        draft.startOn,
        draft.monthCount,
        draft.scope,
        draft.revenueStream,
        draft.institutionId,
        draft.paymentMethod,
        draft.notes,
        now,
        now,
      ],
    },
  ];

  for (let index = 0; index < draft.monthCount; index += 1) {
    const txId = `txn_${randomUUID()}`;
    txIds.push(txId);
    const occurredOn = addMonths(draft.startOn, index);
    statements.push({
      sql: `INSERT INTO finance_transactions (
        id, user_id, occurred_on, description, category_id, type, amount_cents,
        institution_id, payment_method, status, notes, installment_index,
        installment_count, recurrence, recurrence_end_on, owed_back_cents,
        owed_back_pending, scope, revenue_stream, transfer_direction,
        entry_kind, parent_id, project_id, project_income_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        txId,
        userId,
        occurredOn,
        description,
        null,
        "income",
        draft.amountCents,
        draft.institutionId,
        draft.paymentMethod,
        "pending",
        draft.notes,
        index + 1,
        draft.monthCount,
        recurrence,
        recurrenceEndOn,
        0,
        0,
        draft.scope,
        draft.revenueStream,
        null,
        "transaction",
        null,
        project.id,
        scheduleId,
        now,
        now,
      ],
    });
  }

  await d1Batch(statements);

  const [schedules, txRes] = await Promise.all([
    listProjectIncomes(userId, project.id),
    d1Query<TxRow>(
      `SELECT ${TX_COLUMNS} FROM finance_transactions
       WHERE user_id = ? AND project_income_id = ?
       ORDER BY occurred_on ASC, installment_index ASC`,
      [userId, scheduleId],
    ),
  ]);
  const schedule = schedules.find((item) => item.id === scheduleId);
  if (!schedule) {
    throw new FinanceError("Failed to load created project income schedule", 500);
  }
  const transactions = txRes.results.map(mapTransaction);
  captureServerEvent("finance_project_income_created", userId, {
    projectId: project.id,
    projectSlug: project.slug,
    monthCount: draft.monthCount,
    scope: draft.scope,
  });
  return { schedule, transactions };
}

export async function deleteProjectIncome(
  userId: string,
  id: string,
): Promise<{ deletedPendingCount: number }> {
  const { results: existing } = await d1Query<{ id: string }>(
    `SELECT id FROM finance_project_incomes WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  if (!existing[0]) throw new FinanceError("Project income schedule not found", 404);

  const { results: pending } = await d1Query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM finance_transactions
     WHERE user_id = ? AND project_income_id = ? AND status = 'pending'`,
    [userId, id],
  );
  const deletedPendingCount = Number(pending[0]?.n ?? 0);

  await d1Batch([
    {
      sql: `DELETE FROM finance_transactions
            WHERE user_id = ? AND project_income_id = ? AND status = 'pending'`,
      params: [userId, id],
    },
    {
      sql: `DELETE FROM finance_project_incomes WHERE id = ? AND user_id = ?`,
      params: [id, userId],
    },
  ]);

  captureServerEvent("finance_project_income_deleted", userId, {
    scheduleId: id,
    deletedPendingCount,
  });
  return { deletedPendingCount };
}

export async function loadFinanceScreen(
  userId: string,
  query: FinanceQuery,
): Promise<FinanceScreen> {
  if (!financeStorageConfigured()) {
    return {
      storageConfigured: false,
      categories: [],
      institutions: [],
      projects: [],
      projectIncomes: [],
      budgets: [],
      goals: [],
      report: buildFinanceReport({
        categories: [],
        institutions: [],
        transactions: [],
        budgets: [],
        goals: [],
        query,
      }),
    };
  }
  const year =
    query.period.kind === "year" ? query.period.year : query.period.yearMonth.slice(0, 4);
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;

  let projects: FinanceProjectSummary[];
  let resolvedProjectId: string | null = null;
  let catRes, instRes, projectIncomesRes, txRes, budRes, goalRes, priorRes;

  if (query.projectId) {
    projects = await listFinanceProjects();
    const key = query.projectId.trim();
    const matched = projects.find(
      (project) => project.id === key || project.slug === key.toLowerCase(),
    );
    resolvedProjectId = matched ? matched.id : key;
    [catRes, instRes, projectIncomesRes, txRes, budRes, goalRes, priorRes] =
      await d1BatchQuery([
        { sql: CATEGORIES_SQL, params: [userId] },
        { sql: INSTITUTIONS_SQL, params: [userId] },
        buildProjectIncomesStatement(userId, resolvedProjectId),
        { sql: TRANSACTIONS_FOR_YEAR_SQL, params: [userId, start, end, userId, start, end] },
        { sql: BUDGETS_FOR_YEAR_SQL, params: [userId, `${year}-%`] },
        { sql: GOALS_FOR_YEAR_SQL, params: [userId, Number(year)] },
        buildPriorYearBalanceStatement(userId, year, resolvedProjectId),
      ]);
  } else {
    let projectsRes;
    [projectsRes, catRes, instRes, projectIncomesRes, txRes, budRes, goalRes, priorRes] =
      await d1BatchQuery([
        { sql: `SELECT id, slug, name FROM apps ORDER BY created_at ASC, name ASC` },
        { sql: CATEGORIES_SQL, params: [userId] },
        { sql: INSTITUTIONS_SQL, params: [userId] },
        buildProjectIncomesStatement(userId, null),
        { sql: TRANSACTIONS_FOR_YEAR_SQL, params: [userId, start, end, userId, start, end] },
        { sql: BUDGETS_FOR_YEAR_SQL, params: [userId, `${year}-%`] },
        { sql: GOALS_FOR_YEAR_SQL, params: [userId, Number(year)] },
        buildPriorYearBalanceStatement(userId, year, null),
      ]);
    projects = (
      (projectsRes?.results ?? []) as { id: string; slug: string; name: string }[]
    ).map((row) => ({ id: row.id, slug: row.slug, name: row.name }));
  }

  const resolvedQuery: FinanceQuery = {
    ...query,
    ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
  };

  let categories = (catRes?.results ?? []).map((r) => mapCategory(r as CategoryRow));
  let institutions = (instRes?.results ?? []).map((r) => mapInstitution(r as InstitutionRow));

  if (categories.length === 0 || institutions.length === 0) {
    await ensureFinanceDefaults(userId);
    const [nextCatRes, nextInstRes] = await d1BatchQuery([
      { sql: CATEGORIES_SQL, params: [userId] },
      { sql: INSTITUTIONS_SQL, params: [userId] },
    ]);
    categories = (nextCatRes?.results ?? []).map((r) => mapCategory(r as CategoryRow));
    institutions = (nextInstRes?.results ?? []).map((r) => mapInstitution(r as InstitutionRow));
  }

  const projectIncomes = (projectIncomesRes?.results ?? []).map((r) =>
    mapProjectIncome(r as ProjectIncomeRow),
  );
  const transactions = (txRes?.results ?? []).map((r) => mapTransaction(r as TxRow));
  const budgets = (budRes?.results ?? []).map((r) => mapBudget(r as BudgetRow));
  const goals = (goalRes?.results ?? []).map((r) => mapGoal(r as GoalRow));
  const priorYearBalance = mapPriorYearBalance((priorRes?.results ?? []) as PriorBalanceRow[]);
  return {
    storageConfigured: true,
    categories,
    institutions,
    projects,
    projectIncomes,
    budgets,
    goals,
    report: buildFinanceReport({
      categories,
      institutions,
      transactions,
      budgets,
      goals,
      query: resolvedQuery,
      priorYearBalance,
    }),
  };
}
