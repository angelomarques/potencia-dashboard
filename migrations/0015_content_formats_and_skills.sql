-- Content formats and production skills for AI Content Studio and external studio MCPs (e.g. potencia-motion)

CREATE TABLE IF NOT EXISTS content_formats (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  orientations_json TEXT NOT NULL DEFAULT '["16:9"]',
  default_orientation TEXT NOT NULL DEFAULT '16:9',
  length_range TEXT NOT NULL DEFAULT '',
  engine TEXT NOT NULL,
  skills_json TEXT NOT NULL DEFAULT '[]',
  output_category TEXT NOT NULL DEFAULT 'shorts',
  supported_niches_json TEXT NOT NULL DEFAULT '[]',
  scene_architecture TEXT NOT NULL DEFAULT 'single_hyperframes',
  pacing_min_sec REAL NOT NULL DEFAULT 2.0,
  pacing_max_sec REAL NOT NULL DEFAULT 4.0,
  animation_notes TEXT NOT NULL DEFAULT '',
  script_template TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS content_skills (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'local',
  source_path TEXT,
  instructions_markdown TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE INDEX IF NOT EXISTS idx_content_formats_slug ON content_formats(slug);
CREATE INDEX IF NOT EXISTS idx_content_formats_output_category ON content_formats(output_category);
CREATE INDEX IF NOT EXISTS idx_content_formats_is_active ON content_formats(is_active);
CREATE INDEX IF NOT EXISTS idx_content_skills_slug ON content_skills(slug);
CREATE INDEX IF NOT EXISTS idx_content_skills_scope ON content_skills(scope);

ALTER TABLE content_items ADD COLUMN format_slug TEXT;
