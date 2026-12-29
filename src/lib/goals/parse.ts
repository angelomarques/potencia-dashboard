import { z } from "zod";
import {
  GOAL_CURRENCIES,
  GoalError,
  type CreateGoalLogRequest,
  type CreateGoalRequest,
  type Goal,
  type GoalLog,
  type GoalLogRow,
  type GoalMeasure,
  type GoalPeriod,
  type GoalRow,
  type GoalTracking,
  type PatchGoalRequest,
} from "./types";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const YEAR_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function zodMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid data";
}

function failParse(error: z.ZodError): never {
  throw new GoalError(zodMessage(error), 400);
}

const periodSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("day"),
    date: z.string().regex(DATE, "Invalid date"),
  }),
  z.object({
    kind: z.literal("month"),
    yearMonth: z.string().regex(YEAR_MONTH, "Invalid month"),
  }),
  z.object({
    kind: z.literal("year"),
    year: z.number().int().min(2000).max(2100),
  }),
]);

const measureSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("money"),
    currency: z.enum(GOAL_CURRENCIES),
  }),
  z.object({
    kind: z.literal("count"),
    noun: z.string().trim().min(1).max(40),
  }),
]);

const trackingSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("check") }),
  z.object({
    kind: z.literal("progress"),
    measure: measureSchema,
    targetMinor: z.number().int().positive(),
  }),
]);

const createGoalSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  period: periodSchema,
  tracking: trackingSchema,
  parentId: z.string().trim().min(1).nullable(),
  sortOrder: z.number().int().optional(),
});

const patchGoalSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    targetMinor: z.number().int().positive().optional(),
    parentId: z.string().trim().min(1).nullable().optional(),
    sortOrder: z.number().int().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.targetMinor !== undefined ||
      value.parentId !== undefined ||
      value.sortOrder !== undefined,
    { message: "No fields to update" },
  );

const createLogSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("complete") }),
  z.object({
    kind: z.literal("progress"),
    amountMinor: z.number().int().positive(),
    note: z.string().trim().max(500).nullable().optional(),
  }),
]);

const goalsQuerySchema = z.object({
  asOf: z.string().regex(DATE, "Invalid date").optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

const int = z.coerce.number().int();

const goalRowSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1),
  title: z.string().min(1).max(200),
  tracking_kind: z.enum(["check", "progress"]),
  period_kind: z.enum(["day", "month", "year"]),
  period_day: z.string().nullable(),
  period_month: z.string().nullable(),
  period_year: int.nullable(),
  unit_kind: z.enum(["money", "count"]).nullable(),
  currency: z.enum(GOAL_CURRENCIES).nullable(),
  unit_noun: z.string().nullable(),
  target_minor: int.nullable(),
  parent_id: z.string().nullable(),
  sort_order: int,
  created_at: int,
  updated_at: int,
});

const goalLogRowSchema = z.object({
  id: z.string().min(1),
  goal_id: z.string().min(1),
  user_id: z.string().min(1),
  kind: z.enum(["complete", "progress"]),
  amount_minor: int,
  note: z.string().nullable(),
  logged_on: z.string().regex(DATE, "Invalid date"),
  created_at: int,
});

function parsePeriod(row: z.infer<typeof goalRowSchema>): GoalPeriod {
  switch (row.period_kind) {
    case "day":
      if (
        row.period_day == null ||
        !DATE.test(row.period_day) ||
        row.period_month != null ||
        row.period_year != null
      ) {
        throw new GoalError("Invalid day period", 500);
      }
      return { kind: "day", date: row.period_day };
    case "month":
      if (
        row.period_month == null ||
        !YEAR_MONTH.test(row.period_month) ||
        row.period_day != null ||
        row.period_year != null
      ) {
        throw new GoalError("Invalid month period", 500);
      }
      return { kind: "month", yearMonth: row.period_month };
    case "year":
      if (
        row.period_year == null ||
        row.period_year < 2000 ||
        row.period_year > 2100 ||
        row.period_day != null ||
        row.period_month != null
      ) {
        throw new GoalError("Invalid year period", 500);
      }
      return { kind: "year", year: row.period_year };
    default: {
      const _never: never = row.period_kind;
      return _never;
    }
  }
}

function parseMeasure(row: z.infer<typeof goalRowSchema>): GoalMeasure {
  switch (row.unit_kind) {
    case "money":
      if (row.currency == null || row.unit_noun != null) {
        throw new GoalError("Invalid money measure", 500);
      }
      return { kind: "money", currency: row.currency };
    case "count":
      if (
        row.unit_noun == null ||
        row.unit_noun.length < 1 ||
        row.unit_noun.length > 40 ||
        row.currency != null
      ) {
        throw new GoalError("Invalid count measure", 500);
      }
      return { kind: "count", noun: row.unit_noun };
    default:
      throw new GoalError("Invalid measure", 500);
  }
}

