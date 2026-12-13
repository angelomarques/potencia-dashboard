import { timingSafeEqualString } from "@/lib/daisy/pull";

export type AnalyticsMcpActor = { userId: string; email: string };

export type AnalyticsMcpAuthResult =
  | { ok: true; actor: AnalyticsMcpActor }
  | { ok: false; status: 401 | 403 | 503; code: string };

export async function authenticateAnalyticsMcpHeader(
  authHeader: string | null | undefined,
  token: string | undefined,
  email: string | undefined,
  lookupUserId: (email: string) => Promise<string | null>,
): Promise<AnalyticsMcpAuthResult> {
  const expected = token?.trim() ?? "";
  const owner = email?.trim() ?? "";
  if (!expected || !owner) {
    return { ok: false, status: 503, code: "analytics_mcp_not_configured" };
  }
  const match = authHeader?.match(/^Bearer\s+(.+)$/i);
  if (!match) return { ok: false, status: 401, code: "missing_authorization" };
  if (!timingSafeEqualString(match[1].trim(), expected)) {
    return { ok: false, status: 401, code: "unauthorized" };
  }
  const userId = await lookupUserId(owner);
  if (!userId) return { ok: false, status: 403, code: "owner_not_found" };
  return { ok: true, actor: { userId, email: owner } };
}
