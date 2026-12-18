import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/server", () => ({
  getSession: vi.fn(),
}));

vi.mock("@/lib/analytics/repo", () => ({
  analyticsStorageConfigured: vi.fn(),
  deleteAccount: vi.fn(),
  deleteContentItem: vi.fn(),
  deleteDailySnapshot: vi.fn(),
  listAccounts: vi.fn(),
  listContentItems: vi.fn(),
  listContentItemsPage: vi.fn(),
  listDailySnapshots: vi.fn(),
  loadAnalyticsScreen: vi.fn(),
  upsertAccount: vi.fn(),
  upsertContentItem: vi.fn(),
  upsertDailySnapshot: vi.fn(),
}));

import { getSession } from "@/lib/auth/server";
import {
  analyticsStorageConfigured,
  deleteAccount,
  deleteContentItem,
  deleteDailySnapshot,
  listAccounts,
  listContentItems,
  listContentItemsPage,
  listDailySnapshots,
  loadAnalyticsScreen,
  upsertAccount,
  upsertContentItem,
  upsertDailySnapshot,
} from "@/lib/analytics/repo";
import { AnalyticsError } from "@/lib/analytics/types";
import { DELETE, GET, POST } from "@/app/api/analytics/[[...segments]]/route";

describe("analytics API route", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockResolvedValue({
      user: { id: "user_1" },
    } as Awaited<ReturnType<typeof getSession>>);
    vi.mocked(analyticsStorageConfigured).mockReturnValue(true);

    vi.mocked(loadAnalyticsScreen).mockReset();
    vi.mocked(listAccounts).mockReset();
    vi.mocked(listDailySnapshots).mockReset();
    vi.mocked(listContentItems).mockReset();
    vi.mocked(listContentItemsPage).mockReset();
    vi.mocked(upsertAccount).mockReset();
    vi.mocked(upsertDailySnapshot).mockReset();
    vi.mocked(upsertContentItem).mockReset();
    vi.mocked(deleteAccount).mockReset();
    vi.mocked(deleteDailySnapshot).mockReset();
    vi.mocked(deleteContentItem).mockReset();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getSession).mockResolvedValue(null);

    const getRes = await GET(
      new NextRequest("http://localhost/api/analytics/overview"),
      { params: Promise.resolve({ segments: ["overview"] }) },
    );
    expect(getRes.status).toBe(401);

    const postRes = await POST(
      new NextRequest("http://localhost/api/analytics/accounts", {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ segments: ["accounts"] }) },
    );
    expect(postRes.status).toBe(401);

    const deleteRes = await DELETE(
      new NextRequest("http://localhost/api/analytics/accounts/soc_1", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ segments: ["accounts", "soc_1"] }) },
    );
    expect(deleteRes.status).toBe(401);
  });

  it("returns 503 when D1 analytics storage is not configured", async () => {
    vi.mocked(analyticsStorageConfigured).mockReturnValue(false);

    const res = await GET(new NextRequest("http://localhost/api/analytics"), {
      params: Promise.resolve({}),
    });
    expect(res.status).toBe(503);
  });

  it("loads overview on GET /api/analytics and /api/analytics/overview with query params", async () => {
    const mockScreen = {
      storageConfigured: true,
      accounts: [],
      projects: [],
      report: {},
      contentTotal: 0,
      contentHasMore: false,
    };
    vi.mocked(loadAnalyticsScreen).mockResolvedValue(mockScreen as never);

    const resRoot = await GET(
      new NextRequest(
        "http://localhost/api/analytics?platform=youtube&project=lawa&account=soc_1&range=90d&asOf=2026-03-15",
      ),
      { params: Promise.resolve({}) },
    );
    expect(resRoot.status).toBe(200);
    expect(loadAnalyticsScreen).toHaveBeenCalledWith("user_1", {
      platform: "youtube",
      projectSlug: "lawa",
      accountId: "soc_1",
      range: "90d",
      asOf: "2026-03-15",
    });

    const resOverview = await GET(
      new NextRequest(
        "http://localhost/api/analytics/overview?platform=tiktok&projectSlug=potencia&accountId=soc_2&range=7d&asOf=2026-03-15",
      ),
      { params: Promise.resolve({ segments: ["overview"] }) },
    );
    expect(resOverview.status).toBe(200);
    expect(loadAnalyticsScreen).toHaveBeenLastCalledWith("user_1", {
      platform: "tiktok",
      projectSlug: "potencia",
      accountId: "soc_2",
      range: "7d",
      asOf: "2026-03-15",
    });
  });

  it("lists accounts, snapshots, and content on GET", async () => {
    vi.mocked(listAccounts).mockResolvedValue([{ id: "soc_1" }] as never);
    vi.mocked(listDailySnapshots).mockResolvedValue([{ id: "snp_1" }] as never);
    vi.mocked(listContentItems).mockResolvedValue([{ id: "cnt_1" }] as never);

    const accRes = await GET(
      new NextRequest("http://localhost/api/analytics/accounts?platform=instagram&activeOnly=true"),
      { params: Promise.resolve({ segments: ["accounts"] }) },
    );
    expect(accRes.status).toBe(200);
    expect(await accRes.json()).toEqual({ accounts: [{ id: "soc_1" }] });
    expect(listAccounts).toHaveBeenCalledWith("user_1", {
      platform: "instagram",
      projectSlug: undefined,
      activeOnly: true,
    });

    const snapRes = await GET(
      new NextRequest(
        "http://localhost/api/analytics/snapshots?account=soc_1&startDate=2026-03-01&endDate=2026-03-15",
      ),
      { params: Promise.resolve({ segments: ["snapshots"] }) },
    );
    expect(snapRes.status).toBe(200);
    expect(await snapRes.json()).toEqual({ snapshots: [{ id: "snp_1" }] });
    expect(listDailySnapshots).toHaveBeenCalledWith("user_1", {
      accountId: "soc_1",
      platform: undefined,
      projectSlug: undefined,
      startDate: "2026-03-01",
      endDate: "2026-03-15",
    });

    const contentRes = await GET(
      new NextRequest("http://localhost/api/analytics/content?contentType=reel&limit=10"),
      { params: Promise.resolve({ segments: ["content"] }) },
    );
    expect(contentRes.status).toBe(200);
    expect(await contentRes.json()).toEqual({ contentItems: [{ id: "cnt_1" }] });
    expect(listContentItems).toHaveBeenCalledWith("user_1", {
      accountId: undefined,
      platform: undefined,
      projectSlug: undefined,
      contentType: "reel",
      limit: 10,
    });
  });

  it("returns paginated enriched content rows when paginated=1 or offset is provided", async () => {
    vi.mocked(listContentItemsPage).mockResolvedValue({
      items: [{ id: "cnt_2" }] as never,
      rows: [{ id: "cnt_2", engagement: 25, engagementRatePct: 5 }] as never,
      total: 80,
      hasMore: true,
      nextOffset: 75,
    });

    const res = await GET(
      new NextRequest(
        "http://localhost/api/analytics/content?paginated=1&limit=25&offset=50&asOf=2026-03-15&q=lawa&contentType=video&sortBy=watchTimeMinutes&sortDir=asc&platform=youtube&project=lawa&account=soc_1",
      ),
      { params: Promise.resolve({ segments: ["content"] }) },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      contentItems: [{ id: "cnt_2" }],
      rows: [{ id: "cnt_2", engagement: 25, engagementRatePct: 5 }],
      total: 80,
      hasMore: true,
      nextOffset: 75,
    });
    expect(listContentItemsPage).toHaveBeenCalledWith("user_1", {
      accountId: "soc_1",
      platform: "youtube",
      projectSlug: "lawa",
      contentType: "video",
      asOf: "2026-03-15",
      search: "lawa",
      sortBy: "watchTimeMinutes",
      sortDir: "asc",
      limit: 25,
      offset: 50,
    });

    const offsetOnlyRes = await GET(
      new NextRequest("http://localhost/api/analytics/content?offset=0"),
      { params: Promise.resolve({ segments: ["content"] }) },
    );
    expect(offsetOnlyRes.status).toBe(200);
    expect(listContentItemsPage).toHaveBeenLastCalledWith("user_1", {
      accountId: undefined,
      platform: undefined,
      projectSlug: undefined,
      contentType: undefined,
      asOf: undefined,
      search: undefined,
      sortBy: undefined,
      sortDir: undefined,
      limit: undefined,
      offset: 0,
    });

    const badOffset = await GET(
      new NextRequest("http://localhost/api/analytics/content?paginated=1&offset=-1"),
      { params: Promise.resolve({ segments: ["content"] }) },
    );
    expect(badOffset.status).toBe(400);

    const badSortBy = await GET(
      new NextRequest("http://localhost/api/analytics/content?paginated=1&sortBy=invalid"),
      { params: Promise.resolve({ segments: ["content"] }) },
    );
    expect(badSortBy.status).toBe(400);

    const badSortDir = await GET(
      new NextRequest("http://localhost/api/analytics/content?paginated=1&sortDir=sideways"),
      { params: Promise.resolve({ segments: ["content"] }) },
    );
    expect(badSortDir.status).toBe(400);

    const badAsOf = await GET(
      new NextRequest("http://localhost/api/analytics/content?paginated=1&asOf=not-a-date"),
      { params: Promise.resolve({ segments: ["content"] }) },
    );
    expect(badAsOf.status).toBe(400);
  });

  it("upserts account, snapshot, and content item on POST with 201", async () => {
    vi.mocked(upsertAccount).mockResolvedValue({
      id: "soc_1",
      platform: "youtube",
      handle: "@potencia",
      displayName: "Potencia",
    } as never);
    vi.mocked(upsertDailySnapshot).mockResolvedValue({
      id: "snp_1",
      accountId: "soc_1",
      snapshotDate: "2026-03-15",
      views: 1200,
    } as never);
    vi.mocked(upsertContentItem).mockResolvedValue({
      id: "cnt_1",
      accountId: "soc_1",
      externalId: "yt_123",
      title: "Launch Film",
    } as never);

    const accRes = await POST(
      new NextRequest("http://localhost/api/analytics/accounts", {
        method: "POST",
        body: JSON.stringify({
          platform: "youtube",
          handle: "@Potencia",
          displayName: "Potencia",
          projectSlug: "lawa",
        }),
      }),
      { params: Promise.resolve({ segments: ["accounts"] }) },
    );
    expect(accRes.status).toBe(201);
    expect(await accRes.json()).toEqual({
      account: {
        id: "soc_1",
        platform: "youtube",
        handle: "@potencia",
        displayName: "Potencia",
      },
    });
    expect(upsertAccount).toHaveBeenCalledWith(
      "user_1",
      expect.objectContaining({
        platform: "youtube",
        handle: "@potencia",
        displayName: "Potencia",
        projectSlug: "lawa",
      }),
    );

    const snapRes = await POST(
      new NextRequest("http://localhost/api/analytics/snapshots", {
        method: "POST",
        body: JSON.stringify({
          accountId: "soc_1",
          snapshotDate: "2026-03-15",
          views: 1200,
          followersTotal: 5400,
        }),
      }),
      { params: Promise.resolve({ segments: ["snapshots"] }) },
    );
    expect(snapRes.status).toBe(201);
    expect(upsertDailySnapshot).toHaveBeenCalledWith(
      "user_1",
      expect.objectContaining({
        accountId: "soc_1",
        snapshotDate: "2026-03-15",
        views: 1200,
        followersTotal: 5400,
      }),
    );

    const contentRes = await POST(
      new NextRequest("http://localhost/api/analytics/content", {
        method: "POST",
        body: JSON.stringify({
          accountId: "soc_1",
          externalId: "yt_123",
          title: "Launch Film",
          contentType: "video",
          publishedOn: "2026-03-14",
          views: 980,
        }),
      }),
      { params: Promise.resolve({ segments: ["content"] }) },
    );
    expect(contentRes.status).toBe(201);
    expect(upsertContentItem).toHaveBeenCalledWith(
      "user_1",
      expect.objectContaining({
        accountId: "soc_1",
        externalId: "yt_123",
        title: "Launch Film",
        contentType: "video",
        publishedOn: "2026-03-14",
        views: 980,
      }),
    );
  });

  it("handles DELETE routes and maps AnalyticsError statuses", async () => {
    vi.mocked(deleteAccount).mockResolvedValue(undefined);
    vi.mocked(deleteDailySnapshot).mockResolvedValue(undefined);
    vi.mocked(deleteContentItem).mockRejectedValue(
      new AnalyticsError("Content item not found", 404),
    );

    const delAcc = await DELETE(
      new NextRequest("http://localhost/api/analytics/accounts/soc_1", { method: "DELETE" }),
      { params: Promise.resolve({ segments: ["accounts", "soc_1"] }) },
    );
    expect(delAcc.status).toBe(200);
    expect(deleteAccount).toHaveBeenCalledWith("user_1", "soc_1");

    const delSnap = await DELETE(
      new NextRequest("http://localhost/api/analytics/snapshots/snp_1", { method: "DELETE" }),
      { params: Promise.resolve({ segments: ["snapshots", "snp_1"] }) },
    );
    expect(delSnap.status).toBe(200);
    expect(deleteDailySnapshot).toHaveBeenCalledWith("user_1", "snp_1");

    const delContent = await DELETE(
      new NextRequest("http://localhost/api/analytics/content/missing", { method: "DELETE" }),
      { params: Promise.resolve({ segments: ["content", "missing"] }) },
    );
    expect(delContent.status).toBe(404);
  });

  it("returns 404 on unknown segments and 400 on invalid JSON", async () => {
    const unknownGet = await GET(
      new NextRequest("http://localhost/api/analytics/unknown"),
      { params: Promise.resolve({ segments: ["unknown"] }) },
    );
    expect(unknownGet.status).toBe(404);

    const unknownPost = await POST(
      new NextRequest("http://localhost/api/analytics/accounts/extra", {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ segments: ["accounts", "extra"] }) },
    );
    expect(unknownPost.status).toBe(404);

    const unknownDelete = await DELETE(
      new NextRequest("http://localhost/api/analytics/unknown/1", { method: "DELETE" }),
      { params: Promise.resolve({ segments: ["unknown", "1"] }) },
    );
    expect(unknownDelete.status).toBe(404);

    const badJsonPost = await POST(
      new NextRequest("http://localhost/api/analytics/accounts", {
        method: "POST",
        body: "{bad",
      }),
      { params: Promise.resolve({ segments: ["accounts"] }) },
    );
    expect(badJsonPost.status).toBe(400);
  });
});
