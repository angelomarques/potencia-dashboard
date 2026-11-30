export const PUSH_PLATFORMS = ["android"] as const;

export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export type PushDevice = {
  token: string;
  platform: PushPlatform;
  userId: string;
  updatedAt: number;
};

export type ExpoPushMessage = {
  to: string;
  title: string;
  body: string;
  sound: "default";
};

export type ExpoPushTicket =
  | { status: "ok"; id: string }
  | { status: "error"; message: string; deviceNotRegistered: boolean };

const EXPO_PUSH_TOKEN = /^ExponentPushToken\[[^\]]+\]$/;

export function parsePushPlatform(value: unknown): PushPlatform | null {
  if (value === "android") {
    return value;
  }
  return null;
}

export function parseExpoPushToken(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const token = value.trim();
  if (!EXPO_PUSH_TOKEN.test(token)) {
    return null;
  }
  return token;
}
