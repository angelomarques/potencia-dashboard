import { periodContains } from "./period";
import {
  GoalError,
  type Goal,
  type GoalLog,
  type GoalMeasure,
  type GoalPeriod,
  type GoalProgress,
  type GoalTracking,
} from "./types";

export function measuresEqual(a: GoalMeasure, b: GoalMeasure): boolean {
  switch (a.kind) {
    case "money":
      return b.kind === "money" && a.currency === b.currency;
    case "count":
      return b.kind === "count" && a.noun === b.noun;
    default: {
      const _never: never = a;
      return _never;
    }
  }
}

export function trackingCompatible(
  parent: GoalTracking,
  child: GoalTracking,
): boolean {
  if (parent.kind === "check") return false;
  if (child.kind === "check") return parent.measure.kind === "count";
  return measuresEqual(parent.measure, child.measure);
}

export function targetMinor(tracking: GoalTracking): number {
  switch (tracking.kind) {
    case "check":
      return 1;
    case "progress":
      return tracking.targetMinor;
    default: {
      const _never: never = tracking;
      return _never;
    }
  }
}

export function descendantsOf(
  goalId: string,
  goals: readonly Goal[],
): Goal[] {
  const childrenByParent = new Map<string, Goal[]>();
  for (const goal of goals) {
    if (goal.parentId == null) continue;
    const siblings = childrenByParent.get(goal.parentId);
    if (siblings) siblings.push(goal);
    else childrenByParent.set(goal.parentId, [goal]);
  }

  const out: Goal[] = [];
  const stack = [...(childrenByParent.get(goalId) ?? [])];
  while (stack.length > 0) {
    const next = stack.pop();
    if (!next) continue;
    out.push(next);
    const children = childrenByParent.get(next.id);
    if (children) stack.push(...children);
  }
  return out;
}

export function wouldCreateCycle(
  childId: string,
  parentId: string,
  goals: readonly Goal[],
): boolean {
  const byId = new Map(goals.map((goal) => [goal.id, goal]));
  const seen = new Set<string>();
  let current: string | null = parentId;
  while (current) {
    if (current === childId) return true;
    if (seen.has(current)) return true;
    seen.add(current);
    current = byId.get(current)?.parentId ?? null;
  }
  return false;
}

export function canLinkParent(
  child: Pick<Goal, "id" | "period" | "tracking">,
  parent: Goal,
  goals: readonly Goal[],
): boolean {
  if (parent.id === child.id) return false;
  if (wouldCreateCycle(child.id, parent.id, goals)) return false;
  return (
    periodContains(parent.period, child.period) &&
    trackingCompatible(parent.tracking, child.tracking)
  );
}

export function assertParentLink(input: {
  childId: string;
  childPeriod: GoalPeriod;
  childTracking: GoalTracking;
  parentId: string | null;
  goals: readonly Goal[];
}): void {
  const { parentId } = input;
  if (parentId == null) return;
  if (parentId === input.childId) {
    throw new GoalError("A goal cannot parent itself", 400);
  }
  const parent = input.goals.find((goal) => goal.id === parentId);
  if (!parent) {
    throw new GoalError("Parent goal not found", 400);
  }
  if (wouldCreateCycle(input.childId, parentId, input.goals)) {
    throw new GoalError("Parent would create a cycle", 400);
  }
  if (!periodContains(parent.period, input.childPeriod)) {
    throw new GoalError("Child period is outside the parent period", 400);
  }
  if (!trackingCompatible(parent.tracking, input.childTracking)) {
    throw new GoalError("Child tracking is not compatible with the parent", 400);
  }
}

export function progressForGoal(
  goal: Goal,
  goals: readonly Goal[],
  logs: readonly GoalLog[],
): GoalProgress {
  const descendantIds = new Set(
    descendantsOf(goal.id, goals).map((child) => child.id),
  );
  let ownMinor = 0;
  let fromChildrenMinor = 0;
  for (const log of logs) {
    if (log.goalId === goal.id) ownMinor += log.amountMinor;
    else if (descendantIds.has(log.goalId)) fromChildrenMinor += log.amountMinor;
  }
  const loggedMinor = ownMinor + fromChildrenMinor;
  const target = targetMinor(goal.tracking);
  return {
    loggedMinor,
    targetMinor: target,
    ratio: target === 0 ? 0 : loggedMinor / target,
    complete: loggedMinor >= target,
    ownMinor,
    fromChildrenMinor,
  };
}
