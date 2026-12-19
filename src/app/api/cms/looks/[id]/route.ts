import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { cmsErrorResponse } from "@/lib/cms/api-helpers";
import {
  deleteLook,
  getLookById,
  updateLook,
} from "@/lib/cms/looks-repo";
import { cmsStorageConfigured } from "@/lib/cms/repo";
import {
  parseCmsJsonObject,
  validateUpdateCmsLookBody,
} from "@/lib/cms/validation";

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

    if (!cmsStorageConfigured()) {
      return NextResponse.json(
        { error: "Database storage is not configured" },
        { status: 503 },
      );
    }

    const { id } = await context.params;
    const look = await getLookById(id);
    if (!look) {
      return NextResponse.json({ error: "Look not found" }, { status: 404 });
    }

    return NextResponse.json({ look });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to load CMS look");
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!cmsStorageConfigured()) {
      return NextResponse.json(
        { error: "Database storage is not configured" },
        { status: 503 },
      );
    }

    const { id } = await context.params;
    const body = await parseCmsJsonObject(request);
    const patch = validateUpdateCmsLookBody(body);
    const look = await updateLook(id, patch);

    return NextResponse.json({ look });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to update CMS look");
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!cmsStorageConfigured()) {
      return NextResponse.json(
        { error: "Database storage is not configured" },
        { status: 503 },
      );
    }

    const { id } = await context.params;
    const deleted = await deleteLook(id);
    if (!deleted) {
      return NextResponse.json({ error: "Look not found" }, { status: 404 });
    }

    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return cmsErrorResponse(error, "Failed to delete CMS look");
  }
}
