import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/server", () => ({
  getSession: vi.fn(),
}));

vi.mock("@/lib/push/repo", () => ({
  pushStorageConfigured: vi.fn(),
}));

vi.mock("@/lib/push/service", () => ({
  registerPushDevice: vi.fn(),
  sendTestPushToUser: vi.fn(),
}));

import { getSession } from "@/lib/auth/server";
import { pushStorageConfigured } from "@/lib/push/repo";
import { registerPushDevice, sendTestPushToUser } from "@/lib/push/service";
import { PUT as putDevice } from "@/app/api/push/devices/route";
import { POST as postTest } from "@/app/api/push/test/route";

describe("push API routes", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockReset();
    vi.mocked(pushStorageConfigured).mockReset();
    vi.mocked(registerPushDevice).mockReset();
    vi.mocked(sendTestPushToUser).mockReset();
  });

  it("rejects unauthenticated register and test", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    const put = await putDevice(
      new NextRequest("http://localhost/api/push/devices", {
        method: "PUT",
        body: JSON.stringify({
          token: "ExponentPushToken[abc]",
          platform: "android",
        }),
      }),
    );
    const test = await postTest();
    expect(put.status).toBe(401);
    expect(test.status).toBe(401);
  });

  it("registers an Android Expo token", async () => {
    vi.mocked(getSession).mockResolvedValue({
      user: { id: "user_1" },
    } as Awaited<ReturnType<typeof getSession>>);
    vi.mocked(pushStorageConfigured).mockReturnValue(true);
    vi.mocked(registerPushDevice).mockResolvedValue({
      token: "ExponentPushToken[abc]",
      platform: "android",
      userId: "user_1",
      updatedAt: 1,
    });

    const res = await putDevice(
      new NextRequest("http://localhost/api/push/devices", {
        method: "PUT",
        body: JSON.stringify({
          token: "ExponentPushToken[abc]",
          platform: "android",
        }),
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.device.token).toBe("ExponentPushToken[abc]");
  });

  it("rejects iOS tokens in v1", async () => {
    vi.mocked(getSession).mockResolvedValue({
      user: { id: "user_1" },
    } as Awaited<ReturnType<typeof getSession>>);
    vi.mocked(pushStorageConfigured).mockReturnValue(true);

    const res = await putDevice(
      new NextRequest("http://localhost/api/push/devices", {
        method: "PUT",
        body: JSON.stringify({
          token: "ExponentPushToken[abc]",
          platform: "ios",
        }),
      }),
    );
    expect(res.status).toBe(400);
    expect(registerPushDevice).not.toHaveBeenCalled();
  });
});
