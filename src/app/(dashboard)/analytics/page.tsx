import { redirect } from "next/navigation";
import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { getSession } from "@/lib/auth/server";
import { parseAnalyticsQuery } from "@/lib/analytics/parse";
import { loadAnalyticsScreen } from "@/lib/analytics/repo";
import { AnalyticsError, type AnalyticsScreen } from "@/lib/analytics/types";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{
    platform?: string;
    project?: string;
    projectSlug?: string;
    account?: string;
    accountId?: string;
    range?: string;
    asOf?: string;
  }>;
}) {
  const session = await getSession();
  if (!session?.user) {
    redirect("/sign-in");
  }

  const sp = await searchParams;
  let screen: AnalyticsScreen | null = null;
  let message = "Could not load analytics data";

  try {
    const query = parseAnalyticsQuery({
      platform: sp.platform,
      projectSlug: sp.projectSlug ?? sp.project,
      accountId: sp.accountId ?? sp.account,
      range: sp.range,
      asOf: sp.asOf,
    });
    screen = await loadAnalyticsScreen(session.user.id, query);
  } catch (err) {
    if (err instanceof AnalyticsError) {
      message = err.message;
    }
  }

  if (!screen) {
    return <p className="p-6 text-sm text-red-700">{message}</p>;
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <AnalyticsDashboard initial={screen} hasExplicitAsOf={Boolean(sp.asOf)} />
    </div>
  );
}
