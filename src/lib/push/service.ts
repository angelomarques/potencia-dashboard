import { defaultExpoPushClient, type ExpoPushClient } from "./expo";
import {
  deletePushDevice,
  listPushDevicesForUser,
  upsertPushDevice,
  type PushDbDeps,
  defaultPushDbDeps,
} from "./repo";
import type { ExpoPushTicket, PushDevice, PushPlatform } from "./types";

export type RegisterPushDeviceInput = {
  token: string;
  platform: PushPlatform;
  userId: string;
};

export type TestPushResult = {
  sent: number;
  tickets: ExpoPushTicket[];
};

export async function registerPushDevice(
  input: RegisterPushDeviceInput,
  deps: PushDbDeps = defaultPushDbDeps,
): Promise<PushDevice> {
  return upsertPushDevice(input, deps);
}

export async function sendTestPushToUser(
  userId: string,
  deps: {
    db?: PushDbDeps;
    expo?: ExpoPushClient;
  } = {},
): Promise<TestPushResult> {
  const db = deps.db ?? defaultPushDbDeps;
  const expo = deps.expo ?? defaultExpoPushClient;
  const devices = await listPushDevicesForUser(userId, db);
  if (devices.length === 0) {
    return { sent: 0, tickets: [] };
  }
  const tickets = await expo.send(
    devices.map((device) => ({
      to: device.token,
      title: "Potencia",
      body: "Test notification",
      sound: "default" as const,
    })),
  );
  await Promise.all(
    tickets.map(async (ticket, index) => {
      if (ticket.status === "error" && ticket.deviceNotRegistered) {
        const token = devices[index]?.token;
        if (token) {
          await deletePushDevice(token, db);
        }
      }
    }),
  );
  return { sent: devices.length, tickets };
}
