import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createStory, upsertUser } from "../db";
import { ENV } from "../_core/env";
import {
  createVideoTake,
  getVideoTakeById,
} from "../repositories/videos";
import {
  loadOwnedStoryTimelineEnvelope,
  saveStoryTimelineExtensionCas,
} from "../persistence/storyVisualPersistence";
import { normalizeAudioState } from "../../shared/timelineAudioModel";
import { DEFAULT_TIMELINE_TRANSFORM, DEFAULT_TIMELINE_VIDEO_EFFECTS } from "../../shared/storyMaterial";
import { probeStagedAudio } from "./audioMedia";
import { stitchCameraSequenceFiles } from "./shotVideoSequence";
import { probeMediaAudioStream } from "./timelineMediaExport";
import {
  extractAudioWavFromVideo,
  probeVideoAudioPresence,
  resolveSeparatedAudioTrackKind,
  separateVideoTakeAudioOnTimeline,
} from "./videoAudioSeparation";
import { getStoryTimeline, updateStoryTimeline } from "../repositories/timelines";

function makeAudibleVideo(filePath: string, durationSec = 2) {
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    `color=c=black:s=320x320:r=30:d=${durationSec}`,
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=440:duration=${durationSec}`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-shortest",
    filePath,
  ]);
}

function makeSilentTrackVideo(filePath: string, durationSec = 2) {
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    `color=c=black:s=320x320:r=30:d=${durationSec}`,
    "-f",
    "lavfi",
    "-i",
    `anullsrc=r=48000:cl=stereo`,
    "-t",
    String(durationSec),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    filePath,
  ]);
}

function makeVideoOnlyMp4(filePath: string, durationSec = 2) {
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    `color=c=black:s=320x320:r=30:d=${durationSec}`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-an",
    filePath,
  ]);
}

describe("videoAudioSeparation", () => {
  let tmpDir: string;
  let videoDir: string;
  let audioDir: string;
  let prevLocalImageDir: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "video-audio-sep-test-"));
    const imageDir = path.join(tmpDir, "images");
    videoDir = path.join(tmpDir, "videos");
    audioDir = path.join(tmpDir, "audio");
    fs.mkdirSync(imageDir, { recursive: true });
    fs.mkdirSync(videoDir, { recursive: true });
    fs.mkdirSync(audioDir, { recursive: true });
    prevLocalImageDir = ENV.localImageDir;
    ENV.localImageDir = imageDir;
    vi.stubEnv("LOCAL_AUDIO_DIR", audioDir);
  });

  afterAll(() => {
    ENV.localImageDir = prevLocalImageDir;
    vi.unstubAllEnvs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("distinguishes audible audio, silent AAC track, and video-only mp4", async () => {
    const audiblePath = path.join(tmpDir, "audible.mp4");
    const silentPath = path.join(tmpDir, "silent.mp4");
    const videoOnlyPath = path.join(tmpDir, "video-only.mp4");
    makeAudibleVideo(audiblePath, 1);
    makeSilentTrackVideo(silentPath, 1);
    makeVideoOnlyMp4(videoOnlyPath, 1);

    const audible = await probeVideoAudioPresence(audiblePath);
    expect(audible.hasAudioStream).toBe(true);
    expect(audible.audible).toBe(true);
    expect(audible.maxVolumeDb).not.toBeNull();

    const silent = await probeVideoAudioPresence(silentPath);
    expect(silent.hasAudioStream).toBe(true);
    expect(silent.audible).toBe(false);

    const videoOnly = await probeVideoAudioPresence(videoOnlyPath);
    expect(videoOnly.hasAudioStream).toBe(false);
    expect(videoOnly.audible).toBe(false);
  });

  it("extracts valid PCM WAV bytes and maps track kinds correctly", async () => {
    const audiblePath = path.join(tmpDir, "extract-src.mp4");
    const wavPath = path.join(tmpDir, "extract-out.wav");
    makeAudibleVideo(audiblePath, 1);
    const wav = await extractAudioWavFromVideo(audiblePath);
    fs.writeFileSync(wavPath, wav);
    const probe = await probeStagedAudio(wavPath);
    expect(probe.durationFrames).toBeGreaterThanOrEqual(25);
    expect(probe.sampleRate).toBe(48000);
    expect(probe.channels).toBe(2);

    expect(resolveSeparatedAudioTrackKind({ provider: "302", model: "viduq2-turbo" })).toBe("sfx");
    expect(resolveSeparatedAudioTrackKind({ provider: "manual", model: "local-import" })).toBe("source");
  });

  it("preserves audio when stitching a segment with audio alongside a silent segment", async () => {
    const seg1 = path.join(tmpDir, "seg1.mp4");
    const seg2 = path.join(tmpDir, "seg2.mp4");
    const stitched = path.join(tmpDir, "stitched.mp4");
    makeAudibleVideo(seg1, 1);
    makeVideoOnlyMp4(seg2, 1);

    const meta = await stitchCameraSequenceFiles({
      outputPath: stitched,
      inputPaths: [seg1, seg2],
    });
    expect(meta.durationSec).toBeGreaterThan(1.5);
    expect(await probeMediaAudioStream(stitched)).toBe("present");
    expect((await probeVideoAudioPresence(stitched)).audible).toBe(true);
  });

  it("separates AI video audio onto sfx lane, mutes picture, replaces cleanly on re-adopt, and preserves manual sfx clips", async () => {
    const userId = 10991;
    await upsertUser({
      id: userId,
      openId: "video-audio-sep-user",
      loginMethod: "email",
    });
    const story = await createStory({
      userId,
      title: "音画自动分离测试",
      body: {
        shots: [
          {
            stableShotId: "sh-sep-1",
            shotNo: 1,
            prompt: "wind over wall",
          },
        ],
      },
    });
    const take1 = await createVideoTake({
      storyId: story.id,
      userId,
      stableShotId: "sh-sep-1",
      status: "available",
      provider: "302",
      model: "viduq2-turbo",
      prompt: "wind",
      durationSec: 2,
      videoKey: "take-sep-1.mp4",
      videoUrl: "/api/videos/take-sep-1.mp4",
      extractionCapability: "available",
    });
    makeAudibleVideo(path.join(videoDir, "take-sep-1.mp4"), 2);

    const take2 = await createVideoTake({
      storyId: story.id,
      userId,
      stableShotId: "sh-sep-1",
      status: "available",
      provider: "302",
      model: "viduq2-turbo",
      prompt: "wind 2",
      durationSec: 2,
      videoKey: "take-sep-2.mp4",
      videoUrl: "/api/videos/take-sep-2.mp4",
      extractionCapability: "available",
    });
    makeAudibleVideo(path.join(videoDir, "take-sep-2.mp4"), 2);

    const silentTake = await createVideoTake({
      storyId: story.id,
      userId,
      stableShotId: "sh-sep-1",
      status: "available",
      provider: "302",
      model: "viduq2-turbo",
      prompt: "silent",
      durationSec: 2,
      videoKey: "take-sep-silent.mp4",
      videoUrl: "/api/videos/take-sep-silent.mp4",
      extractionCapability: "available",
    });
    makeVideoOnlyMp4(path.join(videoDir, "take-sep-silent.mp4"), 2);

    await updateStoryTimeline({
      storyId: story.id,
      userId,
      expectedVersion: 0,
      items: [
        {
          stableShotId: "sh-sep-1",
          position: 0,
          included: true,
          plannedDurationMs: 2000,
          durationFrames: 60,
          transform: { ...DEFAULT_TIMELINE_TRANSFORM },
          primaryVideoEdit: {
            takeId: take1.id,
            sourceStartSec: 0,
            sourceEndSec: 2,
            effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, muted: false },
          },
        },
      ],
    });

    // Insert a manual (unlinked) SFX clip that MUST survive re-adopting video takes
    const env0 = await loadOwnedStoryTimelineEnvelope({ storyId: story.id, userId });
    await saveStoryTimelineExtensionCas({
      storyId: story.id,
      userId,
      expectedVersion: env0!.version,
      currentItems: env0!.items,
      extensions: {
        audioTracks: {
          tracks: [
            {
              kind: "sfx",
              muted: false,
              defaultGain: 1,
              clips: [
                {
                  id: "manual-sfx-keep",
                  assetId: 999,
                  timelineStartFrame: 0,
                  sourceInFrame: 0,
                  sourceOutFrame: 30,
                  durationFrames: 30,
                  gain: 1,
                  muted: false,
                  fadeInFrames: 0,
                  fadeOutFrames: 0,
                },
              ],
            },
          ],
        },
      },
    });

    // 1) Separate take1 -> creates linked SFX clip, preserves manual-sfx-keep, mutes picture
    const sep1 = await separateVideoTakeAudioOnTimeline({
      storyId: story.id,
      userId,
      stableShotId: "sh-sep-1",
      takeId: take1.id,
      target: { kind: "primary" },
    });
    expect(sep1.status).toBe("separated");
    if (sep1.status !== "separated") return;
    expect(sep1.trackKind).toBe("sfx");

    const env1 = await loadOwnedStoryTimelineEnvelope({ storyId: story.id, userId });
    const sfxClips1 = normalizeAudioState(env1!.extensions.audioTracks).tracks.find(
      t => t.kind === "sfx"
    )!.clips;
    expect(sfxClips1.map(c => c.id)).toContain("manual-sfx-keep");
    expect(
      sfxClips1.find(c => c.linkedVisualSourceId === `primary:sh-sep-1:take-${take1.id}`)
    ).toBeTruthy();

    const tl1 = await getStoryTimeline(story.id, userId);
    expect(
      (tl1!.items as Array<{ primaryVideoEdit?: { effects?: { muted?: boolean } } }>)[0]
        .primaryVideoEdit?.effects?.muted
    ).toBe(true);

    // 2) Re-adopt take2 -> replaces take1's linked clip, keeps manual-sfx-keep
    await updateStoryTimeline({
      storyId: story.id,
      userId,
      expectedVersion: tl1!.version,
      items: [
        {
          stableShotId: "sh-sep-1",
          position: 0,
          included: true,
          plannedDurationMs: 2000,
          durationFrames: 60,
          transform: { ...DEFAULT_TIMELINE_TRANSFORM },
          primaryVideoEdit: {
            takeId: take2.id,
            sourceStartSec: 0,
            sourceEndSec: 2,
            effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, muted: false },
          },
        },
      ],
    });
    const sep2 = await separateVideoTakeAudioOnTimeline({
      storyId: story.id,
      userId,
      stableShotId: "sh-sep-1",
      takeId: take2.id,
      target: { kind: "primary" },
    });
    expect(sep2.status).toBe("separated");
    const env2 = await loadOwnedStoryTimelineEnvelope({ storyId: story.id, userId });
    const sfxClips2 = normalizeAudioState(env2!.extensions.audioTracks).tracks.find(
      t => t.kind === "sfx"
    )!.clips;
    expect(sfxClips2.map(c => c.id)).toContain("manual-sfx-keep");
    expect(
      sfxClips2.filter(c => c.linkedVisualSourceId?.startsWith("primary:sh-sep-1:"))
    ).toHaveLength(1);
    expect(
      sfxClips2.find(c => c.linkedVisualSourceId === `primary:sh-sep-1:take-${take2.id}`)
    ).toBeTruthy();

    // 3) Silent take -> reports silent and removes stale linked clip while keeping manual-sfx-keep
    const sepSilent = await separateVideoTakeAudioOnTimeline({
      storyId: story.id,
      userId,
      stableShotId: "sh-sep-1",
      takeId: silentTake.id,
      target: { kind: "primary" },
    });
    expect(sepSilent).toEqual({
      status: "silent",
      hasAudioStream: false,
      maxVolumeDb: null,
    });
    const env3 = await loadOwnedStoryTimelineEnvelope({ storyId: story.id, userId });
    const sfxClips3 = normalizeAudioState(env3!.extensions.audioTracks).tracks.find(
      t => t.kind === "sfx"
    )!.clips;
    expect(sfxClips3.map(c => c.id)).toEqual(["manual-sfx-keep"]);

    const persistedTake = await getVideoTakeById(take1.id, userId);
    expect(
      (persistedTake?.parameterSnapshot as { embeddedAudio?: { audible?: boolean } })
        ?.embeddedAudio?.audible
    ).toBe(true);
  });
});
