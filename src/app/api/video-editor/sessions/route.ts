import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  openEditorSession,
  VideoProductionError,
} from "@/lib/video-production/service";
import { CompositionError } from "@/lib/video-editor/composition";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const nodeId = typeof body.nodeId === "string" ? body.nodeId : "";
    if (!nodeId) {
      return NextResponse.json({ error: "nodeId is required" }, { status: 400 });
    }
    const result = await openEditorSession(nodeId);
    return NextResponse.json(result);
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
