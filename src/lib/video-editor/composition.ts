export const COMPOSITION_EXPORT_STATUSES = [
  "idle",
  "exporting",
  "uploaded",
  "failed",
] as const;

export type CompositionExportStatus =
  (typeof COMPOSITION_EXPORT_STATUSES)[number];

export type VideoClip = {
  id: string;
  r2Key: string;
  filename: string;
  durationMs: number;
  trimInMs: number;
  trimOutMs: number;
  sortOrder: number;
};

export type VideoCaption = {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
};

export type VideoComposition = {
  version: 1;
  videoId: string;
  nodeId: string;
  channelId: string;
  clips: VideoClip[];
  captions: VideoCaption[];
  export: {
    status: CompositionExportStatus;
    error?: string;
  };
};

export class CompositionError extends Error {
  status: 400;

  constructor(message: string) {
    super(message);
    this.name = "CompositionError";
    this.status = 400;
  }
}

function parseExportStatus(value: unknown): CompositionExportStatus | null {
  if (typeof value !== "string") return null;
  return (COMPOSITION_EXPORT_STATUSES as readonly string[]).includes(value)
    ? (value as CompositionExportStatus)
    : null;
}

function parseClip(value: unknown, index: number): VideoClip {
  if (!value || typeof value !== "object") {
    throw new CompositionError(`Clip ${index} is invalid`);
  }
  const row = value as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  const r2Key = typeof row.r2Key === "string" ? row.r2Key : "";
  const filename = typeof row.filename === "string" ? row.filename : "";
  const durationMs =
    typeof row.durationMs === "number" && Number.isFinite(row.durationMs)
      ? row.durationMs
      : NaN;
  const trimInMs =
    typeof row.trimInMs === "number" && Number.isFinite(row.trimInMs)
      ? row.trimInMs
      : NaN;
  const trimOutMs =
    typeof row.trimOutMs === "number" && Number.isFinite(row.trimOutMs)
      ? row.trimOutMs
      : NaN;
  const sortOrder =
    typeof row.sortOrder === "number" && Number.isFinite(row.sortOrder)
      ? row.sortOrder
      : index;
  if (!id || !r2Key || !filename) {
    throw new CompositionError(`Clip ${index} needs id, r2Key, and filename`);
  }
  if (!(durationMs > 0) || trimInMs < 0 || !(trimOutMs > trimInMs) || trimOutMs > durationMs) {
    throw new CompositionError(
      `Clip ${id} has invalid trim (${trimInMs}–${trimOutMs} of ${durationMs})`,
    );
  }
  return { id, r2Key, filename, durationMs, trimInMs, trimOutMs, sortOrder };
}

function parseCaption(value: unknown, index: number): VideoCaption {
  if (!value || typeof value !== "object") {
    throw new CompositionError(`Caption ${index} is invalid`);
  }
  const row = value as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  const text = typeof row.text === "string" ? row.text.trim() : "";
  const startMs =
    typeof row.startMs === "number" && Number.isFinite(row.startMs)
      ? row.startMs
      : NaN;
  const endMs =
    typeof row.endMs === "number" && Number.isFinite(row.endMs)
      ? row.endMs
      : NaN;
  if (!id || !text) {
    throw new CompositionError(`Caption ${index} needs id and text`);
  }
  if (!(startMs >= 0) || !(endMs > startMs)) {
    throw new CompositionError(`Caption ${id} has invalid times`);
  }
  return { id, text, startMs, endMs };
}

export function emptyComposition(input: {
  videoId: string;
  nodeId: string;
  channelId: string;
}): VideoComposition {
  return {
    version: 1,
    videoId: input.videoId,
    nodeId: input.nodeId,
    channelId: input.channelId,
    clips: [],
    captions: [],
    export: { status: "idle" },
  };
}

export function parseComposition(
  raw: unknown,
  fallback: { videoId: string; nodeId: string; channelId: string },
): VideoComposition {
  if (raw == null || raw === "") {
    return emptyComposition(fallback);
  }
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      throw new CompositionError("Composition JSON is invalid");
    }
  }
  if (!value || typeof value !== "object") {
    throw new CompositionError("Composition must be an object");
  }
  const row = value as Record<string, unknown>;
  const clipsRaw = Array.isArray(row.clips) ? row.clips : [];
  const captionsRaw = Array.isArray(row.captions) ? row.captions : [];
  const exportRaw =
    row.export && typeof row.export === "object"
      ? (row.export as Record<string, unknown>)
      : {};
  const status = parseExportStatus(exportRaw.status) ?? "idle";
  const error =
    typeof exportRaw.error === "string" ? exportRaw.error : undefined;
  const composition: VideoComposition = {
    version: 1,
    videoId:
      typeof row.videoId === "string" && row.videoId
        ? row.videoId
        : fallback.videoId,
    nodeId:
      typeof row.nodeId === "string" && row.nodeId
        ? row.nodeId
        : fallback.nodeId,
    channelId:
      typeof row.channelId === "string" && row.channelId
        ? row.channelId
        : fallback.channelId,
    clips: clipsRaw.map(parseClip).sort((a, b) => a.sortOrder - b.sortOrder),
    captions: captionsRaw.map(parseCaption),
    export: error ? { status, error } : { status },
  };
  if (
    composition.export.status === "uploaded" &&
    composition.clips.length === 0
  ) {
    throw new CompositionError("Uploaded composition needs at least one clip");
  }
  return composition;
}

export function serializeComposition(composition: VideoComposition): string {
  return JSON.stringify(parseComposition(composition, composition));
}
