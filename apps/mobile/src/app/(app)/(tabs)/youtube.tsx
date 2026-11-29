import { Link } from "expo-router";
import { use, useState } from "react";
import { Pressable, ScrollView, Text } from "react-native";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Field,
  Heading,
  Screen,
  Subcopy,
} from "../../../components/ui";
import { createYoutubeChannel, fetchYoutubeChannels } from "../../../lib/api";
import { resource } from "../../../lib/resource";
import { useAuthenticatedSession } from "../../../lib/session-context";
import { colors } from "../../../lib/theme";

export default function YoutubeScreen() {
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const [generation, setGeneration] = useState(0);
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const result = use(
    resource(`youtube-channels:${cookieHeader}`, generation, () =>
      fetchYoutubeChannels(cookieHeader),
    ),
  );

  if (!result.ok && result.status === 401) {
    signOut();
    return null;
  }

  return (
    <Screen>
      <Heading>YouTube</Heading>
      <Subcopy>Channels and queue from /api/youtube.</Subcopy>
      <ErrorBanner message={error ?? (result.ok ? null : result.error)} />
      <Card>
        <Field label="Channel name" value={name} onChangeText={setName} />
        <Field
          label="Handle (optional)"
          value={handle}
          onChangeText={setHandle}
          autoCapitalize="none"
        />
        <Button
          label="Add channel"
          loading={saving}
          disabled={!name.trim()}
          onPress={() => {
            setSaving(true);
            setError(null);
            void createYoutubeChannel(cookieHeader, {
              name: name.trim(),
              handle: handle.trim() || undefined,
            }).then((created) => {
              setSaving(false);
              if (!created.ok) {
                if (created.status === 401) {
                  signOut();
                  return;
                }
                setError(created.error);
                return;
              }
              setName("");
              setHandle("");
              setGeneration((value) => value + 1);
            });
          }}
        />
      </Card>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 32 }}>
        {result.ok
          ? result.data.channels.map((channel) => (
              <Link
                key={channel.id}
                href={`/channel/${channel.id}`}
                asChild
              >
                <Pressable>
                  <Card>
                    <Text style={{ fontSize: 17, fontWeight: "700" }}>
                      {channel.name}
                    </Text>
                    <Subcopy>{channel.handle ?? "No handle"}</Subcopy>
                    <Badge
                      tone={
                        channel.token_status === "ready" ? "primary" : "muted"
                      }
                    >
                      {channel.token_status}
                    </Badge>
                    <Text style={{ color: colors.primary, fontWeight: "700" }}>
                      Open queue
                    </Text>
                  </Card>
                </Pressable>
              </Link>
            ))
          : null}
      </ScrollView>
    </Screen>
  );
}
