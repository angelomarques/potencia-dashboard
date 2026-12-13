import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  addReviewMessage,
  contentStorageConfigured,
  getContentItemById,
  listReviewMessages,
} from "@/lib/content/repo";
import {
  parseJsonObject,
  validateCreateReviewMessageBody,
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

    const messages = await listReviewMessages(id);
    return NextResponse.json({ messages });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to list review messages");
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
    const fallbackAuthor =
      session.user.name || session.user.email || session.user.id || "User";
    const validated = validateCreateReviewMessageBody(body, fallbackAuthor);

    const result = await addReviewMessage(
      {
        contentItemId: id,
        authorType: validated.authorType,
        authorName: validated.authorName,
        kind: validated.kind,
        body: validated.body,
        clipStartSec: validated.clipStartSec,
        clipEndSec: validated.clipEndSec,
        clipLabel: validated.clipLabel,
        autoTransitionStatus: validated.autoTransitionStatus,
      },
      session.user.id,
    );

    return NextResponse.json(
      { message: result.message, item: result.item },
      { status: 201 },
    );
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to add review message");
  }
}
