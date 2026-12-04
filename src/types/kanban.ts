export type CardPriority = "low" | "medium" | "high" | "urgent";

export type CardAttachmentStage = "report" | "resolution";
export type CardAttachmentMediaType = "image" | "video";
export type CardAttachmentUploaderRole = "user" | "agent";

export interface KanbanCardAttachmentCounts {
  report: number;
  resolution: number;
  total: number;
}

export interface KanbanCardAttachmentData {
  id: string;
  card_id: string;
  stage: CardAttachmentStage;
  media_type: CardAttachmentMediaType;
  mime_type: string;
  filename: string;
  caption: string | null;
  size_bytes: number;
  r2_bucket: string;
  r2_key: string;
  uploaded_by: string | null;
  uploaded_by_role: CardAttachmentUploaderRole;
  created_at: number;
  /** Authenticated dashboard route for streaming/redirecting the media file. */
  content_url?: string;
  /** Optional short-lived presigned R2 GET URL (e.g. returned to MCP agents). */
  download_url?: string | null;
}

export interface KanbanCardData {
  id: string;
  column_id: string;
  board_id: string;
  title: string;
  description: string | null;
  position: number;
  priority: CardPriority | string;
  assignee_id: string | null;
  due_date: number | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  attachment_counts?: KanbanCardAttachmentCounts;
}

export interface KanbanColumnData {
  id: string;
  board_id: string;
  name: string;
  position: number;
  color: string | null;
  created_at: number;
}

export interface KanbanBoardData {
  id: string;
  app_id: string;
  name: string;
  description: string | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
}

export interface FullBoardData {
  board: KanbanBoardData;
  columns: KanbanColumnData[];
  cards: KanbanCardData[];
}
