import * as SecureStore from "expo-secure-store";
import type { AuthState, SessionUser } from "./types";

const COOKIE_KEY = "potencia.session.cookie";
const USER_KEY = "potencia.session.user";

function readJsonUser(raw: string | null): SessionUser | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("id" in parsed) ||
      !("email" in parsed) ||
      typeof parsed.id !== "string" ||
      typeof parsed.email !== "string"
    ) {
      return null;
    }
    return {
      id: parsed.id,
      email: parsed.email,
      name:
        "name" in parsed && typeof parsed.name === "string"
          ? parsed.name
          : parsed.email,
    };
  } catch {
    return null;
  }
}

export function readStoredAuth(): AuthState {
  try {
    const cookieHeader = SecureStore.getItem(COOKIE_KEY);
    const user = readJsonUser(SecureStore.getItem(USER_KEY));
    if (!cookieHeader || !user) {
      return { status: "anonymous" };
    }
    return { status: "authenticated", cookieHeader, user };
  } catch {
    return { status: "anonymous" };
  }
}

export function persistAuth(user: SessionUser, cookieHeader: string): void {
  void SecureStore.setItemAsync(COOKIE_KEY, cookieHeader);
  void SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
}

export function clearPersistedAuth(): void {
  void SecureStore.deleteItemAsync(COOKIE_KEY);
  void SecureStore.deleteItemAsync(USER_KEY);
}
