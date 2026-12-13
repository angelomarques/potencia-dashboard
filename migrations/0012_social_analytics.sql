-- Social media analytics dashboard & MCP schema (YouTube, TikTok, Instagram, Facebook, WhatsApp).

CREATE TABLE IF NOT EXISTS social_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  project_slug TEXT,
  platform TEXT NOT NULL CHECK (platform IN ('youtube','facebook','instagram','whatsapp','tiktok')),
  handle TEXT NOT NULL,
  display_name TEXT NOT NULL,
  profile_url TEXT,
  avatar_url TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, platform, handle)
);

CREATE INDEX IF NOT EXISTS idx_social_accounts_user_platform
  ON social_accounts(user_id, platform, is_active);

CREATE INDEX IF NOT EXISTS idx_social_accounts_user_project
  ON social_accounts(user_id, project_slug);

CREATE TABLE IF NOT EXISTS social_daily_snapshots (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  snapshot_date TEXT NOT NULL CHECK (length(snapshot_date) = 10),
  views INTEGER NOT NULL DEFAULT 0 CHECK (views >= 0),
  reach INTEGER NOT NULL DEFAULT 0 CHECK (reach >= 0),
  impressions INTEGER NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  followers_total INTEGER NOT NULL DEFAULT 0 CHECK (followers_total >= 0),
  followers_delta INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0 CHECK (likes >= 0),
  comments INTEGER NOT NULL DEFAULT 0 CHECK (comments >= 0),
  shares INTEGER NOT NULL DEFAULT 0 CHECK (shares >= 0),
  saves INTEGER NOT NULL DEFAULT 0 CHECK (saves >= 0),
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  watch_time_minutes INTEGER NOT NULL DEFAULT 0 CHECK (watch_time_minutes >= 0),
  messages_received INTEGER NOT NULL DEFAULT 0 CHECK (messages_received >= 0),
  messages_sent INTEGER NOT NULL DEFAULT 0 CHECK (messages_sent >= 0),
  estimated_revenue_cents INTEGER NOT NULL DEFAULT 0 CHECK (estimated_revenue_cents >= 0),
  extra_metrics_json TEXT,
  source_agent TEXT,
  notes TEXT,
  recorded_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (account_id, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_social_snapshots_user_date
  ON social_daily_snapshots(user_id, snapshot_date);

CREATE INDEX IF NOT EXISTS idx_social_snapshots_account_date
  ON social_daily_snapshots(account_id, snapshot_date);

CREATE TABLE IF NOT EXISTS social_content_items (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'post' CHECK (content_type IN ('video','short','reel','post','story','broadcast','status','live','other')),
  published_on TEXT NOT NULL CHECK (length(published_on) = 10),
  url TEXT,
  thumbnail_url TEXT,
  views INTEGER NOT NULL DEFAULT 0 CHECK (views >= 0),
  likes INTEGER NOT NULL DEFAULT 0 CHECK (likes >= 0),
  comments INTEGER NOT NULL DEFAULT 0 CHECK (comments >= 0),
  shares INTEGER NOT NULL DEFAULT 0 CHECK (shares >= 0),
  saves INTEGER NOT NULL DEFAULT 0 CHECK (saves >= 0),
  watch_time_minutes INTEGER NOT NULL DEFAULT 0 CHECK (watch_time_minutes >= 0),
  avg_view_duration_sec INTEGER NOT NULL DEFAULT 0 CHECK (avg_view_duration_sec >= 0),
  impressions INTEGER NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  ctr_bps INTEGER NOT NULL DEFAULT 0 CHECK (ctr_bps >= 0),
  reach INTEGER NOT NULL DEFAULT 0 CHECK (reach >= 0),
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  followers_gained INTEGER NOT NULL DEFAULT 0,
  extra_metrics_json TEXT,
  last_synced_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (account_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_social_content_user_published
  ON social_content_items(user_id, published_on);

CREATE INDEX IF NOT EXISTS idx_social_content_account_views
  ON social_content_items(account_id, views);
