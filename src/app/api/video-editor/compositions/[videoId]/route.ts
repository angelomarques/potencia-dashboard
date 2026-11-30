import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { CompositionError } from "@/lib/video-editor/composition";
import {
  saveComposition,
  VideoProductionError,
} from "@/lib/video-production/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ videoId: string }> };

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { videoId } = await ctx.params;
    const body = await request.json().catch(() => null);
    const composition = await saveComposition(videoId, body);
    return NextResponse.json({ composition });
  } catch (error: unknown) {
    if (error instanceof VideoProductionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof CompositionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
