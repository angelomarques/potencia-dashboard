export const GOAL_PERIOD_KINDS = ["day", "month", "year"] as const;
export type GoalPeriodKind = (typeof GOAL_PERIOD_KINDS)[number];

export const GOAL_CURRENCIES = ["USD", "BRL"] as const;
export type GoalCurrency = (typeof GOAL_CURRENCIES)[number];

export type GoalPeriod =
  | { kind: "day"; date: string }
  | { kind: "month"; yearMonth: string }
  | { kind: "year"; year: number };

export type GoalMeasure =
  | { kind: "money"; currency: GoalCurrency }
  | { kind: "count"; noun: string };

export type GoalTracking =
  | { kind: "check" }
  | { kind: "progress"; measure: GoalMeasure; targetMinor: number };

export type Goal = {
  id: string;
  userId: string;
  title: string;
  period: GoalPeriod;
  tracking: GoalTracking;
  parentId: string | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
};

export type GoalLog =
  | {
      id: string;
      goalId: string;
      userId: string;
      kind: "complete";
      amountMinor: 1;
      note: string | null;
      loggedOn: string;
      createdAt: number;
    }
  | {
      id: string;
      goalId: string;
      userId: string;
      kind: "progress";
      amountMinor: number;
      note: string | null;
      loggedOn: string;
      createdAt: number;
    };

export type GoalProgress = {
  loggedMinor: number;
  targetMinor: number;
  ratio: number;
  complete: boolean;
  ownMinor: number;
  fromChildrenMinor: number;
};

export type GoalAncestorView = {
  id: string;
  title: string;
  period: GoalPeriod;
  progress: GoalProgress;
};

export type HomeGoalRow = {
  goal: Goal;
  progress: GoalProgress;
  ancestors: GoalAncestorView[];
};

export type HomeGoalsSummary = {
  daily: HomeGoalRow[];
  monthly: HomeGoalRow[];
};

export type CreateGoalRequest = {
  title: string;
  period: GoalPeriod;
  tracking: GoalTracking;
  parentId: string | null;
  sortOrder?: number;
};

export type PatchGoalRequest = {
  title?: string;
  targetMinor?: number;
  parentId?: string | null;
  sortOrder?: number;
};

export type CreateGoalLogRequest =
  | { kind: "complete" }
  | { kind: "progress"; amountMinor: number; note?: string | null };

export type GoalRow = {
  id: string;
  user_id: string;
  title: string;
  tracking_kind: string;
  period_kind: string;
  period_day: string | null;
  period_month: string | null;
  period_year: number | null;
  unit_kind: string | null;
  currency: string | null;
  unit_noun: string | null;
  target_minor: number | null;
  parent_id: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

export type GoalLogRow = {
  id: string;
  goal_id: string;
  user_id: string;
  kind: string;
  amount_minor: number;
  note: string | null;
  logged_on: string;
  created_at: number;
};

export class GoalError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "GoalError";
    this.status = status;
  }
}
