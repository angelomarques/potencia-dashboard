import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  StudioVideoPlayer,
  type StudioVideoPlayerHandle,
} from "../../../components/studio-video-player";
import { ErrorBanner } from "../../../components/ui";
import { useAuthenticatedSession } from "../../../lib/session-context";
import {
  fetchStudioContentDetail,
  formatClipRange,
  formatClock,
  formatStudioStatus,
  requestStudioChanges,
  resolveStudioMediaUrl,
  type StudioContentItemDetail,
  type VideoOrientation,
} from "../../../lib/studio-api";
import { colors, radius, space } from "../../../lib/theme";

const FILMSTRIP_CELLS = 12;

interface MobileTimelineClip {
  id: string;
  startSec: number;
  endSec: number;
}

function roundToTenth(value: number): number {
  return Math.round(Math.max(0, value) * 10) / 10;
}

function createClipId(): string {
  return `clip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function StudioEditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { cookieHeader, signOut } = useAuthenticatedSession();

  const playerRef = useRef<StudioVideoPlayerHandle | null>(null);

  const [item, setItem] = useState<StudioContentItemDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [orientation, setOrientation] = useState<VideoOrientation>("vertical");
  const [mediaDuration, setMediaDuration] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [trackWidth, setTrackWidth] = useState(0);

  const [clips, setClips] = useState<MobileTimelineClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [changes, setChanges] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadItem = useCallback(async () => {
    if (!id) {
      setLoadError("Missing video ID");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const result = await fetchStudioContentDetail(cookieHeader, id);
    if (!result.ok) {
      setLoading(false);
      if (result.status === 401) {
        signOut();
        return;
      }
      setLoadError(result.error);
      return;
    }
    setItem(result.data.item);
    setLoading(false);
  }, [cookieHeader, id, signOut]);

  useEffect(() => {
    void loadItem();
  }, [loadItem]);

  const effectiveDuration =
    mediaDuration && mediaDuration > 0
      ? mediaDuration
      : item?.durationSeconds && item.durationSeconds > 0
        ? item.durationSeconds
        : 30;

  const sortedClips = useMemo(
    () =>
      [...clips].sort((a, b) =>
        a.startSec !== b.startSec
          ? a.startSec - b.startSec
          : a.endSec - b.endSec,
      ),
    [clips],
  );

  const selectedClip = useMemo(
    () => clips.find((clip) => clip.id === selectedClipId) ?? null,
    [clips, selectedClipId],
  );

  const playheadRatio = Math.max(
    0,
    Math.min(1, currentTime / effectiveDuration),
  );

  const handleTrackLayout = useCallback((event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0) {
      setTrackWidth(width);
    }
  }, []);

  const handleScrub = useCallback(
    (event: GestureResponderEvent) => {
      if (trackWidth <= 0) return;
      const x = event.nativeEvent.locationX;
      if (typeof x !== "number" || !Number.isFinite(x)) return;
      const ratio = Math.max(0, Math.min(1, x / trackWidth));
      const sec = roundToTenth(ratio * effectiveDuration);
      setCurrentTime(sec);
      playerRef.current?.seekTo(sec);
    },
    [effectiveDuration, trackWidth],
  );

  const handleAddClip = useCallback(() => {
    const defaultSpan = Math.min(5, Math.max(1, roundToTenth(effectiveDuration * 0.15)));
    let startSec = roundToTenth(currentTime);
    let endSec = roundToTenth(Math.min(effectiveDuration, startSec + defaultSpan));
    if (endSec - startSec < 0.2) {
      startSec = roundToTenth(Math.max(0, effectiveDuration - defaultSpan));
      endSec = roundToTenth(effectiveDuration);
    }
    const nextId = createClipId();
    setClips((prev) => [...prev, { id: nextId, startSec, endSec }]);
    setSelectedClipId(nextId);
  }, [currentTime, effectiveDuration]);

  const handleSetIn = useCallback(() => {
    const nextStart = roundToTenth(currentTime);
    if (selectedClip) {
      setClips((prev) =>
        prev.map((clip) => {
          if (clip.id !== selectedClip.id) return clip;
          const nextEnd =
            clip.endSec <= nextStart
              ? roundToTenth(Math.min(effectiveDuration, nextStart + 3))
              : clip.endSec;
          return { ...clip, startSec: nextStart, endSec: nextEnd };
        }),
      );
      return;
    }
    const defaultSpan = Math.min(5, Math.max(1, roundToTenth(effectiveDuration * 0.15)));
    const nextEnd = roundToTenth(Math.min(effectiveDuration, nextStart + defaultSpan));
    const nextId = createClipId();
    setClips((prev) => [...prev, { id: nextId, startSec: nextStart, endSec: nextEnd }]);
    setSelectedClipId(nextId);
  }, [currentTime, effectiveDuration, selectedClip]);

  const handleSetOut = useCallback(() => {
    const nextEnd = roundToTenth(currentTime);
    if (selectedClip) {
      setClips((prev) =>
        prev.map((clip) => {
          if (clip.id !== selectedClip.id) return clip;
          const startSec = Math.min(clip.startSec, nextEnd);
          const endSec = Math.max(clip.startSec, nextEnd);
          return { ...clip, startSec, endSec };
        }),
      );
      return;
    }
    const defaultSpan = Math.min(5, Math.max(1, roundToTenth(effectiveDuration * 0.15)));
    const nextStart = roundToTenth(Math.max(0, nextEnd - defaultSpan));
    const nextId = createClipId();
    setClips((prev) => [...prev, { id: nextId, startSec: nextStart, endSec: nextEnd }]);
    setSelectedClipId(nextId);
  }, [currentTime, effectiveDuration, selectedClip]);

  const handleRemoveClip = useCallback(
    (clipId: string) => {
      setClips((prev) => {
        const next = prev.filter((clip) => clip.id !== clipId);
        if (selectedClipId === clipId) {
          setSelectedClipId(next[next.length - 1]?.id ?? null);
        }
        return next;
      });
    },
    [selectedClipId],
  );

  const handleClearRange = useCallback(() => {
    setClips([]);
    setSelectedClipId(null);
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!item) return;
    const trimmed = changes.trim();
    if (!trimmed || submitting) return;

    const clipPayload = sortedClips.map((clip) => ({
      startSec: clip.startSec,
      endSec: clip.endSec,
      label: formatClipRange(clip.startSec, clip.endSec),
    }));
    const clipStartSec =
      clipPayload.length > 0 ? clipPayload[0].startSec : null;
    const clipEndSec =
      clipPayload.length > 0
        ? Math.max(...clipPayload.map((clip) => clip.endSec))
        : null;

    setSubmitting(true);
    setSubmitError(null);
    const result = await requestStudioChanges(cookieHeader, item.id, {
      changes: trimmed,
      clipStartSec,
      clipEndSec,
      clips: clipPayload,
    });
    setSubmitting(false);

    if (!result.ok) {
      if (result.status === 401) {
        signOut();
        return;
      }
      setSubmitError(result.error);
      return;
    }

    router.back();
  }, [changes, cookieHeader, item, signOut, sortedClips, submitting]);

  const canSubmit = changes.trim().length > 0 && !submitting;

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <View style={styles.topBar}>
        <Pressable
          testID="studio-edit-back"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={20} color="#fafafa" />
        </Pressable>
        <Text numberOfLines={1} style={styles.topTitle}>
          {item?.title ?? "Edit video"}
        </Text>
        {item ? (
          <View style={styles.statusBadge}>
            <Text style={styles.statusBadgeText}>
              {formatStudioStatus(item.status)}
            </Text>
          </View>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#ffffff" />
        </View>
      ) : loadError || !item ? (
        <View style={styles.centerState}>
          <ErrorBanner message={loadError ?? "Video not found"} />
          <Pressable onPress={() => void loadItem()} style={styles.retryButton}>
            <Text style={styles.retryLabel}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.playerFrame}>
              <StudioVideoPlayer
                ref={playerRef}
                uri={resolveStudioMediaUrl(item.mediaUrl, item.r2Key)}
                posterUri={resolveStudioMediaUrl(item.thumbnailUrl)}
                cookieHeader={cookieHeader}
                orientation={orientation}
                fit="contain"
                showFullscreenButton={true}
                onTimeUpdate={setCurrentTime}
                onDurationChange={(duration) => {
                  if (Number.isFinite(duration) && duration > 0) {
                    setMediaDuration(duration);
                  }
                }}
                onOrientationDetected={setOrientation}
              />
            </View>

            <View style={styles.timelineSection}>
              <View
                testID="studio-edit-timeline"
                onLayout={handleTrackLayout}
                onStartShouldSetResponder={() => true}
                onMoveShouldSetResponder={() => true}
                onResponderGrant={handleScrub}
                onResponderMove={handleScrub}
                style={styles.filmstrip}
              >
                <View
                  pointerEvents="none"
                  style={[StyleSheet.absoluteFill, styles.filmstripCells]}
                >
                  {Array.from({ length: FILMSTRIP_CELLS }).map((_, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.filmstripCell,
                        idx > 0 && styles.filmstripDivider,
                      ]}
                    />
                  ))}
                </View>

                {sortedClips.map((clip) => {
                  const startRatio = Math.max(
                    0,
                    Math.min(1, clip.startSec / effectiveDuration),
                  );
                  const endRatio = Math.max(
                    0,
                    Math.min(1, clip.endSec / effectiveDuration),
                  );
                  const isSelected = clip.id === selectedClipId;
                  return (
                    <View
                      key={clip.id}
                      pointerEvents="none"
                      style={[
                        styles.rangeBar,
                        isSelected && styles.rangeBarSelected,
                        {
                          left: `${startRatio * 100}%`,
                          width: `${Math.max(1.5, (endRatio - startRatio) * 100)}%`,
                        },
                      ]}
                    />
                  );
                })}

                <View
                  pointerEvents="none"
                  style={[
                    styles.playheadWrap,
                    { left: `${playheadRatio * 100}%` },
                  ]}
                >
                  <View style={styles.playheadTriangle} />
                  <View style={styles.playheadLine} />
                </View>
              </View>

              <View style={styles.timelineControls}>
                <View style={styles.timeReadoutRow}>
                  <Text style={styles.clockText}>
                    {formatClock(currentTime)} / {formatClock(effectiveDuration)}
                  </Text>
                  {sortedClips.length > 0 ? (
                    <View style={styles.rangePill}>
                      <Text style={styles.rangePillText}>
                        {sortedClips.length}{" "}
                        {sortedClips.length === 1 ? "clip" : "clips"}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.rangeButtons}>
                  <Pressable
                    testID="studio-edit-add-clip"
                    onPress={handleAddClip}
                    style={[styles.chipButton, styles.chipButtonAccent]}
                  >
                    <Text style={styles.chipButtonText}>+ Add clip</Text>
                  </Pressable>
                  <Pressable
                    testID="studio-edit-set-in"
                    onPress={handleSetIn}
                    style={styles.chipButton}
                  >
                    <Text style={styles.chipButtonText}>Set In</Text>
                  </Pressable>
                  <Pressable
                    testID="studio-edit-set-out"
                    onPress={handleSetOut}
                    style={styles.chipButton}
                  >
                    <Text style={styles.chipButtonText}>Set Out</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleClearRange}
                    disabled={sortedClips.length === 0}
                    style={[
                      styles.chipButton,
                      styles.chipButtonGhost,
                      sortedClips.length === 0 && styles.chipDisabled,
                    ]}
                  >
                    <Text style={styles.chipButtonGhostText}>Clear</Text>
                  </Pressable>
                </View>
              </View>

              {sortedClips.length > 0 ? (
                <View style={styles.clipsList}>
                  {sortedClips.map((clip, idx) => {
                    const isSelected = clip.id === selectedClipId;
                    const label =
                      formatClipRange(clip.startSec, clip.endSec) ??
                      `${clip.startSec}s - ${clip.endSec}s`;
                    return (
                      <Pressable
                        key={clip.id}
                        onPress={() => {
                          setSelectedClipId(clip.id);
                          setCurrentTime(clip.startSec);
                          playerRef.current?.seekTo(clip.startSec);
                        }}
                        style={[
                          styles.clipRow,
                          isSelected && styles.clipRowSelected,
                        ]}
                      >
                        <Text style={styles.clipRowTitle}>
                          Clip {idx + 1}: {label}
                        </Text>
                        <Pressable
                          accessibilityLabel={`Remove clip ${idx + 1}`}
                          onPress={() => handleRemoveClip(clip.id)}
                          hitSlop={8}
                        >
                          <Ionicons name="close" size={16} color="#a1a1aa" />
                        </Pressable>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>

            <View style={styles.formSection}>
              <Text style={styles.changesHeading}>Changes!</Text>
              <TextInput
                testID="studio-edit-textarea"
                value={changes}
                onChangeText={setChanges}
                placeholder="Describe the changes you want..."
                placeholderTextColor="#71717a"
                multiline
                textAlignVertical="top"
                style={styles.textarea}
              />
              <ErrorBanner message={submitError} />
              <Pressable
                testID="studio-edit-submit"
                disabled={!canSubmit}
                onPress={() => void handleSubmit()}
                style={[
                  styles.submitButton,
                  !canSubmit && styles.submitDisabled,
                ]}
              >
                {submitting ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.submitLabel}>
                    {sortedClips.length > 0
                      ? `Send to queue (${sortedClips.length} ${sortedClips.length === 1 ? "clip" : "clips"})`
                      : "Send to queue"}
                  </Text>
                )}
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    backgroundColor: "#09090b",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: space.md,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.08)",
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    flex: 1,
    color: "#fafafa",
    fontSize: 16,
    fontWeight: "700",
  },
  statusBadge: {
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  statusBadgeText: {
    color: "#e4e4e7",
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: space.lg,
    gap: space.md,
  },
  retryButton: {
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: radius.md,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  retryLabel: {
    color: "#fafafa",
    fontWeight: "700",
    fontSize: 14,
  },
  content: {
    padding: space.md,
    gap: 20,
    paddingBottom: 32,
  },
  playerFrame: {
    height: 400,
    width: "100%",
    alignSelf: "center",
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#000000",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  timelineSection: {
    gap: 10,
  },
  filmstrip: {
    height: 58,
    borderRadius: radius.sm,
    backgroundColor: "#18181b",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    overflow: "visible",
    position: "relative",
    justifyContent: "center",
  },
  filmstripCells: {
    flexDirection: "row",
    borderRadius: radius.sm,
    overflow: "hidden",
  },
  filmstripCell: {
    flex: 1,
    backgroundColor: "#1f1f24",
  },
  filmstripDivider: {
    borderLeftWidth: 1,
    borderLeftColor: "rgba(255,255,255,0.08)",
  },
  rangeBar: {
    position: "absolute",
    top: 2,
    bottom: 2,
    backgroundColor: "rgba(251,191,36,0.22)",
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderColor: "rgba(251,191,36,0.7)",
    borderRadius: 4,
  },
  rangeBarSelected: {
    backgroundColor: "rgba(251,191,36,0.36)",
    borderColor: "#fbbf24",
  },
  playheadWrap: {
    position: "absolute",
    top: -6,
    bottom: -2,
    marginLeft: -6,
    width: 12,
    alignItems: "center",
  },
  playheadTriangle: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 8,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: "#f43f5e",
  },
  playheadLine: {
    flex: 1,
    width: 2,
    backgroundColor: "#f43f5e",
  },
  timelineControls: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  timeReadoutRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  clockText: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  rangePill: {
    backgroundColor: "rgba(251,191,36,0.2)",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  rangePillText: {
    color: "#fde68a",
    fontSize: 11,
    fontWeight: "700",
  },
  rangeButtons: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  chipButton: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipButtonAccent: {
    backgroundColor: "rgba(251,191,36,0.22)",
    borderWidth: 1,
    borderColor: "rgba(251,191,36,0.45)",
  },
  chipButtonText: {
    color: "#fafafa",
    fontSize: 12,
    fontWeight: "700",
  },
  chipButtonGhost: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  chipButtonGhostText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 12,
    fontWeight: "600",
  },
  chipDisabled: {
    opacity: 0.4,
  },
  clipsList: {
    gap: 6,
  },
  clipRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#141417",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  clipRowSelected: {
    borderColor: "rgba(251,191,36,0.55)",
    backgroundColor: "rgba(251,191,36,0.12)",
  },
  clipRowTitle: {
    color: "#fafafa",
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  formSection: {
    gap: 12,
  },
  changesHeading: {
    color: "#fafafa",
    fontSize: 20,
    fontWeight: "700",
  },
  textarea: {
    minHeight: 110,
    backgroundColor: "#18181b",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: "#fafafa",
    fontSize: 15,
    lineHeight: 21,
  },
  submitButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.md,
  },
  submitDisabled: {
    opacity: 0.45,
  },
  submitLabel: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
});
