import { NextResponse, type NextRequest } from "next/server";
import {
  goalErrorResponse,
  requireGoalsSession,
  storageUnavailable,
} from "@/lib/goals/http";
import { deleteGoalLog } from "@/lib/goals/repo";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; logId: string }>;
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireGoalsSession();
    if (auth instanceof NextResponse) return auth;
    const unavailable = storageUnavailable();
    if (unavailable) return unavailable;
    const { id, logId } = await context.params;
    await deleteGoalLog(auth.userId, id, logId);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return goalErrorResponse(err);
  }
}
