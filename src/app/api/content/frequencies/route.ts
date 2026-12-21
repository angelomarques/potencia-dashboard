import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  listAvailableContentProjects,
  listProjectPostingFrequencies,
  upsertProjectPostingFrequency,
} from "@/lib/content/repo";
import {
  parseJsonObject,
  validateUpsertPostingFrequencyBody,
} from "@/lib/content/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const storageConfigured = contentStorageConfigured();
    const [frequencies, projects] = await Promise.all([
      listProjectPostingFrequencies(),
      listAvailableContentProjects(),
    ]);

    return NextResponse.json({
      frequencies,
      projects,
      storageConfigured,
    });
  } catch (error: unknown) {
    return contentErrorResponse(
      error,
      "Failed to list project posting frequencies",
    );
  }
}

export async function PUT(request: NextRequest) {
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

    const body = await parseJsonObject(request);
    const input = validateUpsertPostingFrequencyBody(body);
    const frequency = await upsertProjectPostingFrequency(
      input,
      session.user.id,
    );
    const frequencies = await listProjectPostingFrequencies();

    return NextResponse.json({
      frequency,
      frequencies,
    });
  } catch (error: unknown) {
    return contentErrorResponse(
      error,
      "Failed to update project posting frequency",
    );
  }
}
