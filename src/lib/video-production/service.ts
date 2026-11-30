import { d1Batch, d1Query } from "@/lib/db/d1-http";
import {
  emptyComposition,
  parseComposition,
  serializeComposition,
  type VideoComposition,
} from "@/lib/video-editor/composition";
import {
  getDashboardProjectBySlug,
  type DashboardProject,
  type ProjectDbDeps,
} from "@/lib/projects/registry";
import {
  VIDEO_PRODUCTION_TEMPLATE,
  nodeWorkspace,
  parseProductionNodeKind,
  parseProductionNodeStatus,
} from "./graph";
import type {
  ProductionEdge,
  ProductionGraph,
  ProductionNode,
  ProductionNodeStatus,
} from "./types";

export class VideoProductionError extends Error {
  status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.name = "VideoProductionError";
    this.status = status;
  }
}

export type ProductionDbDeps = {
  query: typeof d1Query;
  batch: typeof d1Batch;
  now: () => number;
  newId: () => string;
  getProjectBySlug: typeof getDashboardProjectBySlug;
};

export const defaultProductionDbDeps: ProductionDbDeps = {
  query: d1Query,
  batch: d1Batch,
  now: () => Date.now(),
  newId: () => crypto.randomUUID().replace(/-/g, "").slice(0, 16),
  getProjectBySlug: getDashboardProjectBySlug,
};

type GraphRow = { id: string; app_id: string };
type NodeRow = {
  id: string;
  graph_id: string;
  kind: string;
  title: string;
  status: string;
  notes: string | null;
  layout_x: number;
  layout_y: number;
  youtube_video_id: string | null;
};
type EdgeRow = {
  id: string;
  graph_id: string;
  from_node_id: string;
  to_node_id: string;
};

function mapNode(row: NodeRow): ProductionNode {
  const kind = parseProductionNodeKind(row.kind);
  const status = parseProductionNodeStatus(row.status);
  if (!kind || !status) {
    throw new VideoProductionError(400, `Corrupt production node ${row.id}`);
  }
  return {
    id: row.id,
    graphId: row.graph_id,
    kind,
    title: row.title,
    status,
    notes: row.notes,
    layoutX: row.layout_x,
    layoutY: row.layout_y,
    youtubeVideoId: row.youtube_video_id,
  };
}

function mapEdge(row: EdgeRow): ProductionEdge {
  return {
    id: row.id,
    graphId: row.graph_id,
    fromNodeId: row.from_node_id,
    toNodeId: row.to_node_id,
  };
}

function projectDeps(deps: ProductionDbDeps): Partial<ProjectDbDeps> {
  return { query: deps.query, batch: deps.batch, now: deps.now };
}

async function requireVideoProject(
  slug: string,
  deps: ProductionDbDeps,
): Promise<DashboardProject & { kind: "video_creation"; youtubeChannelId: string }> {
  const project = await deps.getProjectBySlug(slug, projectDeps(deps));
  if (!project) {
    throw new VideoProductionError(404, "Project not found");
  }
  if (project.kind !== "video_creation" || !project.youtubeChannelId) {
    throw new VideoProductionError(
      409,
      "This project is not a video production workspace",
    );
  }
  return project as DashboardProject & {
    kind: "video_creation";
    youtubeChannelId: string;
  };
}

