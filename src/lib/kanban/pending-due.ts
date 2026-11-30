import type { KanbanCardData, KanbanColumnData } from "@/types/kanban";

export interface PendingDueTask {
  id: string;
  title: string;
  dueDate: number;
  priority: string;
  statusName: string;
  projectSlug: string;
  projectName: string;
}

export interface BoardSnapshot {
  project: { slug: string; name: string };
  columns: KanbanColumnData[];
  cards: KanbanCardData[];
}

function normalizeStatusKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isDoneColumnName(name: string): boolean {
  return normalizeStatusKey(name) === "done";
}

export function isDueInRange(
  dueDate: number | null,
  dueFromMs: number,
  dueToMs: number,
): dueDate is number {
  return dueDate != null && dueDate >= dueFromMs && dueDate < dueToMs;
}

export function utcDayBounds(nowMs: number): {
  dueFromMs: number;
  dueToMs: number;
} {
  const now = new Date(nowMs);
  const dueFromMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return { dueFromMs, dueToMs: dueFromMs + 24 * 60 * 60 * 1000 };
}

export function selectPendingDueTasks(
  boards: BoardSnapshot[],
  dueFromMs: number,
  dueToMs: number,
): PendingDueTask[] {
  const tasks: PendingDueTask[] = [];
  for (const board of boards) {
    const colById = new Map(board.columns.map((column) => [column.id, column]));
    for (const card of board.cards) {
      if (!isDueInRange(card.due_date, dueFromMs, dueToMs)) {
        continue;
      }
      const column = colById.get(card.column_id);
      const statusName = column?.name ?? card.column_id;
      if (isDoneColumnName(statusName)) {
        continue;
      }
      tasks.push({
        id: card.id,
        title: card.title,
        dueDate: card.due_date,
        priority: card.priority,
        statusName,
        projectSlug: board.project.slug,
        projectName: board.project.name,
      });
    }
  }
  return tasks.sort((a, b) => {
    if (a.dueDate !== b.dueDate) {
      return a.dueDate - b.dueDate;
    }
    return a.projectName.localeCompare(b.projectName);
  });
}

export function pendingDueTaskToJson(task: PendingDueTask) {
  return {
    id: task.id,
    title: task.title,
    due_date: task.dueDate,
    priority: task.priority,
    status_name: task.statusName,
    project_slug: task.projectSlug,
    project_name: task.projectName,
  };
}
