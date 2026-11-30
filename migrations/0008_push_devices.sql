CREATE TABLE IF NOT EXISTS push_devices (
  token TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform = 'android'),
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_devices_user ON push_devices(user_id);
