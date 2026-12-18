"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  InfiniteScrollSentinel,
  type PaginatedFeedStatus,
} from "@/components/ui/infinite-scroll-sentinel";
import {
  LEAD_LOGS_PAGE_SIZE,
  LEADS_PAGE_SIZE,
  LEAD_STATUSES,
  LEAD_STATUS_META,
  OUTREACH_CHANNEL_META,
  OUTREACH_OUTCOME_META,
  type CreateLeadInput,
  type LeadFollowUpFilter,
  type LeadOutreachLog,
  type LeadOutreachLogWithLead,
  type LeadSortColumn,
  type LeadStatus,
  type LeadWithStats,
  type OutreachChannel,
  type OutreachDirection,
  type OutreachOutcome,
  type SortDirection,
  type UpdateLeadInput,
} from "@/lib/leads/types";
import type { LeadsReportSummary } from "@/lib/leads/report";
import type { LeadProjectOption } from "@/lib/leads/repo";
import { KanbanMcpDialog } from "@/components/projects/kanban-mcp-dialog";
import { LeadsReportCards } from "./leads-report-cards";
import { LeadDialog } from "./lead-dialog";
import { LogApproachDialog } from "./log-approach-dialog";
import { LeadDetailSheet } from "./lead-detail-sheet";
import {
  AlertTriangle,
  ArrowUp,
  BarChart3,
  Building2,
  CalendarClock,
  Clock,
  ExternalLink,
  FolderGit2,
  Globe,
  History,
  Link2,
  Loader2,
  Mail,
  MessageSquarePlus,
  Phone,
  Plus,
  Search,
  Send,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";

function formatShortTimestamp(ms: number | null | undefined): string {
  if (!ms) return "Never";
  try {
    return new Date(ms).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function buildLeadsQueryKey(params: {
  projectFilter: string;
  statusFilter: LeadStatus | "all";
  followUpFilter: LeadFollowUpFilter;
  search: string;
  sortBy: LeadSortColumn;
  sortDir: SortDirection;
}): string {
  return JSON.stringify([
    params.projectFilter,
    params.statusFilter,
    params.followUpFilter,
    params.search,
    params.sortBy,
    params.sortDir,
  ]);
}

function leadMatchesActiveFilters(
  lead: LeadWithStats,
  filters: {
    projectFilter: string;
    statusFilter: LeadStatus | "all";
    followUpFilter: LeadFollowUpFilter;
    search: string;
    nowMs: number;
  },
): boolean {
  if (
    filters.projectFilter !== "all" &&
    lead.projectSlug !== filters.projectFilter
  ) {
    return false;
  }
  if (
    filters.statusFilter !== "all" &&
    lead.status !== filters.statusFilter
  ) {
    return false;
  }
  if (filters.followUpFilter === "overdue") {
    if (
      !lead.nextFollowUpAt ||
      lead.nextFollowUpAt >= filters.nowMs ||
      lead.status === "won" ||
      lead.status === "lost"
    ) {
      return false;
    }
  } else if (filters.followUpFilter === "upcoming") {
    const soonHorizon = filters.nowMs + 3 * 24 * 60 * 60 * 1000;
    if (
      !lead.nextFollowUpAt ||
      lead.nextFollowUpAt > soonHorizon ||
      lead.status === "won" ||
      lead.status === "lost"
    ) {
      return false;
    }
  }
  if (filters.search) {
    const q = filters.search.toLowerCase();
    const haystack = [
      lead.name,
      lead.company,
      lead.email,
      lead.website,
      lead.role,
      lead.phone,
      lead.source,
      lead.projectSlug,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

interface LeadsDashboardProps {
  initialStorageConfigured: boolean;
  initialProjects: LeadProjectOption[];
  initialLeads: LeadWithStats[];
  initialTotalLeads: number;
  initialHasMoreLeads: boolean;
  initialReport: LeadsReportSummary;
  initialNowMs: number;
  initialProjectFilter?: string;
}

export function LeadsDashboard({
  initialStorageConfigured,
  initialProjects,
  initialLeads,
  initialTotalLeads,
  initialHasMoreLeads,
  initialReport,
  initialNowMs,
  initialProjectFilter = "all",
}: LeadsDashboardProps) {
  const normalizedInitialProject = initialProjectFilter || "all";

  const [leads, setLeads] = useState<LeadWithStats[]>(initialLeads);
  const [totalLeads, setTotalLeads] = useState<number>(initialTotalLeads);
  const [hasMoreLeads, setHasMoreLeads] = useState<boolean>(
    initialHasMoreLeads,
  );
  const [nextLeadsOffset, setNextLeadsOffset] = useState<number | null>(
    initialHasMoreLeads ? initialLeads.length : null,
  );
  const [leadsStatus, setLeadsStatus] = useState<PaginatedFeedStatus>({
    kind: "idle",
  });

  const [report, setReport] = useState<LeadsReportSummary>(initialReport);
  const [projects] = useState<LeadProjectOption[]>(initialProjects);
  const [nowMs] = useState<number>(initialNowMs);

  // Filters & sorting
  const [projectFilter, setProjectFilter] = useState<string>(
    normalizedInitialProject,
  );
  const [statusFilter, setStatusFilter] = useState<LeadStatus | "all">("all");
  const [followUpFilter, setFollowUpFilter] =
    useState<LeadFollowUpFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [showDetailedReport, setShowDetailedReport] = useState(true);
  const [activeTab, setActiveTab] = useState<"leads" | "logs">("leads");
  const [sortState, setSortState] = useState<{
    sortBy: LeadSortColumn;
    sortDir: SortDirection;
  }>({ sortBy: "default", sortDir: "asc" });

  // Approach Logs tab state (lazy-loaded)
  const [logs, setLogs] = useState<LeadOutreachLogWithLead[]>([]);
  const [totalLogs, setTotalLogs] = useState<number>(0);
  const [hasMoreLogs, setHasMoreLogs] = useState<boolean>(false);
  const [nextLogsOffset, setNextLogsOffset] = useState<number | null>(null);
  const [logsStatus, setLogsStatus] = useState<PaginatedFeedStatus>({
    kind: "idle",
  });
  const [logsLoadedForProject, setLogsLoadedForProject] = useState<
    string | null
  >(null);

  // Modals & Detail Sheet state
  const [leadDialogOpen, setLeadDialogOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadWithStats | null>(null);
  const [logDialogLead, setLogDialogLead] = useState<LeadWithStats | null>(
    null,
  );
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [leadCache, setLeadCache] = useState<Record<string, LeadWithStats>>({});
  const [leadLogsByLeadId, setLeadLogsByLeadId] = useState<
    Record<string, LeadOutreachLog[]>
  >({});
  const [loadingLogsForLeadId, setLoadingLogsForLeadId] = useState<
    string | null
  >(null);

  // Live-region ref for accessible sort announcements
  const statusAnnouncementRef = useRef<HTMLDivElement | null>(null);

  // Async coordination refs
  const leadsAbortRef = useRef<AbortController | null>(null);
  const leadsRequestSeqRef = useRef(0);
  const failedLeadsRequestRef = useRef<{
    offset: number;
    includeReport: boolean;
  } | null>(null);
  const lastAppliedQueryKeyRef = useRef<string>(
    buildLeadsQueryKey({
      projectFilter: normalizedInitialProject,
      statusFilter: "all",
      followUpFilter: "all",
      search: "",
      sortBy: "default",
      sortDir: "asc",
    }),
  );
  const prevProjectFilterRef = useRef<string>(normalizedInitialProject);
  const projectFilterRef = useRef<string>(projectFilter);
  useEffect(() => {
    projectFilterRef.current = projectFilter;
  }, [projectFilter]);

  const logsAbortRef = useRef<AbortController | null>(null);
  const logsRequestSeqRef = useRef(0);
  const logsRequestedForProjectRef = useRef<string | null>(null);
  const failedLogsOffsetRef = useRef<number | null>(null);

  const reportAbortRef = useRef<AbortController | null>(null);
  const reportRequestSeqRef = useRef(0);

  const leadsRef = useRef(leads);
  useEffect(() => {
    leadsRef.current = leads;
  }, [leads]);

  const leadCacheRef = useRef(leadCache);
  useEffect(() => {
    leadCacheRef.current = leadCache;
  }, [leadCache]);

  const leadLogsByLeadIdRef = useRef(leadLogsByLeadId);
  useEffect(() => {
    leadLogsByLeadIdRef.current = leadLogsByLeadId;
  }, [leadLogsByLeadId]);

  // Abort any outstanding requests on unmount
  useEffect(() => {
    return () => {
      leadsAbortRef.current?.abort();
      logsAbortRef.current?.abort();
      reportAbortRef.current?.abort();
    };
  }, []);

  // Debounce search input (250ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const projectNameBySlug = useMemo(
    () => new Map(projects.map((p) => [p.slug, p.name])),
    [projects],
  );

  const leadById = useMemo(
    () => new Map(leads.map((l) => [l.id, l])),
    [leads],
  );

  const selectedLead = useMemo(() => {
    if (!selectedLeadId) return null;
    return leadById.get(selectedLeadId) ?? leadCache[selectedLeadId] ?? null;
  }, [leadById, leadCache, selectedLeadId]);

  const selectedLeadLogs = useMemo(() => {
    if (!selectedLeadId) return [];
    return leadLogsByLeadId[selectedLeadId] ?? [];
  }, [leadLogsByLeadId, selectedLeadId]);

  const refreshReport = useCallback(async () => {
    if (!initialStorageConfigured) return;

    const targetProject = projectFilterRef.current;
    reportAbortRef.current?.abort();
    const controller = new AbortController();
    reportAbortRef.current = controller;
    const reqSeq = ++reportRequestSeqRef.current;

    const params = new URLSearchParams();
    params.set("paginated", "1");
    params.set("limit", "1");
    params.set("offset", "0");
    params.set("includeReport", "1");
    if (targetProject !== "all") {
      params.set("project", targetProject);
    }

    try {
      const res = await fetch(`/api/leads?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (
        controller.signal.aborted ||
        reqSeq !== reportRequestSeqRef.current ||
        targetProject !== projectFilterRef.current
      ) {
        return;
      }
      if (data?.report) {
        setReport(data.report as LeadsReportSummary);
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        return;
      }
      console.error("Failed to refresh leads report:", err);
    }
  }, [initialStorageConfigured]);

  const fetchLeadsPage = useCallback(
    async (opts: {
      offset: number;
      includeReport: boolean;
      project: string;
      status: LeadStatus | "all";
      followUp: LeadFollowUpFilter;
      search: string;
      sortBy: LeadSortColumn;
      sortDir: SortDirection;
    }) => {
      if (!initialStorageConfigured) return;

      leadsAbortRef.current?.abort();
      const controller = new AbortController();
      leadsAbortRef.current = controller;
      const reqSeq = ++leadsRequestSeqRef.current;
      failedLeadsRequestRef.current = null;

      setLeadsStatus({
        kind: opts.offset === 0 ? "reloading" : "loading-more",
      });

      const params = new URLSearchParams();
      params.set("paginated", "1");
      params.set("limit", String(LEADS_PAGE_SIZE));
      params.set("offset", String(opts.offset));
      if (opts.project !== "all") params.set("project", opts.project);
      if (opts.status !== "all") params.set("status", opts.status);
      if (opts.followUp !== "all") params.set("followUp", opts.followUp);
      if (opts.search) params.set("q", opts.search);
      if (opts.sortBy !== "default") {
        params.set("sortBy", opts.sortBy);
        params.set("sortDir", opts.sortDir);
      }
      if (opts.includeReport) {
        params.set("includeReport", "1");
      }

      try {
        const res = await fetch(`/api/leads?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Failed to load leads");
        }
        if (
          controller.signal.aborted ||
          reqSeq !== leadsRequestSeqRef.current
        ) {
          return;
        }

        const incoming = (data.leads ?? []) as LeadWithStats[];
        if (opts.offset === 0) {
          setLeads(incoming);
        } else {
          setLeads((prev) => {
            const seen = new Set(prev.map((l) => l.id));
            const appended = incoming.filter((l) => !seen.has(l.id));
            return [...prev, ...appended];
          });
        }
        setTotalLeads(Number(data.total ?? 0));
        setHasMoreLeads(Boolean(data.hasMore));
        setNextLeadsOffset(
          typeof data.nextOffset === "number" ? data.nextOffset : null,
        );
        if (data.report) {
          setReport(data.report as LeadsReportSummary);
        }
        failedLeadsRequestRef.current = null;
        setLeadsStatus({ kind: "idle" });
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === "AbortError") ||
          reqSeq !== leadsRequestSeqRef.current
        ) {
          return;
        }
        failedLeadsRequestRef.current = {
          offset: opts.offset,
          includeReport: opts.includeReport,
        };
        setLeadsStatus({
          kind: "error",
          message:
            err instanceof Error ? err.message : "Failed to load leads",
        });
      }
    },
    [initialStorageConfigured],
  );

  // Reload offset 0 when filters, debounced search, or server sort change
  useEffect(() => {
    const nextKey = buildLeadsQueryKey({
      projectFilter,
      statusFilter,
      followUpFilter,
      search: debouncedSearch,
      sortBy: sortState.sortBy,
      sortDir: sortState.sortDir,
    });
    if (nextKey === lastAppliedQueryKeyRef.current) {
      return;
    }
    lastAppliedQueryKeyRef.current = nextKey;

    const projectChanged = projectFilter !== prevProjectFilterRef.current;
    prevProjectFilterRef.current = projectFilter;

    void fetchLeadsPage({
      offset: 0,
      includeReport: projectChanged,
      project: projectFilter,
      status: statusFilter,
      followUp: followUpFilter,
      search: debouncedSearch,
      sortBy: sortState.sortBy,
      sortDir: sortState.sortDir,
    });
  }, [
    debouncedSearch,
    fetchLeadsPage,
    followUpFilter,
    projectFilter,
    sortState.sortBy,
    sortState.sortDir,
    statusFilter,
  ]);

  const handleLoadMoreLeads = useCallback(() => {
    if (leadsStatus.kind === "error" && failedLeadsRequestRef.current) {
      void fetchLeadsPage({
        offset: failedLeadsRequestRef.current.offset,
        includeReport: failedLeadsRequestRef.current.includeReport,
        project: projectFilter,
        status: statusFilter,
        followUp: followUpFilter,
        search: debouncedSearch,
        sortBy: sortState.sortBy,
        sortDir: sortState.sortDir,
      });
      return;
    }
    if (
      leadsStatus.kind !== "idle" ||
      !hasMoreLeads ||
      nextLeadsOffset == null
    ) {
      return;
    }
    void fetchLeadsPage({
      offset: nextLeadsOffset,
      includeReport: false,
      project: projectFilter,
      status: statusFilter,
      followUp: followUpFilter,
      search: debouncedSearch,
      sortBy: sortState.sortBy,
      sortDir: sortState.sortDir,
    });
  }, [
    debouncedSearch,
    fetchLeadsPage,
    followUpFilter,
    hasMoreLeads,
    leadsStatus.kind,
    nextLeadsOffset,
    projectFilter,
    sortState.sortBy,
    sortState.sortDir,
    statusFilter,
  ]);

  const fetchLogsPage = useCallback(
    async (opts: { offset: number; project: string }) => {
      if (!initialStorageConfigured) return;

      logsAbortRef.current?.abort();
      const controller = new AbortController();
      logsAbortRef.current = controller;
      const reqSeq = ++logsRequestSeqRef.current;
      failedLogsOffsetRef.current = null;

      setLogsStatus({
        kind: opts.offset === 0 ? "reloading" : "loading-more",
      });

      const params = new URLSearchParams();
      params.set("limit", String(LEAD_LOGS_PAGE_SIZE));
      params.set("offset", String(opts.offset));
      if (opts.project !== "all") {
        params.set("project", opts.project);
      }

      try {
        const res = await fetch(`/api/leads/logs?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Failed to load outreach logs");
        }
        if (
          controller.signal.aborted ||
          reqSeq !== logsRequestSeqRef.current
        ) {
          return;
        }

        const incoming = (data.logs ?? []) as LeadOutreachLogWithLead[];
        if (opts.offset === 0) {
          setLogs(incoming);
        } else {
          setLogs((prev) => {
            const seen = new Set(prev.map((lg) => lg.id));
            const appended = incoming.filter((lg) => !seen.has(lg.id));
            return [...prev, ...appended];
          });
        }
        setTotalLogs(Number(data.total ?? 0));
        setHasMoreLogs(Boolean(data.hasMore));
        setNextLogsOffset(
          typeof data.nextOffset === "number" ? data.nextOffset : null,
        );
        setLogsLoadedForProject(opts.project);
        failedLogsOffsetRef.current = null;
        setLogsStatus({ kind: "idle" });
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === "AbortError") ||
          reqSeq !== logsRequestSeqRef.current
        ) {
          return;
        }
        failedLogsOffsetRef.current = opts.offset;
        setLogsStatus({
          kind: "error",
          message:
            err instanceof Error
              ? err.message
              : "Failed to load outreach logs",
        });
      }
    },
    [initialStorageConfigured],
  );

  // Lazy-load Approach Logs tab only when opened or when projectFilter changes while active
  useEffect(() => {
    if (!initialStorageConfigured || activeTab !== "logs") return;
    if (logsRequestedForProjectRef.current === projectFilter) return;
    logsRequestedForProjectRef.current = projectFilter;
    setLogs([]);
    setTotalLogs(0);
    setHasMoreLogs(false);
    setNextLogsOffset(null);
    void fetchLogsPage({ offset: 0, project: projectFilter });
  }, [activeTab, fetchLogsPage, initialStorageConfigured, projectFilter]);

  const handleLoadMoreLogs = useCallback(() => {
    if (logsStatus.kind === "error" && failedLogsOffsetRef.current != null) {
      void fetchLogsPage({
        offset: failedLogsOffsetRef.current,
        project: projectFilter,
      });
      return;
    }
    if (
      logsStatus.kind !== "idle" ||
      !hasMoreLogs ||
      nextLogsOffset == null
    ) {
      return;
    }
    void fetchLogsPage({
      offset: nextLogsOffset,
      project: projectFilter,
    });
  }, [
    fetchLogsPage,
    hasMoreLogs,
    logsStatus.kind,
    nextLogsOffset,
    projectFilter,
  ]);

  // Lazy-load per-lead logs (and full lead info if opened from Approach Logs) when sheet opens
  useEffect(() => {
    if (!selectedLeadId || !initialStorageConfigured) return;

    const targetId = selectedLeadId;
    const hasLeadData =
      leadsRef.current.some((l) => l.id === targetId) ||
      Boolean(leadCacheRef.current[targetId]);
    const hasCachedLogs = leadLogsByLeadIdRef.current[targetId] !== undefined;

    if (hasLeadData && hasCachedLogs) {
      return;
    }

    const controller = new AbortController();
    setLoadingLogsForLeadId(targetId);

    const endpoint = hasLeadData
      ? `/api/leads/${encodeURIComponent(targetId)}/logs`
      : `/api/leads/${encodeURIComponent(targetId)}`;

    fetch(endpoint, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Failed to load lead details");
        }
        if (controller.signal.aborted) return;

        if (data.lead) {
          setLeadCache((prev) => ({
            ...prev,
            [targetId]: data.lead as LeadWithStats,
          }));
        }
        const fetchedLogs = (data.logs ?? []) as LeadOutreachLog[];
        setLeadLogsByLeadId((prev) => ({
          ...prev,
          [targetId]: fetchedLogs,
        }));
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }
        toast.error(
          err instanceof Error ? err.message : "Failed to load lead details",
        );
        if (!hasLeadData) {
          setSelectedLeadId((curr) => (curr === targetId ? null : curr));
        }
      })
      .finally(() => {
        setLoadingLogsForLeadId((curr) => (curr === targetId ? null : curr));
      });

    return () => controller.abort();
  }, [initialStorageConfigured, selectedLeadId]);

  // Server-backed column sort handler with accessible live-region announcement
  const handleSortColumn = (
    column: Exclude<LeadSortColumn, "default">,
    columnLabel: string,
  ) => {
    const nextDir: SortDirection =
      sortState.sortBy === column && sortState.sortDir === "asc"
        ? "desc"
        : "asc";
    setSortState({ sortBy: column, sortDir: nextDir });

    if (statusAnnouncementRef.current) {
      const dirLabel = nextDir === "asc" ? "ascending" : "descending";
      statusAnnouncementRef.current.textContent = `Sorted by ${columnLabel}, ${dirLabel}`;
    }
  };

  // Handlers for CRUD operations
  const handleCreateLead = async (input: CreateLeadInput) => {
    const res = await fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error || "Failed to create lead";
      toast.error(msg);
      throw new Error(msg);
    }

    const createdLead = data.lead as LeadWithStats;
    const initialLog = (data.initialLog ?? null) as LeadOutreachLog | null;

    if (
      leadMatchesActiveFilters(createdLead, {
        projectFilter,
        statusFilter,
        followUpFilter,
        search: debouncedSearch,
        nowMs,
      })
    ) {
      setLeads((prev) => [createdLead, ...prev]);
      setTotalLeads((prev) => prev + 1);
      setNextLeadsOffset((prev) => (prev != null ? prev + 1 : null));
    }

    setLeadCache((prev) => ({ ...prev, [createdLead.id]: createdLead }));
    setLeadLogsByLeadId((prev) => ({
      ...prev,
      [createdLead.id]: initialLog ? [initialLog] : [],
    }));

    if (
      initialLog &&
      logsLoadedForProject !== null &&
      (logsLoadedForProject === "all" ||
        createdLead.projectSlug === logsLoadedForProject)
    ) {
      const enrichedLog: LeadOutreachLogWithLead = {
        ...initialLog,
        leadName: createdLead.name,
        leadCompany: createdLead.company,
        leadProjectSlug: createdLead.projectSlug,
      };
      setLogs((prev) => [enrichedLog, ...prev]);
      setTotalLogs((prev) => prev + 1);
      setNextLogsOffset((prev) => (prev != null ? prev + 1 : null));
    }

    toast.success(`Added lead "${createdLead.name}"`);
    void refreshReport();
  };

  const handleUpdateLead = async (id: string, input: UpdateLeadInput) => {
    const res = await fetch(`/api/leads/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error || "Failed to update lead";
      toast.error(msg);
      throw new Error(msg);
    }

    const updatedLead = data.lead as LeadWithStats;
    setLeads((prev) => prev.map((l) => (l.id === id ? updatedLead : l)));
    setLeadCache((prev) =>
      id in prev ? { ...prev, [id]: updatedLead } : prev,
    );
    setLogs((prev) =>
      prev.map((lg) =>
        lg.leadId === id
          ? {
              ...lg,
              leadName: updatedLead.name,
              leadCompany: updatedLead.company,
              leadProjectSlug: updatedLead.projectSlug,
            }
          : lg,
      ),
    );
    toast.success("Lead updated");
    void refreshReport();
  };

  const handleQuickStatusChange = async (
    leadId: string,
    nextStatus: LeadStatus,
  ) => {
    const prevLeads = leads;
    const prevLeadCache = leadCache;

    setLeads((curr) =>
      curr.map((l) => (l.id === leadId ? { ...l, status: nextStatus } : l)),
    );
    setLeadCache((curr) =>
      leadId in curr
        ? { ...curr, [leadId]: { ...curr[leadId], status: nextStatus } }
        : curr,
    );

    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to update status");
      }
      const updatedLead = data.lead as LeadWithStats;
      setLeads((curr) =>
        curr.map((l) => (l.id === leadId ? updatedLead : l)),
      );
      setLeadCache((curr) =>
        leadId in curr ? { ...curr, [leadId]: updatedLead } : curr,
      );
      toast.success(
        `Status updated to ${LEAD_STATUS_META[nextStatus].label}`,
      );
      void refreshReport();
    } catch (err) {
      setLeads(prevLeads);
      setLeadCache(prevLeadCache);
      toast.error(
        err instanceof Error ? err.message : "Failed to update status",
      );
    }
  };

  const handleDeleteLead = async (leadId: string) => {
    const deletedLead =
      leads.find((l) => l.id === leadId) ?? leadCache[leadId] ?? null;

    const res = await fetch(`/api/leads/${leadId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const msg = data?.error || "Failed to delete lead";
      toast.error(msg);
      throw new Error(msg);
    }

    const wasInLeads = leads.some((l) => l.id === leadId);
    setLeads((prev) => prev.filter((l) => l.id !== leadId));
    if (wasInLeads) {
      setTotalLeads((prev) => Math.max(0, prev - 1));
      setNextLeadsOffset((prev) =>
        prev != null ? Math.max(0, prev - 1) : null,
      );
    }

    setLeadCache((prev) => {
      if (!(leadId in prev)) return prev;
      const next = { ...prev };
      delete next[leadId];
      return next;
    });
    setLeadLogsByLeadId((prev) => {
      if (!(leadId in prev)) return prev;
      const next = { ...prev };
      delete next[leadId];
      return next;
    });

    if (logsLoadedForProject !== null) {
      const removedFromLoaded = logs.filter((lg) => lg.leadId === leadId).length;
      const totalRemoved = Math.max(
        removedFromLoaded,
        deletedLead &&
          (logsLoadedForProject === "all" ||
            deletedLead.projectSlug === logsLoadedForProject)
          ? deletedLead.outreachCount
          : 0,
      );
      setLogs((prev) => prev.filter((lg) => lg.leadId !== leadId));
      if (totalRemoved > 0) {
        setTotalLogs((prev) => Math.max(0, prev - totalRemoved));
      }
      if (removedFromLoaded > 0) {
        setNextLogsOffset((prev) =>
          prev != null ? Math.max(0, prev - removedFromLoaded) : null,
        );
      }
    }

    toast.success("Lead deleted");
    void refreshReport();
  };

  const handleSubmitApproachLog = async (
    leadId: string,
    payload: {
      channel: OutreachChannel;
      direction: OutreachDirection;
      outcome: OutreachOutcome;
      subject?: string | null;
      message?: string | null;
      approachedAt: number;
      nextFollowUpAt?: number | null;
      autoUpdateStatus: boolean;
      explicitStatus?: LeadStatus;
    },
  ) => {
    const res = await fetch(`/api/leads/${leadId}/logs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error || "Failed to log approach";
      toast.error(msg);
      throw new Error(msg);
    }

    const createdLog = data.log as LeadOutreachLog;
    const updatedLead = data.lead as LeadWithStats;

    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? updatedLead : l)),
    );
    setLeadCache((prev) =>
      leadId in prev ? { ...prev, [leadId]: updatedLead } : prev,
    );

    // Only append into per-lead cache if logs for this lead were already fetched
    setLeadLogsByLeadId((prev) => {
      const existing = prev[leadId];
      if (!existing) return prev;
      return {
        ...prev,
        [leadId]: [createdLog, ...existing].sort(
          (a, b) => b.approachedAt - a.approachedAt,
        ),
      };
    });

    if (
      logsLoadedForProject !== null &&
      (logsLoadedForProject === "all" ||
        updatedLead.projectSlug === logsLoadedForProject)
    ) {
      const enrichedLog: LeadOutreachLogWithLead = {
        ...createdLog,
        leadName: updatedLead.name,
        leadCompany: updatedLead.company,
        leadProjectSlug: updatedLead.projectSlug,
      };
      setLogs((prev) =>
        [enrichedLog, ...prev].sort(
          (a, b) => b.approachedAt - a.approachedAt,
        ),
      );
      setTotalLogs((prev) => prev + 1);
      setNextLogsOffset((prev) => (prev != null ? prev + 1 : null));
    }

    toast.success("Approach logged");
    void refreshReport();
  };

  const handleDeleteLog = async (leadId: string, logId: string) => {
    const res = await fetch(`/api/leads/${leadId}/logs/${logId}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data?.error || "Failed to delete log entry");
      return;
    }

    setLeadLogsByLeadId((prev) => {
      const existing = prev[leadId];
      if (!existing) return prev;
      return {
        ...prev,
        [leadId]: existing.filter((lg) => lg.id !== logId),
      };
    });

    const targetLead = leads.find((l) => l.id === leadId) ?? leadCache[leadId];
    if (
      logsLoadedForProject !== null &&
      (logsLoadedForProject === "all" ||
        (targetLead && targetLead.projectSlug === logsLoadedForProject))
    ) {
      const wasInLoaded = logs.some((lg) => lg.id === logId);
      setLogs((prev) => prev.filter((lg) => lg.id !== logId));
      setTotalLogs((prev) => Math.max(0, prev - 1));
      if (wasInLoaded) {
        setNextLogsOffset((prev) =>
          prev != null ? Math.max(0, prev - 1) : null,
        );
      }
    }

    if (data.lead) {
      const updatedLead = data.lead as LeadWithStats;
      setLeads((prev) =>
        prev.map((l) => (l.id === leadId ? updatedLead : l)),
      );
      setLeadCache((prev) =>
        leadId in prev ? { ...prev, [leadId]: updatedLead } : prev,
      );
    }

    toast.success("Outreach log entry removed");
    void refreshReport();
  };

  const hasActiveFilters =
    projectFilter !== "all" ||
    statusFilter !== "all" ||
    followUpFilter !== "all" ||
    debouncedSearch !== "";

  const displayedLogsCount =
    logsLoadedForProject === projectFilter
      ? totalLogs
      : report.totalOutreachLogs;

  return (
    <div
      className="flex-1 overflow-y-auto"
      data-testid="leads-outbound-dashboard"
    >
      {/* Visually hidden status element for screen reader sort announcements */}
      <div
        ref={statusAnnouncementRef}
        role="status"
        className="sr-status-live"
      />

      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-6">
        {/* Header Bar */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
              <Send className="h-6 w-6 text-emerald-500" />
              Lead Outbound & Tracker
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Track leads, company details, outreach approach timestamps, and
              conversion reports per project.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              onClick={() => setShowDetailedReport((prev) => !prev)}
              data-testid="toggle-report-btn"
            >
              <BarChart3 className="h-3.5 w-3.5 text-primary" />
              {showDetailedReport ? "Hide Breakdown" : "Show Breakdown"}
            </Button>

            <KanbanMcpDialog
              endpointPath="/api/leads/mcp"
              serverName="potencia-leads"
              title="Leads MCP Access"
              description="Create a personal bearer token so your AI agents (Antigravity, Cursor, Claude Code) can create projects, manage leads, and log outreach approaches."
              triggerTestId="leads-mcp-access"
            />

            <Button
              type="button"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              disabled={!initialStorageConfigured}
              onClick={() => {
                setEditingLead(null);
                setLeadDialogOpen(true);
              }}
              data-testid="new-lead-btn"
            >
              <Plus className="h-4 w-4" />
              New Lead
            </Button>
          </div>
        </div>

        {/* Missing D1 Storage Banner */}
        {!initialStorageConfigured && (
          <div
            className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-amber-900 dark:text-amber-200"
            data-testid="leads-storage-warning"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold">
                  Cloudflare D1 Storage Not Configured
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Configure{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                    CLOUDFLARE_ACCOUNT_ID
                  </code>
                  ,{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                    D1_DATABASE_ID
                  </code>
                  , and{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                    CLOUDFLARE_API_TOKEN
                  </code>{" "}
                  in your environment to persist leads and outreach logs.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Summary Report Cards + Pipeline Strip */}
        <LeadsReportCards
          report={report}
          projects={projects}
          showDetailedReport={showDetailedReport}
          selectedStatus={statusFilter}
          onSelectStatus={setStatusFilter}
          onSelectProject={setProjectFilter}
        />

        {/* Controls Bar: Project Selector, Follow-up Filter, Search, View Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card p-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Search lead, company, email, website..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 pl-8 text-xs"
                data-testid="leads-search-input"
              />
            </div>

            {/* Project Filter */}
            <div className="flex items-center gap-1.5">
              <FolderGit2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <Select value={projectFilter} onValueChange={setProjectFilter}>
                <SelectTrigger
                  className="h-8 w-[160px] text-xs"
                  data-testid="leads-project-filter"
                >
                  <SelectValue placeholder="All Projects" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Projects</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.slug} value={p.slug}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Follow-up Filter */}
            <Select
              value={followUpFilter}
              onValueChange={(v) =>
                setFollowUpFilter(v as LeadFollowUpFilter)
              }
            >
              <SelectTrigger
                className="h-8 w-[165px] text-xs"
                data-testid="leads-followup-filter"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Follow-up Dates</SelectItem>
                <SelectItem value="overdue">Overdue Follow-ups</SelectItem>
                <SelectItem value="upcoming">Due Next 72 Hours</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* View Switcher: Leads Table vs Outreach Activity Feed */}
          <div className="flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 p-0.5">
            <Button
              type="button"
              variant={activeTab === "leads" ? "default" : "ghost"}
              size="sm"
              className="h-7 px-2.5 text-xs gap-1.5"
              onClick={() => setActiveTab("leads")}
              data-testid="tab-leads-table"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Leads ({totalLeads})
            </Button>
            <Button
              type="button"
              variant={activeTab === "logs" ? "default" : "ghost"}
              size="sm"
              className="h-7 px-2.5 text-xs gap-1.5"
              onClick={() => setActiveTab("logs")}
              data-testid="tab-outreach-logs"
            >
              <History className="h-3.5 w-3.5" />
              Approach Logs ({displayedLogsCount})
            </Button>
          </div>
        </div>

        {/* Main Content Area */}
        {activeTab === "leads" ? (
          leads.length === 0 && leadsStatus.kind === "reloading" ? (
            <Card className="border-border/70" data-testid="leads-loading-state">
              <CardContent className="flex flex-col items-center justify-center py-14 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-primary mb-2" />
                <p className="text-xs text-muted-foreground">
                  Loading leads...
                </p>
              </CardContent>
            </Card>
          ) : leads.length === 0 && leadsStatus.kind !== "error" ? (
            <Card className="border-dashed" data-testid="leads-empty-state">
              <CardContent className="flex flex-col items-center justify-center py-14 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary mb-3">
                  <Send className="h-5 w-5" />
                </div>
                <h2 className="text-sm font-semibold">No leads found</h2>
                <p className="mt-1 max-w-md text-xs text-muted-foreground">
                  {!hasActiveFilters && totalLeads === 0
                    ? "Start building your outbound pipeline by adding your first lead and linking it to a project."
                    : "No leads match your active project, status, or search filters."}
                </p>
                {initialStorageConfigured &&
                  !hasActiveFilters &&
                  totalLeads === 0 && (
                    <Button
                      type="button"
                      size="sm"
                      className="mt-4 h-8 text-xs gap-1.5"
                      onClick={() => {
                        setEditingLead(null);
                        setLeadDialogOpen(true);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add First Lead
                    </Button>
                  )}
              </CardContent>
            </Card>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="leads-table-caption"
              className="leads-table-wrapper rounded-lg border border-border/70 bg-card shadow-2xs"
              data-testid="leads-table-region"
            >
              <table id="leads-table" className="leads-data-table">
                <caption id="leads-table-caption" className="sr-only">
                  Lead outbound tracker and outreach history
                </caption>
                <thead>
                  <tr>
                    <th
                      scope="col"
                      data-type="text"
                      aria-sort={
                        sortState.sortBy === "name"
                          ? sortState.sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        onClick={() => handleSortColumn("name", "Lead")}
                      >
                        <span>Lead</span>
                        <ArrowUp
                          aria-hidden="true"
                          className="sort-indicator"
                        />
                      </button>
                    </th>

                    <th
                      scope="col"
                      data-type="text"
                      aria-sort={
                        sortState.sortBy === "project"
                          ? sortState.sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        onClick={() => handleSortColumn("project", "Project")}
                      >
                        <span>Project</span>
                        <ArrowUp
                          aria-hidden="true"
                          className="sort-indicator"
                        />
                      </button>
                    </th>

                    <th
                      scope="col"
                      data-type="text"
                      aria-sort={
                        sortState.sortBy === "company"
                          ? sortState.sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        onClick={() =>
                          handleSortColumn("company", "Company & Web")
                        }
                      >
                        <span>Company & Web</span>
                        <ArrowUp
                          aria-hidden="true"
                          className="sort-indicator"
                        />
                      </button>
                    </th>

                    <th scope="col">Contact</th>

                    <th
                      scope="col"
                      data-type="text"
                      aria-sort={
                        sortState.sortBy === "status"
                          ? sortState.sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        onClick={() => handleSortColumn("status", "Status")}
                      >
                        <span>Status</span>
                        <ArrowUp
                          aria-hidden="true"
                          className="sort-indicator"
                        />
                      </button>
                    </th>

                    <th scope="col">Message</th>

                    <th
                      scope="col"
                      data-type="number"
                      aria-sort={
                        sortState.sortBy === "lastContactedAt"
                          ? sortState.sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        onClick={() =>
                          handleSortColumn(
                            "lastContactedAt",
                            "Last Approached",
                          )
                        }
                      >
                        <span>Last Approached</span>
                        <ArrowUp
                          aria-hidden="true"
                          className="sort-indicator"
                        />
                      </button>
                    </th>

                    <th
                      scope="col"
                      data-type="number"
                      aria-sort={
                        sortState.sortBy === "nextFollowUpAt"
                          ? sortState.sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        onClick={() =>
                          handleSortColumn("nextFollowUpAt", "Next Follow-up")
                        }
                      >
                        <span>Next Follow-up</span>
                        <ArrowUp
                          aria-hidden="true"
                          className="sort-indicator"
                        />
                      </button>
                    </th>

                    <th scope="col">Actions</th>
                  </tr>
                </thead>

                <tbody
                  className={
                    leadsStatus.kind === "reloading"
                      ? "opacity-60 transition-opacity"
                      : undefined
                  }
                >
                  {leads.map((lead) => {
                    const projectLabel =
                      projectNameBySlug.get(lead.projectSlug) ||
                      lead.projectSlug;
                    const isOverdue =
                      lead.nextFollowUpAt != null &&
                      lead.nextFollowUpAt < nowMs &&
                      lead.status !== "won" &&
                      lead.status !== "lost";

                    return (
                      <tr
                        key={lead.id}
                        data-testid="lead-row"
                        data-lead-id={lead.id}
                      >
                        {/* Row Header: Lead Name & Role */}
                        <th scope="row" data-value={lead.name}>
                          <div className="flex flex-col gap-0.5 min-w-[150px]">
                            <button
                              type="button"
                              onClick={() => setSelectedLeadId(lead.id)}
                              className="text-left text-sm font-semibold text-foreground hover:text-primary transition-colors cursor-pointer"
                              data-testid="open-lead-detail-btn"
                            >
                              {lead.name}
                            </button>
                            {lead.role && (
                              <span className="text-[11px] font-normal text-muted-foreground truncate max-w-[200px]">
                                {lead.role}
                              </span>
                            )}
                          </div>
                        </th>

                        {/* Project Badge */}
                        <td data-value={projectLabel}>
                          <Badge
                            variant="secondary"
                            className="font-mono text-[11px] uppercase tracking-wider gap-1"
                            data-testid="lead-project-badge"
                          >
                            <FolderGit2 className="h-3 w-3 text-primary" />
                            {projectLabel}
                          </Badge>
                        </td>

                        {/* Company & Website */}
                        <td data-value={lead.company || lead.website || ""}>
                          <div className="flex flex-col gap-0.5 text-xs min-w-[140px]">
                            {lead.company ? (
                              <span className="font-medium text-foreground inline-flex items-center gap-1">
                                <Building2 className="h-3 w-3 text-muted-foreground shrink-0" />
                                <span className="truncate max-w-[180px]">
                                  {lead.company}
                                </span>
                              </span>
                            ) : (
                              <span className="text-muted-foreground/60">
                                —
                              </span>
                            )}
                            {lead.website && (
                              <a
                                href={lead.website}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline truncate max-w-[180px]"
                              >
                                <Globe className="h-3 w-3 shrink-0" />
                                <span className="truncate">
                                  {lead.website.replace(/^https?:\/\//i, "")}
                                </span>
                                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                              </a>
                            )}
                          </div>
                        </td>

                        {/* Contact Channels (Email, Phone, LinkedIn) */}
                        <td>
                          <div className="flex flex-col gap-1 text-xs min-w-[150px]">
                            {lead.email && (
                              <a
                                href={`mailto:${lead.email}`}
                                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground truncate max-w-[190px]"
                                title={lead.email}
                              >
                                <Mail className="h-3 w-3 shrink-0" />
                                <span className="truncate">{lead.email}</span>
                              </a>
                            )}
                            <div className="flex items-center gap-2.5">
                              {lead.phone && (
                                <a
                                  href={`tel:${lead.phone}`}
                                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                                  title={lead.phone}
                                >
                                  <Phone className="h-3 w-3 shrink-0" />
                                  <span>{lead.phone}</span>
                                </a>
                              )}
                              {lead.linkedinUrl && (
                                <a
                                  href={lead.linkedinUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                  <Link2 className="h-3 w-3 shrink-0" />
                                  <span>LinkedIn</span>
                                </a>
                              )}
                              {!lead.email &&
                                !lead.phone &&
                                !lead.linkedinUrl && (
                                  <span className="text-muted-foreground/60">
                                    —
                                  </span>
                                )}
                            </div>
                          </div>
                        </td>

                        {/* Pipeline Status */}
                        <td data-value={LEAD_STATUS_META[lead.status].label}>
                          <Select
                            value={lead.status}
                            onValueChange={(val) =>
                              handleQuickStatusChange(
                                lead.id,
                                val as LeadStatus,
                              )
                            }
                          >
                            <SelectTrigger
                              className="h-7 w-[142px] text-xs px-2"
                              data-testid="row-status-select"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {LEAD_STATUSES.map((st) => (
                                <SelectItem key={st} value={st}>
                                  <span className="flex items-center gap-1.5 text-xs">
                                    <span
                                      className="h-2 w-2 rounded-full"
                                      style={{
                                        backgroundColor:
                                          LEAD_STATUS_META[st].dotColor,
                                      }}
                                    />
                                    {LEAD_STATUS_META[st].label}
                                  </span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </td>

                        {/* Message */}
                        <td data-testid="lead-message-cell">
                          {lead.message ? (
                            <p
                              className="line-clamp-2 max-w-[240px] min-w-[160px] text-xs text-muted-foreground"
                              title={lead.message}
                            >
                              {lead.message}
                            </p>
                          ) : (
                            <span className="text-xs text-muted-foreground/60">
                              —
                            </span>
                          )}
                        </td>

                        {/* Last Approached & Outreach Count */}
                        <td data-value={String(lead.lastContactedAt ?? 0)}>
                          <div className="flex flex-col gap-1 text-xs min-w-[155px]">
                            <div className="flex items-center gap-1.5">
                              <Clock className="h-3 w-3 text-muted-foreground shrink-0" />
                              <span className="font-medium text-foreground">
                                {formatShortTimestamp(lead.lastContactedAt)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge
                                variant="outline"
                                className="text-[10px] px-1.5 py-0"
                                data-testid="lead-outreach-count"
                              >
                                {lead.outreachCount}{" "}
                                {lead.outreachCount === 1 ? "log" : "logs"}
                              </Badge>
                              {lead.lastChannel && (
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] px-1.5 py-0 ${
                                    OUTREACH_CHANNEL_META[lead.lastChannel]
                                      .badgeClass
                                  }`}
                                >
                                  {
                                    OUTREACH_CHANNEL_META[lead.lastChannel]
                                      .label
                                  }
                                </Badge>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Next Follow-up */}
                        <td
                          data-value={String(
                            lead.nextFollowUpAt ?? Number.MAX_SAFE_INTEGER,
                          )}
                        >
                          {lead.nextFollowUpAt ? (
                            <div
                              className={`inline-flex items-center gap-1 text-xs ${
                                isOverdue
                                  ? "font-semibold text-amber-600 dark:text-amber-400"
                                  : "text-muted-foreground"
                              }`}
                            >
                              <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                {formatShortTimestamp(lead.nextFollowUpAt)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground/60">
                              —
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-xs gap-1"
                              onClick={() => setLogDialogLead(lead)}
                              data-testid="row-log-approach-btn"
                            >
                              <MessageSquarePlus className="h-3.5 w-3.5 text-primary" />
                              Log
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              onClick={() => setSelectedLeadId(lead.id)}
                              data-testid="row-view-history-btn"
                            >
                              History
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <InfiniteScrollSentinel
                hasMore={hasMoreLeads}
                status={leadsStatus}
                loadedCount={leads.length}
                totalCount={totalLeads}
                itemLabel="leads"
                onLoadMore={handleLoadMoreLeads}
                testIdPrefix="leads"
              />
            </div>
          )
        ) : (
          /* Chronological Outreach Activity Log Feed */
          <Card
            className="border-border/70"
            data-testid="outreach-activity-feed"
          >
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-border/60 pb-2.5">
                <h2 className="text-sm font-semibold">
                  Chronological Approach Logs ({displayedLogsCount})
                </h2>
                <span className="text-xs text-muted-foreground">
                  All logged approaches across{" "}
                  {projectFilter === "all"
                    ? "all projects"
                    : projectNameBySlug.get(projectFilter) || projectFilter}
                </span>
              </div>

              {logsStatus.kind === "reloading" && logs.length === 0 ? (
                <div
                  className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground"
                  data-testid="lead-logs-tab-loading"
                >
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading outreach logs...
                </div>
              ) : logs.length === 0 && logsStatus.kind !== "error" ? (
                <div className="py-12 text-center text-xs text-muted-foreground">
                  No outreach logs recorded yet. Click &ldquo;Log&rdquo; on any
                  lead row to record an approach.
                </div>
              ) : (
                <>
                  {logs.length > 0 && (
                    <ol className="space-y-2.5 list-none p-0 m-0">
                      {logs.map((log) => {
                        const lead = leadById.get(log.leadId);
                        const chMeta =
                          OUTREACH_CHANNEL_META[log.channel] ??
                          OUTREACH_CHANNEL_META.other;
                        const outMeta =
                          OUTREACH_OUTCOME_META[log.outcome] ??
                          OUTREACH_OUTCOME_META.sent;
                        const leadName =
                          log.leadName ?? lead?.name ?? "Deleted Lead";
                        const leadCompany =
                          log.leadCompany ?? lead?.company ?? null;
                        const leadProjectSlug =
                          log.leadProjectSlug ?? lead?.projectSlug ?? null;
                        const projLabel = leadProjectSlug
                          ? projectNameBySlug.get(leadProjectSlug) ||
                            leadProjectSlug
                          : "unknown";
                        const canOpenLead = Boolean(log.leadName || lead);

                        return (
                          <li
                            key={log.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/15 p-3 text-xs"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={!canOpenLead}
                                  onClick={() =>
                                    canOpenLead && setSelectedLeadId(log.leadId)
                                  }
                                  className="font-semibold text-foreground hover:text-primary cursor-pointer disabled:cursor-default disabled:hover:text-foreground"
                                >
                                  {leadName}
                                </button>
                                {leadCompany && (
                                  <span className="text-muted-foreground">
                                    ({leadCompany})
                                  </span>
                                )}
                                <Badge
                                  variant="secondary"
                                  className="font-mono text-[10px] uppercase"
                                >
                                  {projLabel}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${chMeta.badgeClass}`}
                                >
                                  {chMeta.label}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${outMeta.badgeClass}`}
                                >
                                  {outMeta.label}
                                </Badge>
                              </div>

                              {(log.subject || log.message) && (
                                <p className="text-muted-foreground truncate max-w-2xl">
                                  {log.subject ? (
                                    <strong className="text-foreground mr-1.5">
                                      {log.subject}:
                                    </strong>
                                  ) : null}
                                  {log.message}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0 text-[11px] text-muted-foreground">
                              <Clock className="h-3 w-3" />
                              <time
                                dateTime={new Date(
                                  log.approachedAt,
                                ).toISOString()}
                              >
                                {formatShortTimestamp(log.approachedAt)}
                              </time>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}

                  <InfiniteScrollSentinel
                    hasMore={hasMoreLogs}
                    status={logsStatus}
                    loadedCount={logs.length}
                    totalCount={totalLogs}
                    itemLabel="logs"
                    onLoadMore={handleLoadMoreLogs}
                    testIdPrefix="lead-logs"
                  />
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Create / Edit Lead Dialog */}
      <LeadDialog
        open={leadDialogOpen}
        onOpenChange={(open) => {
          setLeadDialogOpen(open);
          if (!open) setEditingLead(null);
        }}
        projects={projects}
        defaultProjectSlug={projectFilter}
        lead={editingLead}
        onCreate={handleCreateLead}
        onUpdate={handleUpdateLead}
      />

      {/* Quick Log Approach Dialog */}
      <LogApproachDialog
        open={Boolean(logDialogLead)}
        onOpenChange={(open) => {
          if (!open) setLogDialogLead(null);
        }}
        lead={logDialogLead}
        onSubmitLog={handleSubmitApproachLog}
      />

      {/* Lead Detail & Outreach History Sheet */}
      <LeadDetailSheet
        open={Boolean(selectedLead)}
        onOpenChange={(open) => {
          if (!open) setSelectedLeadId(null);
        }}
        lead={selectedLead}
        projectLabel={
          selectedLead
            ? projectNameBySlug.get(selectedLead.projectSlug) ||
              selectedLead.projectSlug
            : ""
        }
        logs={selectedLeadLogs}
        loadingLogs={
          selectedLeadId !== null && loadingLogsForLeadId === selectedLeadId
        }
        nowMs={nowMs}
        onStatusChange={handleQuickStatusChange}
        onOpenLogDialog={(lead) => setLogDialogLead(lead)}
        onEditLead={(lead) => {
          setEditingLead(lead);
          setLeadDialogOpen(true);
        }}
        onDeleteLead={handleDeleteLead}
        onDeleteLog={handleDeleteLog}
      />
    </div>
  );
}
