-- Video production graphs + project kind (kanban vs video_creation)

ALTER TABLE apps ADD COLUMN kind TEXT NOT NULL DEFAULT 'kanban';
ALTER TABLE apps ADD COLUMN youtube_channel_id TEXT;

CREATE TABLE IF NOT EXISTS production_graphs (
  id TEXT PRIMARY KEY NOT NULL,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS production_nodes (
  id TEXT PRIMARY KEY NOT NULL,
  graph_id TEXT NOT NULL REFERENCES production_graphs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'idle',
  notes TEXT,
  layout_x INTEGER NOT NULL DEFAULT 0,
  layout_y INTEGER NOT NULL DEFAULT 0,
  youtube_video_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS production_edges (
  id TEXT PRIMARY KEY NOT NULL,
  graph_id TEXT NOT NULL REFERENCES production_graphs(id) ON DELETE CASCADE,
  from_node_id TEXT NOT NULL REFERENCES production_nodes(id) ON DELETE CASCADE,
  to_node_id TEXT NOT NULL REFERENCES production_nodes(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_production_graphs_app ON production_graphs(app_id);
CREATE INDEX IF NOT EXISTS idx_production_nodes_graph ON production_nodes(graph_id);
CREATE INDEX IF NOT EXISTS idx_production_edges_graph ON production_edges(graph_id);

INSERT OR IGNORE INTO apps (
  id, slug, name, description, kind, youtube_channel_id, created_at
) VALUES (
  'app_youtube',
  'youtube',
  'YouTube',
  'Empire Oddities video production',
  'video_creation',
  'ytch_empire_oddities',
  unixepoch() * 1000
);

INSERT OR IGNORE INTO boards (id, app_id, name, description, created_at, updated_at)
VALUES (
  'board_youtube',
  'app_youtube',
  'YouTube Board',
  'Companion board for the YouTube production flow',
  unixepoch() * 1000,
  unixepoch() * 1000
);

INSERT OR IGNORE INTO production_graphs (id, app_id, created_at, updated_at)
VALUES ('pgraph_youtube', 'app_youtube', unixepoch() * 1000, unixepoch() * 1000);

INSERT OR IGNORE INTO production_nodes (
  id, graph_id, kind, title, status, notes, layout_x, layout_y, youtube_video_id, created_at, updated_at
) VALUES
  ('pnode_yt_research', 'pgraph_youtube', 'research', 'Research', 'idle', NULL, 24, 24, NULL, unixepoch() * 1000, unixepoch() * 1000),
  ('pnode_yt_resources', 'pgraph_youtube', 'gather_resources', 'Gather resources', 'idle', NULL, 220, 24, NULL, unixepoch() * 1000, unixepoch() * 1000),
  ('pnode_yt_script', 'pgraph_youtube', 'write_script', 'Write script', 'idle', NULL, 122, 140, NULL, unixepoch() * 1000, unixepoch() * 1000),
  ('pnode_yt_narration', 'pgraph_youtube', 'narration', 'Narration', 'idle', NULL, 24, 256, NULL, unixepoch() * 1000, unixepoch() * 1000),
  ('pnode_yt_scenes', 'pgraph_youtube', 'scenes', 'Scenes', 'idle', NULL, 220, 256, NULL, unixepoch() * 1000, unixepoch() * 1000),
  ('pnode_yt_animations', 'pgraph_youtube', 'animations', 'Animations', 'idle', NULL, 220, 372, NULL, unixepoch() * 1000, unixepoch() * 1000),
  ('pnode_yt_editing', 'pgraph_youtube', 'editing', 'Editing', 'idle', NULL, 122, 488, NULL, unixepoch() * 1000, unixepoch() * 1000);

INSERT OR IGNORE INTO production_edges (id, graph_id, from_node_id, to_node_id, created_at) VALUES
  ('pedge_yt_research_script', 'pgraph_youtube', 'pnode_yt_research', 'pnode_yt_script', unixepoch() * 1000),
  ('pedge_yt_resources_script', 'pgraph_youtube', 'pnode_yt_resources', 'pnode_yt_script', unixepoch() * 1000),
  ('pedge_yt_script_narration', 'pgraph_youtube', 'pnode_yt_script', 'pnode_yt_narration', unixepoch() * 1000),
  ('pedge_yt_script_scenes', 'pgraph_youtube', 'pnode_yt_script', 'pnode_yt_scenes', unixepoch() * 1000),
  ('pedge_yt_scenes_animations', 'pgraph_youtube', 'pnode_yt_scenes', 'pnode_yt_animations', unixepoch() * 1000),
  ('pedge_yt_narration_editing', 'pgraph_youtube', 'pnode_yt_narration', 'pnode_yt_editing', unixepoch() * 1000),
  ('pedge_yt_animations_editing', 'pgraph_youtube', 'pnode_yt_animations', 'pnode_yt_editing', unixepoch() * 1000);
