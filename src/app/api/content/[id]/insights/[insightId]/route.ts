import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  deleteInsight,
  listInsights,
} from "@/lib/content/repo";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; insightId: string }>;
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

    const { id, insightId } = await context.params;
    const existing = await listInsights({ contentItemId: id });
    if (!existing.some((ins) => ins.id === insightId)) {
      return NextResponse.json({ error: "Insight not found" }, { status: 404 });
    }

    const deleted = await deleteInsight(insightId);
    if (!deleted) {
      return NextResponse.json({ error: "Insight not found" }, { status: 404 });
    }

    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to delete insight");
  }
}
