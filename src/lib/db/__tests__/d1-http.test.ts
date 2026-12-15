import { afterEach, describe, expect, it, vi } from "vitest";
import { d1Batch, d1BatchQuery } from "../d1-http";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

describe("d1BatchQuery", () => {
  it("returns empty array without fetching when given no statements", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const results = await d1BatchQuery([]);
    expect(results).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends one { batch } request and returns per-statement results", async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "acc_1";
    process.env.D1_DATABASE_ID = "db_1";
    process.env.CLOUDFLARE_API_TOKEN = "tok_1";
    process.env.D1_HTTP_BASE_URL = "http://127.0.0.1:9999/client/v4";

    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          result: [
            { success: true, results: [{ a: 1 }], meta: { rows_read: 1 } },
            { success: true, results: [{ b: 2 }, { b: 3 }], meta: { rows_read: 2 } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const results = await d1BatchQuery([
      { sql: "SELECT ? AS a", params: [1] },
      { sql: "SELECT ? AS b", params: [2] },
    ]);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:9999/client/v4/accounts/acc_1/d1/database/db_1/query");
    expect(JSON.parse(String(init?.body))).toEqual({
      batch: [
        { sql: "SELECT ? AS a", params: [1] },
        { sql: "SELECT ? AS b", params: [2] },
      ],
    });
    expect(results).toEqual([
      { results: [{ a: 1 }], meta: { rows_read: 1 } },
      { results: [{ b: 2 }, { b: 3 }], meta: { rows_read: 2 } },
    ]);
  });

  it("throws when any statement in the batch reports success: false", async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "acc_1";
    process.env.D1_DATABASE_ID = "db_1";
    process.env.CLOUDFLARE_API_TOKEN = "tok_1";

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          result: [
            { success: true, results: [] },
            { success: false, results: [] },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    await expect(
      d1Batch([{ sql: "SELECT 1" }, { sql: "SELECT 2" }]),
    ).rejects.toThrow("D1 batch failed at statement 2");
  });
});
