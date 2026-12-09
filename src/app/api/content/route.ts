import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  contentErrorResponse,
  parseEnumFilter,
  parseHasOpenFixesFilter,
} from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  createContentItem,
  listAvailableContentProjects,
  listContentItems,
} from "@/lib/content/repo";
import {
  isValidContentStatus,
  isValidMediaType,
  isValidSocialPlatform,
} from "@/lib/content/types";
import {
  parseJsonObject,
  validateCreateContentBody,
} from "@/lib/content/validation";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const projects = await listAvailableContentProjects();
    if (!contentStorageConfigured()) {
      return NextResponse.json({
        items: [],
        projects,
        storageConfigured: false,
      });
    }

    const { searchParams } = request.nextUrl;
    const rawProjectSlug = searchParams.get("projectSlug")?.trim();
    const projectSlug =
      rawProjectSlug && rawProjectSlug !== "all" ? rawProjectSlug : undefined;

    const status = parseEnumFilter(
      searchParams.get("status"),
      isValidContentStatus,
      "status",
    );
    const platform = parseEnumFilter(
      searchParams.get("platform"),
      isValidSocialPlatform,
      "platform",
    );
    const mediaType = parseEnumFilter(
      searchParams.get("mediaType"),
      isValidMediaType,
      "mediaType",
    );
    const hasOpenFixes = parseHasOpenFixesFilter(
      searchParams.get("hasOpenFixes"),
    );
    const search = searchParams.get("search")?.trim() || undefined;

    const items = await listContentItems({
      projectSlug,
      status,
      platform,
      mediaType,
      hasOpenFixes,
      search,
    });

    return NextResponse.json({
      items,
      projects,
      storageConfigured: true,
    });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to list content items");
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!contentStorageConfigured()) {
      return NextResponse.json(
        { error: "Database storage is not configured" },
        { status: 503 },
      );
    }

    const body = await parseJsonObject(request);
    const input = validateCreateContentBody(body);
    const item = await createContentItem(input, session.user.id);

    return NextResponse.json({ item }, { status: 201 });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to create content item");
  }
}
