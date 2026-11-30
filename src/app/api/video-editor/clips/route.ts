import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { d1Query } from "@/lib/db/d1-http";
import { putR2Object, youtubeMediaKey } from "@/lib/r2/client";
import { r2Configured } from "@/lib/r2/config";
import {
  CompositionError,
  parseComposition,
  serializeComposition,
  type VideoClip,
} from "@/lib/video-editor/composition";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!r2Configured()) {
      return NextResponse.json(
        { error: "R2 is not configured" },
        { status: 503 },
      );
    }
    const form = await request.formData();
    const videoId = String(form.get("videoId") || "");
    const durationMs = Number(form.get("durationMs") || 0);
    const file = form.get("file");
    if (!videoId) {
      return NextResponse.json({ error: "videoId required" }, { status: 400 });
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "file required" }, { status: 400 });
    }
    if (!(durationMs > 0)) {
      return NextResponse.json({ error: "durationMs required" }, { status: 400 });
    }

    const video = await d1Query<{
      id: string;
      channel_id: string;
      metadata_json: string | null;
    }>(
      `SELECT id, channel_id, metadata_json FROM youtube_videos WHERE id = ? LIMIT 1`,
      [videoId],
    );
    const row = video.results[0];
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const node = await d1Query<{ id: string }>(
      `SELECT id FROM production_nodes WHERE youtube_video_id = ? LIMIT 1`,
      [videoId],
    );
    const nodeId = node.results[0]?.id ?? "";
    const composition = parseComposition(row.metadata_json, {
      videoId,
      nodeId,
      channelId: row.channel_id,
    });

    const clipId = `clip_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const filename = file.name || "clip.mp4";
    const key = youtubeMediaKey({
      channelId: row.channel_id,
      videoId: row.id,
      filename: `clips/${clipId}_${filename}`,
    });
    const buf = Buffer.from(await file.arrayBuffer());
    await putR2Object({
      key,
      body: buf,
      contentType: file.type || "video/mp4",
      contentLength: buf.length,
    });

    const clip: VideoClip = {
      id: clipId,
      r2Key: key,
      filename,
      durationMs,
      trimInMs: 0,
      trimOutMs: durationMs,
      sortOrder: composition.clips.length,
    };
    const next = {
      ...composition,
      clips: [...composition.clips, clip],
    };
    await d1Query(
      `UPDATE youtube_videos SET metadata_json = ?, updated_at = ? WHERE id = ?`,
      [serializeComposition(next), Date.now(), videoId],
    );
    return NextResponse.json({ composition: next, clip }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof CompositionError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
