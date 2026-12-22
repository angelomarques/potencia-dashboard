import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { buildScheduleCalendar, getMonthRange } from "../calendar";
import { summarizeInsights } from "../insights";
import {
  getSocialInsightsProvider,
  listSocialInsightsProviders,
} from "../providers";
import {
  ATTACHMENT_KINDS,
  ATTACHMENT_ROLES,
  ATTACHMENT_ROLE_META,
  CONTENT_BOARD_COLUMNS,
  CONTENT_STATUSES,
  CONTENT_STATUS_META,
  SOCIAL_PLATFORMS,
  formatClipRange,
  isValidAttachmentKind,
  isValidAttachmentRole,
  isValidContentStatus,
  isValidGeneratorTool,
  isValidInsightSource,
  isValidMediaType,
  isValidReviewMessageKind,
  isValidSocialPlatform,
  parseTimestampSeconds,
  type ContentInsight,
  type ContentItem,
} from "../types";
import { ContentValidationError, parseCreateAttachmentBody } from "../validation";

function makeItem(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: "ci_1",
    projectSlug: "lawa",
    title: "3D Product Teaser",
    description: null,
    mediaType: "video",
    status: "in_review",
    generatorTool: "blender",
    mediaUrl: "https://cdn.example.com/teaser.mp4",
    r2Key: null,
    thumbnailUrl: null,
    durationSeconds: 30,
    targetPlatforms: ["youtube", "instagram"],
    caption: null,
    tags: [],
    scheduledFor: null,
    publishedAt: null,
    publishedUrl: null,
    externalPostIds: {},
    sourcePrompt: null,
    formatSlug: null,
    createdBy: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function makeInsight(overrides: Partial<ContentInsight> = {}): ContentInsight {
  return {
    id: "cin_1",
    contentItemId: "ci_1",
    platform: "youtube",
    source: "manual",
    externalPostId: null,
    recordedAt: 1_700_000_000_000,
    views: 1000,
    likes: 50,
    comments: 10,
    shares: 5,
    saves: 15,
    watchTimeSeconds: 12000,
    avgViewDurationSeconds: 12,
    ctrPercent: 5.5,
    followersGained: 4,
    notes: null,
    rawPayloadJson: null,
    createdBy: null,
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("AI Content Studio - Clip Timecodes & Type Guards", () => {
  it("formats clip timestamp ranges cleanly", () => {
    expect(formatClipRange(5, 12)).toBe("0:05 - 0:12");
    expect(formatClipRange(5, null)).toBe("0:05");
    expect(formatClipRange(5, undefined)).toBe("0:05");
    expect(formatClipRange(null, 12)).toBe("0:12");
    expect(formatClipRange(5, 5)).toBe("0:05");
    expect(formatClipRange(12, 5)).toBe("0:12");
    expect(formatClipRange(12.5, 83.25)).toBe("0:12.5 - 1:23.25");
    expect(formatClipRange(3661, null)).toBe("1:01:01");
    expect(formatClipRange(null, null)).toBeNull();
    expect(formatClipRange(-3, null)).toBeNull();
    expect(formatClipRange(Number.NaN, 10)).toBe("0:10");
  });

  it("parses timestamp strings and numbers into seconds", () => {
    expect(parseTimestampSeconds("1:23")).toBe(83);
    expect(parseTimestampSeconds("0:05")).toBe(5);
    expect(parseTimestampSeconds("12.5")).toBe(12.5);
    expect(parseTimestampSeconds("45s")).toBe(45);
    expect(parseTimestampSeconds("01:02:03.5")).toBe(3723.5);
    expect(parseTimestampSeconds(0)).toBe(0);
    expect(parseTimestampSeconds(19.5)).toBe(19.5);

    expect(parseTimestampSeconds("")).toBeNull();
    expect(parseTimestampSeconds("   ")).toBeNull();
    expect(parseTimestampSeconds("-1")).toBeNull();
    expect(parseTimestampSeconds(-1)).toBeNull();
    expect(parseTimestampSeconds(Number.NaN)).toBeNull();
    expect(parseTimestampSeconds("1:65")).toBeNull();
    expect(parseTimestampSeconds("1:70:00")).toBeNull();
    expect(parseTimestampSeconds("1:2:3:4")).toBeNull();
    expect(parseTimestampSeconds("not-a-time")).toBeNull();
  });

  it("validates domain enums and metadata registries", () => {
    expect(isValidContentStatus("in_review")).toBe(true);
    expect(isValidContentStatus("changes_requested")).toBe(true);
    expect(isValidContentStatus("bogus")).toBe(false);

    expect(isValidMediaType("video")).toBe(true);
    expect(isValidMediaType("carousel")).toBe(true);
    expect(isValidMediaType("audio")).toBe(false);

    expect(isValidGeneratorTool("blender")).toBe(true);
    expect(isValidGeneratorTool("hyperframes")).toBe(true);
    expect(isValidGeneratorTool("unknown_tool")).toBe(false);

    expect(isValidSocialPlatform("youtube")).toBe(true);
    expect(isValidSocialPlatform("x")).toBe(true);
    expect(isValidSocialPlatform("threads")).toBe(false);

    expect(isValidReviewMessageKind("change_request")).toBe(true);
    expect(isValidReviewMessageKind("approval")).toBe(true);
    expect(isValidReviewMessageKind("ping")).toBe(false);

    expect(isValidInsightSource("manual")).toBe(true);
    expect(isValidInsightSource("youtube_api")).toBe(true);
    expect(isValidInsightSource("scraper")).toBe(false);

    expect(isValidAttachmentKind("file")).toBe(true);
    expect(isValidAttachmentKind("text")).toBe(true);
    expect(isValidAttachmentKind("link")).toBe(false);

    for (const kind of ATTACHMENT_KINDS) {
      expect(isValidAttachmentKind(kind)).toBe(true);
    }

    for (const role of ATTACHMENT_ROLES) {
      expect(isValidAttachmentRole(role)).toBe(true);
      expect(ATTACHMENT_ROLE_META[role].label.length).toBeGreaterThan(0);
      expect(ATTACHMENT_ROLE_META[role].badgeClass.length).toBeGreaterThan(0);
    }
    expect(isValidAttachmentRole("model_3d")).toBe(true);
    expect(isValidAttachmentRole("unknown_role")).toBe(false);

    for (const status of CONTENT_STATUSES) {
      expect(CONTENT_STATUS_META[status].label.length).toBeGreaterThan(0);
    }
    expect(CONTENT_STATUS_META.scheduled.label).toBe("Scheduled (Dashboard)");
    expect(CONTENT_STATUS_META.scheduled_native.label).toBe(
      "Scheduled (Native)",
    );
    expect(CONTENT_BOARD_COLUMNS).toContain("scheduled");
    expect(CONTENT_BOARD_COLUMNS).toContain("scheduled_native");
    expect(CONTENT_BOARD_COLUMNS).not.toContain("archived");
    expect(CONTENT_BOARD_COLUMNS).toHaveLength(8);
  });
});

describe("AI Content Studio - Schedule Calendar", () => {
  it("computes month ranges accurately including leap years", () => {
    expect(getMonthRange(2026, 2)).toEqual({
      startDate: "2026-02-01",
      endDate: "2026-02-28",
    });
    expect(getMonthRange(2024, 2)).toEqual({
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });
    expect(getMonthRange(2026, 5)).toEqual({
      startDate: "2026-05-01",
      endDate: "2026-05-31",
    });
    expect(() => getMonthRange(2026, 13)).toThrow();
  });

  it("classifies covered, partial, and missing days and counts ready unscheduled items", () => {
    const day1 = Date.UTC(2026, 4, 1, 15, 0, 0);
    const day2a = Date.UTC(2026, 4, 2, 10, 0, 0);
    const day2b = Date.UTC(2026, 4, 2, 18, 0, 0);

    const items: ContentItem[] = [
      makeItem({
        id: "posted_day1",
        status: "posted",
        publishedAt: day1,
        scheduledFor: Date.UTC(2026, 4, 4, 10, 0, 0), // publishedAt takes precedence
      }),
      makeItem({
        id: "sched_day2_a",
        status: "scheduled",
        scheduledFor: day2a,
      }),
      makeItem({
        id: "sched_day2_b",
        status: "scheduled_native",
        scheduledFor: day2b,
      }),
      makeItem({
        id: "in_review_ignored",
        status: "in_review",
        scheduledFor: Date.UTC(2026, 4, 3, 12, 0, 0),
      }),
      makeItem({
        id: "ready_unscheduled_1",
        status: "ready",
        scheduledFor: null,
      }),
      makeItem({
        id: "ready_unscheduled_2",
        status: "ready",
        scheduledFor: null,
      }),
      makeItem({
        id: "ready_with_slot",
        status: "ready",
        scheduledFor: Date.UTC(2026, 4, 3, 12, 0, 0),
      }),
    ];

    const calendar = buildScheduleCalendar({
      items,
      startDate: "2026-05-01",
      endDate: "2026-05-04",
      dailyTarget: 2,
    });

    expect(calendar.totalDays).toBe(4);
    expect(calendar.coveredDays).toBe(1); // May 2 has 2 items
    expect(calendar.partialDays).toBe(1); // May 1 has 1 item (< target 2)
    expect(calendar.missingDays).toBe(2); // May 3 and May 4 have 0
    expect(calendar.totalPosted).toBe(1);
    expect(calendar.totalScheduled).toBe(2);
    expect(calendar.readyUnscheduledCount).toBe(2);

    const [d1, d2, d3, d4] = calendar.days;
    expect(d1?.date).toBe("2026-05-01");
    expect(d1?.state).toBe("partial");
    expect(d1?.postedCount).toBe(1);
    expect(d1?.scheduledCount).toBe(0);
    expect(d1?.missingCount).toBe(1);

    expect(d2?.date).toBe("2026-05-02");
    expect(d2?.state).toBe("covered");
    expect(d2?.scheduledCount).toBe(2);
    expect(d2?.missingCount).toBe(0);

    expect(d3?.date).toBe("2026-05-03");
    expect(d3?.state).toBe("missing");
    expect(d3?.missingCount).toBe(2);

    expect(d4?.date).toBe("2026-05-04");
    expect(d4?.state).toBe("missing");
  });
});

describe("AI Content Studio - Insights Aggregation", () => {
  it("deduplicates cumulative snapshots per (item, platform) and computes totals and breakdowns", () => {
    const items: ContentItem[] = [
      makeItem({
        id: "ci_1",
        title: "Blender Hero Loop",
        projectSlug: "lawa",
        generatorTool: "blender",
      }),
      makeItem({
        id: "ci_2",
        title: "Three.js Launch Clip",
        projectSlug: "geo-realty",
        generatorTool: "threejs",
      }),
    ];

    const insights: ContentInsight[] = [
      // Older YouTube snapshot for ci_1 (should be superseded by newer one)
      makeInsight({
        id: "old_yt",
        contentItemId: "ci_1",
        platform: "youtube",
        recordedAt: 1_700_000_000_000,
        views: 400,
        likes: 20,
        comments: 2,
        shares: 1,
        saves: 2,
        watchTimeSeconds: 3000,
        followersGained: 1,
      }),
      // Latest YouTube snapshot for ci_1
      makeInsight({
        id: "new_yt",
        contentItemId: "ci_1",
        platform: "youtube",
        recordedAt: 1_700_100_000_000,
        views: 1000,
        likes: 50,
        comments: 10,
        shares: 5,
        saves: 15,
        watchTimeSeconds: 9000,
        followersGained: 6,
      }),
      // TikTok snapshot for ci_1 (different platform, so kept alongside YouTube)
      makeInsight({
        id: "tt_1",
        contentItemId: "ci_1",
        platform: "tiktok",
        recordedAt: 1_700_050_000_000,
        views: 2000,
        likes: 150,
        comments: 20,
        shares: 25,
        saves: 5,
        watchTimeSeconds: 14000,
        followersGained: 14,
      }),
      // Instagram snapshot for ci_2
      makeInsight({
        id: "ig_2",
        contentItemId: "ci_2",
        platform: "instagram",
        recordedAt: 1_700_080_000_000,
        views: 500,
        likes: 25,
        comments: 5,
        shares: 0,
        saves: 10,
        watchTimeSeconds: 4000,
        followersGained: 2,
      }),
    ];

    const summary = summarizeInsights(insights, items);

    expect(summary.totals.rawEntryCount).toBe(4);
    expect(summary.totals.snapshotCount).toBe(3);
    expect(summary.totals.trackedItemsCount).toBe(2);
    expect(summary.totals.views).toBe(3500);
    expect(summary.totals.likes).toBe(225);
    expect(summary.totals.comments).toBe(35);
    expect(summary.totals.shares).toBe(30);
    expect(summary.totals.saves).toBe(30);
    expect(summary.totals.watchTimeSeconds).toBe(27000);
    expect(summary.totals.followersGained).toBe(22);
    // (225 + 35 + 30 + 30) / 3500 * 100 = 320 / 3500 * 100 = 9.14
    expect(summary.totals.engagementRate).toBe(9.14);

    expect(summary.byPlatform).toHaveLength(3);
    expect(summary.byPlatform.map((p) => p.platform)).toEqual([
      "tiktok",
      "youtube",
      "instagram",
    ]);
    expect(summary.byPlatform[0]?.views).toBe(2000);
    expect(summary.byPlatform[0]?.engagementRate).toBe(10); // (150+20+25+5)/2000*100

    expect(summary.topItems).toHaveLength(2);
    expect(summary.topItems[0]?.contentItemId).toBe("ci_1");
    expect(summary.topItems[0]?.title).toBe("Blender Hero Loop");
    expect(summary.topItems[0]?.views).toBe(3000);
    expect(summary.topItems[0]?.platforms).toEqual(["youtube", "tiktok"]);
    expect(summary.topItems[1]?.contentItemId).toBe("ci_2");
  });

  it("returns zeroed totals and zero engagement rate for empty insights", () => {
    const summary = summarizeInsights([], []);
    expect(summary.totals.views).toBe(0);
    expect(summary.totals.engagementRate).toBe(0);
    expect(summary.byPlatform).toEqual([]);
    expect(summary.topItems).toEqual([]);
  });
});

describe("AI Content Studio - Social Insights Providers Registry", () => {
  it("registers all 6 platforms honestly as manual_only", async () => {
    const providers = listSocialInsightsProviders();
    expect(providers.map((p) => p.platform)).toEqual([...SOCIAL_PLATFORMS]);

    for (const platform of SOCIAL_PLATFORMS) {
      const provider = getSocialInsightsProvider(platform);
      expect(provider.status).toBe("manual_only");
      expect(provider.requiredEnvVars.length).toBeGreaterThan(0);
      expect(provider.source).toBe(`${platform}_api`);
      await expect(
        provider.fetchMetrics({
          contentItemId: "ci_1",
          externalPostId: "ext_1",
        }),
      ).resolves.toBeNull();
    }
  });
});

describe("Migration 0012_ai_content_studio.sql", () => {
  it("defines content_items, content_review_messages, content_insights, and indexes", async () => {
    const raw = await readFile(
      resolve(process.cwd(), "migrations/0012_ai_content_studio.sql"),
      "utf8",
    );
    const statements = splitSql(raw);
    expect(statements.length).toBe(12);
    expect(statements[0]).toMatch(/CREATE TABLE IF NOT EXISTS content_items/i);
    expect(statements[1]).toMatch(
      /CREATE TABLE IF NOT EXISTS content_review_messages/i,
    );
    expect(statements[2]).toMatch(/CREATE TABLE IF NOT EXISTS content_insights/i);
  });
});

describe("AI Content Studio - Attachment Validation", () => {
  it("parses valid inline text attachments and defaults role to reference", () => {
    const parsed = parseCreateAttachmentBody(
      {
        kind: "text",
        title: "  Scene 1 Prompt  ",
        textContent: "Cinematic slow push through neon alley",
        notes: "  Use 24fps  ",
      },
      "ci_123",
    );

    expect(parsed).toEqual({
      contentItemId: "ci_123",
      kind: "text",
      role: "reference",
      title: "Scene 1 Prompt",
      notes: "Use 24fps",
      textContent: "Cinematic slow push through neon alley",
      fileUrl: null,
      r2Key: null,
      fileName: null,
      contentType: null,
      sizeBytes: null,
    });
  });

  it("parses valid file attachments via relative media URL, https URL, or r2Key", () => {
    const withMediaPath = parseCreateAttachmentBody(
      {
        kind: "file",
        role: "model_3d",
        title: "Hero Bottle GLB",
        fileUrl: "/api/content/media?key=potencia-dashboard%2Fcontent%2Flawa%2Fbottle.glb",
        r2Key: "potencia-dashboard/content/lawa/bottle.glb",
        fileName: "bottle.glb",
        contentType: "model/gltf-binary",
        sizeBytes: 4096,
      },
      "ci_123",
    );

    expect(withMediaPath.role).toBe("model_3d");
    expect(withMediaPath.sizeBytes).toBe(4096);
    expect(withMediaPath.fileName).toBe("bottle.glb");

    const r2Only = parseCreateAttachmentBody(
      {
        kind: "file",
        role: "audio",
        title: "Voiceover Track",
        r2Key: "potencia-dashboard/content/lawa/vo.wav",
        sizeBytes: 0,
      },
      "ci_123",
    );
    expect(r2Only.fileUrl).toBeNull();
    expect(r2Only.r2Key).toBe("potencia-dashboard/content/lawa/vo.wav");
    expect(r2Only.sizeBytes).toBe(0);
  });

  it("rejects invalid attachment payloads with ContentValidationError", () => {
    expect(() =>
      parseCreateAttachmentBody({ title: "Missing kind", textContent: "abc" }, "ci_1"),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody(
        { kind: "text", role: "invalid", title: "Bad role", textContent: "abc" },
        "ci_1",
      ),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody(
        { kind: "text", title: "   ", textContent: "abc" },
        "ci_1",
      ),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody(
        { kind: "text", title: "a".repeat(201), textContent: "abc" },
        "ci_1",
      ),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody({ kind: "text", title: "Empty text" }, "ci_1"),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody(
        { kind: "text", title: "Too long", textContent: "x".repeat(100_001) },
        "ci_1",
      ),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody({ kind: "file", title: "Missing target" }, "ci_1"),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody(
        { kind: "file", title: "Bad URL", fileUrl: "ftp://example.com/a.mp3" },
        "ci_1",
      ),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody(
        { kind: "file", title: "Bad r2Key", r2Key: "../secret.glb" },
        "ci_1",
      ),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody(
        {
          kind: "file",
          title: "Negative size",
          fileUrl: "https://example.com/a.png",
          sizeBytes: -1,
        },
        "ci_1",
      ),
    ).toThrow(ContentValidationError);

    expect(() =>
      parseCreateAttachmentBody(
        {
          kind: "file",
          title: "Float size",
          fileUrl: "https://example.com/a.png",
          sizeBytes: 12.5,
        },
        "ci_1",
      ),
    ).toThrow(ContentValidationError);
  });
});

describe("Migration 0013_content_attachments.sql", () => {
  it("defines content_attachments table and item index", async () => {
    const raw = await readFile(
      resolve(process.cwd(), "migrations/0013_content_attachments.sql"),
      "utf8",
    );
    const statements = splitSql(raw);
    expect(statements.length).toBe(2);
    expect(statements[0]).toMatch(
      /CREATE TABLE IF NOT EXISTS content_attachments/i,
    );
    expect(statements[1]).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_content_attachments_item/i,
    );
  });
});
