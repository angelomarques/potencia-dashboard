import { type NextRequest } from "next/server";
import { cmsErrorResponse } from "@/lib/cms/api-helpers";
import { getPublicLookBySlug } from "@/lib/cms/looks-repo";
import { cmsStorageConfigured } from "@/lib/cms/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC_CACHE_CONTROL =
  "public, s-maxage=30, stale-while-revalidate=300";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
): Promise<Response> {
  if (!cmsStorageConfigured()) {
    return Response.json(
      { error: "CMS storage is not configured" },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  try {
    const { slug } = await context.params;
    const projectSlug =
      request.nextUrl.searchParams.get("projectSlug")?.trim() || undefined;
    const look = await getPublicLookBySlug(slug, projectSlug);

    if (!look) {
      return Response.json(
        { error: "Look not found" },
        {
          status: 404,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    return Response.json(
      { look },
      {
        status: 200,
        headers: {
          "Cache-Control": PUBLIC_CACHE_CONTROL,
        },
      },
    );
  } catch (error: unknown) {
    return cmsErrorResponse(error, "[cms/public/looks] failed to load look", {
      "Cache-Control": "no-store",
    });
  }
}
