import type { GoalPeriod } from "./types";

export function periodYear(period: GoalPeriod): number {
  switch (period.kind) {
    case "day":
      return Number(period.date.slice(0, 4));
    case "month":
      return Number(period.yearMonth.slice(0, 4));
    case "year":
      return period.year;
    default: {
      const _never: never = period;
      return _never;
    }
  }
}

export function periodContains(parent: GoalPeriod, child: GoalPeriod): boolean {
  switch (parent.kind) {
    case "year":
      return child.kind !== "year" && periodYear(child) === parent.year;
    case "month":
      return child.kind === "day" && child.date.slice(0, 7) === parent.yearMonth;
    case "day":
      return false;
    default: {
      const _never: never = parent;
      return _never;
    }
  }
}