function parseTracking(row: z.infer<typeof goalRowSchema>): GoalTracking {
  switch (row.tracking_kind) {
    case "check":
      if (
        row.unit_kind != null ||
        row.currency != null ||
        row.unit_noun != null ||
        row.target_minor != null
      ) {
        throw new GoalError("Invalid check tracking", 500);
      }
      return { kind: "check" };
    case "progress": {
      if (row.unit_kind == null || row.target_minor == null || row.target_minor <= 0) {
        throw new GoalError("Invalid progress tracking", 500);
      }
      return {
        kind: "progress",
        measure: parseMeasure(row),
        targetMinor: row.target_minor,
      };
    }
    default: {
      const _never: never = row.tracking_kind;
      return _never;
    }
  }
}

export function parseGoalRow(row: GoalRow | Record<string, unknown>): Goal {
  const parsed = goalRowSchema.safeParse(row);
  if (!parsed.success) failParse(parsed.error);
  return {
    id: parsed.data.id,
    userId: parsed.data.user_id,
    title: parsed.data.title,
    period: parsePeriod(parsed.data),
    tracking: parseTracking(parsed.data),
    parentId: parsed.data.parent_id,
    sortOrder: parsed.data.sort_order,
    createdAt: parsed.data.created_at,
    updatedAt: parsed.data.updated_at,
  };
}

export function parseGoalLogRow(
  row: GoalLogRow | Record<string, unknown>,
): GoalLog {
  const parsed = goalLogRowSchema.safeParse(row);
  if (!parsed.success) failParse(parsed.error);
  if (parsed.data.kind === "complete") {
    if (parsed.data.amount_minor !== 1) {
      throw new GoalError("Complete log amount must be 1", 500);
    }
    return {
      id: parsed.data.id,
      goalId: parsed.data.goal_id,
      userId: parsed.data.user_id,
      kind: "complete",
      amountMinor: 1,
      note: parsed.data.note,
      loggedOn: parsed.data.logged_on,
      createdAt: parsed.data.created_at,
    };
  }
  if (parsed.data.amount_minor <= 0) {
    throw new GoalError("Progress log amount must be positive", 500);
  }
  return {
    id: parsed.data.id,
    goalId: parsed.data.goal_id,
    userId: parsed.data.user_id,
    kind: "progress",
    amountMinor: parsed.data.amount_minor,
    note: parsed.data.note,
    loggedOn: parsed.data.logged_on,
    createdAt: parsed.data.created_at,
  };
}

export function flattenGoal(goal: Goal): GoalRow {
  const period_day = goal.period.kind === "day" ? goal.period.date : null;
  const period_month = goal.period.kind === "month" ? goal.period.yearMonth : null;
  const period_year = goal.period.kind === "year" ? goal.period.year : null;
  if (goal.tracking.kind === "check") {
    return {
      id: goal.id,
      user_id: goal.userId,
      title: goal.title,
      tracking_kind: "check",
      period_kind: goal.period.kind,
      period_day,
      period_month,
      period_year,
      unit_kind: null,
      currency: null,
      unit_noun: null,
      target_minor: null,
      parent_id: goal.parentId,
      sort_order: goal.sortOrder,
      created_at: goal.createdAt,
      updated_at: goal.updatedAt,
    };
  }
  const { measure } = goal.tracking;
  return {
    id: goal.id,
    user_id: goal.userId,
    title: goal.title,
    tracking_kind: "progress",
    period_kind: goal.period.kind,
    period_day,
    period_month,
    period_year,
    unit_kind: measure.kind,
    currency: measure.kind === "money" ? measure.currency : null,
    unit_noun: measure.kind === "count" ? measure.noun : null,
    target_minor: goal.tracking.targetMinor,
    parent_id: goal.parentId,
    sort_order: goal.sortOrder,
    created_at: goal.createdAt,
    updated_at: goal.updatedAt,
  };
}

export function parseCreateGoal(input: unknown): CreateGoalRequest {
  const parsed = createGoalSchema.safeParse(input);
  if (!parsed.success) failParse(parsed.error);
  return {
    title: parsed.data.title,
    period: parsed.data.period,
    tracking: parsed.data.tracking,
    parentId: parsed.data.parentId,
    sortOrder: parsed.data.sortOrder,
  };
}

export function parsePatchGoal(input: unknown): PatchGoalRequest {
  const parsed = patchGoalSchema.safeParse(input);
  if (!parsed.success) failParse(parsed.error);
  return parsed.data;
}

export function parseCreateLog(input: unknown): CreateGoalLogRequest {
  const parsed = createLogSchema.safeParse(input);
  if (!parsed.success) failParse(parsed.error);
  if (parsed.data.kind === "complete") return { kind: "complete" };
  return {
    kind: "progress",
    amountMinor: parsed.data.amountMinor,
    note: parsed.data.note ?? null,
  };
}

export function parseGoalsQuery(input: {
  asOf?: string | null;
  year?: string | null;
}): { asOf?: string; year?: number } {
  const parsed = goalsQuerySchema.safeParse({
    asOf: input.asOf || undefined,
    year: input.year || undefined,
  });
  if (!parsed.success) failParse(parsed.error);
  return parsed.data;
}
