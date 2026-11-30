import { Link } from "expo-router";
import { use, useState } from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { HomeMetricCards } from "../../../components/home-metric-cards";
import { HomePendingTasks } from "../../../components/home-pending-tasks";
import { Card, ErrorBanner, Heading, Screen, Subcopy } from "../../../components/ui";
import {
  fetchLeadOutreachMetrics,
  fetchPendingDueTasks,
} from "../../../lib/api";
import {
  persistHomeMetricCards,
  readHomeMetricCards,
} from "../../../lib/home-metrics";
import { localDayBounds } from "../../../lib/pending-tasks";
import { DASHBOARD_PROJECTS } from "../../../lib/projects";
import { resource } from "../../../lib/resource";
import { useAuthenticatedSession } from "../../../lib/session-context";
import { colors, space } from "../../../lib/theme";
import type { HomeMetricCardConfig } from "../../../lib/types";

export default function HomeScreen() {
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const [generation, setGeneration] = useState(0);
  const [editingCards, setEditingCards] = useState(false);
  const [cards, setCards] = useState<HomeMetricCardConfig[]>(readHomeMetricCards);
  const { dueFromMs, dueToMs } = localDayBounds(Date.now());

  const metricsResult = use(
    resource(`home-metrics:${cookieHeader}`, generation, () =>
      fetchLeadOutreachMetrics(cookieHeader),
    ),
  );
  const tasksResult = use(
    resource(
      `home-tasks:${cookieHeader}:${dueFromMs}:${dueToMs}`,
      generation,
      () => fetchPendingDueTasks(cookieHeader, dueFromMs, dueToMs),
    ),
  );

  if (
    (!metricsResult.ok && metricsResult.status === 401) ||
    (!tasksResult.ok && tasksResult.status === 401)
  ) {
    signOut();
    return null;
  }

  const metrics = metricsResult.ok ? metricsResult.data : null;
  const tasks = tasksResult.ok ? tasksResult.data : null;
  const loadError = [
    metricsResult.ok ? null : metricsResult.error,
    tasksResult.ok ? null : tasksResult.error,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: space.md, paddingBottom: 32 }}>
        <HomeMetricCards
          cards={cards}
          metrics={metrics}
          editing={editingCards}
          onToggleEditing={() => setEditingCards((value) => !value)}
          onToggleCard={(id) => {
            const next = cards.map((card) =>
              card.id === id ? { ...card, enabled: !card.enabled } : card,
            );
            persistHomeMetricCards(next);
            setCards(next);
          }}
        />
        <HomePendingTasks tasks={tasks} />
        <ErrorBanner message={loadError || null} />
        {loadError ? (
          <Pressable onPress={() => setGeneration((value) => value + 1)}>
            <Text style={{ color: colors.primary, fontWeight: "700" }}>
              Retry
            </Text>
          </Pressable>
        ) : null}
        <Heading>Projects</Heading>
        <Subcopy>Open a workspace board from the live Next.js API.</Subcopy>
        {DASHBOARD_PROJECTS.map((project) => (
          <Link key={project.slug} href={`/board/${project.slug}`} asChild>
            <Pressable>
              <Card>
                <Heading>{project.name}</Heading>
                <Subcopy>{project.tagline}</Subcopy>
                <Text style={{ color: colors.primary, fontWeight: "700" }}>
                  Open board
                </Text>
              </Card>
            </Pressable>
          </Link>
        ))}
      </ScrollView>
    </Screen>
  );
}
