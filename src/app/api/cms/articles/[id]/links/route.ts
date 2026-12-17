import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { cmsErrorResponse } from "@/lib/cms/api-helpers";
import {
  cmsStorageConfigured,
  createStudioItemFromArticle,
  getArticleById,
  linkContentItemToArticle,
  listArticleLinks,
} from "@/lib/cms/repo";
import {
  parseCmsJsonObject,
  validateCreateCmsLinkBody,
} from "@/lib/cms/validation";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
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

    const { id } = await context.params;
    const article = await getArticleById(id);
    if (!article) {
      return NextResponse.json({ error: "Article not found" }, { status: 404 });
    }

    const links = await listArticleLinks(id);
    return NextResponse.json({ links });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to load CMS article links");
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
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

    const { id } = await context.params;
    const body = await parseCmsJsonObject(request);
    const parsed = validateCreateCmsLinkBody(body);

    if (parsed.mode === "create") {
      const result = await createStudioItemFromArticle(
        id,
        {
          title: parsed.title,
          mediaType: parsed.mediaType,
          generatorTool: parsed.generatorTool,
          targetPlatforms: parsed.targetPlatforms,
          relationType: parsed.relationType,
          caption: parsed.caption,
          sourcePrompt: parsed.sourcePrompt,
        },
        session.user.id,
      );
      return NextResponse.json(result, { status: 201 });
    }

    const link = await linkContentItemToArticle({
      articleId: id,
      contentItemId: parsed.contentItemId,
      relationType: parsed.relationType,
    });
    return NextResponse.json({ link }, { status: 201 });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to link Content Studio item");
  }
}
