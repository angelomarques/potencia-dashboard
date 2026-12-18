import React from "react";
import { leadsStorageConfigured, loadLeadsScreen } from "@/lib/leads/repo";
import { LeadsDashboard } from "@/components/leads/leads-dashboard";

export const dynamic = "force-dynamic";

interface LeadsPageProps {
  searchParams: Promise<{ project?: string }>;
}

export default async function LeadsPage({ searchParams }: LeadsPageProps) {
  const { project } = await searchParams;
  const storageConfigured = leadsStorageConfigured();

  let screen = await loadLeadsScreen({ projectSlug: project });
  const initialProjectFilter =
    project && screen.projects.some((p) => p.slug === project)
      ? project
      : "all";

  if (project && initialProjectFilter === "all") {
    screen = await loadLeadsScreen();
  }

  return (
    <LeadsDashboard
      initialStorageConfigured={storageConfigured}
      initialProjects={screen.projects}
      initialLeads={screen.leads}
      initialTotalLeads={screen.totalLeads}
      initialHasMoreLeads={screen.hasMoreLeads}
      initialReport={screen.report}
      initialNowMs={screen.nowMs}
      initialProjectFilter={initialProjectFilter}
    />
  );
}
