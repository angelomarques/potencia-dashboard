import type {
  ProductionGraph,
  ProductionNode,
  ProductionNodeKind,
} from "./types";

export function nodeWorkspace(
  kind: ProductionNodeKind,
): "notes" | "editor" {
  switch (kind) {
    case "research":
    case "gather_resources":
    case "write_script":
    case "narration":
      return "notes";
    case "scenes":
    case "animations":
    case "editing":
      return "editor";
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function topologicalLayers(
  graph: ProductionGraph,
): ProductionNode[][] {
  const incoming = new Map<string, number>();
  for (const node of graph.nodes) incoming.set(node.id, 0);
  for (const edge of graph.edges) {
    incoming.set(edge.toNodeId, (incoming.get(edge.toNodeId) ?? 0) + 1);
  }
  const remaining = new Map(graph.nodes.map((node) => [node.id, node]));
  const layers: ProductionNode[][] = [];
  while (remaining.size > 0) {
    const ready = [...remaining.values()].filter(
      (node) => (incoming.get(node.id) ?? 0) === 0,
    );
    const batch = ready.length > 0 ? ready : [[...remaining.values()][0]!];
    layers.push(
      batch
        .slice()
        .sort(
          (a, b) => a.layoutX - b.layoutX || a.title.localeCompare(b.title),
        ),
    );
    for (const node of batch) {
      remaining.delete(node.id);
      for (const edge of graph.edges) {
        if (edge.fromNodeId === node.id) {
          incoming.set(edge.toNodeId, (incoming.get(edge.toNodeId) ?? 1) - 1);
        }
      }
    }
  }
  return layers;
}

export function incomingTitles(
  graph: ProductionGraph,
  nodeId: string,
): string[] {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  return graph.edges
    .filter((edge) => edge.toNodeId === nodeId)
    .map((edge) => byId.get(edge.fromNodeId)?.title)
    .filter((title): title is string => Boolean(title));
}
