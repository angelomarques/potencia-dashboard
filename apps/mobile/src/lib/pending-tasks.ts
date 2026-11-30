import type { PendingDueTask } from "./types";

export function localDayBounds(nowMs: number): {
  dueFromMs: number;
  dueToMs: number;
} {
  const now = new Date(nowMs);
  const dueFromMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  return { dueFromMs, dueToMs: dueFromMs + 24 * 60 * 60 * 1000 };
}

export function parsePendingDueTasks(raw: unknown): PendingDueTask[] {
  if (!raw || typeof raw !== "object") {
    return [];
  }
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.tasks)) {
    return [];
  }
  const tasks: PendingDueTask[] = [];
  for (const item of record.tasks) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const task = item as Record<string, unknown>;
    if (
      typeof task.id !== "string" ||
      typeof task.title !== "string" ||
      typeof task.due_date !== "number" ||
      typeof task.priority !== "string" ||
      typeof task.status_name !== "string" ||
      typeof task.project_slug !== "string" ||
      typeof task.project_name !== "string"
    ) {
      continue;
    }
    tasks.push({
      id: task.id,
      title: task.title,
      dueDate: task.due_date,
      priority: task.priority,
      statusName: task.status_name,
      projectSlug: task.project_slug,
      projectName: task.project_name,
    });
  }
  return tasks;
}
