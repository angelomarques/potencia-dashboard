import { Link } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { colors, space } from "../lib/theme";
import type { PendingDueTask } from "../lib/types";
import { Badge, Card, Heading, Subcopy } from "./ui";

function priorityTone(priority: string): "muted" | "primary" | "danger" {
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

export function HomePendingTasks({
  tasks,
}: {
  tasks: PendingDueTask[] | null;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <Heading>Due today</Heading>
      <Subcopy>
        Pending board cards due on this device&apos;s local calendar day.
      </Subcopy>
      {tasks == null ? (
        <Card>
          <Subcopy>Could not load today&apos;s tasks.</Subcopy>
        </Card>
      ) : tasks.length === 0 ? (
        <Card>
          <Subcopy>No pending tasks due today.</Subcopy>
        </Card>
      ) : (
        tasks.map((task) => (
          <Link key={task.id} href={`/board/${task.projectSlug}`} asChild>
            <Pressable>
              <Card>
                <Text
                  style={{
                    fontSize: 16,
                    fontWeight: "700",
                    color: colors.foreground,
                  }}
                >
                  {task.title}
                </Text>
                <Subcopy>
                  {task.projectName} · {task.statusName}
                </Subcopy>
                <Badge tone={priorityTone(task.priority)}>
                  {task.priority}
                </Badge>
              </Card>
            </Pressable>
          </Link>
        ))
      )}
    </View>
  );
}
