import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { cmsErrorResponse } from "@/lib/cms/api-helpers";
import {
  cmsStorageConfigured,
  deleteArticle,
  getArticleById,
  listArticleLinks,
  updateArticle,
} from "@/lib/cms/repo";
import {
  parseCmsJsonObject,
  validateUpdateCmsArticleBody,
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
    return NextResponse.json({ article, links });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to load CMS article");
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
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
    const patch = validateUpdateCmsArticleBody(body);
    const article = await updateArticle(id, patch);

    return NextResponse.json({ article });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to update CMS article");
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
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
    const deleted = await deleteArticle(id);
    if (!deleted) {
      return NextResponse.json({ error: "Article not found" }, { status: 404 });
    }

    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to delete CMS article");
  }
}
