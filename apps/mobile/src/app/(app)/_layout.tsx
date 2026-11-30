import { Stack } from "expo-router";
import { colors } from "../../lib/theme";

export default function AppStackLayout() {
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
