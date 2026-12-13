import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  listReviewMessages,
  resolveReviewMessage,
} from "@/lib/content/repo";
import { parseJsonObject } from "@/lib/content/validation";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; messageId: string }>;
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

    const { id, messageId } = await context.params;
    const body = await parseJsonObject(request);
    if (typeof body.resolved !== "boolean") {
      return NextResponse.json(
        { error: "resolved boolean is required" },
        { status: 400 },
      );
    }

    const existingMessages = await listReviewMessages(id);
    if (!existingMessages.some((m) => m.id === messageId)) {
      return NextResponse.json(
        { error: "Review message not found" },
        { status: 404 },
      );
    }

    const resolvedBy =
      session.user.name || session.user.email || session.user.id || "User";
    const message = await resolveReviewMessage(messageId, {
      resolved: body.resolved,
      resolvedBy,
    });

    return NextResponse.json({ message });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to resolve review message");
  }
}
