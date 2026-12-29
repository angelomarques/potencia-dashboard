import { NextResponse, type NextRequest } from "next/server";
import {
  goalErrorResponse,
  requireGoalsSession,
  storageUnavailable,
} from "@/lib/goals/http";
import { parsePatchGoal } from "@/lib/goals/parse";
import { deleteGoal, getGoalDetail, patchGoal } from "@/lib/goals/repo";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireGoalsSession();
    if (auth instanceof NextResponse) return auth;
    const unavailable = storageUnavailable();
    if (unavailable) return unavailable;
    const { id } = await context.params;
    const detail = await getGoalDetail(auth.userId, id);
    if (!detail) {
      return NextResponse.json({ error: "Goal not found" }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (err) {
    return goalErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireGoalsSession();
    if (auth instanceof NextResponse) return auth;
    const unavailable = storageUnavailable();
    if (unavailable) return unavailable;
    const { id } = await context.params;
    const body = await request.json();
    const goal = await patchGoal(auth.userId, id, parsePatchGoal(body));
    return NextResponse.json({ goal });
  } catch (err) {
    return goalErrorResponse(err);
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireGoalsSession();
    if (auth instanceof NextResponse) return auth;
    const unavailable = storageUnavailable();
    if (unavailable) return unavailable;
    const { id } = await context.params;
    await deleteGoal(auth.userId, id);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return goalErrorResponse(err);
  }
}
