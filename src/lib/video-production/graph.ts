import {
  PRODUCTION_NODE_KINDS,
  PRODUCTION_NODE_STATUSES,
  type NodeWorkspace,
  type ProductionEdge,
  type ProductionGraph,
  type ProductionNode,
  type ProductionNodeKind,
  type ProductionNodeStatus,
} from "./types";

export function parseProductionNodeKind(
  value: unknown,
): ProductionNodeKind | null {
  if (typeof value !== "string") return null;
  return (PRODUCTION_NODE_KINDS as readonly string[]).includes(value)
    ? (value as ProductionNodeKind)
    : null;
}

export function parseProductionNodeStatus(
  value: unknown,
): ProductionNodeStatus | null {
  if (typeof value !== "string") return null;
  return (PRODUCTION_NODE_STATUSES as readonly string[]).includes(value)
    ? (value as ProductionNodeStatus)
    : null;
}

export function nodeWorkspace(kind: ProductionNodeKind): NodeWorkspace {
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

export function nodeKindLabel(kind: ProductionNodeKind): string {
  switch (kind) {
    case "research":
      return "Research";
    case "gather_resources":
      return "Gather resources";
    case "write_script":
      return "Write script";
    case "narration":
      return "Narration";
    case "scenes":
      return "Scenes";
    case "animations":
      return "Animations";
    case "editing":
      return "Editing";
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export type TemplateNode = {
  key: string;
  kind: ProductionNodeKind;
  title: string;
  layoutX: number;
  layoutY: number;
};

export type TemplateEdge = { from: string; to: string };

export const VIDEO_PRODUCTION_TEMPLATE: {
  nodes: TemplateNode[];
  edges: TemplateEdge[];
} = {
  nodes: [
    { key: "research", kind: "research", title: "Research", layoutX: 24, layoutY: 24 },
    {
      key: "resources",
      kind: "gather_resources",
      title: "Gather resources",
      layoutX: 220,
      layoutY: 24,
    },
    {
      key: "script",
      kind: "write_script",
      title: "Write script",
      layoutX: 122,
      layoutY: 140,
    },
    {
      key: "narration",
      kind: "narration",
      title: "Narration",
      layoutX: 24,
      layoutY: 256,
    },
    { key: "scenes", kind: "scenes", title: "Scenes", layoutX: 220, layoutY: 256 },
    {
      key: "animations",
      kind: "animations",
      title: "Animations",
      layoutX: 220,
      layoutY: 372,
    },
    { key: "editing", kind: "editing", title: "Editing", layoutX: 122, layoutY: 488 },
  ],
  edges: [
    { from: "research", to: "script" },
    { from: "resources", to: "script" },
    { from: "script", to: "narration" },
    { from: "script", to: "scenes" },
    { from: "scenes", to: "animations" },
    { from: "narration", to: "editing" },
    { from: "animations", to: "editing" },
  ],
};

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
      batch.slice().sort((a, b) => a.layoutX - b.layoutX || a.title.localeCompare(b.title)),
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
