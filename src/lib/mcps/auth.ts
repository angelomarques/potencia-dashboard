import crypto from "node:crypto";
import {
  authenticateKanbanMcpRequest,
  KANBAN_TOKEN_PREFIX,
  type KanbanTokenDeps,
} from "@/lib/kanban/mcp/tokens";

/**
 * Constant-time string equality check to prevent timing attacks.
 */
export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    const hashA = crypto.createHash("sha256").update(bufA).digest();
    const hashB = crypto.createHash("sha256").update(bufB).digest();
    crypto.timingSafeEqual(hashA, hashB);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export type OwnerMcpActor = {
  userId: string;
  email: string;
};

export type OwnerMcpAuthResult =
  | { ok: true; actor: OwnerMcpActor }
  | { ok: false; status: 401 | 403; code: string };

export type AuthenticateOwnerMcpOptions = {
  authHeader: string | null | undefined;
  legacyEnvToken?: string;
  legacyOwnerEmail?: string;
  lookupUserId: (email: string) => Promise<string | null>;
  notConfiguredCode?: string;
  kanbanDeps?: Partial<KanbanTokenDeps>;
};

function extractBearerToken(
  authHeader: string | null | undefined,
): string | null {
  const match = authHeader?.trim().match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

/**
 * Returns true when the Authorization header presents a personal `kbn_` MCP token.
 */
export function isPersonalMcpTokenHeader(
  authHeader: string | null | undefined,
): boolean {
  const token = extractBearerToken(authHeader);
  return token !== null && token.startsWith(KANBAN_TOKEN_PREFIX);
}

/**
 * Authenticates owner-scoped MCP requests (Finance, Analytics) using either a shared
 * personal `kbn_` token (preferred) or legacy env token + owner email fallback.
 */
export async function authenticateOwnerMcpRequest(
  options: AuthenticateOwnerMcpOptions,
): Promise<OwnerMcpAuthResult> {
  const presented = extractBearerToken(options.authHeader);
  if (!presented) {
    return { ok: false, status: 401, code: "missing_authorization" };
  }

  if (isPersonalMcpTokenHeader(options.authHeader)) {
    const res = await authenticateKanbanMcpRequest(
      options.authHeader?.trim(),
      options.kanbanDeps,
    );
    if (!res.ok) {
      return { ok: false, status: 401, code: res.code };
    }
    return {
      ok: true,
      actor: {
        userId: res.actor.userId,
        email: res.actor.userEmail,
      },
    };
  }

  const expected = options.legacyEnvToken?.trim() ?? "";
  const owner = options.legacyOwnerEmail?.trim() ?? "";
  if (!expected || !owner) {
    return { ok: false, status: 401, code: "unauthorized" };
  }

  if (!timingSafeEqualString(presented, expected)) {
    return { ok: false, status: 401, code: "unauthorized" };
  }

  const userId = await options.lookupUserId(owner);
  if (!userId) {
    return { ok: false, status: 403, code: "owner_not_found" };
  }

  return { ok: true, actor: { userId, email: owner } };
}
