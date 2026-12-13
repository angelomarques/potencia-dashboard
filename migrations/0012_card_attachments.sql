-- Media attachments (screenshots & videos with captions) for Kanban cards.
-- Supports multiple attachments per card for both bug reports ('report') and
-- post-fix agent/team proof ('resolution').

CREATE TABLE IF NOT EXISTS card_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  stage TEXT NOT NULL DEFAULT 'report' CHECK (stage IN ('report', 'resolution')),
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  mime_type TEXT NOT NULL,
  filename TEXT NOT NULL,
  caption TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  r2_bucket TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  uploaded_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  uploaded_by_role TEXT NOT NULL DEFAULT 'user' CHECK (uploaded_by_role IN ('user', 'agent')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE INDEX IF NOT EXISTS idx_card_attachments_card_stage
  ON card_attachments(card_id, stage, created_at);
