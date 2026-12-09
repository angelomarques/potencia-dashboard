import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  addInsight,
  contentStorageConfigured,
  getContentItemById,
  listInsights,
} from "@/lib/content/repo";
import {
  parseJsonObject,
  validateCreateInsightBody,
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

    const insights = await listInsights({ contentItemId: id });
    return NextResponse.json({ insights });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to list content insights");
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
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
    const input = validateCreateInsightBody(id, body);
    const insight = await addInsight(input, session.user.id);

    return NextResponse.json({ insight }, { status: 201 });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to add content insight");
  }
}
