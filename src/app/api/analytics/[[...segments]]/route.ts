import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  parseAccountDraft,
  parseAnalyticsQuery,
  parseContentItemDraft,
  parseIsoDate,
  parseProjectSlug,
  parseSnapshotDraft,
} from "@/lib/analytics/parse";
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
import {
  ANALYTICS_CONTENT_SORT_KEYS,
  AnalyticsError,
  CONTENT_TYPES,
  type AnalyticsContentSortKey,
  type ContentType,
  type SocialPlatform,
} from "@/lib/analytics/types";

export const dynamic = "force-dynamic";

function errorResponse(err: unknown) {
  if (err instanceof AnalyticsError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error(err);
  return NextResponse.json({ error: "Internal error" }, { status: 500 });
}

async function requireUser(): Promise<{ userId: string } | NextResponse> {
  const session = await getSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!analyticsStorageConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }
  return { userId: session.user.id };
}

function queryFrom(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  return parseAnalyticsQuery({
    platform: searchParams.get("platform"),
    projectSlug: searchParams.get("projectSlug") ?? searchParams.get("project"),
    accountId: searchParams.get("accountId") ?? searchParams.get("account"),
    range: searchParams.get("range"),
    asOf: searchParams.get("asOf"),
  });
}

function optionalPlatform(searchParams: URLSearchParams): SocialPlatform | undefined {
  const parsed = parseAnalyticsQuery({ platform: searchParams.get("platform") });
  return parsed.platform === "all" ? undefined : parsed.platform;
}

function optionalProjectSlug(searchParams: URLSearchParams): string | undefined {
  return (
    parseProjectSlug(searchParams.get("projectSlug") ?? searchParams.get("project")) ??
    undefined
  );
}

function optionalAccountId(searchParams: URLSearchParams): string | undefined {
  const raw = searchParams.get("accountId") ?? searchParams.get("account");
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function optionalContentType(searchParams: URLSearchParams): ContentType | undefined {
  const raw = searchParams.get("contentType")?.trim().toLowerCase();
  if (!raw || raw === "all") return undefined;
  if (!(CONTENT_TYPES as readonly string[]).includes(raw)) {
    throw new AnalyticsError(`Invalid contentType: ${raw}`, 400);
  }
  return raw as ContentType;
}

function optionalPositiveLimit(searchParams: URLSearchParams): number | undefined {
  const raw = searchParams.get("limit")?.trim();
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new AnalyticsError("Invalid limit: expected a positive integer", 400);
  }
  return parsed;
}

function optionalNonNegativeOffset(searchParams: URLSearchParams): number | undefined {
  const raw = searchParams.get("offset")?.trim();
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new AnalyticsError("Invalid offset: expected a non-negative integer", 400);
  }
  return parsed;
}

function optionalContentSortKey(
  searchParams: URLSearchParams,
): AnalyticsContentSortKey | undefined {
  const raw = searchParams.get("sortBy")?.trim();
  if (!raw) return undefined;
  if (!(ANALYTICS_CONTENT_SORT_KEYS as readonly string[]).includes(raw)) {
    throw new AnalyticsError(`Invalid sortBy: ${raw}`, 400);
  }
  return raw as AnalyticsContentSortKey;
}

function optionalSortDir(searchParams: URLSearchParams): "asc" | "desc" | undefined {
  const raw = searchParams.get("sortDir")?.trim().toLowerCase();
  if (!raw) return undefined;
  if (raw !== "asc" && raw !== "desc") {
    throw new AnalyticsError(`Invalid sortDir: ${raw}`, 400);
  }
  return raw;
}

