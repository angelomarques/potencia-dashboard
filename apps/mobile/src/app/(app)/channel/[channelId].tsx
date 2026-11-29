import { Link, useLocalSearchParams, useNavigation } from "expo-router";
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
import {
  createYoutubeVideo,
  fetchYoutubeChannels,
  fetchYoutubeVideos,
} from "../../../lib/api";
import { resource } from "../../../lib/resource";
import { useAuthenticatedSession } from "../../../lib/session-context";
import { colors } from "../../../lib/theme";

export default function ChannelQueueScreen() {
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ channelId: string }>();
  const channelId = typeof params.channelId === "string" ? params.channelId : "";
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const [generation, setGeneration] = useState(0);
  const [title, setTitle] = useState("");
  const [episode, setEpisode] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const channels = use(
    resource(`youtube-channels:${cookieHeader}`, generation, () =>
      fetchYoutubeChannels(cookieHeader),
    ),
  );
  const videos = use(
    resource(`youtube-videos:${channelId}:${cookieHeader}`, generation, () =>
      fetchYoutubeVideos(cookieHeader, channelId),
    ),
  );

  if (
    (!channels.ok && channels.status === 401) ||
    (!videos.ok && videos.status === 401)
  ) {
    signOut();
    return null;
  }

  const channel = channels.ok
    ? channels.data.channels.find((item) => item.id === channelId)
    : undefined;
  if (channel) {
    navigation.setOptions({ title: channel.name });
  }

  return (
    <Screen>
      <Heading>{channel?.name ?? "Channel"}</Heading>
      <Subcopy>{channel?.handle ?? channelId}</Subcopy>
      <ErrorBanner
        message={
          error ??
          (channels.ok ? null : channels.error) ??
          (videos.ok ? null : videos.error)
        }
      />
      <Card>
        <Field label="Video title" value={title} onChangeText={setTitle} />
        <Field
          label="Episode (optional)"
          value={episode}
          onChangeText={setEpisode}
          autoCapitalize="none"
        />
        <Button
          label="Add to queue"
          loading={saving}
          disabled={!title.trim()}
          onPress={() => {
            setSaving(true);
            setError(null);
            void createYoutubeVideo(cookieHeader, {
              channelId,
              title: title.trim(),
              episode: episode.trim() || undefined,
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
              setTitle("");
              setEpisode("");
              setGeneration((value) => value + 1);
            });
          }}
        />
      </Card>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 40 }}>
        {videos.ok
          ? videos.data.videos.map((video) => (
              <Link key={video.id} href={`/video/${video.id}`} asChild>
                <Pressable>
                  <Card>
                    <Text style={{ fontWeight: "700", fontSize: 16 }}>
                      {video.title}
                    </Text>
                    <Subcopy>
                      {video.episode ? `Episode ${video.episode} · ` : ""}
                      {video.status}
                    </Subcopy>
                    <Badge>{video.privacy_status}</Badge>
                    <Text style={{ color: colors.primary, fontWeight: "700" }}>
                      Details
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
