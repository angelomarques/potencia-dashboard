import React from "react";
import { leadsStorageConfigured, loadLeadsScreen } from "@/lib/leads/repo";
import { LeadsDashboard } from "@/components/leads/leads-dashboard";

export const dynamic = "force-dynamic";

interface LeadsPageProps {
  searchParams: Promise<{ project?: string }>;
}

export default async function LeadsPage({ searchParams }: LeadsPageProps) {
  const [{ project }, { projects, leads, logs }] = await Promise.all([
    searchParams,
    loadLeadsScreen(),
  ]);
  const storageConfigured = leadsStorageConfigured();

  const initialProjectFilter =
    project && projects.some((p) => p.slug === project) ? project : "all";

  return (
    <LeadsDashboard
      initialStorageConfigured={storageConfigured}
      initialProjects={projects}
      initialLeads={leads}
      initialLogs={logs}
      initialProjectFilter={initialProjectFilter}
    />
  );
}
