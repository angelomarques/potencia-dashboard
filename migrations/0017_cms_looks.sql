CREATE TABLE IF NOT EXISTS cms_looks (
  id TEXT PRIMARY KEY NOT NULL,
  project_slug TEXT NOT NULL,
  slug TEXT NOT NULL,
  look_number INTEGER NOT NULL,
  character TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  locale TEXT NOT NULL DEFAULT 'en-US',
  cover_image_url TEXT,
  scheduled_for INTEGER,
  published_at INTEGER,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE(project_slug, slug),
  UNIQUE(project_slug, look_number)
);

CREATE TABLE IF NOT EXISTS cms_look_pieces (
  id TEXT PRIMARY KEY NOT NULL,
  look_id TEXT NOT NULL REFERENCES cms_looks(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  photo_url TEXT NOT NULL,
  affiliate_url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE(look_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_cms_looks_project_status ON cms_looks(project_slug, status);
CREATE INDEX IF NOT EXISTS idx_cms_look_pieces_look ON cms_look_pieces(look_id, sort_order);
