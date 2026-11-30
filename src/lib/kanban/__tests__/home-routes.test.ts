import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/server", () => ({
  getSession: vi.fn(),
}));

vi.mock("@/lib/kanban/service", () => ({
  listPendingDueTasks: vi.fn(),
}));

vi.mock("@/lib/leads/repo", () => ({
  leadsStorageConfigured: vi.fn(),
  listLeads: vi.fn(),
  listAllOutreachLogs: vi.fn(),
}));

import { getSession } from "@/lib/auth/server";
import { listPendingDueTasks } from "@/lib/kanban/service";
import { GET as getTasks } from "@/app/api/tasks/route";
import { GET as getMetrics } from "@/app/api/leads/metrics/route";
import { leadsStorageConfigured } from "@/lib/leads/repo";

describe("home summary API routes", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockReset();
    vi.mocked(listPendingDueTasks).mockReset();
    vi.mocked(leadsStorageConfigured).mockReset();
  });

  it("rejects unauthenticated metrics and tasks", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    const metrics = await getMetrics();
    const tasks = await getTasks(
      new NextRequest("http://localhost/api/tasks?pending=1"),
    );
    expect(metrics.status).toBe(401);
    expect(tasks.status).toBe(401);
  });

  it("returns empty lead metrics when storage is off", async () => {
    vi.mocked(getSession).mockResolvedValue({
      user: { id: "user_1" },
    } as Awaited<ReturnType<typeof getSession>>);
    vi.mocked(leadsStorageConfigured).mockReturnValue(false);

    const res = await getMetrics();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.storageConfigured).toBe(false);
    expect(json.metrics).toEqual({
      windowDays: 7,
      approachedLast7Days: 0,
      convertedToSales: 0,
    });
  });

  it("lists pending due tasks using the client local-day window", async () => {
    vi.mocked(getSession).mockResolvedValue({
      user: { id: "user_1" },
    } as Awaited<ReturnType<typeof getSession>>);
    vi.mocked(listPendingDueTasks).mockResolvedValue([
      {
        id: "card_1",
        title: "Call client",
        dueDate: 150,
        priority: "high",
        statusName: "To do",
        projectSlug: "lawa",
        projectName: "Lawa",
      },
    ]);

    const res = await getTasks(
      new NextRequest(
        "http://localhost/api/tasks?pending=1&dueFrom=100&dueTo=200",
      ),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.timezone).toBe("client_local_day");
    expect(json.dueFrom).toBe(100);
    expect(json.dueTo).toBe(200);
    expect(json.tasks).toEqual([
      {
        id: "card_1",
        title: "Call client",
        due_date: 150,
        priority: "high",
        status_name: "To do",
        project_slug: "lawa",
        project_name: "Lawa",
      },
    ]);
    expect(listPendingDueTasks).toHaveBeenCalledWith({
      dueFromMs: 100,
      dueToMs: 200,
    });
  });
});
