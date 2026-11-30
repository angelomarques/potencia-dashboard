import Link from "next/link";
import { notFound } from "next/navigation";
import { openEditorSession, VideoProductionError } from "@/lib/video-production/service";
import { nodeKindLabel } from "@/lib/video-production/graph";

export const dynamic = "force-dynamic";

interface NodePageProps {
  params: Promise<{ projectSlug: string; nodeId: string }>;
}

export default async function ProductionNodePage({ params }: NodePageProps) {
  const { projectSlug, nodeId } = await params;
  try {
    const session = await openEditorSession(nodeId);
    if (session.project.slug !== projectSlug) {
      notFound();
    }
    return (
      <div
        className="flex flex-1 flex-col gap-4 overflow-auto px-6 py-5"
        data-testid="video-editor-session"
        data-node-id={nodeId}
        data-video-id={session.video.id}
      >
        <Link
          href={`/projects/${projectSlug}`}
          className="text-xs font-medium text-muted-foreground"
        >
          Back to flow
        </Link>
        <h1 className="text-lg font-semibold">
          {nodeKindLabel(session.node.kind)} editor
        </h1>
        <p className="text-sm text-muted-foreground">
          Draft video {session.video.id} on the linked YouTube channel. Add clips
          and captions from the mobile editor; publish stays on YouTube Manager.
        </p>
        <p className="text-xs text-muted-foreground">
          Clips: {session.composition.clips.length}. Captions:{" "}
          {session.composition.captions.length}. Export:{" "}
          {session.composition.export.status}.
        </p>
      </div>
    );
  } catch (error: unknown) {
    if (error instanceof VideoProductionError && error.status === 404) {
      notFound();
    }
    throw error;
  }
}
