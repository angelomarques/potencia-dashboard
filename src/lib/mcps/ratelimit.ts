import { env } from "@/env";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

export type McpRateLimitKind = "inbound" | "pull" | "ui";

const LIMITS: Record<McpRateLimitKind, number> = {
  inbound: 120,
  pull: 60,
  ui: 60,
};

const WINDOW_MS = 60_000;

// In-memory sliding window fallback
const memoryStore = new Map<string, number[]>();

export function clearMemoryRateLimits(): void {
  memoryStore.clear();
}

function checkMemoryFallback(
  key: string,
  kind: McpRateLimitKind
): { ok: boolean; retryAfter?: number } {
  const limit = LIMITS[kind];
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const storageKey = `${kind}:${key}`;

  const current = (memoryStore.get(storageKey) || []).filter((t) => t > cutoff);

  if (current.length >= limit) {
    const oldest = current[0];
    const retryAfter = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    memoryStore.set(storageKey, current);
    return { ok: false, retryAfter };
  }

  current.push(now);
  memoryStore.set(storageKey, current);
  return { ok: true };
}

let upstashLimiters: Record<McpRateLimitKind, Ratelimit> | null = null;

function getUpstashLimiter(kind: McpRateLimitKind): Ratelimit | null {
  const url = env.UPSTASH_REDIS_REST_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    return null;
  }

  if (!upstashLimiters) {
    const redis = new Redis({ url, token });
    upstashLimiters = {
      inbound: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(LIMITS.inbound, "60 s"),
        prefix: "mcp",
      }),
      pull: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(LIMITS.pull, "60 s"),
        prefix: "mcp",
      }),
      ui: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(LIMITS.ui, "60 s"),
        prefix: "mcp",
      }),
    };
  }

  return upstashLimiters[kind];
}

export async function mcpRateLimit(
  key: string,
  kind: McpRateLimitKind
): Promise<{ ok: boolean; retryAfter?: number }> {
  const limiter = getUpstashLimiter(kind);
  if (limiter) {
    try {
      const res = await limiter.limit(`${kind}:${key}`);
      if (!res.success) {
        const retryAfter = Math.max(
          1,
          Math.ceil((res.reset - Date.now()) / 1000)
        );
        return { ok: false, retryAfter };
      }
      return { ok: true };
    } catch {
      return checkMemoryFallback(key, kind);
    }
  }

  return checkMemoryFallback(key, kind);
}
