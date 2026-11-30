import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { listPendingDueTasks } from "@/lib/kanban/service";
import {
  pendingDueTaskToJson,
  utcDayBounds,
} from "@/lib/kanban/pending-due";

export const dynamic = "force-dynamic";

function parseBound(raw: string | null): number | null {
  if (raw == null || raw === "") {
    return null;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return null;
  }
  return value;
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const pending = searchParams.get("pending") === "1";
    if (!pending) {
      return NextResponse.json(
        { error: "pending=1 is required" },
        { status: 400 },
      );
    }

    const dueFromParsed = parseBound(searchParams.get("dueFrom"));
    const dueToParsed = parseBound(searchParams.get("dueTo"));
    const utcToday = utcDayBounds(Date.now());
    const dueFromMs = dueFromParsed ?? utcToday.dueFromMs;
    const dueToMs = dueToParsed ?? utcToday.dueToMs;
    if (dueToMs <= dueFromMs) {
      return NextResponse.json(
        { error: "dueTo must be greater than dueFrom" },
        { status: 400 },
      );
    }

    const tasks = await listPendingDueTasks({ dueFromMs, dueToMs });

    return NextResponse.json({
      timezone: dueFromParsed == null ? "utc_calendar_day" : "client_local_day",
      dueFrom: dueFromMs,
      dueTo: dueToMs,
      tasks: tasks.map(pendingDueTaskToJson),
    });
  } catch (error: unknown) {
    console.error("Failed to list pending due tasks:", error);
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
