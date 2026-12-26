import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { VideoTake } from "../../drizzle/schema";
import {
  STORY_TIMELINE_FPS,
  timelineOffsetMsToFrames,
} from "../../shared/storyMaterial";
import {
  insertAudioClip,
  normalizeAudioState,
  type TimelineAudioState,
} from "../../shared/timelineAudioModel";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import { loadOwnedStoryTimelineEnvelope } from "../persistence/storyVisualPersistence";
import { getVideoTakeById, updateVideoTake } from "../repositories/videos";
import { findReusableReadyStoryAudioAsset } from "./storyAudioAssets";
import { importAudioBytes } from "./storyAudioImport";
import { runMediaCommand } from "./timelineAudioEditing";
import { probeMediaAudioStream } from "./timelineMediaExport";
import { localVideoDir } from "./videoMedia";
import { mutePlacedVideoSourceForStory } from "./visualClipEditing";

const runExecFile = promisify(execFile);

const SILENCE_MAX_VOLUME_DB = -70;

export type VideoAudioPresence = {
  hasAudioStream: boolean;
  audible: boolean;
  maxVolumeDb: number | null;
};

export type VideoAudioSeparationResult =
  | {
      status: "separated";
      trackKind: "sfx" | "source";
      assetId: number;
      clipId: string;
      durationFrames: number;
    }
  | {
      status: "silent";
      hasAudioStream: boolean;
      maxVolumeDb: number | null;
    }
  | {
      status: "skipped";
      reason: string;
    };

function snapshotRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Check whether a local video file has an audio stream AND audible energy.
 * Many AI video providers mux a completely silent AAC track even when no sound
 * was synthesized; `volumedetect` prevents cluttering the SFX lane with silence.
 */
export async function probeVideoAudioPresence(
  filePath: string,
  options: { ffmpegPath?: string; ffprobePath?: string; timeoutMs?: number } = {}
): Promise<VideoAudioPresence> {
  const stream = await probeMediaAudioStream(filePath, {
    ffprobePath: options.ffprobePath,
    timeoutMs: options.timeoutMs ?? 15_000,
  });
  if (stream !== "present") {
    return { hasAudioStream: false, audible: false, maxVolumeDb: null };
  }
  const ffmpegPath = options.ffmpegPath ?? process.env.FFMPEG_PATH ?? "ffmpeg";
  try {
    const { stderr } = await runExecFile(
      ffmpegPath,
      [
        "-nostdin",
        "-hide_banner",
        "-i",
        filePath,
        "-af",
        "volumedetect",
        "-vn",
        "-f",
        "null",
        "-",
      ],
      {
        timeout: options.timeoutMs ?? 15_000,
        maxBuffer: 1024 * 1024,
      }
    );
    const match = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/i.exec(String(stderr ?? ""));
    const maxVolumeDb = match ? Number(match[1]) : null;
    const audible =
      maxVolumeDb !== null &&
      Number.isFinite(maxVolumeDb) &&
      maxVolumeDb > SILENCE_MAX_VOLUME_DB;
    return { hasAudioStream: true, audible, maxVolumeDb };
  } catch {
    // If volumedetect fails unexpectedly on a present stream, treat it as non-audible
    // rather than failing video placement or importing unverified garbage.
    return { hasAudioStream: true, audible: false, maxVolumeDb: null };
  }
}

