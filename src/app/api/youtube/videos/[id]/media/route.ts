import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { d1Query } from "@/lib/db/d1-http";
import { putR2Object, youtubeMediaKey } from "@/lib/r2/client";
import { r2Configured } from "@/lib/r2/config";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, ctx: Ctx) {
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
    const { id } = await ctx.params;
    const video = await d1Query<{
      id: string;
      channel_id: string;
    }>("SELECT id, channel_id FROM youtube_videos WHERE id = ? LIMIT 1", [id]);
    const row = video.results[0];
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "file required" }, { status: 400 });
    }
    const filename = file.name || "export.mp4";
    const key = youtubeMediaKey({
      channelId: row.channel_id,
      videoId: row.id,
      filename,
    });
    const buf = Buffer.from(await file.arrayBuffer());
    const put = await putR2Object({
      key,
      body: buf,
      contentType: file.type || "video/mp4",
      contentLength: buf.length,
    });
    const now = Date.now();
    await d1Query(
      `UPDATE youtube_videos
       SET r2_bucket = ?, r2_key = ?, r2_size_bytes = ?, status = 'pending', updated_at = ?
       WHERE id = ?`,
      [put.bucket, put.key, buf.length, now, id],
    );
    return NextResponse.json({
      video: {
        id,
        r2_bucket: put.bucket,
        r2_key: put.key,
        r2_size_bytes: buf.length,
        status: "pending",
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
