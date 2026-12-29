import "server-only";
import { randomUUID } from "node:crypto";
import { d1Batch, d1Query } from "@/lib/db/d1-http";
import { todayInSaoPaulo } from "@/lib/finance/money";
import { selectHomeGoals } from "./home";
import { flattenGoal, parseCreateLog, parseGoalLogRow, parseGoalRow } from "./parse";
import { periodYear } from "./period";
import { assertParentLink, progressForGoal } from "./progress";
import {
  GoalError,
  type CreateGoalLogRequest,
  type CreateGoalRequest,
  type Goal,
  type GoalLog,
  type GoalProgress,
  type HomeGoalsSummary,
  type PatchGoalRequest,
} from "./types";

const GOAL_COLUMNS = `
  id, user_id, title, tracking_kind, period_kind, period_day, period_month, period_year,
  unit_kind, currency, unit_noun, target_minor, parent_id, sort_order, created_at, updated_at
`;

const LOG_COLUMNS = `
  id, goal_id, user_id, kind, amount_minor, note, logged_on, created_at
`;

const BOOTSTRAP: { sql: string }[] = [
  {
    sql: `CREATE TABLE IF NOT EXISTS goals (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      tracking_kind TEXT NOT NULL,
      period_kind TEXT NOT NULL,
      period_day TEXT,
      period_month TEXT,
      period_year INTEGER,
      unit_kind TEXT,
      currency TEXT,
      unit_noun TEXT,
      target_minor INTEGER,
      parent_id TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      CHECK (length(title) BETWEEN 1 AND 200),
      CHECK (tracking_kind IN ('check', 'progress')),
      CHECK (period_kind IN ('day', 'month', 'year')),
      CHECK (
        (period_kind = 'day'
          AND period_day IS NOT NULL
          AND length(period_day) = 10
          AND period_month IS NULL
          AND period_year IS NULL)
        OR (period_kind = 'month'
          AND period_month IS NOT NULL
          AND length(period_month) = 7
          AND period_day IS NULL
          AND period_year IS NULL)
        OR (period_kind = 'year'
          AND period_year IS NOT NULL
          AND period_year BETWEEN 2000 AND 2100
          AND period_day IS NULL
          AND period_month IS NULL)
      ),
      CHECK (
        (tracking_kind = 'check'
          AND unit_kind IS NULL
          AND currency IS NULL
          AND unit_noun IS NULL
          AND target_minor IS NULL)
        OR (tracking_kind = 'progress'
          AND unit_kind IS NOT NULL
          AND target_minor IS NOT NULL
          AND target_minor > 0)
      ),
      CHECK (
        (unit_kind IS NULL)
        OR (unit_kind = 'money'
          AND currency IN ('USD', 'BRL')
          AND unit_noun IS NULL)
        OR (unit_kind = 'count'
          AND unit_noun IS NOT NULL
          AND length(unit_noun) BETWEEN 1 AND 40
          AND currency IS NULL)
      ),
      CHECK (parent_id IS NULL OR parent_id <> id),
      UNIQUE (id, user_id),
      FOREIGN KEY (parent_id, user_id) REFERENCES goals(id, user_id)
        ON DELETE RESTRICT
    )`,
  },
  {
    sql: `CREATE INDEX IF NOT EXISTS idx_goals_user_period
      ON goals(user_id, period_kind, period_day, period_month, period_year)`,
  },
  {
    sql: `CREATE INDEX IF NOT EXISTS idx_goals_parent ON goals(parent_id)`,
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS goal_logs (
      id TEXT PRIMARY KEY NOT NULL,
      goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      note TEXT,
      logged_on TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      CHECK (kind IN ('complete', 'progress')),
      CHECK (
        (kind = 'complete' AND amount_minor = 1)
        OR (kind = 'progress' AND amount_minor > 0)
      ),
      CHECK (length(logged_on) = 10),
      CHECK (note IS NULL OR length(note) <= 500)
    )`,
  },
  {
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS idx_goal_logs_complete_once
      ON goal_logs(goal_id)
      WHERE kind = 'complete'`,
  },
  {
    sql: `CREATE INDEX IF NOT EXISTS idx_goal_logs_goal ON goal_logs(goal_id)`,
  },
  {
    sql: `CREATE INDEX IF NOT EXISTS idx_goal_logs_user_on ON goal_logs(user_id, logged_on)`,
  },
];

export function goalsStorageConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
      process.env.D1_DATABASE_ID?.trim() &&
      process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );
}

let schemaBootstrapped = false;

export async function ensureGoalsSchema(): Promise<void> {
  if (schemaBootstrapped || !goalsStorageConfigured()) return;
  await d1Batch(BOOTSTRAP);
  schemaBootstrapped = true;
}

export function goalsBootstrapStatements(): { sql: string }[] {
  return BOOTSTRAP;
}

