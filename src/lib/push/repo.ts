import { d1Query } from "@/lib/db/d1-http";
import {
  parseExpoPushToken,
  parsePushPlatform,
  type PushDevice,
  type PushPlatform,
} from "./types";

export type PushDbDeps = {
  query: typeof d1Query;
  now: () => number;
};

export const defaultPushDbDeps: PushDbDeps = {
  query: d1Query,
  now: () => Date.now(),
};

type PushDeviceRow = {
  token: string;
  user_id: string;
  platform: string;
  updated_at: number;
};

function rowToDevice(row: PushDeviceRow): PushDevice | null {
  const token = parseExpoPushToken(row.token);
  const platform = parsePushPlatform(row.platform);
  if (!token || !platform) {
    return null;
  }
  return {
    token,
    platform,
    userId: row.user_id,
    updatedAt: row.updated_at,
  };
}

export function pushStorageConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
      process.env.D1_DATABASE_ID?.trim() &&
      process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );
}

let schemaBootstrapped = false;

export async function ensurePushSchema(
  deps: PushDbDeps = defaultPushDbDeps,
): Promise<void> {
  if (schemaBootstrapped) {
    return;
  }
  await deps.query(
    `CREATE TABLE IF NOT EXISTS push_devices (
      token TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      platform TEXT NOT NULL CHECK (platform = 'android'),
      updated_at INTEGER NOT NULL
    )`,
  );
  await deps.query(
    `CREATE INDEX IF NOT EXISTS idx_push_devices_user ON push_devices(user_id)`,
  );
  schemaBootstrapped = true;
}

export function resetPushSchemaBootstrapForTests(): void {
  schemaBootstrapped = false;
}

export async function upsertPushDevice(
  input: { token: string; userId: string; platform: PushPlatform },
  deps: PushDbDeps = defaultPushDbDeps,
): Promise<PushDevice> {
  await ensurePushSchema(deps);
  const updatedAt = deps.now();
  await deps.query(
    `INSERT INTO push_devices (token, user_id, platform, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(token) DO UPDATE SET
       user_id = excluded.user_id,
       platform = excluded.platform,
       updated_at = excluded.updated_at`,
    [input.token, input.userId, input.platform, updatedAt],
  );
  return {
    token: input.token,
    userId: input.userId,
    platform: input.platform,
    updatedAt,
  };
}

export async function listPushDevicesForUser(
  userId: string,
  deps: PushDbDeps = defaultPushDbDeps,
): Promise<PushDevice[]> {
  await ensurePushSchema(deps);
  const { results } = await deps.query<PushDeviceRow>(
    `SELECT token, user_id, platform, updated_at
     FROM push_devices
     WHERE user_id = ?
     ORDER BY updated_at DESC`,
    [userId],
  );
  return results
    .map(rowToDevice)
    .filter((device): device is PushDevice => device !== null);
}

export async function deletePushDevice(
  token: string,
  deps: PushDbDeps = defaultPushDbDeps,
): Promise<void> {
  await ensurePushSchema(deps);
  await deps.query(`DELETE FROM push_devices WHERE token = ?`, [token]);
}
