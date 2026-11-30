import { Pressable, Text, View } from "react-native";
import { metricCopy, metricValue } from "../lib/home-metrics";
import { colors, radius, space } from "../lib/theme";
import type { HomeMetricCardConfig, LeadOutreachMetrics } from "../lib/types";
import { Card, Heading, Subcopy } from "./ui";

export function HomeMetricCards({
  cards,
  metrics,
  editing,
  onToggleEditing,
  onToggleCard,
}: {
  cards: HomeMetricCardConfig[];
  metrics: LeadOutreachMetrics | null;
  editing: boolean;
  onToggleEditing: () => void;
  onToggleCard: (id: string) => void;
}) {
  const visible = editing ? cards : cards.filter((card) => card.enabled);

  return (
    <View style={{ gap: space.sm }}>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <Heading>Outreach</Heading>
        <Pressable onPress={onToggleEditing} hitSlop={8}>
          <Text
            style={{
              color: colors.primary,
              fontWeight: "700",
              fontSize: 15,
            }}
          >
            {editing ? "Done" : "Configure"}
          </Text>
        </Pressable>
      </View>
      <Subcopy>Summary cards from live leads data.</Subcopy>
      {visible.length === 0 ? (
        <Card>
          <Subcopy>No cards enabled. Tap Configure to choose metrics.</Subcopy>
        </Card>
      ) : (
        <View style={{ flexDirection: "row", gap: space.sm }}>
          {visible.map((card) => {
            const copy = metricCopy(card.kind);
            const value = metrics ? metricValue(card.kind, metrics) : "—";
            return (
              <Pressable
                key={card.id}
                onPress={
                  editing ? () => onToggleCard(card.id) : undefined
                }
                style={{ flex: 1 }}
              >
                <Card>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "600",
                      color: colors.muted,
                    }}
                  >
                    {copy.title}
                  </Text>
                  <Text
                    style={{
                      fontSize: 28,
                      fontWeight: "700",
                      color: colors.foreground,
                    }}
                  >
                    {value}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.muted }}>
                    {copy.hint}
                  </Text>
                  {editing ? (
                    <View
                      style={{
                        alignSelf: "flex-start",
                        borderRadius: radius.sm,
                        backgroundColor: card.enabled
                          ? colors.primaryMuted
                          : colors.border,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: "700",
                          color: card.enabled
                            ? colors.primary
                            : colors.muted,
                        }}
                      >
                        {card.enabled ? "Visible" : "Hidden"}
                      </Text>
                    </View>
                  ) : null}
                </Card>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
