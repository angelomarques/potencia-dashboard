import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  deleteContentSkill,
  getContentSkill,
  updateContentSkillById,
} from "@/lib/content/repo";
import {
  parseJsonObject,
  validateUpdateContentSkillBody,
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
    const skill = await getContentSkill({ id });
    if (!skill) {
      return NextResponse.json(
        { error: "Content skill not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ skill });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to load content skill");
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
    const patch = validateUpdateContentSkillBody(body);

    const skill = await updateContentSkillById(id, patch);
    return NextResponse.json({ skill });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to update content skill");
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
    const deleted = await deleteContentSkill({ id });
    if (!deleted) {
      return NextResponse.json(
        { error: "Content skill not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ deleted: true, id: deleted.id });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to delete content skill");
  }
}
