import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  KanbanAttachmentError,
  listCardAttachments,
  normalizeStage,
  registerCardAttachment,
  uploadCardAttachmentBuffer,
} from "@/lib/kanban/attachments";
import type { CardAttachmentStage } from "@/types/kanban";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const rawStage = request.nextUrl.searchParams.get("stage");
    const stage: CardAttachmentStage | undefined = rawStage
      ? normalizeStage(rawStage)
      : undefined;

    const attachments = await listCardAttachments(id, { stage });
    return NextResponse.json({ attachments });
  } catch (error: unknown) {
    if (error instanceof KanbanAttachmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "file is required" }, { status: 400 });
      }
      const rawStage = form.get("stage");
      const rawCaption = form.get("caption");
      const stage = normalizeStage(
        typeof rawStage === "string" && rawStage.trim() ? rawStage : "report",
      );
      const caption = typeof rawCaption === "string" ? rawCaption : null;
      const buffer = Buffer.from(await file.arrayBuffer());

      const attachment = await uploadCardAttachmentBuffer({
        cardId: id,
        filename: file.name || "attachment",
        mimeType: file.type,
        buffer,
        stage,
        caption,
        uploadedBy: session.user?.id ?? null,
        uploadedByRole: "user",
      });

      return NextResponse.json({ attachment }, { status: 201 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const { uploadKey, filename, mimeType, stage, caption } = body as {
      uploadKey?: string;
      filename?: string;
      mimeType?: string;
      stage?: string;
      caption?: string | null;
    };

    if (!uploadKey || typeof uploadKey !== "string") {
      return NextResponse.json(
        { error: "uploadKey is required" },
        { status: 400 },
      );
    }
    if (!filename || typeof filename !== "string") {
      return NextResponse.json(
        { error: "filename is required" },
        { status: 400 },
      );
    }

    const attachment = await registerCardAttachment({
      cardId: id,
      uploadKey,
      filename,
      mimeType,
      stage: normalizeStage(stage ?? "report"),
      caption: caption ?? null,
      uploadedBy: session.user?.id ?? null,
      uploadedByRole: "user",
    });

    return NextResponse.json({ attachment }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof KanbanAttachmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
