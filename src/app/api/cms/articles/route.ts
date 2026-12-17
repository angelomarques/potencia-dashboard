import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  cmsErrorResponse,
  parseCmsBooleanFilter,
  parseCmsEnumFilter,
  parseCmsIntParam,
} from "@/lib/cms/api-helpers";
import {
  cmsStorageConfigured,
  createArticle,
  listArticles,
  listAvailableCmsProjects,
} from "@/lib/cms/repo";
import { isValidCmsArticleStatus } from "@/lib/cms/types";
import {
  parseCmsJsonObject,
  validateCreateCmsArticleBody,
} from "@/lib/cms/validation";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const projects = await listAvailableCmsProjects();
    if (!cmsStorageConfigured()) {
      return NextResponse.json({
        articles: [],
        projects,
        storageConfigured: false,
      });
    }

    const { searchParams } = request.nextUrl;
    const rawProjectSlug = searchParams.get("projectSlug")?.trim();
    const projectSlug =
      rawProjectSlug && rawProjectSlug !== "all" ? rawProjectSlug : undefined;

    const status = parseCmsEnumFilter(
      searchParams.get("status"),
      isValidCmsArticleStatus,
      "status",
    );
    const locale = searchParams.get("locale")?.trim() || undefined;
    const category = searchParams.get("category")?.trim() || undefined;
    const tag = searchParams.get("tag")?.trim() || undefined;
    const featured = parseCmsBooleanFilter(
      searchParams.get("featured"),
      "featured",
    );
    const search = searchParams.get("search")?.trim() || undefined;
    const limit = parseCmsIntParam(searchParams.get("limit"), "limit", {
      min: 1,
      max: 200,
    });
    const offset = parseCmsIntParam(searchParams.get("offset"), "offset", {
      min: 0,
      max: 100_000,
    });

    const articles = await listArticles({
      projectSlug,
      status,
      locale,
      category,
      tag,
      featured,
      search,
      limit,
      offset,
    });

    return NextResponse.json({
      articles,
      projects,
      storageConfigured: true,
    });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to list CMS articles");
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!cmsStorageConfigured()) {
      return NextResponse.json(
        { error: "Database storage is not configured" },
        { status: 503 },
      );
    }

    const body = await parseCmsJsonObject(request);
    const input = validateCreateCmsArticleBody(body);
    const article = await createArticle(input, session.user.id);

    return NextResponse.json({ article }, { status: 201 });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to create CMS article");
  }
}
