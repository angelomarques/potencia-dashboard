import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { goalsStorageConfigured } from "./repo";
import { GoalError } from "./types";

export function goalErrorResponse(err: unknown): NextResponse {
  if (err instanceof GoalError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error(err);
  return NextResponse.json({ error: "Internal error" }, { status: 500 });
}

export async function requireGoalsSession(): Promise<
  { userId: string } | NextResponse
> {
  const session = await getSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return { userId: session.user.id };
}

export function storageUnavailable(): NextResponse | null {
  if (goalsStorageConfigured()) return null;
  return NextResponse.json(
    { error: "Database not configured" },
    { status: 503 },
  );
}
