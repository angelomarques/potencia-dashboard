-- Downloads catalog and version history (backed by public R2 bucket `potencia-downloads`).
-- Timestamps are epoch milliseconds (INTEGER), matching the rest of the dashboard schema.

CREATE TABLE IF NOT EXISTS downloads (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (
    platform IN ('android', 'ios', 'windows', 'macos', 'linux', 'web', 'other')
  ),
  version TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  content_type TEXT NOT NULL,
  etag TEXT,
  sha256 TEXT,
  published INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  file_updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_downloads_published_sort
  ON downloads(published, sort_order, title);

CREATE TABLE IF NOT EXISTS download_versions (
  id TEXT PRIMARY KEY NOT NULL,
  download_id TEXT NOT NULL REFERENCES downloads(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  content_type TEXT NOT NULL,
  etag TEXT,
  sha256 TEXT,
  created_at INTEGER NOT NULL,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_download_versions_download
  ON download_versions(download_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_download_versions_lookup
  ON download_versions(download_id, version, created_at DESC);
