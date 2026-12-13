import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  getCardAttachmentForContent,
  KanbanAttachmentError,
} from "@/lib/kanban/attachments";
import { authenticateKanbanMcpRequest } from "@/lib/kanban/mcp/tokens";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; attachmentId: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await getSession();
    if (!session) {
      const mcpAuth = await authenticateKanbanMcpRequest(
        request.headers.get("authorization"),
      );
      if (!mcpAuth.ok) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const { id, attachmentId } = await params;
    const result = await getCardAttachmentForContent(id, attachmentId);

    if (result.presignedUrl) {
      return NextResponse.redirect(result.presignedUrl, {
        status: 302,
        headers: {
          "Cache-Control": "private, max-age=300",
        },
      });
    }

    if (result.bytes) {
      const total = result.bytes.length;
      const rangeHeader = request.headers.get("range");
      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
        if (match) {
          const start = match[1] ? Number.parseInt(match[1], 10) : 0;
          const end = match[2]
            ? Math.min(Number.parseInt(match[2], 10), total - 1)
            : total - 1;
          if (!Number.isNaN(start) && !Number.isNaN(end) && start <= end && start < total) {
            const chunk = result.bytes.subarray(start, end + 1);
            return new NextResponse(new Uint8Array(chunk), {
              status: 206,
              headers: {
                "Content-Type": result.attachment.mime_type,
                "Content-Range": `bytes ${start}-${end}/${total}`,
                "Accept-Ranges": "bytes",
                "Content-Length": String(chunk.length),
                "Cache-Control": "private, max-age=300",
              },
            });
          }
        }
      }

      return new NextResponse(new Uint8Array(result.bytes), {
        status: 200,
        headers: {
          "Content-Type": result.attachment.mime_type,
          "Content-Length": String(total),
          "Accept-Ranges": "bytes",
          "Cache-Control": "private, max-age=300",
        },
      });
    }

    return NextResponse.json(
      { error: "Attachment content unavailable" },
      { status: 503 },
    );
  } catch (error: unknown) {
    if (error instanceof KanbanAttachmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
