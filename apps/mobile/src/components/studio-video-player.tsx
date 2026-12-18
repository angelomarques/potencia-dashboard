import Ionicons from "@expo/vector-icons/Ionicons";
import { useEventListener } from "expo";
import {
  VideoView,
  useVideoPlayer,
  type VideoSource,
} from "expo-video";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { API_BASE_URL } from "../lib/api";
import type { VideoOrientation } from "../lib/studio-api";

export type StudioVideoPlayerHandle = {
  seekTo(seconds: number): void;
  togglePlay(): void;
  pause(): void;
  requestFullscreen(): void;
};

export type StudioVideoPlayerProps = {
  uri: string | null;
  posterUri?: string | null;
  cookieHeader?: string;
  orientation: VideoOrientation;
  active?: boolean;
  fit?: "auto" | "contain";
  showFullscreenButton?: boolean;
  onTimeUpdate?: (seconds: number) => void;
  onDurationChange?: (seconds: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onOrientationDetected?: (orientation: VideoOrientation) => void;
  style?: ViewStyle;
};

function orientationFromSize(
  width: number,
  height: number,
): VideoOrientation | null {
  if (width <= 0 || height <= 0) return null;
  if (width > height) return "horizontal";
  if (height > width) return "vertical";
  return "square";
}

export const StudioVideoPlayer = forwardRef<
  StudioVideoPlayerHandle,
  StudioVideoPlayerProps
>(function StudioVideoPlayer(
  {
    uri,
    posterUri,
    cookieHeader,
    orientation,
    active,
    fit = "auto",
    showFullscreenButton = false,
    onTimeUpdate,
    onDurationChange,
    onPlayingChange,
    onOrientationDetected,
    style,
  },
  ref,
) {
  const viewRef = useRef<VideoView | null>(null);
  const [playing, setPlaying] = useState(false);
  const [firstFrameRendered, setFirstFrameRendered] = useState(false);
  const [detectedOrientation, setDetectedOrientation] =
    useState<VideoOrientation | null>(null);

  const source = useMemo<VideoSource>(() => {
    if (!uri) return null;
    if (
      Platform.OS !== "web" &&
      cookieHeader &&
      uri.startsWith(API_BASE_URL)
    ) {
      return { uri, headers: { Cookie: cookieHeader } };
    }
    return { uri };
  }, [cookieHeader, uri]);

  const player = useVideoPlayer(source, (instance) => {
    instance.loop = active === true;
    instance.timeUpdateEventInterval = 0.25;
  });

  useEffect(() => {
    setPlaying(false);
    setFirstFrameRendered(false);
    setDetectedOrientation(null);
  }, [uri]);

  useEffect(() => {
    player.loop = active === true;
    if (active === false && player.playing) {
      player.pause();
    }
  }, [active, player]);

  useEventListener(player, "playingChange", ({ isPlaying }) => {
    setPlaying(isPlaying);
    onPlayingChange?.(isPlaying);
  });

  useEventListener(player, "playToEnd", () => {
    if (!player.loop) {
      setPlaying(false);
      onPlayingChange?.(false);
    }
  });

  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    if (Number.isFinite(currentTime)) {
      onTimeUpdate?.(currentTime);
    }
  });

  useEventListener(player, "sourceLoad", ({ duration, availableVideoTracks }) => {
    if (Number.isFinite(duration) && duration > 0) {
      onDurationChange?.(duration);
    }
    const track = availableVideoTracks[0];
    if (track?.size) {
      const next = orientationFromSize(track.size.width, track.size.height);
      if (next) {
        setDetectedOrientation(next);
        onOrientationDetected?.(next);
      }
    }
  });

  const effectiveOrientation = detectedOrientation ?? orientation;
  const shouldCover = fit === "auto" && effectiveOrientation === "vertical";

  const togglePlay = useCallback(() => {
    if (!uri) return;
    if (player.playing) {
      player.pause();
    } else {
      player.play();
    }
  }, [player, uri]);

  const pause = useCallback(() => {
    if (player.playing) {
      player.pause();
    }
  }, [player]);

  const seekTo = useCallback(
    (seconds: number) => {
      if (!uri || !Number.isFinite(seconds)) return;
      const max =
        Number.isFinite(player.duration) && player.duration > 0
          ? player.duration
          : seconds;
      player.currentTime = Math.max(0, Math.min(max, seconds));
    },
    [player, uri],
  );

  const requestFullscreen = useCallback(() => {
    if (!uri) return;
    void viewRef.current?.enterFullscreen().catch(() => {});
  }, [uri]);

  useImperativeHandle(
    ref,
    () => ({ seekTo, togglePlay, pause, requestFullscreen }),
    [pause, requestFullscreen, seekTo, togglePlay],
  );

  return (
    <View style={[styles.container, style]}>
      {uri ? (
        <VideoView
          ref={viewRef}
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit={shouldCover ? "cover" : "contain"}
          nativeControls={false}
          fullscreenOptions={{ enable: showFullscreenButton }}
          surfaceType="textureView"
          onFirstFrameRender={() => setFirstFrameRendered(true)}
        />
      ) : null}

      {posterUri && (!uri || !firstFrameRendered) ? (
        <Image
          source={{ uri: posterUri }}
          resizeMode={shouldCover ? "cover" : "contain"}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {!uri && !posterUri ? (
        <View style={styles.placeholder}>
          <Ionicons
            name="videocam-outline"
            size={40}
            color="rgba(255,255,255,0.38)"
          />
          <Text style={styles.noMediaText}>No video file</Text>
        </View>
      ) : null}

      {uri ? (
        <Pressable
          onPress={togglePlay}
          accessibilityLabel={playing ? "Pause video" : "Play video"}
          style={StyleSheet.absoluteFill}
        >
          {!playing ? (
            <View style={styles.centerOverlay}>
              <View style={styles.playCircle}>
                <Ionicons
                  name="play"
                  size={28}
                  color="#ffffff"
                  style={styles.playIconOffset}
                />
              </View>
            </View>
          ) : null}
        </Pressable>
      ) : null}

      {showFullscreenButton && uri ? (
        <Pressable
          onPress={requestFullscreen}
          hitSlop={8}
          accessibilityLabel="Fullscreen"
          style={styles.fullscreenButton}
        >
          <Ionicons name="expand-outline" size={18} color="#ffffff" />
        </Pressable>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#09090b",
    overflow: "hidden",
  },
  placeholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: "#111114",
  },
  noMediaText: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 13,
    fontWeight: "600",
  },
  centerOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  playCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "rgba(0,0,0,0.52)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
    alignItems: "center",
    justifyContent: "center",
  },
  playIconOffset: {
    marginLeft: 3,
  },
  fullscreenButton: {
    position: "absolute",
    right: 10,
    bottom: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(0,0,0,0.58)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
});
