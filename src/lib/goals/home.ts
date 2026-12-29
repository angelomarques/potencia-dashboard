import { progressForGoal } from "./progress";
import type {
  Goal,
  GoalAncestorView,
  GoalLog,
  HomeGoalRow,
  HomeGoalsSummary,
} from "./types";

export function compareGoals(a: Goal, b: Goal): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function ancestorsOf(
  goal: Goal,
  goals: readonly Goal[],
  logs: readonly GoalLog[],
): GoalAncestorView[] {
  const byId = new Map(goals.map((row) => [row.id, row]));
  const chain: Goal[] = [];
  const seen = new Set<string>();
  let current = goal.parentId ? byId.get(goal.parentId) : undefined;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  chain.reverse();
  return chain.map((ancestor) => ({
    id: ancestor.id,
    title: ancestor.title,
    period: ancestor.period,
    progress: progressForGoal(ancestor, goals, logs),
  }));
}

function toHomeRow(
  goal: Goal,
  goals: readonly Goal[],
  logs: readonly GoalLog[],
): HomeGoalRow {
  return {
    goal,
    progress: progressForGoal(goal, goals, logs),
    ancestors: ancestorsOf(goal, goals, logs),
  };
}

export function selectHomeGoals(
  goals: readonly Goal[],
  logs: readonly GoalLog[],
  asOfDate: string,
): HomeGoalsSummary {
  const yearMonth = asOfDate.slice(0, 7);
  const daily = goals
    .filter((goal) => goal.period.kind === "day" && goal.period.date === asOfDate)
    .sort(compareGoals)
    .map((goal) => toHomeRow(goal, goals, logs));
  const monthly = goals
    .filter(
      (goal) =>
        goal.period.kind === "month" && goal.period.yearMonth === yearMonth,
    )
    .sort(compareGoals)
    .map((goal) => toHomeRow(goal, goals, logs));
  return { daily, monthly };
}
