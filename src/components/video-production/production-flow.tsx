import Link from "next/link";
import {
  incomingTitles,
  nodeKindLabel,
  nodeWorkspace,
  topologicalLayers,
} from "@/lib/video-production/graph";
import type { ProductionGraph } from "@/lib/video-production/types";
import type { DashboardProject } from "@/lib/projects/registry";

export function ProductionFlow({
  project,
  graph,
}: {
  project: DashboardProject;
  graph: ProductionGraph;
}) {
  const layers = topologicalLayers(graph);

  return (
    <div
      className="flex flex-1 flex-col gap-6 overflow-auto px-6 py-5"
      data-testid="production-flow"
      data-project-slug={project.slug}
    >
      <p className="text-sm text-muted-foreground">
        Production steps for this video. Editing, scenes, and animations open the
        clip editor.
      </p>
      {layers.map((layer, index) => (
        <div key={index} className="flex flex-wrap gap-3">
          {layer.map((node) => {
            const workspace = nodeWorkspace(node.kind);
            const from = incomingTitles(graph, node.id);
            return (
              <article
                key={node.id}
                data-testid="production-node"
                data-node-kind={node.kind}
                data-node-id={node.id}
                className="min-w-[220px] flex-1 rounded-lg border border-border/70 bg-card p-4"
              >
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {nodeKindLabel(node.kind)}
                </p>
                <h2 className="mt-1 text-sm font-semibold text-foreground">
                  {node.title}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Status: {node.status}
                </p>
                {from.length > 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    After {from.join(", ")}
                  </p>
                ) : null}
                {workspace === "editor" ? (
                  <Link
                    className="mt-3 inline-flex text-xs font-medium text-primary"
                    href={`/projects/${project.slug}/nodes/${node.id}`}
                  >
                    Open editor
                  </Link>
                ) : null}
              </article>
            );
          })}
        </div>
      ))}
    </div>
  );
}
