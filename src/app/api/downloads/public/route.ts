import { downloadsDbConfigured, listDownloads } from "@/lib/downloads/repo";
import { publicUrl } from "@/lib/downloads/storage";
import type { PublicDownloadItem } from "@/lib/downloads/types";
import { formatSizeLabel } from "@/lib/downloads/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC_CACHE_CONTROL =
  "public, s-maxage=30, stale-while-revalidate=300";

/**
 * Public unauthenticated downloads feed consumed by www.potenciaapps.com.br/downloads.
 * Returns only `published = 1` entries sorted by `sort_order, title`.
 */
export async function GET(): Promise<Response> {
  if (!downloadsDbConfigured()) {
    return Response.json(
      { error: "Downloads storage is not configured" },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  try {
    const rows = await listDownloads({ includeUnpublished: false });
    const downloads: PublicDownloadItem[] = rows.map((row) => ({
      slug: row.slug,
      title: row.title,
      description: row.description,
      platform: row.platform,
      version: row.version,
      fileName: row.fileName,
      sizeBytes: row.sizeBytes,
      sizeLabel: formatSizeLabel(row.sizeBytes),
      contentType: row.contentType,
      url: publicUrl(row.r2Key),
      sha256: row.sha256,
      updatedAt: new Date(
        Math.max(row.updatedAt, row.fileUpdatedAt),
      ).toISOString(),
    }));

    return Response.json(
      { downloads },
      {
        status: 200,
        headers: {
          "Cache-Control": PUBLIC_CACHE_CONTROL,
        },
      },
    );
  } catch (err) {
    console.error("[downloads/public] failed to list downloads:", err);
    return Response.json(
      { error: "Failed to load downloads" },
      {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
