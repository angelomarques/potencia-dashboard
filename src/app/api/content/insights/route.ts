import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  contentErrorResponse,
  parseEnumFilter,
} from "@/lib/content/api-helpers";
import { summarizeInsights } from "@/lib/content/insights";
import { listSocialInsightsProviders } from "@/lib/content/providers";
import {
  contentStorageConfigured,
  listContentItems,
  listInsights,
} from "@/lib/content/repo";
import { isValidSocialPlatform } from "@/lib/content/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const rawProjectSlug = searchParams.get("projectSlug")?.trim();
    const projectSlug =
      rawProjectSlug && rawProjectSlug !== "all" ? rawProjectSlug : undefined;
    const platform = parseEnumFilter(
      searchParams.get("platform"),
      isValidSocialPlatform,
      "platform",
    );

    const providers = listSocialInsightsProviders();

    if (!contentStorageConfigured()) {
      return NextResponse.json({
        insights: [],
        summary: summarizeInsights([], []),
        providers,
        storageConfigured: false,
      });
    }

    const [items, insights] = await Promise.all([
      listContentItems({ projectSlug }),
      listInsights({ projectSlug, platform }),
    ]);

    const summary = summarizeInsights(insights, items);

    return NextResponse.json({
      insights,
      summary,
      providers,
      storageConfigured: true,
    });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to load content insights");
  }
}
