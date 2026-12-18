import { type NextRequest } from "next/server";
import { cmsErrorResponse } from "@/lib/cms/api-helpers";
import { cmsStorageConfigured, getPublicArticleBySlug } from "@/lib/cms/repo";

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
    const article = await getPublicArticleBySlug(slug, projectSlug);

    if (!article) {
      return Response.json(
        { error: "Article not found" },
        {
          status: 404,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    return Response.json(
      { article },
      {
        status: 200,
        headers: {
          "Cache-Control": PUBLIC_CACHE_CONTROL,
        },
      },
    );
  } catch (error: unknown) {
    return cmsErrorResponse(error, "[cms/public] failed to load article", {
      "Cache-Control": "no-store",
    });
  }
}
