import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  contentErrorResponse,
  parseEnumFilter,
} from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  listAvailableContentProjects,
} from "@/lib/content/repo";
import {
  isValidStudioFeedFilter,
  type StudioFeedFilter,
} from "@/lib/content/studio-feed";
import { getStudioFeed } from "@/lib/content/studio-feed-server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const rawFilter = searchParams.get("filter");
    const parsedFilter = parseEnumFilter(
      rawFilter,
      isValidStudioFeedFilter,
      "filter",
    );
    const filter: StudioFeedFilter =
      rawFilter?.trim() === "all" ? "all" : (parsedFilter ?? "review");

    const rawProjectSlug = searchParams.get("projectSlug")?.trim();
    const projectSlug =
      rawProjectSlug && rawProjectSlug !== "all" ? rawProjectSlug : undefined;

    if (!contentStorageConfigured()) {
      return NextResponse.json({
        items: [],
        projects: await listAvailableContentProjects(),
        queueStats: null,
        storageConfigured: false,
      });
    }

    const feed = await getStudioFeed({ filter, projectSlug });
    return NextResponse.json(feed);
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to load studio feed");
  }
}
