-- Content attachments for AI Content Studio (files, external URLs, and inline text snippets)

CREATE TABLE IF NOT EXISTS content_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'file',
  role TEXT NOT NULL DEFAULT 'reference',
  title TEXT NOT NULL,
  notes TEXT,
  text_content TEXT,
  file_url TEXT,
  r2_key TEXT,
  file_name TEXT,
  content_type TEXT,
  size_bytes INTEGER,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE INDEX IF NOT EXISTS idx_content_attachments_item
  ON content_attachments(content_item_id, created_at ASC);
