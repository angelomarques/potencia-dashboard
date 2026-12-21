-- Per-project posting frequency targets (daily or weekly) for Content Studio calendar gaps

CREATE TABLE IF NOT EXISTS content_project_frequencies (
  project_slug TEXT PRIMARY KEY NOT NULL,
  target_count INTEGER NOT NULL DEFAULT 1,
  period TEXT NOT NULL DEFAULT 'day' CHECK (period IN ('day', 'week')),
  updated_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

INSERT OR IGNORE INTO content_project_frequencies (project_slug, target_count, period) VALUES
  ('empire-oddities', 2, 'day'),
  ('fashion-kingdom', 2, 'day'),
  ('beyond-maps', 2, 'week');
