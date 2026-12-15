import { redirect } from "next/navigation";
import { HomeDashboard } from "@/components/home/home-dashboard";
import { getSession } from "@/lib/auth/server";
import { loadHomeDashboard } from "@/lib/home/load";

export const dynamic = "force-dynamic";

export default async function DashboardHomePage() {
  const session = await getSession();
  if (!session?.user) {
    redirect("/sign-in");
  }

  const data = await loadHomeDashboard(session.user.id);

  return (
    <div className="flex-1 overflow-y-auto">
      <HomeDashboard initial={data} />
    </div>
  );
}
