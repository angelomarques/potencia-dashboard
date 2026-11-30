import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  loadProductionGraphForProject,
  VideoProductionError,
} from "@/lib/video-production/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ projectSlug: string }> };

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { projectSlug } = await ctx.params;
    const result = await loadProductionGraphForProject(projectSlug);
    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof VideoProductionError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
