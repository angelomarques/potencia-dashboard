import { describe, expect, it } from "vitest";
import {
  CompositionError,
  emptyComposition,
  parseComposition,
  serializeComposition,
} from "../composition";

const fallback = {
  videoId: "ytvid_1",
  nodeId: "pnode_1",
  channelId: "ytch_1",
};

describe("VideoComposition", () => {
  it("starts empty and rejects inverted trims", () => {
    const empty = emptyComposition(fallback);
    expect(empty.clips).toEqual([]);
    expect(empty.export.status).toBe("idle");

    expect(() =>
      parseComposition(
        {
          ...empty,
          clips: [
            {
              id: "c1",
              r2Key: "k",
              filename: "a.mp4",
              durationMs: 1000,
              trimInMs: 500,
              trimOutMs: 100,
              sortOrder: 0,
            },
          ],
        },
        fallback,
      ),
    ).toThrow(CompositionError);
  });

  it("round-trips captions", () => {
    const parsed = parseComposition(
      {
        version: 1,
        ...fallback,
        clips: [],
        captions: [{ id: "cap1", text: "Hello", startMs: 0, endMs: 1200 }],
        export: { status: "idle" },
      },
      fallback,
    );
    expect(parsed.captions[0]?.text).toBe("Hello");
    const again = parseComposition(serializeComposition(parsed), fallback);
    expect(again.captions).toEqual(parsed.captions);
  });
});
