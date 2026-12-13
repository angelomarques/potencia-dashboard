import { verifyMcpAuth, type McpAgent } from "@/lib/daisy/mcp/auth";
import { isDaisyOwnerEmail } from "@/lib/daisy/owner";
import { timingSafeEqualString } from "@/lib/daisy/pull";
import {
  authenticateKanbanMcpRequest,
  KANBAN_TOKEN_PREFIX,
  type KanbanTokenDeps,
} from "@/lib/kanban/mcp/tokens";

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

export type DaisyMcpAuthResult =
  | { ok: true; agent: McpAgent }
  | { ok: false; status: 401 | 403; code: string };

export type AuthenticateDaisyMcpOptions = {
  kanbanDeps?: Partial<KanbanTokenDeps>;
  isOwnerEmail?: (email?: string | null) => boolean;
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

/**
 * Normalizes a `kbn_` token's human label into a valid Daisy agent name
 * matching `/^[a-z0-9][a-z0-9_-]{0,31}$/i`.
 */
export function sanitizeDaisyAgentName(tokenName: string): string {
  const normalized = tokenName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
  return normalized || "agent";
}

/**
 * Authenticates Daisy Studio MCP requests using a shared personal `kbn_` token
 * (enforcing Daisy owner email) or legacy `DAISY_MCP_TOKENS` pairs.
 */
export async function authenticateDaisyMcpRequest(
  authHeader: string | null | undefined,
  rawDaisyTokens: string | undefined,
  options?: AuthenticateDaisyMcpOptions,
): Promise<DaisyMcpAuthResult> {
  const presented = extractBearerToken(authHeader);
  if (!presented) {
    return { ok: false, status: 401, code: "missing_authorization" };
  }

  if (isPersonalMcpTokenHeader(authHeader)) {
    const res = await authenticateKanbanMcpRequest(
      authHeader?.trim(),
      options?.kanbanDeps,
    );
    if (!res.ok) {
      return { ok: false, status: 401, code: res.code };
    }

    const checkOwner = options?.isOwnerEmail ?? isDaisyOwnerEmail;
    if (!checkOwner(res.actor.userEmail)) {
      return { ok: false, status: 403, code: "forbidden" };
    }

    return {
      ok: true,
      agent: {
        name: sanitizeDaisyAgentName(res.actor.tokenName),
      },
    };
  }

  const legacy = verifyMcpAuth(authHeader?.trim(), rawDaisyTokens);
  if (!legacy.ok) {
    return {
      ok: false,
      status: 401,
      code: legacy.status === 503 ? "unauthorized" : legacy.code,
    };
  }

  return legacy;
}
