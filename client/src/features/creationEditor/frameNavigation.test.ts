import { expect, it, vi } from "vitest";
import {
  CHAT_CHIP_SEEK_EVENT,
  frameReferenceSeekDetail,
  isFrameNavigationKey,
  isFrameNavigationTarget,
  pausedSnapshotSeekDetail,
  resolveChatChipSeekMs,
  seekChatReference,
} from "./frameNavigation";
it("plain arrows navigate; modified arrows keep their existing commands", () => {
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
    const event = {
      key,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
    };
    expect(isFrameNavigationKey(event)).toBe(true);
    for (const modifier of ["shiftKey", "ctrlKey", "metaKey", "altKey"])
      expect(isFrameNavigationKey({ ...event, [modifier]: true })).toBe(false);
  }
});
it("routes arrows by focus within the preview and visual layers", () => {
  // Model closest() on a control or on an icon inside that control.
  const within = (...ancestors: string[]) =>
    ({ closest: (selector: string) =>
      ancestors.find(ancestor => selector.split(", ").includes(ancestor)) ?? null,
    }) as unknown as Element;
  const layer = "[data-storyboard-visual-layer]";
  expect(isFrameNavigationTarget(within(layer))).toBe(true);
  expect(isFrameNavigationTarget(within('[data-frame-navigation="true"]'))).toBe(true);
  expect(isFrameNavigationTarget(within('[data-visual-clip-move-target="true"]', layer))).toBe(false);
  expect(isFrameNavigationTarget(within("input", layer))).toBe(false);
  expect(isFrameNavigationTarget(within('[role="dialog"]', layer))).toBe(false);
  expect(isFrameNavigationTarget(within())).toBe(false);
});

it("builds seek payloads from frame references and snapshots, skipping warehouse source frames", () => {
  expect(
    frameReferenceSeekDetail({
      imageId: 99,
      origin: "paused-preview",
      timelineFrame: 270,
      stableShotId: "shot-3",
      shotTimeSec: 2.5,
    })
  ).toEqual({
    imageId: 99,
    atMs: 9000,
    timelineFrame: 270,
    stableShotId: "shot-3",
    shotTimeSec: 2.5,
  });
  expect(
    frameReferenceSeekDetail({
      imageId: 100,
      origin: "warehouse-video",
      timelineFrame: undefined,
      stableShotId: "shot-3",
      shotTimeSec: 2.5,
    })
  ).toBeNull();
  expect(pausedSnapshotSeekDetail({ timelineFrame: 270, displaySeconds: 12.5 })).toEqual({
    atMs: 12500,
    timelineFrame: 270,
  });
  expect(pausedSnapshotSeekDetail({ timelineFrame: 90 })).toEqual({
    atMs: 3000,
    timelineFrame: 90,
  });
});

it("dispatches dt:chat-chip-seek via seekChatReference", () => {
  const target = new EventTarget();
  vi.stubGlobal("window", target);
  const received: Array<{ type: string; detail: unknown }> = [];
  target.addEventListener(CHAT_CHIP_SEEK_EVENT, event => {
    received.push({ type: event.type, detail: (event as CustomEvent).detail });
  });
  try {
    seekChatReference({ atMs: 9000, timelineFrame: 270, imageId: 99 });
    seekChatReference({ timelineFrame: 0, autoPlay: true });
    expect(received).toEqual([
      {
        type: CHAT_CHIP_SEEK_EVENT,
        detail: { atMs: 9000, timelineFrame: 270, imageId: 99 },
      },
      {
        type: CHAT_CHIP_SEEK_EVENT,
        detail: { timelineFrame: 0, autoPlay: true },
      },
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("resolves timeline seek ms for frame references, read-only editions, and image chips", () => {
  const timelineItems = [
    {
      stableShotId: "shot-1",
      durationFrames: 150,
      imageClips: [{ imageId: 501, offsetFrames: 60 }],
    },
    {
      stableShotId: "shot-2",
      durationFrames: 180,
      imageClips: [],
    },
  ] as unknown as Parameters<typeof resolveChatChipSeekMs>[1]["timelineItems"];
  const shots = [
    { stableShotId: "shot-1", imageId: 10 },
    { stableShotId: "shot-2", imageId: 20 },
  ];
  const timings = [
    { stableShotId: "shot-1", startMs: 0, endMs: 5000 },
    { stableShotId: "shot-2", startMs: 5000, endMs: 11000 },
  ];
  const ctx = {
    edition: false,
    timelineItems,
    shots,
    timings,
    fps: 30,
    totalMs: 11000,
  };

  // Direct frame reference timestamp in editable cut
  expect(resolveChatChipSeekMs({ atMs: 7250, timelineFrame: 218 }, ctx)).toBe(7250);
  // Frame-only detail
  expect(resolveChatChipSeekMs({ timelineFrame: 180 }, ctx)).toBe(6000);
  // Read-only edition maps shot-local offset when stableShotId matches the projection timing
  expect(
    resolveChatChipSeekMs(
      { atMs: 9500, timelineFrame: 285, stableShotId: "shot-2", shotTimeSec: 1.5 },
      { ...ctx, edition: true }
    )
  ).toBe(6500);
  // Read-only edition maps shot-local offset even when edition timing IDs carry the edition- prefix
  expect(
    resolveChatChipSeekMs(
      { atMs: 108000, timelineFrame: 3240, stableShotId: "shot-2", shotTimeSec: 1.5 },
      {
        ...ctx,
        edition: true,
        timings: [
          { stableShotId: "edition-shot-1", startMs: 0, endMs: 5000 },
          { stableShotId: "edition-shot-2", startMs: 5000, endMs: 11000 },
        ],
      }
    )
  ).toBe(6500);
  // Independent image clip takes priority over shot image
  expect(resolveChatChipSeekMs({ imageId: 501 }, ctx)).toBe(2000);
  // Shot image fallback
  expect(resolveChatChipSeekMs({ imageId: 20 }, ctx)).toBe(5000);
  // Clamps to totalMs
  expect(resolveChatChipSeekMs({ atMs: 99999 }, ctx)).toBe(11000);
  // Unknown image returns null
  expect(resolveChatChipSeekMs({ imageId: 999 }, ctx)).toBeNull();
});
