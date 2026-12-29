import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { GoalError } from "../types";
import { parseCreateGoal, parseCreateLog, parseGoalRow } from "../parse";
import { periodContains, periodYear } from "../period";
import { assertParentLink, trackingCompatible } from "../progress";
import type { Goal, GoalPeriod, GoalTracking } from "../types";

function goal(partial: Partial<Goal> & Pick<Goal, "id" | "period" | "tracking">): Goal {
  return {
    userId: "user_1",
    title: partial.id,
    parentId: null,
    sortOrder: 0,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

describe("periodContains", () => {
  it("lets a year contain months and days in that year, and a month contain its days", () => {
    const year: GoalPeriod = { kind: "year", year: 2027 };
    const january: GoalPeriod = { kind: "month", yearMonth: "2027-01" };
    const day: GoalPeriod = { kind: "day", date: "2027-01-15" };

    expect(periodContains(year, january)).toBe(true);
    expect(periodContains(year, day)).toBe(true);
    expect(periodContains(january, day)).toBe(true);
    expect(periodYear(day)).toBe(2027);
    expect(periodYear(january)).toBe(2027);
  });

  it("rejects month-under-month, year-under-year, and day-as-parent", () => {
    expect(
      periodContains(
        { kind: "month", yearMonth: "2027-01" },
        { kind: "month", yearMonth: "2027-01" },
      ),
    ).toBe(false);
    expect(
      periodContains({ kind: "year", year: 2027 }, { kind: "year", year: 2027 }),
    ).toBe(false);
    expect(
      periodContains(
        { kind: "day", date: "2027-01-15" },
        { kind: "day", date: "2027-01-15" },
      ),
    ).toBe(false);
    expect(
      periodContains(
        { kind: "year", year: 2026 },
        { kind: "month", yearMonth: "2027-01" },
      ),
    ).toBe(false);
  });
});

describe("trackingCompatible", () => {
  const usd: GoalTracking = {
    kind: "progress",
    measure: { kind: "money", currency: "USD" },
    targetMinor: 100,
  };
  const brl: GoalTracking = {
    kind: "progress",
    measure: { kind: "money", currency: "BRL" },
    targetMinor: 100,
  };
  const people: GoalTracking = {
    kind: "progress",
    measure: { kind: "count", noun: "people" },
    targetMinor: 10,
  };
  const pages: GoalTracking = {
    kind: "progress",
    measure: { kind: "count", noun: "pages" },
    targetMinor: 10,
  };
  const check: GoalTracking = { kind: "check" };

  it("allows matching money and count, and a check child under a count parent", () => {
    expect(trackingCompatible(usd, usd)).toBe(true);
    expect(trackingCompatible(people, people)).toBe(true);
    expect(trackingCompatible(people, check)).toBe(true);
  });

  it("rejects USD under BRL, check under money, mismatched nouns, and check parents", () => {
    expect(trackingCompatible(brl, usd)).toBe(false);
    expect(trackingCompatible(usd, check)).toBe(false);
    expect(trackingCompatible(people, pages)).toBe(false);
    expect(trackingCompatible(check, people)).toBe(false);
  });
});

describe("assertParentLink", () => {
  const year = goal({
    id: "year",
    period: { kind: "year", year: 2027 },
    tracking: {
      kind: "progress",
      measure: { kind: "money", currency: "USD" },
      targetMinor: 10_000_000,
    },
  });
  const january = goal({
    id: "jan",
    period: { kind: "month", yearMonth: "2027-01" },
    tracking: {
      kind: "progress",
      measure: { kind: "money", currency: "USD" },
      targetMinor: 100,
    },
    parentId: "year",
  });

  it("rejects an incompatible parent", () => {
    expect(() =>
      assertParentLink({
        childId: "jan",
        childPeriod: january.period,
        childTracking: {
          kind: "progress",
          measure: { kind: "money", currency: "BRL" },
          targetMinor: 100,
        },
        parentId: "year",
        goals: [year, january],
      }),
    ).toThrow(GoalError);
  });

  it("rejects a cycle", () => {
    expect(() =>
      assertParentLink({
        childId: "year",
        childPeriod: year.period,
        childTracking: year.tracking,
        parentId: "jan",
        goals: [year, january],
      }),
    ).toThrow(GoalError);
  });
});

describe("parseGoalRow", () => {
  it("rebuilds period and tracking unions from flattened columns", () => {
    const goalRow = parseGoalRow({
      id: "goal_1",
      user_id: "user_1",
      title: "Save $100k",
      tracking_kind: "progress",
      period_kind: "year",
      period_day: null,
      period_month: null,
      period_year: 2027,
      unit_kind: "money",
      currency: "USD",
      unit_noun: null,
      target_minor: 10_000_000,
      parent_id: null,
      sort_order: 0,
      created_at: 1,
      updated_at: 1,
    });
    expect(goalRow.period).toEqual({ kind: "year", year: 2027 });
    expect(goalRow.tracking).toEqual({
      kind: "progress",
      measure: { kind: "money", currency: "USD" },
      targetMinor: 10_000_000,
    });
  });

  it("rejects a check goal with money fields", () => {
    expect(() =>
      parseGoalRow({
        id: "goal_1",
        user_id: "user_1",
        title: "Bad",
        tracking_kind: "check",
        period_kind: "day",
        period_day: "2027-01-15",
        period_month: null,
        period_year: null,
        unit_kind: "money",
        currency: "USD",
        unit_noun: null,
        target_minor: 1,
        parent_id: null,
        sort_order: 0,
        created_at: 1,
        updated_at: 1,
      }),
    ).toThrow(GoalError);
  });
});

describe("parseCreateGoal and parseCreateLog", () => {
  it("accepts a progress year goal and a progress log", () => {
    const created = parseCreateGoal({
      title: "2027 $100k",
      period: { kind: "year", year: 2027 },
      tracking: {
        kind: "progress",
        measure: { kind: "money", currency: "USD" },
        targetMinor: 10_000_000,
      },
      parentId: null,
    });
    expect(created.title).toBe("2027 $100k");
    expect(parseCreateLog({ kind: "progress", amountMinor: 100 })).toEqual({
      kind: "progress",
      amountMinor: 100,
      note: null,
    });
  });

  it("rejects a progress log with a non-positive amount", () => {
    expect(() => parseCreateLog({ kind: "progress", amountMinor: 0 })).toThrow(
      GoalError,
    );
  });
});

describe("migration 0019_goals.sql", () => {
  it("creates goals and goal_logs with sort_order and a complete-once index", async () => {
    const raw = await readFile(
      resolve(process.cwd(), "migrations/0019_goals.sql"),
      "utf8",
    );
    const statements = splitSql(raw);
    expect(statements[0]).toMatch(/CREATE TABLE IF NOT EXISTS goals/i);
    expect(statements[0]).toMatch(/sort_order INTEGER NOT NULL DEFAULT 0/);
    expect(
      statements.some((s: string) => /CREATE TABLE IF NOT EXISTS goal_logs/i.test(s)),
    ).toBe(true);
    expect(
      statements.some((s: string) => /idx_goal_logs_complete_once/i.test(s)),
    ).toBe(true);
  });
});
