import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import { contentStorageConfigured } from "@/lib/content/repo";
import { requestStudioVideoChanges } from "@/lib/content/studio-feed-server";
import { parseJsonObject } from "@/lib/content/validation";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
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
    const authorName =
      session.user.name || session.user.email || session.user.id || "User";

    const result = await requestStudioVideoChanges({
      contentItemId: id,
      userId: session.user.id,
      authorName,
      changes: body.changes as string,
      clipStartSec:
        body.clipStartSec === undefined
          ? null
          : (body.clipStartSec as number | null),
      clipEndSec:
        body.clipEndSec === undefined
          ? null
          : (body.clipEndSec as number | null),
      clips:
        body.clips === undefined
          ? undefined
          : (body.clips as Array<{
              startSec: number;
              endSec: number;
              label?: string | null;
            }> | null),
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to request studio video changes");
  }
}
