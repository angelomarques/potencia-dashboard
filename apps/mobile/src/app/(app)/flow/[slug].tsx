import { Link, router, useLocalSearchParams, useNavigation } from "expo-router";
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
  fetchProductionGraph,
  patchProductionNode,
} from "../../../lib/api";
import {
  incomingTitles,
  nodeWorkspace,
  topologicalLayers,
} from "../../../lib/production-graph";
import { resource } from "../../../lib/resource";
import { useAuthenticatedSession } from "../../../lib/session-context";
import { colors, space } from "../../../lib/theme";
import type { ProductionNode, ProductionNodeStatus } from "../../../lib/types";

const STATUSES: ProductionNodeStatus[] = ["idle", "in_progress", "done"];

export default function ProductionFlowScreen() {
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ slug: string }>();
  const slug = typeof params.slug === "string" ? params.slug : "";
  const { cookieHeader, signOut } = useAuthenticatedSession();
  const [generation, setGeneration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const result = use(
    resource(`production-graph:${slug}:${cookieHeader}`, generation, () =>
      fetchProductionGraph(cookieHeader, slug),
    ),
  );

  if (!result.ok && result.status === 401) {
    signOut();
    return null;
  }

  if (!result.ok) {
    return (
      <Screen>
        <Heading>Production flow</Heading>
        <ErrorBanner message={result.error} />
        <Button
          label="Retry"
          onPress={() => setGeneration((value) => value + 1)}
        />
      </Screen>
    );
  }

  const { project, graph } = result.data;
  navigation.setOptions({ title: project.name });
  const layers = topologicalLayers(graph);

  function saveNode(node: ProductionNode, status?: ProductionNodeStatus) {
    setBusyId(node.id);
    setError(null);
    const notes = notesDraft[node.id];
    void patchProductionNode(cookieHeader, node.id, {
      status,
      notes: notes === undefined ? undefined : notes,
    }).then((patched) => {
      setBusyId(null);
      if (!patched.ok) {
        if (patched.status === 401) {
          signOut();
          return;
        }
        setError(patched.error);
        return;
      }
      setGeneration((value) => value + 1);
    });
  }

  return (
    <Screen>
      <Heading>{project.name}</Heading>
      <Subcopy>
        Work the flowchart. Editing, scenes, and animations open the clip
        editor.
      </Subcopy>
      <ErrorBanner message={error} />
      <ScrollView contentContainerStyle={{ gap: space.md, paddingBottom: 32 }}>
        {layers.map((layer, index) => (
          <View key={index} style={{ gap: space.sm }}>
            {layer.map((node) => {
              const workspace = nodeWorkspace(node.kind);
              const from = incomingTitles(graph, node.id);
              return (
                <Card key={node.id}>
                  <Text
                    testID={`flow-node-${node.kind}`}
                    style={{ fontWeight: "700", fontSize: 16 }}
                  >
                    {node.title}
                  </Text>
                  {from.length > 0 ? (
                    <Subcopy>After {from.join(", ")}</Subcopy>
                  ) : (
                    <Subcopy>Start here</Subcopy>
                  )}
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    {STATUSES.map((status) => (
                      <Pressable
                        key={status}
                        onPress={() => saveNode(node, status)}
                      >
                        <Badge
                          tone={node.status === status ? "primary" : "muted"}
                        >
                          {status}
                        </Badge>
                      </Pressable>
                    ))}
                  </View>
                  <Field
                    label="Notes"
                    value={notesDraft[node.id] ?? node.notes ?? ""}
                    onChangeText={(text) =>
                      setNotesDraft((current) => ({
                        ...current,
                        [node.id]: text,
                      }))
                    }
                    multiline
                  />
                  <Button
                    label="Save notes"
                    variant="ghost"
                    disabled={busyId === node.id}
                    onPress={() => saveNode(node)}
                  />
                  {workspace === "editor" ? (
                    <Button
                      label="Open video editor"
                      onPress={() => router.push(`/editor/${node.id}`)}
                    />
                  ) : null}
                </Card>
              );
            })}
          </View>
        ))}
      </ScrollView>
      <Link href="/youtube" asChild>
        <Pressable>
          <Text style={{ color: colors.primary, fontWeight: "700" }}>
            YouTube queue
          </Text>
        </Pressable>
      </Link>
    </Screen>
  );
}