async function insertTemplateGraph(
  appId: string,
  deps: ProductionDbDeps,
): Promise<string> {
  const graphId = `pgraph_${deps.newId()}`;
  const now = deps.now();
  const keyToId = new Map<string, string>();
  const statements: { sql: string; params: unknown[] }[] = [
    {
      sql: `INSERT INTO production_graphs (id, app_id, created_at, updated_at)
            VALUES (?, ?, ?, ?)`,
      params: [graphId, appId, now, now],
    },
  ];
  for (const node of VIDEO_PRODUCTION_TEMPLATE.nodes) {
    const id = `pnode_${deps.newId()}`;
    keyToId.set(node.key, id);
    statements.push({
      sql: `INSERT INTO production_nodes (
              id, graph_id, kind, title, status, notes, layout_x, layout_y,
              youtube_video_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'idle', NULL, ?, ?, NULL, ?, ?)`,
      params: [id, graphId, node.kind, node.title, node.layoutX, node.layoutY, now, now],
    });
  }
  for (const edge of VIDEO_PRODUCTION_TEMPLATE.edges) {
    const fromNodeId = keyToId.get(edge.from);
    const toNodeId = keyToId.get(edge.to);
    if (!fromNodeId || !toNodeId) continue;
    statements.push({
      sql: `INSERT INTO production_edges (id, graph_id, from_node_id, to_node_id, created_at)
            VALUES (?, ?, ?, ?, ?)`,
      params: [`pedge_${deps.newId()}`, graphId, fromNodeId, toNodeId, now],
    });
  }
  await deps.batch(statements);
  return graphId;
}

async function loadGraphById(
  graphId: string,
  appId: string,
  deps: ProductionDbDeps,
): Promise<ProductionGraph> {
  const nodes = await deps.query<NodeRow>(
    `SELECT id, graph_id, kind, title, status, notes, layout_x, layout_y, youtube_video_id
     FROM production_nodes WHERE graph_id = ?`,
    [graphId],
  );
  const edges = await deps.query<EdgeRow>(
    `SELECT id, graph_id, from_node_id, to_node_id
     FROM production_edges WHERE graph_id = ?`,
    [graphId],
  );
  return {
    id: graphId,
    appId,
    nodes: (nodes.results ?? []).map(mapNode),
    edges: (edges.results ?? []).map(mapEdge),
  };
}

export async function loadProductionGraphForProject(
  slug: string,
  overrides: Partial<ProductionDbDeps> = {},
): Promise<{ project: DashboardProject; graph: ProductionGraph }> {
  const deps: ProductionDbDeps = { ...defaultProductionDbDeps, ...overrides };
  const project = await requireVideoProject(slug, deps);
  const existing = await deps.query<GraphRow>(
    `SELECT id, app_id FROM production_graphs WHERE app_id = ? ORDER BY created_at ASC LIMIT 1`,
    [project.appId],
  );
  const graphId =
    existing.results?.[0]?.id ?? (await insertTemplateGraph(project.appId, deps));
  const graph = await loadGraphById(graphId, project.appId, deps);
  return { project, graph };
}

export async function patchProductionNode(
  nodeId: string,
  patch: { status?: ProductionNodeStatus; notes?: string | null },
  overrides: Partial<ProductionDbDeps> = {},
): Promise<ProductionNode> {
  const deps: ProductionDbDeps = { ...defaultProductionDbDeps, ...overrides };
  const found = await deps.query<NodeRow>(
    `SELECT id, graph_id, kind, title, status, notes, layout_x, layout_y, youtube_video_id
     FROM production_nodes WHERE id = ? LIMIT 1`,
    [nodeId],
  );
  const row = found.results?.[0];
  if (!row) throw new VideoProductionError(404, "Node not found");
  const current = mapNode(row);
  const status = patch.status ?? current.status;
  const notes =
    patch.notes === undefined ? current.notes : patch.notes;
  await deps.query(
    `UPDATE production_nodes SET status = ?, notes = ?, updated_at = ? WHERE id = ?`,
    [status, notes, deps.now(), nodeId],
  );
  return { ...current, status, notes };
}

