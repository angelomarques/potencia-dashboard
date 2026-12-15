import { NextResponse } from "next/server";
import { ContentValidationError } from "./validation";

export function parseHasOpenFixesFilter(raw: string | null): boolean | undefined {
  if (raw == null) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized === "all") return undefined;
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new ContentValidationError(
    "Invalid hasOpenFixes filter: expected true, false, 1, or 0",
  );
}

export function parseEnumFilter<T extends string>(
  raw: string | null,
  guard: (val: unknown) => val is T,
  fieldName: string,
): T | undefined {
  if (raw == null) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "all") return undefined;
  if (!guard(trimmed)) {
    throw new ContentValidationError(`Invalid ${fieldName} filter '${trimmed}'`);
  }
  return trimmed;
}

export function contentErrorResponse(
  error: unknown,
  context: string,
): NextResponse {
  if (error instanceof ContentValidationError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }
  const message =
    error instanceof Error ? error.message : "Internal server error";
  if (
    message === "Content item not found" ||
    message === "Review message not found" ||
    message === "Attachment not found"
  ) {
    return NextResponse.json({ error: message }, { status: 404 });
  }
  console.error(`${context}:`, error);
  return NextResponse.json({ error: message }, { status: 500 });
}