/** Extract the embedded audio track as 48kHz stereo PCM WAV bytes. */
export async function extractAudioWavFromVideo(
  filePath: string,
  options: { ffmpegPath?: string; timeoutMs?: number } = {}
): Promise<Buffer> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "video-audio-sep-"));
  const outputPath = path.join(dir, "extracted.wav");
  const ffmpegPath = options.ffmpegPath ?? process.env.FFMPEG_PATH ?? "ffmpeg";
  try {
    await runExecFile(
      ffmpegPath,
      [
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        filePath,
        "-vn",
        "-acodec",
        "pcm_s16le",
        "-ar",
        "48000",
        "-ac",
        "2",
        outputPath,
      ],
      {
        timeout: options.timeoutMs ?? 60_000,
        maxBuffer: 1024 * 1024,
      }
    );
    return await readFile(outputPath);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** AI-rendered video audio lands on `sfx`; user-uploaded/local videos land on `source`. */
export function resolveSeparatedAudioTrackKind(
  take: Pick<VideoTake, "provider" | "model">
): "sfx" | "source" {
  return take.provider === "manual" || take.model === "local-import"
    ? "source"
    : "sfx";
}

export function resolveLocalVideoPathForTake(take: {
  videoKey?: string | null;
  videoUrl?: string | null;
}): string | null {
  const keyCandidate = take.videoKey?.trim();
  const urlMatch = take.videoUrl
    ? /^\/api\/videos\/([^/?#]+)$/.exec(take.videoUrl.trim())
    : null;
  const filename = keyCandidate
    ? path.basename(keyCandidate)
    : urlMatch
      ? path.basename(urlMatch[1])
      : null;
  if (!filename) return null;
  const fullPath = path.join(localVideoDir(), filename);
  return fs.existsSync(fullPath) ? fullPath : null;
}

function stripLinkedClips(
  audio: TimelineAudioState,
  matchesSlot: (linkedId: string) => boolean
): { state: TimelineAudioState; removed: boolean } {
  let removed = false;
  const tracks = audio.tracks.map(track => {
    const kept = track.clips.filter(clip => {
      if (clip.linkedVisualSourceId && matchesSlot(clip.linkedVisualSourceId)) {
        removed = true;
        return false;
      }
      return true;
    });
    return kept.length === track.clips.length ? track : { ...track, clips: kept };
  });
  return { state: removed ? { tracks } : audio, removed };
}

/**
 * Automatically separate a placed video take's embedded audio onto the matching
 * timeline audio lane (`sfx` for AI-rendered takes, `source` for manual imports),
 * linking it via `linkedVisualSourceId` and muting the placed visual source so
 * audio never doubles up during playback or export.
 *
 * IMPORTANT: Must be called OUTSIDE `withVisualEditServiceLock` because
 * `runMediaCommand` and `mutePlacedVideoSourceForStory` acquire that lock.
 */
export async function separateVideoTakeAudioOnTimeline(input: {
  storyId: number;
  userId: number;
  stableShotId: string;
  takeId: number;
  target: { kind: "primary" } | { kind: "clip"; clipId: string };
  label?: string;
}): Promise<VideoAudioSeparationResult> {
  const take = await getVideoTakeById(input.takeId, input.userId);
  if (!take || take.storyId !== input.storyId) {
    return { status: "skipped", reason: "take-not-found" };
  }
  const localPath = resolveLocalVideoPathForTake(take);
  if (!localPath) {
    return { status: "skipped", reason: "no-local-file" };
  }

  const presence = await probeVideoAudioPresence(localPath);
  const prevSnap = snapshotRecord(take.parameterSnapshot);
  const prevEmbedded = snapshotRecord(prevSnap.embeddedAudio);
  if (
    prevEmbedded.hasAudioStream !== presence.hasAudioStream ||
    prevEmbedded.audible !== presence.audible ||
    prevEmbedded.maxVolumeDb !== presence.maxVolumeDb
  ) {
    await updateVideoTake(take.id, input.userId, {
      parameterSnapshot: {
        ...prevSnap,
        embeddedAudio: presence,
      },
    }).catch(() => undefined);
  }

  const targetClipId = input.target.kind === "clip" ? input.target.clipId : null;
  const linkedVisualSourceId =
    targetClipId !== null
      ? `clip:${targetClipId}`
      : `primary:${input.stableShotId}:take-${take.id}`;
  const matchesSlot =
    targetClipId !== null
      ? (id: string) => id === `clip:${targetClipId}`
      : (id: string) => id.startsWith(`primary:${input.stableShotId}:`);

  if (!presence.audible) {
    const envelope = await loadOwnedStoryTimelineEnvelope({
      storyId: input.storyId,
      userId: input.userId,
    });
    const currentAudio = envelope
      ? normalizeAudioState(envelope.extensions.audioTracks)
      : null;
    const hasStaleLinked = Boolean(
      currentAudio?.tracks.some(t =>
        t.clips.some(
          c => c.linkedVisualSourceId && matchesSlot(c.linkedVisualSourceId)
        )
      )
    );
    if (hasStaleLinked) {
      await runMediaCommand(
        {
          storyId: input.storyId,
          userId: input.userId,
          allowRetiredSession: true,
          operation: {
            editorSessionEpoch: "video-audio-separate",
            operationId: `clear-stale-audio-${randomUUID()}`,
          },
          commandPayload: {
            kind: "video-audio-separate-clear",
            stableShotId: input.stableShotId,
            takeId: take.id,
            target: input.target,
          },
        },
        ({ audio }) => {
          const stripped = stripLinkedClips(audio, matchesSlot);
          return {
            status: "ok",
            changed: stripped.removed,
            nextExtensions: { audioTracks: stripped.state },
          };
        }
      ).catch(() => undefined);
    }
    return {
      status: "silent",
      hasAudioStream: presence.hasAudioStream,
      maxVolumeDb: presence.maxVolumeDb,
    };
  }

  const trackKind = resolveSeparatedAudioTrackKind(take);
  const wavBytes = await extractAudioWavFromVideo(localPath);
  const hash = createHash("sha256").update(wavBytes).digest("hex").slice(0, 16);
  const sourceKey = `video-audio-extract:v1:take-${take.id}:${hash}`;
  const scope = { storyId: input.storyId, userId: input.userId };

  let asset = await findReusableReadyStoryAudioAsset({
    scope,
    sourceKind: "local-upload",
    sourceKey,
  });
  if (!asset) {
    const labelBase =
      input.label?.trim() ||
      (trackKind === "sfx" ? `视频音效 · Take ${take.id}` : `视频原声 · Take ${take.id}`);
    const imported = await importAudioBytes({
      scope,
      operationId: `vsep-${randomUUID()}`,
      sourceKind: "local-upload",
      sourceKey,
      bytes: wavBytes,
      displayName: labelBase.slice(0, 200),
      mediaKind: trackKind,
      provenance: {
        kind: "video-audio-extract",
        takeId: take.id,
        stableShotId: input.stableShotId,
        provider: take.provider,
        model: take.model,
        maxVolumeDb: presence.maxVolumeDb,
      },
    });
    if (imported.status !== "ready") {
      return { status: "skipped", reason: imported.reason };
    }
    asset = imported.asset;
  }

  const assetDurationFrames = Math.max(1, asset.durationFrames ?? 1);
  let placedClipId = "";
  let placedDurationFrames = 0;

  const result = await runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      allowRetiredSession: true,
      initializeMissingTimeline: true,
      operation: {
        editorSessionEpoch: "video-audio-separate",
        operationId: `sep-audio-${randomUUID()}`,
      },
      commandPayload: {
        kind: "video-audio-separate",
        stableShotId: input.stableShotId,
        takeId: take.id,
        linkedVisualSourceId,
        assetId: asset.id,
        trackKind,
      },
    },
    ({ items, audio }, ids) => {
      const layout = buildTimelineLayout(
        Array.isArray(items) ? items.filter(item => item?.included !== false) : []
      );
      const row = layout.find(
        entry => entry.item.stableShotId === input.stableShotId
      );
      if (!row) {
        return { status: "ok", changed: false, nextExtensions: { audioTracks: audio } };
      }

      let timelineStartFrame = row.startFrame;
      let sourceInFrame = 0;
      let desiredFrames = row.durationFrames;

      if (input.target.kind === "primary") {
        if (row.item.visualClipsReplacePrimary) {
          return { status: "ok", changed: false, nextExtensions: { audioTracks: audio } };
        }
        const edit =
          row.item.primaryVideoEdit?.takeId === take.id
            ? row.item.primaryVideoEdit
            : null;
        const sourceStartSec = Math.max(0, edit?.sourceStartSec ?? 0);
        const sourceEndSec =
          edit?.sourceEndSec ??
          take.durationSec ??
          sourceStartSec + row.durationFrames / STORY_TIMELINE_FPS;
        sourceInFrame = Math.min(
          Math.max(0, assetDurationFrames - 1),
          Math.round(sourceStartSec * STORY_TIMELINE_FPS)
        );
        desiredFrames = Math.min(
          row.durationFrames,
          Math.max(1, Math.round((sourceEndSec - sourceStartSec) * STORY_TIMELINE_FPS))
        );
      } else {
        const clip = row.item.visualClips?.find(
          c => c.id === targetClipId
        );
        if (!clip) {
          return { status: "ok", changed: false, nextExtensions: { audioTracks: audio } };
        }
        timelineStartFrame = row.startFrame + timelineOffsetMsToFrames(clip.offsetMs);
        sourceInFrame = Math.min(
          Math.max(0, assetDurationFrames - 1),
          Math.round(Math.max(0, clip.sourceStartSec) * STORY_TIMELINE_FPS)
        );
        desiredFrames = Math.min(
          timelineOffsetMsToFrames(clip.durationMs),
          Math.max(
            1,
            Math.round((clip.sourceEndSec - clip.sourceStartSec) * STORY_TIMELINE_FPS)
          )
        );
      }

      const sourceOutFrame = Math.min(
        assetDurationFrames,
        sourceInFrame + Math.max(1, desiredFrames)
      );
      if (sourceOutFrame <= sourceInFrame) {
        return { status: "ok", changed: false, nextExtensions: { audioTracks: audio } };
      }

      const stripped = stripLinkedClips(audio, matchesSlot);
      const nextClipId = ids.next();
      const inserted = insertAudioClip(stripped.state, {
        id: nextClipId,
        kind: trackKind,
        assetId: asset.id,
        timelineStartFrame,
        sourceInFrame,
        sourceOutFrame,
        linkedVisualSourceId,
      });
      if (inserted.status === "error") return inserted;
      placedClipId = nextClipId;
      placedDurationFrames = sourceOutFrame - sourceInFrame;
      return {
        status: "ok",
        changed: true,
        nextExtensions: { audioTracks: inserted.state },
      };
    }
  );

  if (result.status !== "ok" || !placedClipId) {
    return {
      status: "skipped",
      reason: result.status === "error" ? result.error : "shot-not-on-timeline",
    };
  }

  // Mute the placed visual source AFTER releasing the audio command lock so the
  // picture stays silent even if the user trims or deletes the separated clip.
  await mutePlacedVideoSourceForStory({
    storyId: input.storyId,
    userId: input.userId,
    stableShotId: input.stableShotId,
    takeId: take.id,
    ...(input.target.kind === "clip" ? { clipId: input.target.clipId } : {}),
  }).catch(() => undefined);

  return {
    status: "separated",
    trackKind,
    assetId: asset.id,
    clipId: placedClipId,
    durationFrames: placedDurationFrames,
  };
}
