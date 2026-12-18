-- Persistent job queue for cross-environment agent/studio coordination

CREATE TABLE IF NOT EXISTS queue_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  queue_name TEXT NOT NULL DEFAULT 'studio',
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  title TEXT NOT NULL,
  project_slug TEXT,
  source TEXT NOT NULL DEFAULT 'vercel' CHECK (source IN ('vercel', 'local', 'cli', 'api')),
  payload TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  claimed_at INTEGER,
  claimed_by TEXT,
  completed_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  result_summary TEXT,
  artifacts TEXT,
  error TEXT
);

CREATE INDEX IF NOT EXISTS idx_queue_jobs_queue_status_created ON queue_jobs(queue_name, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_queue_jobs_queue_project_created ON queue_jobs(queue_name, project_slug, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_queue_jobs_claim_next ON queue_jobs(queue_name, priority, created_at ASC, id ASC) WHERE status = 'queued';
