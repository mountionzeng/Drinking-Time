import { describe, expect, it } from "vitest";
import { readVideoIntentFromBody, storyBriefFromVideoIntent } from "./repositories/storyVideoIntent";

describe("story video intent", () => {
  it("reads a mini intent with brief fields and clamps text", () => {
    const intent = readVideoIntentFromBody({
      videoIntent: { text: "  做成暖色墨线插画，竖屏，1 分钟  ", artStyle: "暖色墨线插画",
        aspectRatio: "9:16", source: "mini", revision: 2, updatedAtMs: 123 },
    });
    expect(intent).toMatchObject({ text: "做成暖色墨线插画，竖屏，1 分钟", artStyle: "暖色墨线插画",
      aspectRatio: "9:16", source: "mini", revision: 2 });
    expect(storyBriefFromVideoIntent(intent)).toEqual({ artStyle: "暖色墨线插画", aspectRatio: "9:16" });
  });

  it("ignores empty or absent intents", () => {
    expect(readVideoIntentFromBody({})).toBeUndefined();
    expect(readVideoIntentFromBody({ videoIntent: { text: "   " } })).toBeUndefined();
  });

  it("keeps the consumed revision for the generation UI", () => {
    const intent = readVideoIntentFromBody({
      videoIntent: { text: "转成分镜", source: "mini", revision: 1, updatedAtMs: 1, consumedAtMs: 9, consumedRevision: 1 },
    });
    expect(intent?.consumedAtMs).toBe(9);
    expect(intent?.consumedRevision).toBe(1);
  });
});
