import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  leadsStorageConfigured,
  listOutreachLogsPage,
} from "@/lib/leads/repo";
import {
  LEAD_LOGS_PAGE_SIZE,
  parsePageLimit,
  parsePageOffset,
} from "@/lib/leads/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!leadsStorageConfigured()) {
      return NextResponse.json({
        storageConfigured: false,
        logs: [],
        total: 0,
        hasMore: false,
        nextOffset: null,
      });
    }

    const { searchParams } = request.nextUrl;
    const rawProject = searchParams.get("project") ?? undefined;
    const projectSlug =
      rawProject && rawProject !== "all" ? rawProject : undefined;
    const limit = parsePageLimit(
      searchParams.get("limit"),
      LEAD_LOGS_PAGE_SIZE,
    );
    const offset = parsePageOffset(searchParams.get("offset"));

    const page = await listOutreachLogsPage({
      projectSlug,
      limit,
      offset,
    });

    return NextResponse.json({
      storageConfigured: true,
      logs: page.logs,
      total: page.total,
      hasMore: page.hasMore,
      nextOffset: page.nextOffset,
    });
  } catch (error: unknown) {
    console.error("Failed to list outreach logs:", error);
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
