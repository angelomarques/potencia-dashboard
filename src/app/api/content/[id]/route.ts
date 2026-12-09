import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  deleteContentItem,
  getContentItemById,
  listContentAttachments,
  listInsights,
  listReviewMessages,
  updateContentItem,
} from "@/lib/content/repo";
import {
  parseJsonObject,
  validateUpdateContentBody,
} from "@/lib/content/validation";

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

    if (!contentStorageConfigured()) {
      return NextResponse.json(
        { error: "Database storage is not configured" },
        { status: 503 },
      );
    }

    const { id } = await context.params;
    const item = await getContentItemById(id);
    if (!item) {
      return NextResponse.json(
        { error: "Content item not found" },
        { status: 404 },
      );
    }

    const [messages, insights, attachments] = await Promise.all([
      listReviewMessages(id),
      listInsights({ contentItemId: id }),
      listContentAttachments(id),
    ]);

    return NextResponse.json({ item, messages, insights, attachments });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to load content item");
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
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

    const { id } = await context.params;
    const body = await parseJsonObject(request);
    const patch = validateUpdateContentBody(body);

    const item = await updateContentItem(id, patch);
    return NextResponse.json({ item });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to update content item");
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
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

    const { id } = await context.params;
    const deleted = await deleteContentItem(id);
    if (!deleted) {
      return NextResponse.json(
        { error: "Content item not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to delete content item");
  }
}
