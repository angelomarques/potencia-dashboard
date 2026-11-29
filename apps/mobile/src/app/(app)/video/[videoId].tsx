import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { use, useState } from "react";
import { Text } from "react-native";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Heading,
  Screen,
  Subcopy,
} from "../../../components/ui";
import {
  deleteYoutubeVideo,
  fetchYoutubeVideo,
  publishYoutubeVideo,
} from "../../../lib/api";
import { resource } from "../../../lib/resource";
import { useAuthenticatedSession } from "../../../lib/session-context";

export default function VideoDetailScreen() {
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ videoId: string }>();
  const videoId = typeof params.videoId === "string" ? params.videoId : "";
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState<"publish" | "dry" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const result = use(
    resource(`youtube-video:${videoId}:${cookieHeader}`, generation, () =>
      fetchYoutubeVideo(cookieHeader, videoId),
    ),
  );

  if (!result.ok && result.status === 401) {
    signOut();
    return null;
  }

  if (!result.ok) {
    return (
      <Screen>
        <Heading>Video</Heading>
        <ErrorBanner message={result.error} />
      </Screen>
    );
  }

  const video = result.data.video;
  navigation.setOptions({ title: video.title });

  return (
    <Screen>
      <Heading>{video.title}</Heading>
      <Subcopy>{video.episode ? `Episode ${video.episode}` : video.id}</Subcopy>
      <ErrorBanner message={error} />
      {notice ? <Subcopy>{notice}</Subcopy> : null}
      <Card>
        <Badge>{video.status}</Badge>
        <Text>Privacy: {video.privacy_status}</Text>
        <Subcopy>
          {video.youtube_video_id
            ? `YouTube id ${video.youtube_video_id}`
            : "Not published to YouTube yet"}
        </Subcopy>
        <Subcopy>
          {video.r2_key ? `R2 ${video.r2_key}` : "No media file on R2"}
        </Subcopy>
      </Card>
      <Button
        label="Publish (live)"
        loading={busy === "publish"}
        disabled={busy !== null}
        onPress={() => {
          setBusy("publish");
          setError(null);
          void publishYoutubeVideo(cookieHeader, videoId, false).then(
            (published) => {
              setBusy(null);
              if (!published.ok) {
                if (published.status === 401) {
                  signOut();
                  return;
                }
                setError(published.error);
                return;
              }
              setNotice("Publish request sent.");
              setGeneration((value) => value + 1);
            },
          );
        }}
      />
      <Button
        label="Dry-run publish"
        variant="ghost"
        loading={busy === "dry"}
        disabled={busy !== null}
        onPress={() => {
          setBusy("dry");
          setError(null);
          void publishYoutubeVideo(cookieHeader, videoId, true).then(
            (published) => {
              setBusy(null);
              if (!published.ok) {
                if (published.status === 401) {
                  signOut();
                  return;
                }
                setError(published.error);
                return;
              }
              setNotice("Dry-run publish completed.");
              setGeneration((value) => value + 1);
            },
          );
        }}
      />
      <Button
        label="Delete video"
        variant="danger"
        loading={busy === "delete"}
        disabled={busy !== null}
        onPress={() => {
          setBusy("delete");
          setError(null);
          void deleteYoutubeVideo(cookieHeader, videoId).then((deleted) => {
            setBusy(null);
            if (!deleted.ok) {
              if (deleted.status === 401) {
                signOut();
                return;
              }
              setError(deleted.error);
              return;
            }
            router.back();
          });
        }}
      />
    </Screen>
  );
}
