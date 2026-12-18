import Ionicons from "@expo/vector-icons/Ionicons";
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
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

type WebVideoElement = {
  currentTime: number;
  duration: number;
  paused: boolean;
  videoWidth: number;
  videoHeight: number;
  play: () => Promise<void> | void;
  pause: () => void;
  requestFullscreen?: () => Promise<void> | void;
};

export const StudioVideoPlayer = forwardRef<
  StudioVideoPlayerHandle,
  StudioVideoPlayerProps
>(function StudioVideoPlayer(
  {
    uri,
    posterUri,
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
  const videoRef = useRef<WebVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [detectedOrientation, setDetectedOrientation] =
    useState<VideoOrientation | null>(null);

  useEffect(() => {
    setPlaying(false);
    setDetectedOrientation(null);
  }, [uri]);

  const effectiveOrientation = detectedOrientation ?? orientation;
  const shouldCover = fit === "auto" && effectiveOrientation === "vertical";

  const togglePlay = useCallback(() => {
    if (Platform.OS !== "web") {
      if (uri) {
        void Linking.openURL(uri);
      }
      return;
    }
    const el = videoRef.current;
    if (!el || !uri) return;
    if (el.paused) {
      const promise = el.play();
      if (promise && typeof promise.catch === "function") {
        void promise.catch(() => {
          setPlaying(false);
          onPlayingChange?.(false);
        });
      }
    } else {
      el.pause();
    }
  }, [onPlayingChange, uri]);

  const pause = useCallback(() => {
    if (Platform.OS === "web") {
      videoRef.current?.pause();
    }
  }, []);

  const seekTo = useCallback((seconds: number) => {
    if (Platform.OS !== "web") return;
    const el = videoRef.current;
    if (!el || !Number.isFinite(seconds)) return;
    const max =
      Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seconds;
    el.currentTime = Math.max(0, Math.min(max, seconds));
  }, []);

  const requestFullscreen = useCallback(() => {
    if (Platform.OS !== "web") return;
    const result = videoRef.current?.requestFullscreen?.();
    if (result && typeof result.catch === "function") {
      void result.catch(() => {});
    }
  }, []);

  useImperativeHandle(
    ref,
    () => ({ seekTo, togglePlay, pause, requestFullscreen }),
    [pause, requestFullscreen, seekTo, togglePlay],
  );

  useEffect(() => {
    if (Platform.OS === "web" && active === false) {
      videoRef.current?.pause();
    }
  }, [active]);

  if (Platform.OS !== "web") {
    return (
      <View style={[styles.container, style]}>
        {posterUri ? (
          <Image
            source={{ uri: posterUri }}
            resizeMode={shouldCover ? "cover" : "contain"}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View style={styles.placeholder}>
            <Ionicons
              name="videocam-outline"
              size={40}
              color="rgba(255,255,255,0.38)"
            />
          </View>
        )}
        <View style={styles.centerOverlay}>
          <Pressable
            onPress={togglePlay}
            disabled={!uri}
            accessibilityLabel={uri ? "Play video externally" : "No video"}
            style={[styles.playCircle, !uri && styles.playCircleDisabled]}
          >
            <Ionicons
              name={uri ? "play" : "videocam-off-outline"}
              size={28}
              color="#ffffff"
              style={uri ? styles.playIconOffset : undefined}
            />
          </Pressable>
          <View style={styles.nativePill}>
            <Text style={styles.nativePillText}>
              {uri ? "Opens external player" : "No video file"}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, style]}>
      {uri ? (
        React.createElement("video", {
          ref: (node: WebVideoElement | null) => {
            videoRef.current = node;
          },
          src: uri,
          poster: posterUri ?? undefined,
          playsInline: true,
          loop: active === true,
          preload: "metadata",
          onLoadedMetadata: (event: { currentTarget: WebVideoElement }) => {
            const el = event.currentTarget;
            if (Number.isFinite(el.duration) && el.duration > 0) {
              onDurationChange?.(el.duration);
            }
            if (el.videoWidth > 0 && el.videoHeight > 0) {
              const next: VideoOrientation =
                el.videoWidth > el.videoHeight
                  ? "horizontal"
                  : el.videoHeight > el.videoWidth
                    ? "vertical"
                    : "square";
              setDetectedOrientation(next);
              onOrientationDetected?.(next);
            }
          },
          onTimeUpdate: (event: { currentTarget: WebVideoElement }) => {
            const time = event.currentTarget.currentTime;
            if (Number.isFinite(time)) {
              onTimeUpdate?.(time);
            }
          },
          onPlay: () => {
            setPlaying(true);
            onPlayingChange?.(true);
          },
          onPause: () => {
            setPlaying(false);
            onPlayingChange?.(false);
          },
          onEnded: () => {
            setPlaying(false);
            onPlayingChange?.(false);
          },
          style: {
            width: "100%",
            height: "100%",
            objectFit: shouldCover ? "cover" : "contain",
            backgroundColor: "#09090b",
            display: "block",
          },
        })
      ) : posterUri ? (
        <Image
          source={{ uri: posterUri }}
          resizeMode={shouldCover ? "cover" : "contain"}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View style={styles.placeholder}>
          <Ionicons
            name="videocam-outline"
            size={40}
            color="rgba(255,255,255,0.38)"
          />
          <Text style={styles.noMediaText}>No video file</Text>
        </View>
      )}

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
  playCircleDisabled: {
    opacity: 0.45,
  },
  playIconOffset: {
    marginLeft: 3,
  },
  nativePill: {
    backgroundColor: "rgba(0,0,0,0.62)",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  nativePillText: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 12,
    fontWeight: "600",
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
