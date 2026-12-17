import { type NextRequest } from "next/server";
import {
  cmsErrorResponse,
  parseCmsBooleanFilter,
  parseCmsIntParam,
} from "@/lib/cms/api-helpers";
import { cmsStorageConfigured, listPublicArticles } from "@/lib/cms/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC_CACHE_CONTROL =
  "public, s-maxage=30, stale-while-revalidate=300";

export async function GET(request: NextRequest): Promise<Response> {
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
    const { searchParams } = request.nextUrl;
    const rawProjectSlug = searchParams.get("projectSlug")?.trim();
    const projectSlug =
      rawProjectSlug && rawProjectSlug !== "all" ? rawProjectSlug : undefined;
    const locale = searchParams.get("locale")?.trim() || undefined;
    const category = searchParams.get("category")?.trim() || undefined;
    const tag = searchParams.get("tag")?.trim() || undefined;
    const featured = parseCmsBooleanFilter(
      searchParams.get("featured"),
      "featured",
    );
    const limit = parseCmsIntParam(searchParams.get("limit"), "limit", {
      min: 1,
      max: 100,
    });
    const offset = parseCmsIntParam(searchParams.get("offset"), "offset", {
      min: 0,
      max: 100_000,
    });

    const articles = await listPublicArticles({
      projectSlug,
      locale,
      category,
      tag,
      featured,
      limit,
      offset,
    });

    return Response.json(
      { articles },
      {
        status: 200,
        headers: {
          "Cache-Control": PUBLIC_CACHE_CONTROL,
        },
      },
    );
  } catch (error: unknown) {
    return cmsErrorResponse(error, "[cms/public] failed to list articles", {
      "Cache-Control": "no-store",
    });
  }
}
