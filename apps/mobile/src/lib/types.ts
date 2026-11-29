export type SessionUser = {
  id: string;
  name: string;
  email: string;
};

export type AuthState =
  | { status: "anonymous" }
  | { status: "authenticated"; user: SessionUser; cookieHeader: string };

export type CardPriority = "low" | "medium" | "high" | "urgent";

export type KanbanCard = {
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
};

export type KanbanColumn = {
  id: string;
  board_id: string;
  name: string;
  position: number;
  color: string | null;
  created_at: number;
};

export type KanbanBoard = {
  id: string;
  app_id: string;
  name: string;
  description: string | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
};

export type FullBoard = {
  board: KanbanBoard;
  columns: KanbanColumn[];
  cards: KanbanCard[];
};

export type DashboardProject = {
  slug: string;
  name: string;
  tagline: string;
};

export type YoutubeChannel = {
  id: string;
  name: string;
  handle: string | null;
  youtube_channel_id: string | null;
  token_status: string;
  notes: string | null;
};

export type YoutubeVideo = {
  id: string;
  channel_id: string;
  title: string;
  episode: string | null;
  status: string;
  privacy_status: string;
  r2_key: string | null;
  r2_size_bytes: number | null;
  youtube_video_id: string | null;
  created_at: number;
  updated_at: number;
};

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };
