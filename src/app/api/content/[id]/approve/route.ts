import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import { contentStorageConfigured } from "@/lib/content/repo";
import { approveStudioVideo } from "@/lib/content/studio-feed-server";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_request: NextRequest, context: RouteContext) {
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
    const authorName =
      session.user.name || session.user.email || session.user.id || "User";
    const result = await approveStudioVideo({
      contentItemId: id,
      userId: session.user.id,
      authorName,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to approve studio video");
  }
}
