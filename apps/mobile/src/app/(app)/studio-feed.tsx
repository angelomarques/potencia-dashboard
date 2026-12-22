import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StudioVideoPlayer } from "../../components/studio-video-player";
import { ErrorBanner } from "../../components/ui";
import { useAuthenticatedSession } from "../../lib/session-context";
import {
  approveStudioVideo,
  fetchStudioContentDetail,
  fetchStudioFeed,
  fetchStudioProjectJobs,
  formatScheduledLabel,
  formatStudioStatus,
  resolveStudioMediaUrl,
  type StudioContentDetail,
  type StudioFeedFilter,
  type StudioFeedItem,
  type StudioQueueJob,
  type VideoOrientation,
} from "../../lib/studio-api";
import { colors, radius, space } from "../../lib/theme";

const JOB_STATUS_COLORS: Record<string, { bg: string; fg: string }> = {
  queued: { bg: "rgba(245,158,11,0.2)", fg: "#fcd34d" },
  running: { bg: "rgba(56,189,248,0.2)", fg: "#7dd3fc" },
  done: { bg: "rgba(16,185,129,0.2)", fg: "#6ee7b7" },
  failed: { bg: "rgba(244,63,94,0.2)", fg: "#fda4af" },
  cancelled: { bg: "rgba(161,161,170,0.2)", fg: "#d4d4d8" },
};

type StudioFeedSlideProps = {
  item: StudioFeedItem;
  viewportHeight: number;
  insetTop: number;
  insetBottom: number;
  cookieHeader: string;
  effectiveOrientation: VideoOrientation;
  isActive: boolean;
  shouldMountPlayer: boolean;
  isInfoOpen: boolean;
  isApproving: boolean;
  playerPausedByOverlay: boolean;
  onOrientationDetected: (itemId: string, next: VideoOrientation) => void;
  onOpenInfo: (item: StudioFeedItem) => void;
  onApprove: (item: StudioFeedItem) => void;
};

