import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { AuthState, SessionUser } from "./types";

const COOKIE_KEY = "potencia.session.cookie";
const USER_KEY = "potencia.session.user";

function readItem(key: string): string | null {
  if (Platform.OS === "web") {
    return globalThis.localStorage?.getItem(key) ?? null;
  }
  return SecureStore.getItem(key);
}

function writeItem(key: string, value: string): void {
  if (Platform.OS === "web") {
    globalThis.localStorage?.setItem(key, value);
    return;
  }
  void SecureStore.setItemAsync(key, value);
}

function deleteItem(key: string): void {
  if (Platform.OS === "web") {
    globalThis.localStorage?.removeItem(key);
    return;
  }
  void SecureStore.deleteItemAsync(key);
}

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
    const cookieHeader = readItem(COOKIE_KEY);
    const user = readJsonUser(readItem(USER_KEY));
    if (!cookieHeader || !user) {
      return { status: "anonymous" };
    }
    return { status: "authenticated", cookieHeader, user };
  } catch {
    return { status: "anonymous" };
  }
}

export function persistAuth(user: SessionUser, cookieHeader: string): void {
  writeItem(COOKIE_KEY, cookieHeader);
  writeItem(USER_KEY, JSON.stringify(user));
}

export function clearPersistedAuth(): void {
  deleteItem(COOKIE_KEY);
  deleteItem(USER_KEY);
}