async function readJson(request: NextRequest): Promise<unknown> {
  const raw = await request.text();
  if (!raw.trim()) {
    throw new AnalyticsError("Invalid JSON", 400);
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new AnalyticsError("Invalid JSON", 400);
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ segments?: string[] }> },
) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const segments = (await context.params).segments ?? [];
    const { searchParams } = request.nextUrl;

    if (segments.length === 0 || (segments.length === 1 && segments[0] === "overview")) {
      return NextResponse.json(
        await loadAnalyticsScreen(auth.userId, queryFrom(request)),
      );
    }

    if (segments.length === 1 && segments[0] === "accounts") {
      const activeParam = searchParams.get("activeOnly")?.trim().toLowerCase();
      const accounts = await listAccounts(auth.userId, {
        platform: optionalPlatform(searchParams),
        projectSlug: optionalProjectSlug(searchParams),
        activeOnly: activeParam === "true" || activeParam === "1",
      });
      return NextResponse.json({ accounts });
    }

    if (segments.length === 1 && segments[0] === "snapshots") {
      const startRaw = searchParams.get("startDate")?.trim();
      const endRaw = searchParams.get("endDate")?.trim();
      const snapshots = await listDailySnapshots(auth.userId, {
        accountId: optionalAccountId(searchParams),
        platform: optionalPlatform(searchParams),
        projectSlug: optionalProjectSlug(searchParams),
        startDate: startRaw ? parseIsoDate(startRaw, "startDate") : undefined,
        endDate: endRaw ? parseIsoDate(endRaw, "endDate") : undefined,
      });
      return NextResponse.json({ snapshots });
    }

    if (segments.length === 1 && segments[0] === "content") {
      if (searchParams.get("paginated") === "1" || searchParams.has("offset")) {
        const asOfRaw = searchParams.get("asOf")?.trim();
        const page = await listContentItemsPage(auth.userId, {
          accountId: optionalAccountId(searchParams),
          platform: optionalPlatform(searchParams),
          projectSlug: optionalProjectSlug(searchParams),
          contentType: optionalContentType(searchParams),
          asOf: asOfRaw ? parseIsoDate(asOfRaw, "asOf date") : undefined,
          search: searchParams.get("q")?.trim() || undefined,
          sortBy: optionalContentSortKey(searchParams),
          sortDir: optionalSortDir(searchParams),
          limit: optionalPositiveLimit(searchParams),
          offset: optionalNonNegativeOffset(searchParams),
        });
        return NextResponse.json({
          contentItems: page.items,
          rows: page.rows,
          total: page.total,
          hasMore: page.hasMore,
          nextOffset: page.nextOffset,
        });
      }

      const contentItems = await listContentItems(auth.userId, {
        accountId: optionalAccountId(searchParams),
        platform: optionalPlatform(searchParams),
        projectSlug: optionalProjectSlug(searchParams),
        contentType: optionalContentType(searchParams),
        limit: optionalPositiveLimit(searchParams),
      });
      return NextResponse.json({ contentItems });
    }

    return NextResponse.json({ error: "Route not found" }, { status: 404 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ segments?: string[] }> },
) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const segments = (await context.params).segments ?? [];
    if (segments.length !== 1) {
      return NextResponse.json({ error: "Route not found" }, { status: 404 });
    }

    const resource = segments[0];
    if (resource !== "accounts" && resource !== "snapshots" && resource !== "content") {
      return NextResponse.json({ error: "Route not found" }, { status: 404 });
    }

    const body = await readJson(request);

    if (resource === "accounts") {
      const account = await upsertAccount(auth.userId, parseAccountDraft(body));
      return NextResponse.json({ account }, { status: 201 });
    }

    if (resource === "snapshots") {
      const snapshot = await upsertDailySnapshot(auth.userId, parseSnapshotDraft(body));
      return NextResponse.json({ snapshot }, { status: 201 });
    }

    const contentItem = await upsertContentItem(auth.userId, parseContentItemDraft(body));
    return NextResponse.json({ contentItem }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ segments?: string[] }> },
) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const segments = (await context.params).segments ?? [];
    if (segments.length !== 2) {
      return NextResponse.json({ error: "Route not found" }, { status: 404 });
    }

    const [resource, id] = segments;
    if (resource === "accounts") {
      await deleteAccount(auth.userId, id);
      return NextResponse.json({ ok: true });
    }
    if (resource === "snapshots") {
      await deleteDailySnapshot(auth.userId, id);
      return NextResponse.json({ ok: true });
    }
    if (resource === "content") {
      await deleteContentItem(auth.userId, id);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Route not found" }, { status: 404 });
  } catch (err) {
    return errorResponse(err);
  }
}
