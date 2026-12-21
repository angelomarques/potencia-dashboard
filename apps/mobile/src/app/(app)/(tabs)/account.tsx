import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Button,
  Card,
  ErrorBanner,
  Heading,
  Screen,
  Subcopy,
} from "../../../components/ui";
import { API_BASE_URL, sendTestPush } from "../../../lib/api";
import { useAuthenticatedSession } from "../../../lib/session-context";
import {
  fetchStudioFrequencies,
  upsertStudioFrequency,
  type PostingFrequencyPeriod,
  type ProjectPostingFrequency,
} from "../../../lib/studio-api";
import { colors, radius, space } from "../../../lib/theme";

const MIN_TARGET = 0;
const MAX_TARGET = 21;

type FrequencyDraft = {
  targetCount: number;
  period: PostingFrequencyPeriod;
};

type FrequencyProject = {
  slug: string;
  name: string;
  tagline?: string;
};

function formatFrequencySummary(
  targetCount: number,
  period: PostingFrequencyPeriod,
): string {
  if (targetCount <= 0) return "Off";
  return `${targetCount} / ${period === "week" ? "week" : "day"}`;
}

export default function AccountScreen() {
  const { user, cookieHeader, signOut } = useAuthenticatedSession();
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const [frequencies, setFrequencies] = useState<ProjectPostingFrequency[]>([]);
  const [projects, setProjects] = useState<FrequencyProject[]>([]);
  const [storageConfigured, setStorageConfigured] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, FrequencyDraft>>({});
  const [loadingFrequencies, setLoadingFrequencies] = useState(true);
  const [freqError, setFreqError] = useState<string | null>(null);
  const [savingSlug, setSavingSlug] = useState<string | null>(null);
  const [savedSlug, setSavedSlug] = useState<string | null>(null);

  const fetchSeqRef = useRef(0);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const loadFrequencies = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoadingFrequencies(true);
    setFreqError(null);

    const result = await fetchStudioFrequencies(cookieHeader);
    if (seq !== fetchSeqRef.current) return;

    setLoadingFrequencies(false);
    if (!result.ok) {
      if (result.status === 401) {
        signOut();
        return;
      }
      setFreqError(result.error);
      return;
    }

    setFrequencies(result.data.frequencies);
    setProjects(result.data.projects);
    setStorageConfigured(result.data.storageConfigured);
  }, [cookieHeader, signOut]);

  useFocusEffect(
    useCallback(() => {
      void loadFrequencies();
    }, [loadFrequencies]),
  );

  const savedBySlug = useMemo(
    () => new Map(frequencies.map((freq) => [freq.projectSlug, freq])),
    [frequencies],
  );

  const sortedProjects = useMemo(() => {
    return [...projects].sort((a, b) => {
      const aActive = (savedBySlug.get(a.slug)?.targetCount ?? 0) > 0 ? 0 : 1;
      const bActive = (savedBySlug.get(b.slug)?.targetCount ?? 0) > 0 ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return a.name.localeCompare(b.name);
    });
  }, [projects, savedBySlug]);

  const getSavedRule = useCallback(
    (slug: string): FrequencyDraft => {
      const existing = savedBySlug.get(slug);
      return {
        targetCount: existing?.targetCount ?? 0,
        period: existing?.period ?? "day",
      };
    },
    [savedBySlug],
  );

  const updateDraft = useCallback(
    (slug: string, patch: Partial<FrequencyDraft>) => {
      setSavedSlug((prev) => (prev === slug ? null : prev));
      setDrafts((prev) => {
        const base = prev[slug] ?? getSavedRule(slug);
        const rawCount = patch.targetCount ?? base.targetCount;
        const targetCount = Math.max(
          MIN_TARGET,
          Math.min(MAX_TARGET, Math.trunc(rawCount)),
        );
        return {
          ...prev,
          [slug]: {
            targetCount,
            period: patch.period ?? base.period,
          },
        };
      });
    },
    [getSavedRule],
  );

  const handleSaveFrequency = useCallback(
    async (slug: string) => {
      if (savingSlug || !storageConfigured) return;
      const draft = drafts[slug] ?? getSavedRule(slug);
      setSavingSlug(slug);
      setFreqError(null);

      const result = await upsertStudioFrequency(cookieHeader, {
        projectSlug: slug,
        targetCount: draft.targetCount,
        period: draft.period,
      });
      setSavingSlug(null);

      if (!result.ok) {
        if (result.status === 401) {
          signOut();
          return;
        }
        setFreqError(result.error);
        return;
      }

      setFrequencies(result.data.frequencies);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[slug];
        return next;
      });
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
      setSavedSlug(slug);
      savedTimerRef.current = setTimeout(() => {
        setSavedSlug(null);
        savedTimerRef.current = null;
      }, 2200);
    },
    [cookieHeader, drafts, getSavedRule, savingSlug, signOut, storageConfigured],
  );

  return (
    <Screen style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Heading>Account</Heading>
        <Card>
          <Text style={styles.userName}>{user.name}</Text>
          <Subcopy>{user.email}</Subcopy>
          <Subcopy>API {API_BASE_URL}</Subcopy>
        </Card>

        <Card>
          <View
            testID="account-posting-frequencies"
            style={styles.freqCardInner}
          >
            <View style={styles.freqHeader}>
              <Text style={styles.freqTitle}>Posting Frequencies</Text>
              <Subcopy>
                Daily or weekly targets shown on the Content Studio calendar.
              </Subcopy>
            </View>

            <ErrorBanner message={freqError} />

            {!storageConfigured ? (
              <Subcopy>
                Database storage is not configured. Targets are read-only.
              </Subcopy>
            ) : null}

            {loadingFrequencies && projects.length === 0 ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : sortedProjects.length === 0 ? (
              <Subcopy>No projects available yet.</Subcopy>
            ) : (
              <View style={styles.freqList}>
                {sortedProjects.map((project) => {
                  const saved = getSavedRule(project.slug);
                  const draft = drafts[project.slug] ?? saved;
                  const isDirty =
                    draft.targetCount !== saved.targetCount ||
                    (draft.targetCount > 0 && draft.period !== saved.period);
                  const isSaving = savingSlug === project.slug;
                  const showSaved = savedSlug === project.slug && !isDirty;

                  return (
                    <View
                      key={project.slug}
                      testID={`frequency-row-${project.slug}`}
                      style={styles.freqRow}
                    >
                      <View style={styles.freqRowHeader}>
                        <Text numberOfLines={1} style={styles.projectName}>
                          {project.name}
                        </Text>
                        <View style={styles.summaryGroup}>
                          {showSaved ? (
                            <Text style={styles.savedLabel}>Saved</Text>
                          ) : null}
                          <View
                            style={[
                              styles.summaryBadge,
                              saved.targetCount > 0
                                ? styles.summaryBadgeActive
                                : styles.summaryBadgeOff,
                            ]}
                          >
                            <Text
                              style={[
                                styles.summaryBadgeText,
                                saved.targetCount > 0
                                  ? styles.summaryBadgeTextActive
                                  : styles.summaryBadgeTextOff,
                              ]}
                            >
                              {formatFrequencySummary(
                                saved.targetCount,
                                saved.period,
                              )}
                            </Text>
                          </View>
                        </View>
                      </View>

                      <View style={styles.controlsRow}>
                        <View style={styles.stepper}>
                          <Pressable
                            testID={`frequency-dec-${project.slug}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Decrease ${project.name} target`}
                            disabled={draft.targetCount <= MIN_TARGET || isSaving}
                            onPress={() =>
                              updateDraft(project.slug, {
                                targetCount: draft.targetCount - 1,
                              })
                            }
                            style={[
                              styles.stepperBtn,
                              (draft.targetCount <= MIN_TARGET || isSaving) &&
                                styles.disabled,
                            ]}
                          >
                            <Text style={styles.stepperBtnText}>-</Text>
                          </Pressable>
                          <Text style={styles.stepperValue}>
                            {draft.targetCount}
                          </Text>
                          <Pressable
                            testID={`frequency-inc-${project.slug}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Increase ${project.name} target`}
                            disabled={draft.targetCount >= MAX_TARGET || isSaving}
                            onPress={() =>
                              updateDraft(project.slug, {
                                targetCount: draft.targetCount + 1,
                              })
                            }
                            style={[
                              styles.stepperBtn,
                              (draft.targetCount >= MAX_TARGET || isSaving) &&
                                styles.disabled,
                            ]}
                          >
                            <Text style={styles.stepperBtnText}>+</Text>
                          </Pressable>
                        </View>

                        <View style={styles.periodGroup}>
                          {(["day", "week"] as const).map((period) => {
                            const active = draft.period === period;
                            return (
                              <Pressable
                                key={period}
                                testID={`frequency-period-${period}-${project.slug}`}
                                accessibilityRole="button"
                                disabled={isSaving}
                                onPress={() =>
                                  updateDraft(project.slug, { period })
                                }
                                style={[
                                  styles.periodPill,
                                  active && styles.periodPillActive,
                                  isSaving && styles.disabled,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.periodPillText,
                                    active && styles.periodPillTextActive,
                                  ]}
                                >
                                  {period === "day" ? "Day" : "Week"}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>

                        {isDirty || isSaving ? (
                          <Pressable
                            testID={`frequency-save-${project.slug}`}
                            accessibilityRole="button"
                            disabled={!storageConfigured || isSaving}
                            onPress={() =>
                              void handleSaveFrequency(project.slug)
                            }
                            style={[
                              styles.saveBtn,
                              (!storageConfigured || isSaving) &&
                                styles.disabled,
                            ]}
                          >
                            {isSaving ? (
                              <ActivityIndicator
                                size="small"
                                color={colors.primaryForeground}
                              />
                            ) : (
                              <Text style={styles.saveBtnText}>Save</Text>
                            )}
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </Card>

        {testMessage ? <Subcopy>{testMessage}</Subcopy> : null}
        <Button
          label="Send test notification"
          loading={testing}
          onPress={() => {
            setTesting(true);
            void sendTestPush(cookieHeader).then((result) => {
              setTesting(false);
              if (!result.ok) {
                setTestMessage(result.error);
                return;
              }
              if (result.data.sent === 0) {
                setTestMessage(
                  "No Android Expo token yet. Use a development build, not Expo Go.",
                );
                return;
              }
              setTestMessage(`Sent ${result.data.sent} test notification(s).`);
            });
          }}
        />
        <Button label="Sign out" variant="danger" onPress={signOut} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    padding: 0,
  },
  content: {
    padding: space.md,
    paddingBottom: 36,
    gap: space.md,
  },
  userName: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.foreground,
  },
  freqCardInner: {
    gap: space.sm,
  },
  freqHeader: {
    gap: 2,
  },
  freqTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.foreground,
  },
  loadingWrap: {
    paddingVertical: space.md,
    alignItems: "center",
  },
  freqList: {
    gap: space.sm,
  },
  freqRow: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    padding: 12,
    gap: 10,
  },
  freqRowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  projectName: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700",
    color: colors.foreground,
  },
  summaryGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  savedLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.primary,
  },
  summaryBadge: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  summaryBadgeActive: {
    backgroundColor: colors.primaryMuted,
    borderColor: "#b7dfc4",
  },
  summaryBadgeOff: {
    backgroundColor: colors.card,
    borderColor: colors.border,
  },
  summaryBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  summaryBadgeTextActive: {
    color: colors.primary,
  },
  summaryBadgeTextOff: {
    color: colors.muted,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    overflow: "hidden",
  },
  stepperBtn: {
    width: 34,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  stepperBtnText: {
    fontSize: 17,
    fontWeight: "700",
    color: colors.foreground,
  },
  stepperValue: {
    minWidth: 28,
    textAlign: "center",
    fontSize: 14,
    fontWeight: "700",
    color: colors.foreground,
  },
  periodGroup: {
    flexDirection: "row",
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: 2,
    gap: 2,
  },
  periodPill: {
    borderRadius: radius.sm - 2,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  periodPillActive: {
    backgroundColor: colors.primaryMuted,
  },
  periodPillText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
  },
  periodPillTextActive: {
    color: colors.primary,
    fontWeight: "700",
  },
  saveBtn: {
    marginLeft: "auto",
    minWidth: 62,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.primaryForeground,
  },
  disabled: {
    opacity: 0.45,
  },
});
