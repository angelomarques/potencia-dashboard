import { describe, expect, it } from "vitest";
import { selectHomeGoals } from "../home";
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

describe("selectHomeGoals", () => {
  const year = goal({
    id: "year-2027",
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
    parentId: "year-2027",
    createdAt: 2,
  });
  const february = goal({
    id: "feb",
    title: "February",
    period: { kind: "month", yearMonth: "2027-02" },
    tracking: {
      kind: "progress",
      measure: { kind: "money", currency: "USD" },
      targetMinor: 100,
    },
    parentId: "year-2027",
  });
  const day = goal({
    id: "day-15",
    title: "Ship Friday",
    period: { kind: "day", date: "2027-01-15" },
    tracking: { kind: "check" },
    createdAt: 3,
  });
  const otherDay = goal({
    id: "day-16",
    title: "Saturday",
    period: { kind: "day", date: "2027-01-16" },
    tracking: { kind: "check" },
  });
  const year2026 = goal({
    id: "year-2026",
    title: "2026",
    period: { kind: "year", year: 2026 },
    tracking: {
      kind: "progress",
      measure: { kind: "money", currency: "USD" },
      targetMinor: 100,
    },
  });

  const logs: GoalLog[] = [
    {
      id: "glog_1",
      goalId: "jan",
      userId: "user_1",
      kind: "progress",
      amountMinor: 100,
      note: null,
      loggedOn: "2027-01-15",
      createdAt: 1,
    },
  ];

  it("on 2027-01-15 returns that day and January, not February or 2026", () => {
    const summary = selectHomeGoals(
      [year, january, february, day, otherDay, year2026],
      logs,
      "2027-01-15",
    );

    expect(summary.daily.map((row) => row.goal.id)).toEqual(["day-15"]);
    expect(summary.monthly.map((row) => row.goal.id)).toEqual(["jan"]);
    expect(summary.monthly[0]?.ancestors.map((a) => a.id)).toEqual(["year-2027"]);
    expect(summary.monthly[0]?.ancestors[0]?.progress.loggedMinor).toBe(100);
    expect(summary.daily[0]?.progress.complete).toBe(false);
  });

  it("sorts by sortOrder then createdAt then id", () => {
    const later = goal({
      id: "day-a",
      title: "A",
      period: { kind: "day", date: "2027-01-15" },
      tracking: { kind: "check" },
      sortOrder: 1,
      createdAt: 1,
    });
    const earlier = goal({
      id: "day-b",
      title: "B",
      period: { kind: "day", date: "2027-01-15" },
      tracking: { kind: "check" },
      sortOrder: 0,
      createdAt: 9,
    });
    const summary = selectHomeGoals([later, earlier], [], "2027-01-15");
    expect(summary.daily.map((row) => row.goal.id)).toEqual(["day-b", "day-a"]);
  });
});
