import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  CARD_ATTACHMENT_STAGES,
  createCardAttachmentUploadUrl,
  defaultKanbanAttachmentDeps,
  deleteCardAttachment,
  KanbanAttachmentError,
  listCardAttachments,
  MAX_BASE64_UPLOAD_BYTES,
  registerCardAttachment,
  uploadCardAttachmentBuffer,
  type KanbanAttachmentDeps,
  type KanbanAttachmentStorage,
} from "@/lib/kanban/attachments";
import {
  CARD_PRIORITIES,
  createTask,
  defaultKanbanDbDeps,
  getTask,
  KanbanServiceError,
  listProjectsWithColumns,
  listTasks,
  moveTask,
  updateTask,
  type EnrichedKanbanCard,
  type KanbanDbDeps,
} from "@/lib/kanban/service";
import {
  createDashboardProject,
  ProjectServiceError,
} from "@/lib/projects/registry";
import type { KanbanCardAttachmentData } from "@/types/kanban";
import type { KanbanMcpActor } from "./tokens";

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

const ok = (data: Record<string, unknown>): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  structuredContent: data,
});

const fail = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

function formatTask(card: EnrichedKanbanCard) {
  return {
    id: card.id,
    projectSlug: card.project_slug,
    boardId: card.board_id,
    columnId: card.column_id,
    status: card.status_name,
    title: card.title,
    description: card.description,
    priority: card.priority,
    position: card.position,
    createdBy: card.created_by,
    attachmentCounts: card.attachment_counts ?? {
      report: 0,
      resolution: 0,
      total: 0,
    },
    createdAt: new Date(card.created_at).toISOString(),
    updatedAt: new Date(card.updated_at).toISOString(),
  };
}

function formatAttachment(att: KanbanCardAttachmentData) {
  return {
    id: att.id,
    cardId: att.card_id,
    stage: att.stage,
    mediaType: att.media_type,
    mimeType: att.mime_type,
    filename: att.filename,
    caption: att.caption,
    sizeBytes: att.size_bytes,
    uploadedBy: att.uploaded_by,
    uploadedByRole: att.uploaded_by_role,
    contentUrl: att.content_url ?? null,
    downloadUrl: att.download_url ?? null,
    createdAt: new Date(att.created_at).toISOString(),
  };
}

function handleError(err: unknown): ToolResult {
  if (err instanceof KanbanServiceError) {
    return fail(`${err.message} (status ${err.status})`);
  }
  if (err instanceof KanbanAttachmentError) {
    return fail(`${err.message} (status ${err.status})`);
  }
  if (err instanceof ProjectServiceError) {
    return fail(`${err.message} (status ${err.status})`);
  }
  return fail(err instanceof Error ? err.message : String(err));
}

export type KanbanMcpServerDeps = Partial<KanbanDbDeps> & {
  attachmentStorage?: KanbanAttachmentStorage;
};

