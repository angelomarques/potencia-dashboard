import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { use, useState } from "react";
import { ScrollView, Text, View } from "react-native";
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
import { openEditorSession, saveComposition } from "../../../lib/api";
import { resource } from "../../../lib/resource";
import { useAuthenticatedSession } from "../../../lib/session-context";
import { space } from "../../../lib/theme";
import type { VideoCaption, VideoComposition } from "../../../lib/types";

export default function VideoEditorScreen() {
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ nodeId: string }>();
  const nodeId = typeof params.nodeId === "string" ? params.nodeId : "";
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const [generation, setGeneration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [captionText, setCaptionText] = useState("");
  const [startMs, setStartMs] = useState("0");
  const [endMs, setEndMs] = useState("2000");
  const [trimDraft, setTrimDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const result = use(
    resource(`editor-session:${nodeId}:${cookieHeader}`, generation, () =>
      openEditorSession(cookieHeader, nodeId),
    ),
  );

  if (!result.ok && result.status === 401) {
    signOut();
    return null;
  }

  if (!result.ok) {
    return (
      <Screen>
        <Heading>Video editor</Heading>
        <ErrorBanner message={result.error} />
        <Button
          label="Retry"
          onPress={() => setGeneration((value) => value + 1)}
        />
      </Screen>
    );
  }

  const session = result.data;
  navigation.setOptions({ title: session.node.title });

  function persist(next: VideoComposition) {
    setSaving(true);
    setError(null);
    void saveComposition(cookieHeader, session.video.id, next).then(
      (saved) => {
        setSaving(false);
        if (!saved.ok) {
          if (saved.status === 401) {
            signOut();
            return;
          }
          setError(saved.error);
          return;
        }
        setGeneration((value) => value + 1);
      },
    );
  }

  return (
    <Screen>
      <Heading testID="video-editor-heading">{session.node.title}</Heading>
      <Subcopy>
        Draft {session.video.id}. Trim clips and captions here, then publish
        from the YouTube queue after export.
      </Subcopy>
      <ErrorBanner message={error} />
      <ScrollView contentContainerStyle={{ gap: space.md, paddingBottom: 40 }}>
        <Card>
          <Text style={{ fontWeight: "700" }}>Timeline</Text>
          <Subcopy>
            {session.composition.clips.length === 0
              ? "No clips yet. Upload source clips from a device build (R2)."
              : `${session.composition.clips.length} clip(s)`}
          </Subcopy>
          {session.composition.clips.map((clip, index) => (
            <View key={clip.id} style={{ gap: 8 }}>
              <Text>
                {index + 1}. {clip.filename}
              </Text>
              <Field
                label="Trim in/out ms (in,out)"
                value={
                  trimDraft[clip.id] ?? `${clip.trimInMs},${clip.trimOutMs}`
                }
                onChangeText={(text) =>
                  setTrimDraft((current) => ({ ...current, [clip.id]: text }))
                }
              />
              <Button
                label="Apply trim"
                variant="ghost"
                disabled={saving}
                onPress={() => {
                  const raw = trimDraft[clip.id] ?? `${clip.trimInMs},${clip.trimOutMs}`;
                  const [inRaw, outRaw] = raw.split(",");
                  const trimInMs = Number(inRaw);
                  const trimOutMs = Number(outRaw);
                  persist({
                    ...session.composition,
                    clips: session.composition.clips.map((item) =>
                      item.id === clip.id
                        ? { ...item, trimInMs, trimOutMs }
                        : item,
                    ),
                  });
                }}
              />
            </View>
          ))}
        </Card>
        <Card>
          <Text style={{ fontWeight: "700" }}>Captions</Text>
          {session.composition.captions.map((caption) => (
            <Badge key={caption.id} tone="muted">
              {caption.startMs}–{caption.endMs}ms {caption.text}
            </Badge>
          ))}
          <Field
            label="Caption text"
            value={captionText}
            onChangeText={setCaptionText}
          />
          <Field label="Start ms" value={startMs} onChangeText={setStartMs} />
          <Field label="End ms" value={endMs} onChangeText={setEndMs} />
          <Button
            label="Add caption"
            disabled={saving || !captionText.trim()}
            onPress={() => {
              const caption: VideoCaption = {
                id: `cap_${Date.now()}`,
                text: captionText.trim(),
                startMs: Number(startMs),
                endMs: Number(endMs),
              };
              persist({
                ...session.composition,
                captions: [...session.composition.captions, caption],
              });
              setCaptionText("");
            }}
          />
        </Card>
        <Button
          label="Open YouTube video"
          variant="ghost"
          onPress={() => router.push(`/video/${session.video.id}`)}
        />
        <Subcopy>
          Device export (ffmpeg concat + captions) is Android-only and uploads
          onto this draft. Web Playwright covers the flow and captions, not
          native export.
        </Subcopy>
      </ScrollView>
    </Screen>
  );
}