function isUniqueViolation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed|already exists/i.test(message);
}

async function requireGoal(userId: string, id: string): Promise<Goal> {
  const goal = await getGoal(userId, id);
  if (!goal) throw new GoalError("Goal not found", 404);
  return goal;
}

export async function listGoals(userId: string): Promise<Goal[]> {
  await ensureGoalsSchema();
  const { results } = await d1Query<Record<string, unknown>>(
    `SELECT ${GOAL_COLUMNS} FROM goals WHERE user_id = ?
     ORDER BY sort_order ASC, created_at ASC, id ASC`,
    [userId],
  );
  return results.map((row) => parseGoalRow(row));
}

export async function listGoalLogs(
  userId: string,
  goalId?: string,
): Promise<GoalLog[]> {
  await ensureGoalsSchema();
  if (goalId) {
    const { results } = await d1Query<Record<string, unknown>>(
      `SELECT ${LOG_COLUMNS} FROM goal_logs
       WHERE user_id = ? AND goal_id = ?
       ORDER BY created_at ASC, id ASC`,
      [userId, goalId],
    );
    return results.map((row) => parseGoalLogRow(row));
  }
  const { results } = await d1Query<Record<string, unknown>>(
    `SELECT ${LOG_COLUMNS} FROM goal_logs WHERE user_id = ?
     ORDER BY created_at ASC, id ASC`,
    [userId],
  );
  return results.map((row) => parseGoalLogRow(row));
}

export async function getGoal(userId: string, id: string): Promise<Goal | null> {
  await ensureGoalsSchema();
  const { results } = await d1Query<Record<string, unknown>>(
    `SELECT ${GOAL_COLUMNS} FROM goals WHERE id = ? AND user_id = ? LIMIT 1`,
    [id, userId],
  );
  const row = results[0];
  return row ? parseGoalRow(row) : null;
}

export async function listGoalsAndLogs(
  userId: string,
): Promise<{ goals: Goal[]; logs: GoalLog[] }> {
  const [goals, logs] = await Promise.all([
    listGoals(userId),
    listGoalLogs(userId),
  ]);
  return { goals, logs };
}

export function filterGoalsForYear(goals: Goal[], year: number): Goal[] {
  return goals.filter((goal) => periodYear(goal.period) === year);
}

export async function loadHomeGoals(
  userId: string,
  asOfDate: string,
): Promise<{ storageConfigured: boolean; summary: HomeGoalsSummary }> {
  if (!goalsStorageConfigured()) {
    return { storageConfigured: false, summary: { daily: [], monthly: [] } };
  }
  const { goals, logs } = await listGoalsAndLogs(userId);
  return {
    storageConfigured: true,
    summary: selectHomeGoals(goals, logs, asOfDate),
  };
}

export async function getGoalDetail(
  userId: string,
  id: string,
): Promise<{
  goal: Goal;
  logs: GoalLog[];
  progress: GoalProgress;
  children: Goal[];
} | null> {
  const { goals, logs } = await listGoalsAndLogs(userId);
  const goal = goals.find((row) => row.id === id);
  if (!goal) return null;
  return {
    goal,
    logs: logs.filter((log) => log.goalId === id),
    progress: progressForGoal(goal, goals, logs),
    children: goals.filter((row) => row.parentId === id),
  };
}

export async function createGoal(
  userId: string,
  request: CreateGoalRequest,
): Promise<Goal> {
  await ensureGoalsSchema();
  const goals = await listGoals(userId);
  const now = Date.now();
  const goal: Goal = {
    id: `goal_${randomUUID()}`,
    userId,
    title: request.title,
    period: request.period,
    tracking: request.tracking,
    parentId: request.parentId,
    sortOrder: request.sortOrder ?? 0,
    createdAt: now,
    updatedAt: now,
  };
  assertParentLink({
    childId: goal.id,
    childPeriod: goal.period,
    childTracking: goal.tracking,
    parentId: goal.parentId,
    goals,
  });
  const row = flattenGoal(goal);
  await d1Query(
    `INSERT INTO goals (
      id, user_id, title, tracking_kind, period_kind, period_day, period_month, period_year,
      unit_kind, currency, unit_noun, target_minor, parent_id, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.user_id,
      row.title,
      row.tracking_kind,
      row.period_kind,
      row.period_day,
      row.period_month,
      row.period_year,
      row.unit_kind,
      row.currency,
      row.unit_noun,
      row.target_minor,
      row.parent_id,
      row.sort_order,
      row.created_at,
      row.updated_at,
    ],
  );
  return goal;
}

export async function patchGoal(
  userId: string,
  id: string,
  patch: PatchGoalRequest,
): Promise<Goal> {
  await ensureGoalsSchema();
  const goals = await listGoals(userId);
  const existing = goals.find((goal) => goal.id === id);
  if (!existing) throw new GoalError("Goal not found", 404);
  if (patch.targetMinor !== undefined && existing.tracking.kind !== "progress") {
    throw new GoalError("Only progress goals have a target", 400);
  }
  const next: Goal = {
    ...existing,
    title: patch.title ?? existing.title,
    parentId: patch.parentId === undefined ? existing.parentId : patch.parentId,
    sortOrder: patch.sortOrder ?? existing.sortOrder,
    tracking:
      existing.tracking.kind === "progress" && patch.targetMinor !== undefined
        ? { ...existing.tracking, targetMinor: patch.targetMinor }
        : existing.tracking,
    updatedAt: Date.now(),
  };
  assertParentLink({
    childId: next.id,
    childPeriod: next.period,
    childTracking: next.tracking,
    parentId: next.parentId,
    goals,
  });
  const row = flattenGoal(next);
  await d1Query(
    `UPDATE goals SET
      title = ?, target_minor = ?, parent_id = ?, sort_order = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    [
      row.title,
      row.target_minor,
      row.parent_id,
      row.sort_order,
      row.updated_at,
      id,
      userId,
    ],
  );
  return next;
}

