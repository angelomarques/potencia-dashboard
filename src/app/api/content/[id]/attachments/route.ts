import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse, parseEnumFilter } from "@/lib/content/api-helpers";
import {
  addContentAttachment,
  contentStorageConfigured,
  getContentItemById,
  listContentAttachments,
} from "@/lib/content/repo";
import {
  isValidAttachmentKind,
  isValidAttachmentRole,
} from "@/lib/content/types";
import {
  parseCreateAttachmentBody,
  parseJsonObject,
} from "@/lib/content/validation";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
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

    const { searchParams } = request.nextUrl;
    const kind = parseEnumFilter(
      searchParams.get("kind"),
      isValidAttachmentKind,
      "kind",
    );
    const role = parseEnumFilter(
      searchParams.get("role"),
      isValidAttachmentRole,
      "role",
    );

    const attachments = await listContentAttachments(id, { kind, role });
    return NextResponse.json({ attachments });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to list content attachments");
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
    const item = await getContentItemById(id);
    if (!item) {
      return NextResponse.json(
        { error: "Content item not found" },
        { status: 404 },
      );
    }

    const body = await parseJsonObject(request);
    const input = parseCreateAttachmentBody(body, id);
    const attachment = await addContentAttachment(input, session.user.id);

    return NextResponse.json({ attachment }, { status: 201 });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to add content attachment");
  }
}
