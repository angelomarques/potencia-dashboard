import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import { buildScheduleCalendar } from "@/lib/content/calendar";
import {
  contentStorageConfigured,
  listAvailableContentProjects,
  listContentItems,
  listProjectPostingFrequencies,
} from "@/lib/content/repo";
import { validateCalendarQuery } from "@/lib/content/validation";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const rawProjectSlug = searchParams.get("projectSlug")?.trim();
    const projectSlug =
      rawProjectSlug && rawProjectSlug !== "all" ? rawProjectSlug : undefined;

    const { startDate, endDate, dailyTarget } = validateCalendarQuery({
      startDate: searchParams.get("startDate"),
      endDate: searchParams.get("endDate"),
      dailyTarget: searchParams.get("dailyTarget"),
    });

    const storageConfigured = contentStorageConfigured();
    const [frequencies, projects, items] = await Promise.all([
      listProjectPostingFrequencies(projectSlug),
      listAvailableContentProjects(),
      storageConfigured ? listContentItems({ projectSlug }) : Promise.resolve([]),
    ]);

    const projectNames: Record<string, string> = {};
    for (const project of projects) {
      projectNames[project.slug] = project.name;
    }

    const calendar = buildScheduleCalendar({
      items,
      startDate,
      endDate,
      dailyTarget,
      projectFrequencies: frequencies,
      projectNames,
    });

    return NextResponse.json({
      calendar,
      frequencies,
      storageConfigured,
    });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to build content calendar");
  }
}
