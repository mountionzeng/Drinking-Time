import { expect, it } from "vitest";
import {
  bookPlaybackRateAtSourceTime,
  matchBookVideoToCues,
} from "./bookVideoPacing";

const input = {
  takeId: 1731,
  stableShotId: "shot",
  videoUrl: "/api/videos/take-1731.mp4",
  label: "回来的脚步",
  sourceDurationSec: 11,
  targetDurationSec: 11,
  sourceCutsSec: [5],
  cues: [
    { startSec: 2, text: "部队向满城靠近。" },
    { startSec: 199 / 30, text: "南门受挫，一人牺牲，三人负伤。" },
  ],
};

it("moves an authored source cut to the next subtitle while preserving total shot time", () => {
  const clips = matchBookVideoToCues(input);
  expect(clips).toHaveLength(2);
  expect(clips?.map(clip => [clip.sourceStartSec, clip.sourceEndSec, clip.offsetMs, clip.durationMs]))
    .toEqual([[0, 5, 0, 6633], [5, 11, 6633, 4367]]);
  expect(clips?.[0].effects?.playbackRate).toBeCloseTo(5 / (199 / 30), 2);
  expect(clips?.[1].effects?.playbackRate).toBeCloseTo(6 / (11 - 199 / 30), 2);
});

it("fits a single source segment to the authored shot duration and skips unsafe rates", () => {
  const clips = matchBookVideoToCues({
    ...input,
    sourceDurationSec: 5.3667,
    targetDurationSec: 9,
    sourceCutsSec: [],
    cues: [{ startSec: 1, text: "向守军喊话。" }],
  });
  expect(clips).toHaveLength(1);
  expect(clips?.[0].effects?.playbackRate).toBeCloseTo(5.3667 / 9);
  expect(matchBookVideoToCues({
    ...input,
    sourceDurationSec: 0.1,
    targetDurationSec: 20,
    sourceCutsSec: [],
    cues: [{ startSec: 0, text: "不安全的慢放。" }],
  })).toBeNull();
});

it("switches the book player rate exactly at a matched source cut", () => {
  const segments = [
    { sourceStartSec: 0, sourceEndSec: 5, playbackRate: 0.75 },
    { sourceStartSec: 5, sourceEndSec: 11, playbackRate: 1.37 },
  ];
  expect(bookPlaybackRateAtSourceTime(segments, 4.99)).toBe(0.75);
  expect(bookPlaybackRateAtSourceTime(segments, 5)).toBe(1.37);
  expect(bookPlaybackRateAtSourceTime(segments, 11)).toBe(1);
});
