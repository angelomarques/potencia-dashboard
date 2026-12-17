import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { cmsErrorResponse } from "@/lib/cms/api-helpers";
import {
  cmsStorageConfigured,
  unlinkContentItemFromArticle,
} from "@/lib/cms/repo";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; contentItemId: string }>;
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

    const { id, contentItemId } = await context.params;
    const deleted = await unlinkContentItemFromArticle(id, contentItemId);
    if (!deleted) {
      return NextResponse.json(
        { error: "Content link not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to unlink Content Studio item");
  }
}