export function createKanbanMcpServer(
  actor: KanbanMcpActor,
  overrides: KanbanMcpServerDeps = {},
): McpServer {
  const { attachmentStorage, ...dbOverrides } = overrides;
  const deps: KanbanDbDeps = { ...defaultKanbanDbDeps, ...dbOverrides };
  const attachmentDeps: KanbanAttachmentDeps = {
    query: deps.query,
    now: deps.now,
    newId: deps.newId,
    storage: attachmentStorage ?? defaultKanbanAttachmentDeps.storage,
  };

  const server = new McpServer(
    { name: "potencia-kanban", version: "1.1.0" },
    {
      instructions:
        "Potencia Dashboard Kanban MCP. Call list_projects to see available project slugs and status columns " +
        "(e.g. 'Backlog', 'To do', 'In Progress', 'Review', 'Done'). Use list_tasks or get_task to retrieve tasks " +
        "(get_task also returns client bug-report screenshots/videos and post-fix resolution media with downloadUrl). " +
        "When fixing a bug, attach one or more post-fix screenshots or videos with captions using attach_task_media_base64 " +
        "(for files <= 3 MB) or create_task_attachment_upload_url + register_task_attachment (for larger videos up to 100 MB, " +
        "default stage='resolution'), then move the task with change_task_status.",
    },
  );

  server.registerTool(
    "list_projects",
    {
      description:
        "List available Kanban projects (by projectSlug) along with their status columns.",
      inputSchema: {},
    },
    async () => {
      try {
        const projects = await listProjectsWithColumns(deps);
        return ok({
          projects: projects.map((p) => ({
            slug: p.slug,
            name: p.name,
            tagline: p.tagline,
            boardId: p.boardId,
            columns: p.columns.map((c) => ({
              id: c.id,
              name: c.name,
              position: c.position,
            })),
          })),
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "create_project",
    {
      description:
        "Create a new dashboard project and its default Kanban board columns.",
      inputSchema: {
        name: z.string().min(1).max(300).describe("Project display name."),
        slug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Optional unique project slug. Defaults to slugified name."),
        tagline: z
          .string()
          .max(500)
          .optional()
          .describe("Optional project tagline / description."),
      },
    },
    async ({ name, slug, tagline }) => {
      try {
        const project = await createDashboardProject(
          {
            name,
            slug,
            tagline,
            createdBy: actor.userId,
          },
          deps,
        );
        return ok({ project });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "list_tasks",
    {
      description:
        "Retrieve Kanban tasks for a project. Supports filtering by status (column name like 'To do' / 'In Progress' or columnId), priority, and text search. Includes attachmentCounts per task.",
      inputSchema: {
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Project slug (e.g. 'lawa'). Defaults to 'lawa'."),
        status: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe(
            "Filter by status column name (e.g. 'Backlog', 'To do', 'In Progress', 'Review', 'Done') or columnId.",
          ),
        priority: z.enum(CARD_PRIORITIES).optional(),
        search: z
          .string()
          .max(200)
          .optional()
          .describe("Case-insensitive substring match against title or description."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe("Optional maximum number of tasks to return."),
      },
    },
    async (args) => {
      try {
        const result = await listTasks(args, deps);
        return ok({
          project: {
            slug: result.project.slug,
            name: result.project.name,
            boardId: result.project.boardId,
          },
          columns: result.columns.map((c) => ({
            id: c.id,
            name: c.name,
            position: c.position,
          })),
          totalMatched: result.totalMatched,
          tasks: result.tasks.map(formatTask),
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "get_task",
    {
      description:
        "Retrieve full details of a single Kanban task by its cardId, including all report (before) and resolution (after-fix) media attachments and download URLs.",
      inputSchema: {
        cardId: z.string().min(1).max(128).describe("Task / card ID (e.g. 'card_...')"),
      },
    },
    async ({ cardId }) => {
      try {
        const [card, attachments] = await Promise.all([
          getTask(cardId, deps),
          listCardAttachments(
            cardId,
            { includeDownloadUrls: true },
            attachmentDeps,
          ),
        ]);
        const formatted = attachments.map(formatAttachment);
        return ok({
          task: formatTask(card),
          attachments: {
            report: formatted.filter((a) => a.stage === "report"),
            resolution: formatted.filter((a) => a.stage === "resolution"),
          },
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "create_task",
    {
      description:
        "Create a new Kanban task card on a project board. Defaults to the 'To do' column and 'medium' priority.",
      inputSchema: {
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Project slug (e.g. 'lawa'). Defaults to 'lawa'."),
        title: z.string().min(1).max(300).describe("Task title."),
        description: z.string().max(10000).optional().describe("Optional task description."),
        status: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe(
            "Target status column name (e.g. 'Backlog', 'To do', 'In Progress', 'Review', 'Done') or columnId. Defaults to 'To do'.",
          ),
        priority: z.enum(CARD_PRIORITIES).optional().describe("Task priority. Defaults to 'medium'."),
        position: z
          .enum(["top", "bottom"])
          .optional()
          .describe("Insert at 'top' or 'bottom' of the target column. Defaults to 'bottom'."),
      },
    },
    async (args) => {
      try {
        const card = await createTask(
          {
            projectSlug: args.projectSlug ?? "lawa",
            title: args.title,
            description: args.description,
            status: args.status,
            priority: args.priority,
            position: args.position,
            createdBy: actor.userId,
            strictPriority: true,
          },
          deps,
        );
        return ok({ task: formatTask(card) });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "change_task_status",
    {
      description:
        "Move a Kanban task to a different status column (e.g. 'Backlog', 'To do', 'In Progress', 'Review', 'Done') and optionally position it.",
      inputSchema: {
        cardId: z.string().min(1).max(128).describe("Task / card ID to move."),
        status: z
          .string()
          .min(1)
          .max(128)
          .describe("Destination status column name (e.g. 'In Progress', 'Done') or columnId."),
        position: z
          .union([z.enum(["top", "bottom"]), z.number().int().min(0)])
          .optional()
          .describe("Optional destination position ('top', 'bottom', or 0-based index). Defaults to 'bottom'."),
      },
    },
    async ({ cardId, status, position }) => {
      try {
        const card = await moveTask(
          {
            cardId,
            status,
            toPosition: position,
          },
          deps,
        );
        return ok({ task: formatTask(card) });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "update_task",
    {
      description:
        "Update a Kanban task's title, description, priority, and/or status column. Unspecified fields remain unchanged.",
      inputSchema: {
        cardId: z.string().min(1).max(128).describe("Task / card ID to update."),
        title: z.string().min(1).max(300).optional(),
        description: z.string().max(10000).nullable().optional(),
        priority: z.enum(CARD_PRIORITIES).optional(),
        status: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("New status column name or columnId."),
      },
    },
    async ({ cardId, title, description, priority, status }) => {
      try {
        const card = await updateTask(
          {
            cardId,
            title,
            description,
            priority,
            status,
            strictPriority: true,
          },
          deps,
        );
        return ok({ task: formatTask(card) });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "list_task_attachments",
    {
      description:
        "List screenshots and videos attached to a Kanban card, optionally filtered by stage ('report' for client bug reports, 'resolution' for post-fix proof). Includes presigned download URLs.",
      inputSchema: {
        cardId: z.string().min(1).max(128).describe("Task / card ID."),
        stage: z
          .enum(CARD_ATTACHMENT_STAGES)
          .optional()
          .describe("Optional filter: 'report' (before / bug report) or 'resolution' (after fix)."),
      },
    },
    async ({ cardId, stage }) => {
      try {
        const attachments = await listCardAttachments(
          cardId,
          { stage, includeDownloadUrls: true },
          attachmentDeps,
        );
        return ok({
          cardId,
          total: attachments.length,
          attachments: attachments.map(formatAttachment),
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "attach_task_media_base64",
    {
      description:
        "Attach a screenshot or short video (<= 3 MB decoded) directly to a Kanban card in one step. Call multiple times to attach multiple screenshots/videos. Defaults to stage='resolution' (post-fix proof).",
      inputSchema: {
        cardId: z.string().min(1).max(128).describe("Task / card ID."),
        filename: z
          .string()
          .min(1)
          .max(180)
          .describe("Filename with extension (e.g. 'after-fix.png', 'fixed-flow.mp4')."),
        mimeType: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("MIME type (e.g. 'image/png', 'video/mp4'). Inferred from filename if omitted."),
        base64: z
          .string()
          .min(1)
          .describe("Base64-encoded file bytes (optional data URI prefix is stripped automatically)."),
        caption: z
          .string()
          .max(2000)
          .optional()
          .describe("Description explaining what this screenshot/video shows."),
        stage: z
          .enum(CARD_ATTACHMENT_STAGES)
          .optional()
          .describe("'resolution' (default, after-fix proof) or 'report' (bug report / before)."),
      },
    },
    async ({ cardId, filename, mimeType, base64, caption, stage }) => {
      try {
        const stripped = base64.replace(/^data:[^;]+;base64,/, "").trim();
        const buffer = Buffer.from(stripped, "base64");
        if (buffer.length === 0) {
          return fail("Decoded base64 payload is empty (status 400)");
        }
        const attachment = await uploadCardAttachmentBuffer(
          {
            cardId,
            filename,
            mimeType,
            buffer,
            stage: stage ?? "resolution",
            caption,
            uploadedBy: actor.userId,
            uploadedByRole: "agent",
            maxBytes: MAX_BASE64_UPLOAD_BYTES,
            includeDownloadUrl: true,
          },
          attachmentDeps,
        );
        return ok({ attachment: formatAttachment(attachment) });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "create_task_attachment_upload_url",
    {
      description:
        "Generate a short-lived presigned R2 PUT URL for uploading larger videos or screenshots (up to 100 MB) to a Kanban card. After uploading with PUT, call register_task_attachment with the returned uploadKey.",
      inputSchema: {
        cardId: z.string().min(1).max(128).describe("Task / card ID."),
        filename: z
          .string()
          .min(1)
          .max(180)
          .describe("Filename with extension (e.g. 'fix-demo.mp4', 'after-fix.webm')."),
        mimeType: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("MIME type (e.g. 'video/mp4'). Inferred from filename if omitted."),
        expiresInSeconds: z
          .number()
          .int()
          .min(60)
          .max(3600)
          .optional()
          .describe("Presigned URL TTL in seconds (60..3600, default 900)."),
      },
    },
    async ({ cardId, filename, mimeType, expiresInSeconds }) => {
      try {
        const result = await createCardAttachmentUploadUrl(
          { cardId, filename, mimeType, expiresInSeconds },
          attachmentDeps,
        );
        return ok(result);
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "register_task_attachment",
    {
      description:
        "Register a media file previously uploaded to R2 via create_task_attachment_upload_url. Call multiple times for multiple files. Defaults to stage='resolution' (post-fix proof).",
      inputSchema: {
        cardId: z.string().min(1).max(128).describe("Task / card ID."),
        uploadKey: z
          .string()
          .min(1)
          .max(512)
          .describe("The uploadKey returned by create_task_attachment_upload_url."),
        filename: z.string().min(1).max(180).describe("Original filename with extension."),
        mimeType: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("MIME type (inferred from filename if omitted)."),
        caption: z
          .string()
          .max(2000)
          .optional()
          .describe("Description explaining what this screenshot/video shows."),
        stage: z
          .enum(CARD_ATTACHMENT_STAGES)
          .optional()
          .describe("'resolution' (default, after-fix proof) or 'report' (bug report / before)."),
      },
    },
    async ({ cardId, uploadKey, filename, mimeType, caption, stage }) => {
      try {
        const attachment = await registerCardAttachment(
          {
            cardId,
            uploadKey,
            filename,
            mimeType,
            stage: stage ?? "resolution",
            caption,
            uploadedBy: actor.userId,
            uploadedByRole: "agent",
            includeDownloadUrl: true,
          },
          attachmentDeps,
        );
        return ok({ attachment: formatAttachment(attachment) });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "delete_task_attachment",
    {
      description:
        "Delete an attached screenshot or video from a Kanban card (removes both the D1 record and R2 object).",
      inputSchema: {
        cardId: z.string().min(1).max(128).describe("Task / card ID."),
        attachmentId: z.string().min(1).max(128).describe("Attachment ID (e.g. 'att_...')."),
      },
    },
    async ({ cardId, attachmentId }) => {
      try {
        const deleted = await deleteCardAttachment(
          cardId,
          attachmentId,
          attachmentDeps,
        );
        return ok({ deleted: true, ...deleted });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  return server;
}
