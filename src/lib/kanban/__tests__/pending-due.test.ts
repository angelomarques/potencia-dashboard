import { describe, expect, it } from "vitest";
import type { KanbanCardData, KanbanColumnData } from "@/types/kanban";
import {
  isDoneColumnName,
  selectPendingDueTasks,
  utcDayBounds,
} from "../pending-due";

function column(
  id: string,
  name: string,
  boardId: string,
): KanbanColumnData {
  return {
    id,
    board_id: boardId,
    name,
    position: 0,
    color: null,
    created_at: 0,
  };
}

function card(
  id: string,
  boardId: string,
  columnId: string,
  dueDate: number | null,
  title = id,
): KanbanCardData {
  return {
    id,
    column_id: columnId,
    board_id: boardId,
    title,
    description: null,
    position: 0,
    priority: "medium",
    assignee_id: null,
    due_date: dueDate,
    created_by: null,
    created_at: 0,
    updated_at: 0,
  };
}

describe("pending due tasks", () => {
  it("treats Done (any punctuation) as done", () => {
    expect(isDoneColumnName("Done")).toBe(true);
    expect(isDoneColumnName("done")).toBe(true);
    expect(isDoneColumnName("  DONE  ")).toBe(true);
    expect(isDoneColumnName("To do")).toBe(false);
    expect(isDoneColumnName("Review")).toBe(false);
  });

  it("keeps pending cards due in the local-day window across projects", () => {
    const { dueFromMs, dueToMs } = utcDayBounds(
      Date.UTC(2026, 10, 30, 15, 0, 0),
    );
    const inWindow = dueFromMs + 3 * 60 * 60 * 1000;
    const yesterday = dueFromMs - 1;
    const tomorrow = dueToMs;

    const tasks = selectPendingDueTasks(
      [
        {
          project: { slug: "lawa", name: "Lawa" },
          columns: [
            column("todo", "To do", "board_lawa"),
            column("done", "Done", "board_lawa"),
          ],
          cards: [
            card("due-today", "board_lawa", "todo", inWindow, "Call client"),
            card("done-today", "board_lawa", "done", inWindow, "Shipped"),
            card("no-due", "board_lawa", "todo", null, "Backlog"),
            card("yesterday", "board_lawa", "todo", yesterday, "Old"),
          ],
        },
        {
          project: { slug: "studio", name: "Studio" },
          columns: [column("progress", "In Progress", "board_studio")],
          cards: [
            card(
              "studio-today",
              "board_studio",
              "progress",
              inWindow,
              "Cut trailer",
            ),
            card(
              "studio-tomorrow",
              "board_studio",
              "progress",
              tomorrow,
              "Later",
            ),
          ],
        },
      ],
      dueFromMs,
      dueToMs,
    );

    expect(tasks.map((task) => task.id)).toEqual([
      "due-today",
      "studio-today",
    ]);
    expect(tasks[0]?.projectSlug).toBe("lawa");
    expect(tasks[1]?.projectSlug).toBe("studio");
    expect(tasks.every((task) => task.statusName !== "Done")).toBe(true);
  });
});