export async function deleteGoal(userId: string, id: string): Promise<void> {
  await ensureGoalsSchema();
  const existing = await requireGoal(userId, id);
  const { results } = await d1Query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM goals WHERE parent_id = ? AND user_id = ?`,
    [existing.id, userId],
  );
  if (Number(results[0]?.n ?? 0) > 0) {
    throw new GoalError("Delete child goals first", 409);
  }
  await d1Query(`DELETE FROM goals WHERE id = ? AND user_id = ?`, [id, userId]);
}

export async function createGoalLog(
  userId: string,
  goalId: string,
  input: unknown,
  now = new Date(),
): Promise<{ log: GoalLog; progress: GoalProgress; created: boolean }> {
  await ensureGoalsSchema();
  const request: CreateGoalLogRequest = parseCreateLog(input);
  const { goals, logs } = await listGoalsAndLogs(userId);
  const goal = goals.find((row) => row.id === goalId);
  if (!goal) throw new GoalError("Goal not found", 404);

  if (request.kind === "complete" && goal.tracking.kind !== "check") {
    throw new GoalError("Complete logs are only for check goals", 400);
  }
  if (request.kind === "progress" && goal.tracking.kind !== "progress") {
    throw new GoalError("Progress logs are only for progress goals", 400);
  }

  if (request.kind === "complete") {
    const existing = logs.find(
      (log) => log.goalId === goalId && log.kind === "complete",
    );
    if (existing) {
      return {
        log: existing,
        progress: progressForGoal(goal, goals, logs),
        created: false,
      };
    }
  }

  const log: GoalLog =
    request.kind === "complete"
      ? {
          id: `glog_${randomUUID()}`,
          goalId,
          userId,
          kind: "complete",
          amountMinor: 1,
          note: null,
          loggedOn: todayInSaoPaulo(now),
          createdAt: now.getTime(),
        }
      : {
          id: `glog_${randomUUID()}`,
          goalId,
          userId,
          kind: "progress",
          amountMinor: request.amountMinor,
          note: request.note ?? null,
          loggedOn: todayInSaoPaulo(now),
          createdAt: now.getTime(),
        };

  try {
    await d1Query(
      `INSERT INTO goal_logs (
        id, goal_id, user_id, kind, amount_minor, note, logged_on, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        log.id,
        log.goalId,
        log.userId,
        log.kind,
        log.amountMinor,
        log.note,
        log.loggedOn,
        log.createdAt,
      ],
    );
  } catch (err) {
    if (request.kind === "complete" && isUniqueViolation(err)) {
      const again = await listGoalLogs(userId, goalId);
      const existing = again.find((row) => row.kind === "complete");
      if (existing) {
        return {
          log: existing,
          progress: progressForGoal(goal, goals, logs),
          created: false,
        };
      }
    }
    throw err;
  }

  const nextLogs = [...logs, log];
  return {
    log,
    progress: progressForGoal(goal, goals, nextLogs),
    created: true,
  };
}

export async function deleteGoalLog(
  userId: string,
  goalId: string,
  logId: string,
): Promise<void> {
  await ensureGoalsSchema();
  await requireGoal(userId, goalId);
  const { results } = await d1Query<{ id: string }>(
    `SELECT id FROM goal_logs WHERE id = ? AND goal_id = ? AND user_id = ? LIMIT 1`,
    [logId, goalId, userId],
  );
  if (!results[0]) throw new GoalError("Log not found", 404);
  await d1Query(
    `DELETE FROM goal_logs WHERE id = ? AND goal_id = ? AND user_id = ?`,
    [logId, goalId, userId],
  );
}
