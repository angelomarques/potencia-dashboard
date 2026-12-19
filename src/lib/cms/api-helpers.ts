import { NextResponse } from "next/server";
import { ContentValidationError } from "@/lib/content/validation";
import { CmsValidationError } from "./validation";

export function parseCmsBooleanFilter(
  raw: string | null,
  fieldName: string,
): boolean | undefined {
  if (raw == null) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized === "all") return undefined;
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new CmsValidationError(
    `Invalid ${fieldName} filter: expected true, false, 1, or 0`,
  );
}

export function parseCmsEnumFilter<T extends string>(
  raw: string | null,
  guard: (val: unknown) => val is T,
  fieldName: string,
): T | undefined {
  if (raw == null) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "all") return undefined;
  if (!guard(trimmed)) {
    throw new CmsValidationError(`Invalid ${fieldName} filter '${trimmed}'`);
  }
  return trimmed;
}

export function parseCmsIntParam(
  raw: string | null,
  fieldName: string,
  opts: { min: number; max: number },
): number | undefined {
  if (raw == null) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) {
    throw new CmsValidationError(
      `Invalid ${fieldName} parameter: expected an integer`,
    );
  }
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < opts.min || num > opts.max) {
    throw new CmsValidationError(
      `${fieldName} must be between ${opts.min} and ${opts.max}`,
    );
  }
  return num;
}

export function cmsErrorResponse(
  error: unknown,
  context: string,
  headers?: HeadersInit,
): NextResponse {
  if (error instanceof CmsValidationError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status, headers },
    );
  }
  if (error instanceof ContentValidationError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status, headers },
    );
  }
  const message =
    error instanceof Error ? error.message : "Internal server error";
  if (
    message === "Article not found" ||
    message === "Look not found" ||
    message === "Content item not found" ||
    message === "Content link not found"
  ) {
    return NextResponse.json({ error: message }, { status: 404, headers });
  }
  console.error(`${context}:`, error);
  return NextResponse.json({ error: message }, { status: 500, headers });
}
