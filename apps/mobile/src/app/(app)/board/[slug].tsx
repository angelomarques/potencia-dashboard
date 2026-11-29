import { useLocalSearchParams, useNavigation } from "expo-router";
import { use, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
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
  createCard,
  deleteCard,
  fetchBoard,
  moveCard,
} from "../../../lib/api";
import { resource } from "../../../lib/resource";
import { useAuthenticatedSession } from "../../../lib/session-context";
import { colors, radius, space } from "../../../lib/theme";
import type { CardPriority, KanbanCard, KanbanColumn } from "../../../lib/types";

const PRIORITIES: CardPriority[] = ["low", "medium", "high", "urgent"];

function priorityTone(
  priority: string,
): "muted" | "primary" | "danger" {
  switch (priority) {
    case "urgent":
    case "high":
      return "danger";
    case "medium":
      return "primary";
    case "low":
      return "muted";
    default:
      return "muted";
  }
}

export default function BoardScreen() {
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ slug: string }>();
  const slug = typeof params.slug === "string" ? params.slug : "";
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const [generation, setGeneration] = useState(0);
  const [title, setTitle] = useState("");
  const [columnId, setColumnId] = useState<string | null>(null);
  const [priority, setPriority] = useState<CardPriority>("medium");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyCardId, setBusyCardId] = useState<string | null>(null);

  const result = use(
    resource(`board:${slug}:${cookieHeader}`, generation, () =>
      fetchBoard(cookieHeader, slug),
    ),
  );

  if (!result.ok && result.status === 401) {
    signOut();
    return null;
  }

  if (!result.ok) {
    return (
      <Screen>
        <Heading>Board</Heading>
        <ErrorBanner message={result.error} />
        <Button
          label="Retry"
          onPress={() => setGeneration((value) => value + 1)}
        />
      </Screen>
    );
  }

  const { board, columns, cards } = result.data;
  navigation.setOptions({ title: board.name });
  const selectedColumn = columnId ?? columns[0]?.id ?? null;

  function refresh() {
    setGeneration((value) => value + 1);
  }

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView
        horizontal
        contentContainerStyle={{
          padding: space.md,
          gap: space.md,
          alignItems: "flex-start",
        }}
      >
        {columns
          .slice()
          .sort((a, b) => a.position - b.position)
          .map((column) => (
            <Column
              key={column.id}
              column={column}
              columns={columns}
              cards={cards
                .filter((card) => card.column_id === column.id)
                .sort((a, b) => a.position - b.position)}
              busyCardId={busyCardId}
              onSelect={() => setColumnId(column.id)}
              selected={selectedColumn === column.id}
              onMove={(card, toColumn) => {
                setBusyCardId(card.id);
                setError(null);
                const destCards = cards.filter((c) => c.column_id === toColumn.id);
                void moveCard(cookieHeader, {
                  cardId: card.id,
                  toColumnId: toColumn.id,
                  toPosition: destCards.length,
                }).then((moved) => {
                  setBusyCardId(null);
                  if (!moved.ok) {
                    if (moved.status === 401) {
                      signOut();
                      return;
                    }
                    setError(moved.error);
                    return;
                  }
                  refresh();
                });
              }}
              onDelete={(card) => {
                setBusyCardId(card.id);
                setError(null);
                void deleteCard(cookieHeader, card.id).then((deleted) => {
                  setBusyCardId(null);
                  if (!deleted.ok) {
                    if (deleted.status === 401) {
                      signOut();
                      return;
                    }
                    setError(deleted.error);
                    return;
                  }
                  refresh();
                });
              }}
            />
          ))}
      </ScrollView>
      <View style={{ padding: space.md, gap: space.sm }}>
        <ErrorBanner message={error} />
        <Field
          label="New card title"
          value={title}
          onChangeText={setTitle}
        />
        <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
          {PRIORITIES.map((value) => (
            <Pressable key={value} onPress={() => setPriority(value)}>
              <Badge tone={priority === value ? "primary" : "muted"}>
                {value}
              </Badge>
            </Pressable>
          ))}
        </ScrollView>
        <Button
          label={
            selectedColumn
              ? `Add to ${columns.find((c) => c.id === selectedColumn)?.name ?? "column"}`
              : "Add card"
          }
          loading={saving}
          disabled={!title.trim() || !selectedColumn}
          onPress={() => {
            if (!selectedColumn) {
              return;
            }
            setSaving(true);
            setError(null);
            void createCard(cookieHeader, {
              title: title.trim(),
              columnId: selectedColumn,
              boardId: board.id,
              priority,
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
              refresh();
            });
          }}
        />
      </View>
    </Screen>
  );
}

function Column({
  column,
  columns,
  cards,
  selected,
  busyCardId,
  onSelect,
  onMove,
  onDelete,
}: {
  column: KanbanColumn;
  columns: KanbanColumn[];
  cards: KanbanCard[];
  selected: boolean;
  busyCardId: string | null;
  onSelect: () => void;
  onMove: (card: KanbanCard, toColumn: KanbanColumn) => void;
  onDelete: (card: KanbanCard) => void;
}) {
  const neighbors = columns
    .slice()
    .sort((a, b) => a.position - b.position)
    .filter((item) => item.id !== column.id);

  return (
    <Pressable onPress={onSelect}>
      <View
        style={{
          width: 280,
          backgroundColor: selected ? colors.primaryMuted : "#fff",
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: selected ? colors.primary : colors.border,
          padding: space.sm,
          gap: space.sm,
          maxHeight: 520,
        }}
      >
        <Heading>{column.name}</Heading>
        <Subcopy>{cards.length} cards</Subcopy>
        <ScrollView contentContainerStyle={{ gap: 8 }}>
          {cards.map((card) => (
            <Card key={card.id}>
              <Text style={{ fontWeight: "700", fontSize: 15 }}>
                {card.title}
              </Text>
              {card.description ? <Subcopy>{card.description}</Subcopy> : null}
              <Badge tone={priorityTone(String(card.priority))}>
                {card.priority}
              </Badge>
              <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>
                {neighbors.map((target) => (
                  <Button
                    key={target.id}
                    label={target.name}
                    variant="ghost"
                    disabled={busyCardId === card.id}
                    onPress={() => onMove(card, target)}
                  />
                ))}
              </ScrollView>
              <Button
                label="Delete"
                variant="danger"
                disabled={busyCardId === card.id}
                onPress={() => onDelete(card)}
              />
            </Card>
          ))}
        </ScrollView>
      </View>
    </Pressable>
  );
}
