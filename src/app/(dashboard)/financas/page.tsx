import { redirect } from "next/navigation";
import { FinanceDashboard } from "@/components/finance/finance-dashboard";
import { getSession } from "@/lib/auth/server";
import { parseFinanceQuery } from "@/lib/finance/parse";
import { loadFinanceScreen } from "@/lib/finance/repo";
import { FinanceError, type FinanceScreen } from "@/lib/finance/types";

export const dynamic = "force-dynamic";

export default async function FinancasPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; year?: string; scope?: string; asOf?: string }>;
}) {
  const session = await getSession();
  if (!session?.user) redirect("/sign-in");
  const sp = await searchParams;
  let screen: FinanceScreen | null = null;
  let message = "Não foi possível carregar as finanças";
  try {
    screen = await loadFinanceScreen(
      session.user.id,
      parseFinanceQuery({
        month: sp.month,
        year: sp.year,
        scope: sp.scope,
        asOf: sp.asOf,
      }),
    );
  } catch (err) {
    if (err instanceof FinanceError) message = err.message;
  }
  if (!screen) {
    return <p className="p-6 text-sm text-red-700">{message}</p>;
  }
  const periodKey =
    screen.report.query.period.kind === "month"
      ? screen.report.query.period.yearMonth
      : screen.report.query.period.year;
  return (
    <div className="flex-1 overflow-y-auto">
      <FinanceDashboard
        key={`${periodKey}-${screen.report.query.scope}`}
        initial={screen}
      />
    </div>
  );
}
