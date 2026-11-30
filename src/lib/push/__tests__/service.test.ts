import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpoPushClient } from "../expo";
import {
  resetPushSchemaBootstrapForTests,
  type PushDbDeps,
} from "../repo";
import { registerPushDevice, sendTestPushToUser } from "../service";
import { parseExpoPushToken, parsePushPlatform } from "../types";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

function makeDb(): PushDbDeps {
  const db = new DatabaseSync(":memory:");
  return {
    now: () => 1_700_000_000_000,
    query: async <T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = [],
    ) => {
      const stmt = db.prepare(sql);
      if (stmt.columns().length > 0) {
        return { results: stmt.all(...params) as T[] };
      }
      stmt.run(...params);
      return { results: [] as T[] };
    },
  };
}

describe("push domain", () => {
  beforeEach(() => {
    resetPushSchemaBootstrapForTests();
  });

  afterEach(() => {
    resetPushSchemaBootstrapForTests();
  });

  it("accepts only Android Expo tokens", () => {
    expect(parsePushPlatform("android")).toBe("android");
    expect(parsePushPlatform("ios")).toBeNull();
    expect(parseExpoPushToken("ExponentPushToken[abc]")).toBe(
      "ExponentPushToken[abc]",
    );
    expect(parseExpoPushToken("not-a-token")).toBeNull();
  });

  it("upserts a device and sends a test through Expo Push", async () => {
    const db = makeDb();
    const send = vi.fn<ExpoPushClient["send"]>(async (messages) =>
      messages.map(() => ({ status: "ok" as const, id: "ticket-1" })),
    );

    const device = await registerPushDevice(
      {
        token: "ExponentPushToken[abc]",
        platform: "android",
        userId: "user_1",
      },
      db,
    );
    expect(device.userId).toBe("user_1");

    const result = await sendTestPushToUser("user_1", {
      db,
      expo: { send },
    });
    expect(result.sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0][0]?.to).toBe("ExponentPushToken[abc]");
  });

  it("drops DeviceNotRegistered tokens", async () => {
    const db = makeDb();
    await registerPushDevice(
      {
        token: "ExponentPushToken[gone]",
        platform: "android",
        userId: "user_1",
      },
      db,
    );

    await sendTestPushToUser("user_1", {
      db,
      expo: {
        send: async () => [
          {
            status: "error",
            message: "gone",
            deviceNotRegistered: true,
          },
        ],
      },
    });

    const second = await sendTestPushToUser("user_1", {
      db,
      expo: { send: async () => [] },
    });
    expect(second.sent).toBe(0);
  });
});
