import { NextResponse, type NextRequest } from "next/server";
import {
  goalErrorResponse,
  requireGoalsSession,
  storageUnavailable,
} from "@/lib/goals/http";
import { createGoalLog } from "@/lib/goals/repo";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireGoalsSession();
    if (auth instanceof NextResponse) return auth;
    const unavailable = storageUnavailable();
    if (unavailable) return unavailable;
    const { id } = await context.params;
    const body = await request.json();
    const result = await createGoalLog(auth.userId, id, body);
    return NextResponse.json(
      { log: result.log, progress: result.progress },
      { status: result.created ? 201 : 200 },
    );
  } catch (err) {
    return goalErrorResponse(err);
  }
}
