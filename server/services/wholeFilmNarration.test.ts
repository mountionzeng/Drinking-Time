import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fromYuan } from "../../shared/computeMoney";
import { normalizeAudioState } from "../../shared/timelineAudioModel";
import {
  SCREEN_TEXT_TRACK_ID,
  normalizeSubtitleState,
} from "../../shared/timelineSubtitleModel";
import { ENV } from "../_core/env";
import {
  createStory,
  createStoryAudioAssetRow,
  findActiveCreditHold,
  findBillingOperation,
  getStoryTimeline,
  listStoryAudioAssetRows,
  resetMemoryStateForTesting,
  updateStoryTimeline,
  upsertUser,
} from "../db";
import { grantCredit } from "./computeLedger";
import { alignNarrationLines } from "./narrationAlignment";
import { StoryVoice302Error } from "./storyVoice302";
import { undoLatestTimelineMediaEditForStory } from "./timelineAudioEditing";
import { clearVisualEditSessionsForTesting } from "./visualEditSessionRegistry";
import { clearVisualEditUndoForTesting } from "./visualEditUndoJournal";
import {
  generateAndPlaceWholeFilmNarration,
  quoteWholeFilmNarration,
} from "./wholeFilmNarration";

const execFileAsync = promisify(execFile);
const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
const hasFfmpeg =
  spawnSync(ffmpeg, ["-version"], { stdio: "ignore" }).status === 0;
const NOW = Date.parse("2026-12-27T08:00:00Z");

async function synthesizeTwoToneMp3(): Promise<Buffer> {
  if (!hasFfmpeg) return Buffer.from("fake-mp3-bytes");
  const { stdout } = await execFileAsync(
    ffmpeg,
    [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2.0",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=24000:cl=mono:d=0.6",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2.4",
      "-filter_complex",
      "[0:a][1:a][2:a]concat=n=3:v=0:a=1[out]",
      "-map",
      "[out]",
      "-c:a",
      "libmp3lame",
      "-q:a",
      "4",
      "-f",
      "mp3",
      "pipe:1",
    ],
    { encoding: "buffer", maxBuffer: 4 * 1024 * 1024 }
  );
  return Buffer.from(stdout);
}

async function seedStory(userId: number) {
  await upsertUser({
    id: userId,
    openId: `wf-narr-${userId}`,
    email: `wf-narr-${userId}@example.com`,
    loginMethod: "email",
  });
  await grantCredit({
    userId,
    amountMinor: fromYuan(10),
    idempotencyKey: `wf-credit-${userId}`,
  });
  const story = await createStory({
    userId,
    title: "全片旁白测试",
    body: {
      _revision: 1,
      shots: [
        { stableShotId: "shot-1", shotNo: 1, dialogue: "战火蔓延到城门口。" },
        { stableShotId: "shot-2", shotNo: 2, dialogue: "守军打开牢门放了里面的人。" },
      ],
    },
  });
  const oldAsset = await createStoryAudioAssetRow({
    storyId: story.id,
    userId,
    storageKey: "a".repeat(32),
    displayName: "旧旁白.mp3",
    mediaKind: "narration",
    sourceKind: "tts",
    sourceKey: "old-narr-key",
    status: "ready",
    durationFrames: 90,
  });
  await updateStoryTimeline({
    storyId: story.id,
    userId,
    expectedVersion: 0,
    items: [
      {
        stableShotId: "shot-1",
        included: true,
        position: 0,
        timelineStartFrame: 0,
        durationFrames: 180,
        plannedDurationMs: 6000,
      },
      {
        stableShotId: "shot-2",
        included: true,
        position: 1,
        timelineStartFrame: 180,
        durationFrames: 210,
        plannedDurationMs: 7000,
      },
    ],
    extensions: {
      audioTracks: {
        tracks: [
          {
            kind: "narration",
            muted: false,
            defaultGain: 1,
            clips: [
              {
                id: "old-clip-1",
                assetId: oldAsset.id,
                timelineStartFrame: 0,
                sourceInFrame: 0,
                sourceOutFrame: 90,
                durationFrames: 90,
                gain: 1,
                muted: false,
                fadeInFrames: 0,
                fadeOutFrames: 0,
              },
            ],
          },
        ],
      },
      subtitleTracks: {
        tracks: [
          {
            id: "subtitle",
            cues: [
              {
                id: "old-c1",
                startFrame: 0,
                durationFrames: 90,
                text: "战火蔓延到城门口。",
                provenance: { kind: "shot-dialogue", stableShotId: "shot-1" },
                sourceTextRevision: 1,
                textEdited: false,
                timingEdited: false,
                textRevision: 1,
              },
            ],
          },
          {
            id: SCREEN_TEXT_TRACK_ID,
            cues: [
              {
                id: "title-card-1",
                startFrame: 0,
                durationFrames: 60,
                text: "1945 · 满城",
                provenance: { kind: "manual" },
                sourceTextRevision: 1,
                textEdited: true,
                timingEdited: true,
                textRevision: 1,
              },
            ],
          },
        ],
      },
    },
  });
  return { storyId: story.id, oldAssetId: oldAsset.id };
}

