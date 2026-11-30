import { Stack } from "expo-router";
import { scheduleAndroidPushRegistration } from "../../lib/push-register";
import { useAuthenticatedSession } from "../../lib/session-context";
import { colors } from "../../lib/theme";

export default function AppStackLayout() {
  const { user, cookieHeader } = useAuthenticatedSession();
  scheduleAndroidPushRegistration(user.id, cookieHeader);

  return (
    <Stack
      screenOptions={{
        headerShadowVisible: false,
        headerTintColor: colors.foreground,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="board/[slug]" options={{ title: "Board" }} />
      <Stack.Screen name="flow/[slug]" options={{ title: "Production" }} />
      <Stack.Screen name="editor/[nodeId]" options={{ title: "Editor" }} />
      <Stack.Screen name="channel/[channelId]" options={{ title: "Channel" }} />
      <Stack.Screen name="video/[videoId]" options={{ title: "Video" }} />
    </Stack>
  );
}
