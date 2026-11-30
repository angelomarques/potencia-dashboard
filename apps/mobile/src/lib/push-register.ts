import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { registerPushDevice } from "./api";
import { resource } from "./resource";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

function projectId(): string | undefined {
  return (
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID ||
    Constants.easConfig?.projectId ||
    Constants.expoConfig?.extra?.eas?.projectId
  );
}

async function obtainAndroidExpoToken(): Promise<string | null> {
  if (Platform.OS !== "android") {
    return null;
  }

  await Notifications.setNotificationChannelAsync("default", {
    name: "default",
    importance: Notifications.AndroidImportance.MAX,
  });

  const existing = await Notifications.getPermissionsAsync();
  const granted =
    existing.status === "granted"
      ? existing
      : await Notifications.requestPermissionsAsync();
  if (granted.status !== "granted") {
    return null;
  }

  const easProjectId = projectId();
  const token = await Notifications.getExpoPushTokenAsync(
    easProjectId ? { projectId: easProjectId } : undefined,
  );
  return token.data;
}

export async function registerAndroidPushAfterSignIn(
  cookieHeader: string,
): Promise<void> {
  try {
    const token = await obtainAndroidExpoToken();
    if (!token) {
      return;
    }
    await registerPushDevice(cookieHeader, {
      token,
      platform: "android",
    });
  } catch (error) {
    console.warn("Android push registration skipped", error);
  }
}

export function scheduleAndroidPushRegistration(
  userId: string,
  cookieHeader: string,
): void {
  void resource(`push-register:${userId}`, 0, () =>
    registerAndroidPushAfterSignIn(cookieHeader),
  );
}
