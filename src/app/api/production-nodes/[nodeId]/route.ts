import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  patchProductionNode,
  VideoProductionError,
} from "@/lib/video-production/service";
import { parseProductionNodeStatus } from "@/lib/video-production/graph";
import type { ProductionNodeStatus } from "@/lib/video-production/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ nodeId: string }> };

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { nodeId } = await ctx.params;
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    let status: ProductionNodeStatus | undefined;
    if (body.status !== undefined) {
      const parsed = parseProductionNodeStatus(body.status);
      if (!parsed) {
        return NextResponse.json({ error: "Invalid status" }, { status: 400 });
      }
      status = parsed;
    }
    const notes =
      body.notes === undefined
        ? undefined
        : body.notes === null
          ? null
          : typeof body.notes === "string"
            ? body.notes
            : undefined;
    if (body.notes !== undefined && notes === undefined) {
      return NextResponse.json({ error: "Invalid notes" }, { status: 400 });
    }
    const node = await patchProductionNode(nodeId, { status, notes });
    return NextResponse.json({ node });
  } catch (error: unknown) {
    if (error instanceof VideoProductionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
