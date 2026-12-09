-- AI Content Studio schema (content pipeline, clip-timestamped reviews, and platform insights)

CREATE TABLE IF NOT EXISTS content_items (
  id TEXT PRIMARY KEY NOT NULL,
  project_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  media_type TEXT NOT NULL DEFAULT 'video',
  status TEXT NOT NULL DEFAULT 'in_review',
  generator_tool TEXT NOT NULL DEFAULT 'other',
  media_url TEXT,
  r2_key TEXT,
  thumbnail_url TEXT,
  duration_seconds REAL,
  target_platforms_json TEXT NOT NULL DEFAULT '[]',
  caption TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  scheduled_for INTEGER,
  published_at INTEGER,
  published_url TEXT,
  external_post_ids_json TEXT NOT NULL DEFAULT '{}',
  source_prompt TEXT,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS content_review_messages (
  id TEXT PRIMARY KEY NOT NULL,
  content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL DEFAULT 'human',
  author_name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'comment',
  body TEXT NOT NULL,
  clip_start_sec REAL,
  clip_end_sec REAL,
  clip_label TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  resolved_at INTEGER,
  resolved_by TEXT,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS content_insights (
  id TEXT PRIMARY KEY NOT NULL,
  content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  external_post_id TEXT,
  recorded_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  views INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  saves INTEGER NOT NULL DEFAULT 0,
  watch_time_seconds INTEGER NOT NULL DEFAULT 0,
  avg_view_duration_seconds REAL,
  ctr_percent REAL,
  followers_gained INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  raw_payload_json TEXT,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE INDEX IF NOT EXISTS idx_content_items_project_slug ON content_items(project_slug);
CREATE INDEX IF NOT EXISTS idx_content_items_status ON content_items(status);
CREATE INDEX IF NOT EXISTS idx_content_items_scheduled_for ON content_items(scheduled_for);
CREATE INDEX IF NOT EXISTS idx_content_items_created_at ON content_items(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_content_review_item ON content_review_messages(content_item_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_content_review_status ON content_review_messages(status, kind);

CREATE INDEX IF NOT EXISTS idx_content_insights_item ON content_insights(content_item_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_insights_platform ON content_insights(platform, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_insights_recorded_at ON content_insights(recorded_at DESC);
