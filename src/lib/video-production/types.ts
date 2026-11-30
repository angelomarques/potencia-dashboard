export const PRODUCTION_NODE_KINDS = [
  "research",
  "gather_resources",
  "write_script",
  "narration",
  "scenes",
  "animations",
  "editing",
] as const;

export type ProductionNodeKind = (typeof PRODUCTION_NODE_KINDS)[number];

export const PRODUCTION_NODE_STATUSES = [
  "idle",
  "in_progress",
  "done",
] as const;

export type ProductionNodeStatus = (typeof PRODUCTION_NODE_STATUSES)[number];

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

export type NodeWorkspace = "notes" | "editor";
