import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  deleteCardAttachment,
  KanbanAttachmentError,
  normalizeStage,
  updateCardAttachment,
} from "@/lib/kanban/attachments";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; attachmentId: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id, attachmentId } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const { caption, stage } = body as {
      caption?: string | null;
      stage?: string;
    };

    const attachment = await updateCardAttachment({
      cardId: id,
      attachmentId,
      ...(caption !== undefined ? { caption } : {}),
      ...(stage !== undefined ? { stage: normalizeStage(stage) } : {}),
    });

    return NextResponse.json({ attachment });
  } catch (error: unknown) {
    if (error instanceof KanbanAttachmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id, attachmentId } = await params;
    const deleted = await deleteCardAttachment(id, attachmentId);
    return NextResponse.json({ success: true, ...deleted });
  } catch (error: unknown) {
    if (error instanceof KanbanAttachmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
