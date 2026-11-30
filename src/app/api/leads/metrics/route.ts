import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  leadsStorageConfigured,
  listAllOutreachLogs,
  listLeads,
} from "@/lib/leads/repo";
import {
  computeLeadsReport,
  leadOutreachMetricsFromReport,
} from "@/lib/leads/report";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!leadsStorageConfigured()) {
      return NextResponse.json({
        storageConfigured: false,
        metrics: leadOutreachMetricsFromReport(computeLeadsReport([], [])),
      });
    }

    const [leads, logs] = await Promise.all([
      listLeads(),
      listAllOutreachLogs(),
    ]);
    const metrics = leadOutreachMetricsFromReport(
      computeLeadsReport(leads, logs),
    );

    return NextResponse.json({
      storageConfigured: true,
      metrics,
    });
  } catch (error: unknown) {
    console.error("Failed to load lead outreach metrics:", error);
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