function fakeImport(durationFrames = 150) {
  return vi.fn(
    async (input: Parameters<typeof import("./storyAudioImport").importAudioBytes>[0]) => ({
      status: "ready" as const,
      reused: false,
      asset: await createStoryAudioAssetRow({
        storyId: input.scope.storyId,
        userId: input.scope.userId,
        storageKey: input.operationId.padEnd(32, "b").slice(0, 32),
        displayName: input.displayName,
        mediaKind: "narration",
        sourceKind: "tts",
        sourceKey: input.sourceKey ?? input.operationId,
        status: "ready",
        durationFrames,
        provenance: input.provenance as never,
      }),
    })
  );
}

beforeEach(() => {
  ENV.databaseUrl = "";
  ENV.tts302Provider = "doubao";
  ENV.tts302Voice = "zh_male_wennuanahu_moon_bigtts";
  resetMemoryStateForTesting();
  clearVisualEditUndoForTesting();
  clearVisualEditSessionsForTesting();
});

describe("wholeFilmNarration", () => {
  it("quotes, synthesizes once, places smooth J/L-cut phrases + aligned C1 cues, preserves screen-text & library, replays idempotently, and undoes in 1 step", async () => {
    const { storyId, oldAssetId } = await seedStory(910);
    const quote = await quoteWholeFilmNarration({
      storyId,
      userId: 910,
      voiceGender: "male",
      now: () => NOW,
    });
    expect(quote.lineCount).toBe(2);
    expect(quote.shotCount).toBe(2);
    expect(quote.provider).toBe("doubao");
    expect(quote.estimatedCny).toBeGreaterThan(0);

    const bytes = await synthesizeTwoToneMp3();
    const generateVoice = vi.fn(async () => ({
      audioUrl: "",
      audioBytes: bytes,
      provider: quote.provider,
      voice: quote.voice,
    }));
    const importBytes = fakeImport(150);
    const masterAudioBytes = vi.fn(async (raw: Buffer) => ({
      bytes: raw,
      mastered: true,
    }));
    const alignLines = vi.fn<typeof alignNarrationLines>(async input => ({
      method: "ffmpeg-silence",
      durationSec: input.durationSec,
      silences: [{ startSec: 2.0, endSec: 2.6 }],
      lines: [
        { text: input.lines[0], start: 0.05, end: 2.0, cutStart: 0, cutEnd: 2.1, probability: 0.9 },
        { text: input.lines[1], start: 2.6, end: 4.9, cutStart: 2.5, cutEnd: 5.0, probability: 0.9 },
      ],
    }));

    const operation = { editorSessionEpoch: "wf-tab", operationId: "wf-op-1" };
    const res = await generateAndPlaceWholeFilmNarration({
      storyId,
      userId: 910,
      operation,
      quoteToken: quote.quoteToken,
      dependencies: {
        now: () => NOW + 1_000,
        generateVoice,
        importBytes,
        masterAudioBytes,
        alignLines,
      },
    });

    expect(res.status).toBe("ready");
    if (res.status !== "ready") return;
    expect(generateVoice).toHaveBeenCalledTimes(1);
    expect(masterAudioBytes).toHaveBeenCalledTimes(1);
    expect(importBytes).toHaveBeenCalledTimes(1);
    expect(res.replayed).toBe(false);
    expect(res.cueCount).toBe(2);
    expect(res.alignmentMethod).toBe("ffmpeg-silence");

    expect(await findBillingOperation("wf-op-1")).toMatchObject({
      status: "settled",
      storyId,
    });

    const timeline = (await getStoryTimeline(storyId, 910))!;
    const audioState = normalizeAudioState(timeline.extensions?.audioTracks);
    const narrTrack = audioState.tracks.find(t => t.kind === "narration")!;
    expect(narrTrack.clips.length).toBeGreaterThanOrEqual(1);
    for (const clip of narrTrack.clips) {
      expect(clip.assetId).toBe(res.assetId);
      expect(clip.fadeInFrames).toBe(2);
      expect(clip.fadeOutFrames).toBe(3);
      expect(clip.speechBindingId).toBeTruthy();
    }

    const subState = normalizeSubtitleState(timeline.extensions?.subtitleTracks);
    const c1 = subState.tracks.find(t => t.id !== SCREEN_TEXT_TRACK_ID)!;
    const c2 = subState.tracks.find(t => t.id === SCREEN_TEXT_TRACK_ID)!;
    expect(c1.cues).toHaveLength(2);
    expect(c1.cues.map(c => c.text)).toEqual([
      "战火蔓延到城门口。",
      "守军打开牢门放了里面的人。",
    ]);
    // Screen-text track preserved intact
    expect(c2.cues).toHaveLength(1);
    expect(c2.cues[0].text).toBe("1945 · 满城");
    // Old narration asset preserved in library
    const library = await listStoryAudioAssetRows({ storyId, userId: 910 });
    expect(library.some(a => a.id === oldAssetId)).toBe(true);

    // Replay does not call provider again
    const replay = await generateAndPlaceWholeFilmNarration({
      storyId,
      userId: 910,
      operation,
      quoteToken: quote.quoteToken,
      dependencies: {
        now: () => NOW + 2_000,
        generateVoice,
        importBytes,
        masterAudioBytes,
        alignLines,
      },
    });
    expect(replay).toMatchObject({ status: "ready", replayed: true, assetId: res.assetId });
    expect(generateVoice).toHaveBeenCalledTimes(1);

    // Undo restores previous narration + C1 subtitle track in 1 step
    const undone = await undoLatestTimelineMediaEditForStory({
      storyId,
      userId: 910,
      operation: { editorSessionEpoch: "wf-tab", operationId: "wf-undo-1" },
    });
    expect(undone.status).toBe("ok");
    const restored = (await getStoryTimeline(storyId, 910))!;
    const restoredNarr = normalizeAudioState(restored.extensions?.audioTracks).tracks.find(
      t => t.kind === "narration"
    )!;
    expect(restoredNarr.clips).toHaveLength(1);
    expect(restoredNarr.clips[0].assetId).toBe(oldAssetId);
  });

  it("freezes submission_unknown without retrying", async () => {
    const { storyId } = await seedStory(911);
    const quote = await quoteWholeFilmNarration({
      storyId,
      userId: 911,
      now: () => NOW,
    });
    const generateVoice = vi.fn(async () => {
      throw new StoryVoice302Error("submission_unknown", "上游超时结果未知");
    });
    const operation = { editorSessionEpoch: "wf-tab", operationId: "wf-unknown-1" };
    const first = await generateAndPlaceWholeFilmNarration({
      storyId,
      userId: 911,
      operation,
      quoteToken: quote.quoteToken,
      dependencies: { now: () => NOW + 1_000, generateVoice },
    });
    const second = await generateAndPlaceWholeFilmNarration({
      storyId,
      userId: 911,
      operation,
      quoteToken: quote.quoteToken,
      dependencies: { now: () => NOW + 2_000, generateVoice },
    });
    expect(first.status).toBe("submission-unknown");
    expect(second.status).toBe("submission-unknown");
    expect(generateVoice).toHaveBeenCalledTimes(1);
    expect(await findBillingOperation("wf-unknown-1")).toMatchObject({
      status: "submission_unknown",
    });
    expect(await findActiveCreditHold("wf-unknown-1")).toMatchObject({
      status: "active",
    });
  });
});