const StudioFeedSlide = memo(function StudioFeedSlide({
  item,
  viewportHeight,
  insetTop,
  insetBottom,
  cookieHeader,
  effectiveOrientation,
  isActive,
  shouldMountPlayer,
  isInfoOpen,
  isApproving,
  playerPausedByOverlay,
  onOrientationDetected,
  onOpenInfo,
  onApprove,
}: StudioFeedSlideProps) {
  const isLiked =
    item.status === "ready" ||
    item.status === "scheduled" ||
    item.status === "scheduled_native" ||
    item.status === "posted";
  const videoUri = resolveStudioMediaUrl(item.mediaUrl);
  const posterUri = resolveStudioMediaUrl(item.thumbnailUrl);
  const shouldCover = effectiveOrientation === "vertical";

  return (
    <View style={[styles.slide, { height: viewportHeight }]}>
      {shouldMountPlayer ? (
        <StudioVideoPlayer
          uri={videoUri}
          posterUri={posterUri}
          cookieHeader={cookieHeader}
          orientation={effectiveOrientation}
          active={isActive && !playerPausedByOverlay}
          fit="auto"
          onOrientationDetected={(next) => onOrientationDetected(item.id, next)}
          style={StyleSheet.absoluteFill}
        />
      ) : posterUri ? (
        <Image
          source={{ uri: posterUri }}
          resizeMode={shouldCover ? "cover" : "contain"}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View style={styles.centerState}>
          <Ionicons
            name="videocam-outline"
            size={40}
            color="rgba(255,255,255,0.38)"
          />
        </View>
      )}

      <View
        pointerEvents="none"
        style={[styles.topPills, { top: Math.max(insetTop, 12) + 6 }]}
      >
        {effectiveOrientation === "horizontal" ? (
          <View style={styles.pill}>
            <Text style={styles.pillText}>16:9</Text>
          </View>
        ) : null}
        {item.pendingJobCount > 0 ? (
          <View style={[styles.pill, styles.pillQueued]}>
            <Text style={styles.pillQueuedText}>
              {item.pendingJobCount} queued
            </Text>
          </View>
        ) : null}
      </View>

      <View
        pointerEvents="none"
        style={[
          styles.bottomScrim,
          { paddingBottom: Math.max(insetBottom, 16) + 92 },
        ]}
      />

      <View
        style={[
          styles.bottomChrome,
          { paddingBottom: Math.max(insetBottom, 16) },
        ]}
      >
        <View pointerEvents="none" style={styles.metaBlock}>
          <Text style={styles.handle}>@{item.projectSlug}</Text>
          <Text style={styles.scheduled}>
            {formatScheduledLabel(item.scheduledFor, item.status)}
          </Text>
          <Text numberOfLines={1} style={styles.title}>
            {item.title}
          </Text>
        </View>

        <View style={styles.actionRow}>
          <Pressable
            testID={isActive ? "studio-info-button" : undefined}
            accessibilityLabel="Video info"
            onPress={() => onOpenInfo(item)}
            style={[
              styles.glassButton,
              isInfoOpen && styles.glassButtonActive,
            ]}
          >
            <Ionicons
              name={
                isInfoOpen ? "information" : "information-circle-outline"
              }
              size={25}
              color="#ffffff"
            />
          </Pressable>

          <Pressable
            testID={isActive ? "studio-edit-button" : undefined}
            accessibilityLabel="Edit video"
            onPress={() =>
              router.push({
                pathname: "/studio-edit/[id]",
                params: { id: item.id },
              })
            }
            style={styles.glassButton}
          >
            <Ionicons name="pencil" size={22} color="#ffffff" />
          </Pressable>

          <Pressable
            testID={isActive ? "studio-like-button" : undefined}
            accessibilityLabel="Approve video"
            disabled={isApproving}
            onPress={() => onApprove(item)}
            style={[styles.glassButton, isLiked && styles.glassButtonLiked]}
          >
            {isApproving ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Ionicons
                name={isLiked ? "heart" : "heart-outline"}
                size={24}
                color={isLiked ? "#fda4af" : "#ffffff"}
              />
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
});

export default function StudioFeedScreen() {
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const insets = useSafeAreaInsets();

  const [filter, setFilter] = useState<StudioFeedFilter>("review");
  const [items, setItems] = useState<StudioFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [detectedOrientations, setDetectedOrientations] = useState<
    Record<string, VideoOrientation>
  >({});

  const [infoItem, setInfoItem] = useState<StudioFeedItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detail, setDetail] = useState<StudioContentDetail | null>(null);
  const [projectJobs, setProjectJobs] = useState<StudioQueueJob[]>([]);

  const fetchSeqRef = useRef(0);
  const detailSeqRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flatListRef = useRef<FlatList<StudioFeedItem> | null>(null);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const loadFeed = useCallback(
    async (targetFilter: StudioFeedFilter) => {
      const seq = ++fetchSeqRef.current;
      setLoading(true);
      setError(null);

      const result = await fetchStudioFeed(cookieHeader, targetFilter);
      if (seq !== fetchSeqRef.current) return;

      if (!result.ok) {
        setLoading(false);
        if (result.status === 401) {
          signOut();
          return;
        }
        setError(result.error);
        return;
      }

      setItems(result.data.items);
      setActiveIndex((prev) =>
        result.data.items.length === 0
          ? 0
          : Math.min(prev, result.data.items.length - 1),
      );
      setLoading(false);
    },
    [cookieHeader, signOut],
  );

  useFocusEffect(
    useCallback(() => {
      void loadFeed(filter);
    }, [filter, loadFeed]),
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const height = Math.floor(event.nativeEvent.layout.height);
    if (height > 0) {
      setViewportHeight((prev) => (prev === height ? prev : height));
    }
  }, []);

  const syncIndexFromOffset = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (viewportHeight <= 0 || items.length === 0) return;
      const offsetY = event.nativeEvent.contentOffset.y;
      const raw = Math.round(offsetY / viewportHeight);
      const clamped = Math.max(0, Math.min(items.length - 1, raw));
      setActiveIndex((prev) => (prev === clamped ? prev : clamped));
    },
    [items.length, viewportHeight],
  );

  const handleScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const velocityY = event.nativeEvent.velocity?.y ?? 0;
      if (Platform.OS === "web" || Math.abs(velocityY) < 0.05) {
        syncIndexFromOffset(event);
      }
    },
    [syncIndexFromOffset],
  );

  const handleSelectFilter = useCallback((next: StudioFeedFilter) => {
    setMenuOpen(false);
    setActiveIndex(0);
    flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
    setFilter(next);
  }, []);

  const handleRefresh = useCallback(() => {
    setMenuOpen(false);
    void loadFeed(filter);
  }, [filter, loadFeed]);

  const handleOpenInfo = useCallback(
    async (item: StudioFeedItem) => {
      const seq = ++detailSeqRef.current;
      setInfoItem(item);
      setDetail(null);
      setProjectJobs([]);
      setDetailError(null);
      setDetailLoading(true);

      const [detailResult, jobsResult] = await Promise.all([
        fetchStudioContentDetail(cookieHeader, item.id),
        fetchStudioProjectJobs(cookieHeader, item.projectSlug),
      ]);
      if (seq !== detailSeqRef.current) return;

      if (
        (!detailResult.ok && detailResult.status === 401) ||
        (!jobsResult.ok && jobsResult.status === 401)
      ) {
        setInfoItem(null);
        signOut();
        return;
      }

      if (detailResult.ok) {
        setDetail(detailResult.data);
      } else {
        setDetailError(detailResult.error);
      }

      if (jobsResult.ok) {
        setProjectJobs(jobsResult.data.jobs);
      }

      setDetailLoading(false);
    },
    [cookieHeader, signOut],
  );

  const handleCloseInfo = useCallback(() => {
    detailSeqRef.current += 1;
    setInfoItem(null);
    setDetail(null);
    setProjectJobs([]);
    setDetailError(null);
  }, []);

  const handleOrientationDetected = useCallback(
    (itemId: string, next: VideoOrientation) => {
      setDetectedOrientations((prev) =>
        prev[itemId] === next ? prev : { ...prev, [itemId]: next },
      );
    },
    [],
  );

  const handleApprove = useCallback(
    async (item: StudioFeedItem) => {
      if (approvingId) return;
      setApprovingId(item.id);
      setError(null);

      const previousItems = items;
      const previousIndex = activeIndex;
      const nextItems = items.filter((entry) => entry.id !== item.id);
      const nextIndex =
        nextItems.length === 0
          ? 0
          : Math.min(activeIndex, nextItems.length - 1);

      setItems(nextItems);
      setActiveIndex(nextIndex);
      if (nextItems.length > 0 && nextIndex !== previousIndex && viewportHeight > 0) {
        flatListRef.current?.scrollToOffset({
          offset: nextIndex * viewportHeight,
          animated: false,
        });
      }

      const result = await approveStudioVideo(cookieHeader, item.id);
      setApprovingId(null);

      if (!result.ok) {
        setItems(previousItems);
        setActiveIndex(previousIndex);
        if (result.status === 401) {
          signOut();
          return;
        }
        setError(result.error);
        return;
      }

      showToast("Approved & queued");
    },
    [activeIndex, approvingId, cookieHeader, items, showToast, signOut, viewportHeight],
  );

  const infoThumbnails = useMemo(() => {
    if (!infoItem) return [];
    const seen = new Set<string>();
    const urls: { key: string; uri: string; label: string }[] = [];

    const primaryThumb = resolveStudioMediaUrl(
      detail?.item.thumbnailUrl ?? infoItem.thumbnailUrl,
    );
    if (primaryThumb) {
      seen.add(primaryThumb);
      urls.push({ key: "primary", uri: primaryThumb, label: "Thumbnail" });
    }

    for (const att of detail?.attachments ?? []) {
      const isImage =
        att.role === "image" || att.contentType?.startsWith("image/");
      if (!isImage) continue;
      const resolved = resolveStudioMediaUrl(att.fileUrl, att.r2Key);
      if (!resolved || seen.has(resolved)) continue;
      seen.add(resolved);
      urls.push({ key: att.id, uri: resolved, label: att.title });
    }

    return urls;
  }, [detail, infoItem]);

  const infoScripts = useMemo(() => {
    if (!detail) return [];
    return detail.attachments.filter((att) => att.role === "script");
  }, [detail]);

  const linkedJobs = useMemo(() => {
    if (!infoItem) return [];
    return projectJobs.filter((job) => {
      const jobItemId =
        typeof job.payload.contentItemId === "string"
          ? job.payload.contentItemId
          : null;
      return (
        jobItemId === infoItem.id ||
        (!jobItemId && job.projectSlug === infoItem.projectSlug)
      );
    });
  }, [infoItem, projectJobs]);

  const playerPausedByOverlay = infoItem !== null || menuOpen;

  const renderItem = useCallback(
    ({ item, index }: { item: StudioFeedItem; index: number }) => (
      <StudioFeedSlide
        item={item}
        viewportHeight={viewportHeight}
        insetTop={insets.top}
        insetBottom={insets.bottom}
        cookieHeader={cookieHeader}
        effectiveOrientation={detectedOrientations[item.id] ?? item.orientation}
        isActive={index === activeIndex}
        shouldMountPlayer={Math.abs(index - activeIndex) <= 1}
        isInfoOpen={infoItem?.id === item.id}
        isApproving={approvingId === item.id}
        playerPausedByOverlay={playerPausedByOverlay}
        onOrientationDetected={handleOrientationDetected}
        onOpenInfo={handleOpenInfo}
        onApprove={handleApprove}
      />
    ),
    [
      activeIndex,
      approvingId,
      cookieHeader,
      detectedOrientations,
      handleApprove,
      handleOpenInfo,
      handleOrientationDetected,
      infoItem?.id,
      insets.bottom,
      insets.top,
      playerPausedByOverlay,
      viewportHeight,
    ],
  );

  const infoPrompt = detail?.item.sourcePrompt ?? infoItem?.sourcePrompt ?? null;
  const infoDescription =
    detail?.item.description ?? infoItem?.description ?? null;
  const infoCaption = detail?.item.caption ?? infoItem?.caption ?? null;
  const infoPlatforms =
    detail?.item.targetPlatforms ?? infoItem?.targetPlatforms ?? [];

  return (
    <View style={styles.root} onLayout={handleLayout}>
      {loading && items.length === 0 ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#ffffff" />
        </View>
      ) : items.length === 0 ? (
        <View testID="studio-empty-state" style={styles.centerState}>
          <View style={styles.emptyIconCircle}>
            <Ionicons
              name="film-outline"
              size={32}
              color="rgba(255,255,255,0.68)"
            />
          </View>
          <Text style={styles.emptyTitle}>
            {filter === "review"
              ? "Nothing waiting for review"
              : "No studio videos yet"}
          </Text>
          <Text style={styles.emptyCopy}>
            {filter === "review"
              ? "Every video in review has been triaged."
              : "Videos added to Content Studio will appear here."}
          </Text>
          <View style={styles.emptyActions}>
            {filter === "review" ? (
              <Pressable
                onPress={() => handleSelectFilter("all")}
                style={styles.emptyPrimaryBtn}
              >
                <Text style={styles.emptyPrimaryLabel}>Show all videos</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={handleRefresh}
              style={styles.emptySecondaryBtn}
            >
              <Text style={styles.emptySecondaryLabel}>Refresh</Text>
            </Pressable>
          </View>
        </View>
      ) : viewportHeight > 0 ? (
        <FlatList
          ref={flatListRef}
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          decelerationRate="fast"
          onScrollEndDrag={handleScrollEndDrag}
          onMomentumScrollEnd={syncIndexFromOffset}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          removeClippedSubviews={Platform.OS === "android"}
          getItemLayout={(_, index) => ({
            length: viewportHeight,
            offset: viewportHeight * index,
            index,
          })}
          style={styles.list}
        />
      ) : (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#ffffff" />
        </View>
      )}

      <Pressable
        testID="studio-menu-button"
        accessibilityLabel="Studio feed menu"
        onPress={() => setMenuOpen(true)}
        style={[styles.menuButton, { top: Math.max(insets.top, 12) + 2 }]}
      >
        <Ionicons name="ellipsis-vertical" size={20} color="#ffffff" />
      </Pressable>

      {toast || error ? (
        <View
          pointerEvents="box-none"
          style={[styles.feedbackWrap, { top: Math.max(insets.top, 12) + 52 }]}
        >
          {toast ? (
            <View style={styles.toast}>
              <Ionicons name="checkmark-circle" size={16} color="#6ee7b7" />
              <Text style={styles.toastText}>{toast}</Text>
            </View>
          ) : null}
          {error ? <ErrorBanner message={error} /> : null}
        </View>
      ) : null}

      <Modal
        transparent
        visible={menuOpen}
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => setMenuOpen(false)}
        >
          <View
            style={[styles.menuSheet, { top: Math.max(insets.top, 12) + 48 }]}
          >
            <Pressable
              onPress={() => handleSelectFilter("review")}
              style={styles.menuItem}
            >
              <Text style={styles.menuItemText}>To review</Text>
              {filter === "review" ? (
                <Ionicons name="checkmark" size={18} color="#6ee7b7" />
              ) : null}
            </Pressable>
            <Pressable
              onPress={() => handleSelectFilter("all")}
              style={styles.menuItem}
            >
              <Text style={styles.menuItemText}>All videos</Text>
              {filter === "all" ? (
                <Ionicons name="checkmark" size={18} color="#6ee7b7" />
              ) : null}
            </Pressable>
            <View style={styles.menuDivider} />
            <Pressable onPress={handleRefresh} style={styles.menuItem}>
              <Text style={styles.menuItemText}>Refresh</Text>
              <Ionicons
                name="refresh"
                size={16}
                color="rgba(255,255,255,0.72)"
              />
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      <Modal
        transparent
        visible={infoItem !== null}
        animationType="slide"
        onRequestClose={handleCloseInfo}
      >
        <View style={styles.infoBackdrop}>
          <Pressable
            style={styles.infoBackdropDismiss}
            onPress={handleCloseInfo}
          />
          {infoItem ? (
            <View
              style={[
                styles.infoSheet,
                { paddingBottom: Math.max(insets.bottom, 20) },
              ]}
            >
              <View style={styles.infoHeader}>
                <View style={styles.infoHeaderText}>
                  <Text numberOfLines={2} style={styles.infoTitle}>
                    {detail?.item.title ?? infoItem.title}
                  </Text>
                  <Text style={styles.infoSub}>
                    @{infoItem.projectSlug} ·{" "}
                    {formatScheduledLabel(
                      detail?.item.scheduledFor ?? infoItem.scheduledFor,
                      detail?.item.status ?? infoItem.status,
                    )}
                  </Text>
                </View>
                <Pressable
                  accessibilityLabel="Close info"
                  onPress={handleCloseInfo}
                  style={styles.infoCloseButton}
                >
                  <Ionicons name="close" size={20} color="#fafafa" />
                </Pressable>
              </View>

              <View style={styles.infoBadgesRow}>
                <View style={styles.infoStatusPill}>
                  <Text style={styles.infoStatusText}>
                    {formatStudioStatus(detail?.item.status ?? infoItem.status)}
                  </Text>
                </View>
                {infoItem.orientation === "horizontal" ? (
                  <View style={styles.infoMetaPill}>
                    <Text style={styles.infoMetaText}>16:9</Text>
                  </View>
                ) : null}
              </View>

              <ScrollView
                style={styles.infoScroll}
                contentContainerStyle={styles.infoScrollContent}
              >
                {detailLoading ? (
                  <ActivityIndicator
                    size="small"
                    color="#ffffff"
                    style={{ marginVertical: 12 }}
                  />
                ) : null}
                {detailError ? <ErrorBanner message={detailError} /> : null}

                {infoThumbnails.length > 0 ? (
                  <View style={styles.infoSection}>
                    <Text style={styles.sectionLabel}>Thumbnails</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.thumbRow}
                    >
                      {infoThumbnails.map((thumb) => (
                        <View key={thumb.key} style={styles.thumbCard}>
                          <Image
                            source={{ uri: thumb.uri }}
                            style={styles.thumbImage}
                            resizeMode="cover"
                          />
                          <Text numberOfLines={1} style={styles.thumbCaption}>
                            {thumb.label}
                          </Text>
                        </View>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}

                {infoDescription ? (
                  <View style={styles.infoSection}>
                    <Text style={styles.sectionLabel}>Description</Text>
                    <Text style={styles.sectionBody}>{infoDescription}</Text>
                  </View>
                ) : null}

                {infoCaption ? (
                  <View style={styles.infoSection}>
                    <Text style={styles.sectionLabel}>Caption</Text>
                    <Text style={styles.sectionBody}>{infoCaption}</Text>
                  </View>
                ) : null}

                {infoScripts.length > 0 || infoPrompt ? (
                  <View style={styles.infoSection}>
                    <Text style={styles.sectionLabel}>Script & Prompt</Text>
                    {infoScripts.map((script) => (
                      <View key={script.id} style={styles.infoCard}>
                        <Text style={styles.infoCardTitle}>{script.title}</Text>
                        <Text style={styles.sectionBody}>
                          {script.textContent || script.notes || script.fileName}
                        </Text>
                      </View>
                    ))}
                    {infoPrompt ? (
                      <View style={styles.infoCard}>
                        <Text style={styles.infoCardTitle}>Source prompt</Text>
                        <Text style={styles.sectionBody}>{infoPrompt}</Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {infoPlatforms.length > 0 ? (
                  <View style={styles.infoSection}>
                    <Text style={styles.sectionLabel}>Platforms</Text>
                    <View style={styles.platformRow}>
                      {infoPlatforms.map((platform) => (
                        <View key={platform} style={styles.platformPill}>
                          <Text style={styles.platformPillText}>{platform}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                <View style={styles.infoSection}>
                  <Text style={styles.sectionLabel}>Queue jobs</Text>
                  {linkedJobs.length === 0 ? (
                    <Text style={styles.emptySectionText}>
                      {detailLoading
                        ? "Loading queue jobs..."
                        : "No studio queue jobs linked yet."}
                    </Text>
                  ) : (
                    linkedJobs.map((job) => {
                      const tone = JOB_STATUS_COLORS[job.status] ?? {
                        bg: "rgba(161,161,170,0.2)",
                        fg: "#d4d4d8",
                      };
                      return (
                        <View key={job.id} style={styles.infoCard}>
                          <View style={styles.jobHeader}>
                            <Text numberOfLines={1} style={styles.infoCardTitle}>
                              {job.title}
                            </Text>
                            <View
                              style={[
                                styles.jobBadge,
                                { backgroundColor: tone.bg },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.jobBadgeText,
                                  { color: tone.fg },
                                ]}
                              >
                                {job.status}
                              </Text>
                            </View>
                          </View>
                          <Text style={styles.jobMeta}>{job.kind}</Text>
                          {job.resultSummary ? (
                            <Text style={styles.sectionBody}>
                              {job.resultSummary}
                            </Text>
                          ) : null}
                          {job.error ? (
                            <Text style={styles.jobErrorText}>{job.error}</Text>
                          ) : null}
                        </View>
                      );
                    })
                  )}
                </View>
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#09090b",
  },
  list: {
    flex: 1,
  },
  slide: {
    width: "100%",
    backgroundColor: "#09090b",
    overflow: "hidden",
    position: "relative",
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.lg,
    gap: space.sm,
  },
  emptyIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    color: "#fafafa",
    fontSize: 19,
    fontWeight: "700",
    textAlign: "center",
  },
  emptyCopy: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 14,
    textAlign: "center",
    lineHeight: 20,
  },
  emptyActions: {
    flexDirection: "row",
    gap: space.sm,
    marginTop: space.sm,
  },
  emptyPrimaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  emptyPrimaryLabel: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "700",
  },
  emptySecondaryBtn: {
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  emptySecondaryLabel: {
    color: "#fafafa",
    fontSize: 14,
    fontWeight: "700",
  },
  topPills: {
    position: "absolute",
    left: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  pill: {
    backgroundColor: "rgba(0,0,0,0.52)",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pillText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "700",
  },
  pillQueued: {
    backgroundColor: "rgba(245,158,11,0.22)",
    borderColor: "rgba(252,211,77,0.45)",
  },
  pillQueuedText: {
    color: "#fde68a",
    fontSize: 11,
    fontWeight: "700",
  },
  menuButton: {
    position: "absolute",
    right: 14,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.48)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 20,
  },
  feedbackWrap: {
    position: "absolute",
    left: 16,
    right: 16,
    alignItems: "center",
    gap: 8,
    zIndex: 19,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(9,9,11,0.88)",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(110,231,183,0.4)",
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  toastText: {
    color: "#ecfdf5",
    fontSize: 13,
    fontWeight: "700",
  },
  bottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 220,
    backgroundColor: "rgba(9,9,11,0.46)",
  },
  bottomChrome: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    gap: 16,
  },
  metaBlock: {
    gap: 3,
    maxWidth: "85%",
  },
  handle: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "700",
  },
  scheduled: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 13,
    fontWeight: "500",
  },
  title: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12,
  },
  actionRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 28,
  },
  glassButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  glassButtonActive: {
    backgroundColor: "rgba(255,255,255,0.28)",
  },
  glassButtonLiked: {
    borderColor: "rgba(253,164,175,0.55)",
    backgroundColor: "rgba(244,63,94,0.2)",
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.3)",
  },
  menuSheet: {
    position: "absolute",
    right: 14,
    minWidth: 180,
    backgroundColor: "#18181b",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    paddingVertical: 6,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  menuItemText: {
    color: "#fafafa",
    fontSize: 14,
    fontWeight: "600",
  },
  menuDivider: {
    height: 1,
    backgroundColor: "rgba(255,255,255,0.1)",
    marginVertical: 4,
  },
  infoBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.58)",
  },
  infoBackdropDismiss: {
    flex: 1,
  },
  infoSheet: {
    maxHeight: "82%",
    backgroundColor: "#121215",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 12,
  },
  infoHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  infoHeaderText: {
    flex: 1,
    gap: 4,
  },
  infoTitle: {
    color: "#fafafa",
    fontSize: 18,
    fontWeight: "700",
  },
  infoSub: {
    color: "rgba(255,255,255,0.68)",
    fontSize: 13,
  },
  infoCloseButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  infoBadgesRow: {
    flexDirection: "row",
    gap: 8,
  },
  infoStatusPill: {
    backgroundColor: "rgba(47,122,69,0.28)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  infoStatusText: {
    color: "#86efac",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  infoMetaPill: {
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  infoMetaText: {
    color: "#e4e4e7",
    fontSize: 11,
    fontWeight: "700",
  },
  infoScroll: {
    flexGrow: 0,
  },
  infoScrollContent: {
    gap: 16,
    paddingBottom: 16,
  },
  infoSection: {
    gap: 8,
  },
  sectionLabel: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  sectionBody: {
    color: "#e4e4e7",
    fontSize: 14,
    lineHeight: 20,
  },
  emptySectionText: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 13,
  },
  thumbRow: {
    gap: 10,
  },
  thumbCard: {
    width: 116,
    gap: 4,
  },
  thumbImage: {
    width: 116,
    height: 116,
    borderRadius: radius.sm,
    backgroundColor: "#27272a",
  },
  thumbCaption: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 11,
  },
  infoCard: {
    backgroundColor: "#1b1b20",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    padding: 12,
    gap: 6,
  },
  infoCardTitle: {
    color: "#fafafa",
    fontSize: 13,
    fontWeight: "700",
    flex: 1,
  },
  platformRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  platformPill: {
    backgroundColor: "rgba(255,255,255,0.1)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  platformPillText: {
    color: "#f4f4f5",
    fontSize: 12,
    fontWeight: "600",
    textTransform: "capitalize",
  },
  jobHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  jobBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  jobBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  jobMeta: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 12,
  },
  jobErrorText: {
    color: "#fda4af",
    fontSize: 12,
  },
});
