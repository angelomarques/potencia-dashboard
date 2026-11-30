import type { ExpoPushMessage, ExpoPushTicket } from "./types";

export const EXPO_PUSH_SEND_URL = "https://exp.host/--/api/v2/push/send";

export type ExpoPushClient = {
  send: (messages: ExpoPushMessage[]) => Promise<ExpoPushTicket[]>;
};

type ExpoTicketJson = {
  status?: unknown;
  id?: unknown;
  message?: unknown;
  details?: { error?: unknown };
};

function ticketFromJson(raw: unknown): ExpoPushTicket {
  if (!raw || typeof raw !== "object") {
    return {
      status: "error",
      message: "Invalid Expo push ticket",
      deviceNotRegistered: false,
    };
  }
  const ticket = raw as ExpoTicketJson;
  if (ticket.status === "ok" && typeof ticket.id === "string") {
    return { status: "ok", id: ticket.id };
  }
  const message =
    typeof ticket.message === "string"
      ? ticket.message
      : "Expo push ticket error";
  return {
    status: "error",
    message,
    deviceNotRegistered: ticket.details?.error === "DeviceNotRegistered",
  };
}

export const defaultExpoPushClient: ExpoPushClient = {
  async send(messages) {
    if (messages.length === 0) {
      return [];
    }
    const response = await fetch(EXPO_PUSH_SEND_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Accept-encoding": "gzip, deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(messages),
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const errorMessage =
        body &&
        typeof body === "object" &&
        "errors" in body &&
        Array.isArray(body.errors) &&
        body.errors[0] &&
        typeof body.errors[0] === "object" &&
        "message" in body.errors[0] &&
        typeof body.errors[0].message === "string"
          ? body.errors[0].message
          : `Expo push send failed (${response.status})`;
      throw new Error(errorMessage);
    }
    if (!body || typeof body !== "object" || !("data" in body)) {
      throw new Error("Expo push send returned no tickets");
    }
    const data = body.data;
    if (Array.isArray(data)) {
      return data.map(ticketFromJson);
    }
    return [ticketFromJson(data)];
  },
};