type VideoRow = {
  id: string;
  channel_id: string;
  title: string;
  status: string;
  metadata_json: string | null;
  r2_key: string | null;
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

export async function openEditorSession(
  nodeId: string,
  overrides: Partial<ProductionDbDeps> = {},
): Promise<EditorSession> {
  const deps: ProductionDbDeps = { ...defaultProductionDbDeps, ...overrides };
  const found = await deps.query<NodeRow>(
    `SELECT id, graph_id, kind, title, status, notes, layout_x, layout_y, youtube_video_id
     FROM production_nodes WHERE id = ? LIMIT 1`,
    [nodeId],
  );
  const row = found.results?.[0];
  if (!row) throw new VideoProductionError(404, "Node not found");
  const node = mapNode(row);
  if (nodeWorkspace(node.kind) !== "editor") {
    throw new VideoProductionError(
      409,
      "This step does not open the video editor",
    );
  }

  const graphRow = await deps.query<GraphRow>(
    `SELECT id, app_id FROM production_graphs WHERE id = ? LIMIT 1`,
    [node.graphId],
  );
  const appId = graphRow.results?.[0]?.app_id;
  if (!appId) throw new VideoProductionError(404, "Graph not found");

  const app = await deps.query<{ slug: string }>(
    `SELECT slug FROM apps WHERE id = ? LIMIT 1`,
    [appId],
  );
  const slug = app.results?.[0]?.slug;
  if (!slug) throw new VideoProductionError(404, "Project not found");
  const project = await requireVideoProject(slug, deps);

  let videoId = node.youtubeVideoId;
  if (!videoId) {
    videoId = `ytvid_${deps.newId()}`;
    const now = deps.now();
    await deps.batch([
      {
        sql: `INSERT INTO youtube_videos (
                id, channel_id, title, description, tags_json, category_id, privacy_status,
                made_for_kids, episode, status, metadata_json, created_at, updated_at
              ) VALUES (?, ?, ?, NULL, '[]', '22', 'private', 0, NULL, 'draft', ?, ?, ?)`,
        params: [
          videoId,
          project.youtubeChannelId,
          node.title,
          serializeComposition(
            emptyComposition({
              videoId,
              nodeId: node.id,
              channelId: project.youtubeChannelId,
            }),
          ),
          now,
          now,
        ],
      },
      {
        sql: `UPDATE production_nodes SET youtube_video_id = ?, updated_at = ? WHERE id = ?`,
        params: [videoId, now, node.id],
      },
    ]);
  }

  const videoRes = await deps.query<VideoRow>(
    `SELECT id, channel_id, title, status, metadata_json, r2_key
     FROM youtube_videos WHERE id = ? LIMIT 1`,
    [videoId],
  );
  const video = videoRes.results?.[0];
  if (!video) throw new VideoProductionError(404, "Video not found");

  const composition = parseComposition(video.metadata_json, {
    videoId: video.id,
    nodeId: node.id,
    channelId: video.channel_id,
  });

  return {
    project,
    node: { ...node, youtubeVideoId: video.id },
    video: {
      id: video.id,
      channelId: video.channel_id,
      title: video.title,
      status: video.status,
      r2Key: video.r2_key,
    },
    composition,
  };
}

export async function saveComposition(
  videoId: string,
  next: unknown,
  overrides: Partial<ProductionDbDeps> = {},
): Promise<VideoComposition> {
  const deps: ProductionDbDeps = { ...defaultProductionDbDeps, ...overrides };
  const videoRes = await deps.query<VideoRow>(
    `SELECT id, channel_id, title, status, metadata_json, r2_key
     FROM youtube_videos WHERE id = ? LIMIT 1`,
    [videoId],
  );
  const video = videoRes.results?.[0];
  if (!video) throw new VideoProductionError(404, "Video not found");

  const nodeRes = await deps.query<{ id: string }>(
    `SELECT id FROM production_nodes WHERE youtube_video_id = ? LIMIT 1`,
    [videoId],
  );
  const nodeId = nodeRes.results?.[0]?.id ?? "";
  const parsed = parseComposition(next, {
    videoId,
    nodeId,
    channelId: video.channel_id,
  });
  if (parsed.videoId !== videoId) {
    throw new VideoProductionError(400, "Composition videoId does not match");
  }
  await deps.query(
    `UPDATE youtube_videos SET metadata_json = ?, updated_at = ? WHERE id = ?`,
    [serializeComposition(parsed), deps.now(), videoId],
  );
  return parsed;
}
