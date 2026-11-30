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
  boardId?: string;
  appId?: string;
  kind: "kanban" | "video_creation";
  youtubeChannelId: string | null;
};

export type ProductionNodeKind =
  | "research"
  | "gather_resources"
  | "write_script"
  | "narration"
  | "scenes"
  | "animations"
  | "editing";

export type ProductionNodeStatus = "idle" | "in_progress" | "done";

export type ProductionNode = {
  id: string;
  graphId: string;
  kind: ProductionNodeKind;
  title: string;
  status: ProductionNodeStatus;
  notes: string | null;
  layoutX: number;
  layoutY: number;
  youtubeVideoId: string | null;
};

export type ProductionEdge = {
  id: string;
  graphId: string;
  fromNodeId: string;
  toNodeId: string;
};

export type ProductionGraph = {
  id: string;
  appId: string;
  nodes: ProductionNode[];
  edges: ProductionEdge[];
};

export type VideoClip = {
  id: string;
  r2Key: string;
  filename: string;
  durationMs: number;
  trimInMs: number;
  trimOutMs: number;
  sortOrder: number;
};

export type VideoCaption = {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
};

export type VideoComposition = {
  version: 1;
  videoId: string;
  nodeId: string;
  channelId: string;
  clips: VideoClip[];
  captions: VideoCaption[];
  export: { status: string; error?: string };
};

export type EditorSession = {
  project: DashboardProject;
  node: ProductionNode;
  video: {
    id: string;
    channelId: string;
    title: string;
    status: string;
    r2Key: string | null;
  };
  composition: VideoComposition;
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

export type PushDevice = {
  token: string;
  platform: "android";
  userId: string;
  updatedAt: number;
};

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };

export const HOME_METRIC_KINDS = [
  "leads_approached_last_7_days",
  "leads_converted_to_sales",
] as const;

export type HomeMetricKind = (typeof HOME_METRIC_KINDS)[number];

export type HomeMetricCardConfig = {
  id: string;
  kind: HomeMetricKind;
  enabled: boolean;
};

export type LeadOutreachMetrics = {
  windowDays: 7;
  approachedLast7Days: number;
  convertedToSales: number;
};

export type PendingDueTask = {
  id: string;
  title: string;
  dueDate: number;
  priority: string;
  statusName: string;
  projectSlug: string;
  projectName: string;
};
