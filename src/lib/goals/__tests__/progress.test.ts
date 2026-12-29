import { describe, expect, it } from "vitest";
import { progressForGoal } from "../progress";
import type { Goal, GoalLog } from "../types";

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

function progressLog(
  partial: Pick<GoalLog, "id" | "goalId"> & { amountMinor: number },
): GoalLog {
  return {
    userId: "user_1",
    kind: "progress",
    note: null,
    loggedOn: "2027-01-15",
    createdAt: 1,
    ...partial,
  };
}

function completeLog(partial: Pick<GoalLog, "id" | "goalId">): GoalLog {
  return {
    userId: "user_1",
    kind: "complete",
    amountMinor: 1,
    note: null,
    loggedOn: "2027-01-15",
    createdAt: 1,
    ...partial,
  };
}

describe("progressForGoal", () => {
  const year = goal({
    id: "year",
    title: "2027 $100k",
    period: { kind: "year", year: 2027 },
    tracking: {
      kind: "progress",
      measure: { kind: "money", currency: "USD" },
      targetMinor: 10_000_000,
    },
  });
  const january = goal({
    id: "jan",
    title: "January $1",
    period: { kind: "month", yearMonth: "2027-01" },
    tracking: {
      kind: "progress",
      measure: { kind: "money", currency: "USD" },
      targetMinor: 100,
    },
    parentId: "year",
  });
  const goals = [year, january];

  it("rolls a January $1 USD log into January and 2027 as 100 cents", () => {
    const logs = [progressLog({ id: "glog_1", goalId: "jan", amountMinor: 100 })];
    expect(progressForGoal(january, goals, logs).loggedMinor).toBe(100);
    expect(progressForGoal(year, goals, logs).loggedMinor).toBe(100);
    expect(progressForGoal(year, goals, logs).fromChildrenMinor).toBe(100);
    expect(progressForGoal(year, goals, logs).ownMinor).toBe(0);
    expect(progressForGoal(january, goals, logs).ownMinor).toBe(100);
  });

  it("adds a second child log to the ancestor, and a direct year log once", () => {
    const logs = [
      progressLog({ id: "glog_1", goalId: "jan", amountMinor: 100 }),
      progressLog({ id: "glog_2", goalId: "jan", amountMinor: 50 }),
      progressLog({ id: "glog_3", goalId: "year", amountMinor: 200 }),
    ];
    expect(progressForGoal(january, goals, logs).loggedMinor).toBe(150);
    expect(progressForGoal(year, goals, logs).loggedMinor).toBe(350);
    expect(progressForGoal(year, goals, logs).ownMinor).toBe(200);
    expect(progressForGoal(year, goals, logs).fromChildrenMinor).toBe(150);
  });

  it("increments a count parent by 1 on check and decrements on uncheck", () => {
    const month = goal({
      id: "people-month",
      period: { kind: "month", yearMonth: "2027-01" },
      tracking: {
        kind: "progress",
        measure: { kind: "count", noun: "people" },
        targetMinor: 10,
      },
    });
    const day = goal({
      id: "people-day",
      period: { kind: "day", date: "2027-01-15" },
      tracking: { kind: "check" },
      parentId: "people-month",
    });
    const tree = [month, day];
    const checked = [completeLog({ id: "glog_c", goalId: "people-day" })];
    expect(progressForGoal(month, tree, checked).loggedMinor).toBe(1);
    expect(progressForGoal(day, tree, checked).complete).toBe(true);
    expect(progressForGoal(month, tree, []).loggedMinor).toBe(0);
  });
});
