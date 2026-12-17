import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  deleteContentFormat,
  getContentFormat,
  listContentSkillsBySlugs,
  updateContentFormatById,
} from "@/lib/content/repo";
import {
  parseJsonObject,
  validateUpdateContentFormatBody,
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
    const format = await getContentFormat({ id });
    if (!format) {
      return NextResponse.json(
        { error: "Content format not found" },
        { status: 404 },
      );
    }

    const skillRecords = await listContentSkillsBySlugs(format.skills);
    return NextResponse.json({ format, skillRecords });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to load content format");
  }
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

    const { id } = await context.params;
    const body = await parseJsonObject(request);
    const patch = validateUpdateContentFormatBody(body);

    const format = await updateContentFormatById(id, patch);
    return NextResponse.json({ format });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to update content format");
  }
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

    const { id } = await context.params;
    const deleted = await deleteContentFormat({ id });
    if (!deleted) {
      return NextResponse.json(
        { error: "Content format not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ deleted: true, id: deleted.id });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to delete content format");
  }
}
