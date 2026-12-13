import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import { buildScheduleCalendar } from "@/lib/content/calendar";
import {
  contentStorageConfigured,
  listContentItems,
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

    if (!contentStorageConfigured()) {
      return NextResponse.json({
        calendar: buildScheduleCalendar({
          items: [],
          startDate,
          endDate,
          dailyTarget,
        }),
        storageConfigured: false,
      });
    }

    const items = await listContentItems({ projectSlug });
    const calendar = buildScheduleCalendar({
      items,
      startDate,
      endDate,
      dailyTarget,
    });

    return NextResponse.json({
      calendar,
      storageConfigured: true,
    });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to build content calendar");
  }
}
