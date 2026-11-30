import { describe, expect, it } from "vitest";
import {
  VIDEO_PRODUCTION_TEMPLATE,
  nodeWorkspace,
  topologicalLayers,
} from "../graph";
import type { ProductionGraph } from "../types";

describe("production graph", () => {
  it("sends only clip steps to the editor", () => {
    expect(nodeWorkspace("research")).toBe("notes");
    expect(nodeWorkspace("editing")).toBe("editor");
    expect(nodeWorkspace("scenes")).toBe("editor");
    expect(nodeWorkspace("write_script")).toBe("notes");
  });

  it("orders the default template as a DAG", () => {
    const keyToId = new Map(
      VIDEO_PRODUCTION_TEMPLATE.nodes.map((node) => [node.key, `id_${node.key}`]),
    );
    const graph: ProductionGraph = {
      id: "g",
      appId: "app",
      nodes: VIDEO_PRODUCTION_TEMPLATE.nodes.map((node) => ({
        id: keyToId.get(node.key)!,
        graphId: "g",
        kind: node.kind,
        title: node.title,
        status: "idle",
        notes: null,
        layoutX: node.layoutX,
        layoutY: node.layoutY,
        youtubeVideoId: null,
      })),
      edges: VIDEO_PRODUCTION_TEMPLATE.edges.map((edge, index) => ({
        id: `e${index}`,
        graphId: "g",
        fromNodeId: keyToId.get(edge.from)!,
        toNodeId: keyToId.get(edge.to)!,
      })),
    };
    const layers = topologicalLayers(graph);
    expect(layers[0]?.map((n) => n.kind).sort()).toEqual([
      "gather_resources",
      "research",
    ]);
    expect(layers.at(-1)?.map((n) => n.kind)).toEqual(["editing"]);
  });
});
