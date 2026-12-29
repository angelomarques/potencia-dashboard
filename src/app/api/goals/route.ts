import { NextResponse, type NextRequest } from "next/server";
import {
  goalErrorResponse,
  requireGoalsSession,
  storageUnavailable,
} from "@/lib/goals/http";
import { parseCreateGoal, parseGoalsQuery } from "@/lib/goals/parse";
import {
  createGoal,
  filterGoalsForYear,
  goalsStorageConfigured,
  listGoalsAndLogs,
} from "@/lib/goals/repo";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireGoalsSession();
    if (auth instanceof NextResponse) return auth;

    if (!goalsStorageConfigured()) {
      return NextResponse.json({
        storageConfigured: false,
        goals: [],
        logs: [],
      });
    }

    const { searchParams } = request.nextUrl;
    const query = parseGoalsQuery({
      asOf: searchParams.get("asOf"),
      year: searchParams.get("year"),
    });
    const { goals, logs } = await listGoalsAndLogs(auth.userId);
    const filtered =
      query.year === undefined ? goals : filterGoalsForYear(goals, query.year);
    const goalIds = new Set(filtered.map((goal) => goal.id));
    return NextResponse.json({
      storageConfigured: true,
      goals: filtered,
      logs: logs.filter((log) => goalIds.has(log.goalId)),
    });
  } catch (err) {
    return goalErrorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireGoalsSession();
    if (auth instanceof NextResponse) return auth;
    const unavailable = storageUnavailable();
    if (unavailable) return unavailable;
    const body = await request.json();
    const goal = await createGoal(auth.userId, parseCreateGoal(body));
    return NextResponse.json({ goal }, { status: 201 });
  } catch (err) {
    return goalErrorResponse(err);
  }
}
