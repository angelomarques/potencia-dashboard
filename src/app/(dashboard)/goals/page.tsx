import { redirect } from "next/navigation";
import { GoalsPage } from "@/components/goals/goals-page";
import { getSession } from "@/lib/auth/server";
import { goalsStorageConfigured, listGoalsAndLogs } from "@/lib/goals/repo";

export const dynamic = "force-dynamic";

export default async function DashboardGoalsPage() {
  const session = await getSession();
  if (!session?.user) redirect("/sign-in");

  const storageConfigured = goalsStorageConfigured();
  const loaded = storageConfigured
    ? await listGoalsAndLogs(session.user.id)
    : { goals: [], logs: [] };

  return (
    <div className="flex-1 overflow-y-auto">
      <GoalsPage
        storageConfigured={storageConfigured}
        initialGoals={loaded.goals}
        initialLogs={loaded.logs}
      />
    </div>
  );
}
