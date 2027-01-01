/**
 * The single server writer for the five audio tracks and the subtitle ↔
 * narration speech binding (U9).
 *
 * Same loop as the subtitle writer: shared timeline edit lock, session-epoch
 * check, replay dedupe by operation id + canonical payload, load the full
 * latest timeline for `storyId + userId`, run a pure planner from
 * `shared/timelineAudioModel` / `shared/timelineSpeechBinding`, and — only on a
 * real change — persist the affected extension slices with one CAS that carries
 * every visual slice through untouched, then record one media undo entry.
 *
 * The client sends object identity + intent only: no `expectedVersion`, no full
 * `audioTracks`, no next Story body, no filename. `assetId` must resolve to a
 * `ready`, owned StoryAudioAsset before a clip can reference it.
 */
import { createHash, randomUUID } from "node:crypto";
import type {
  VisualEditOperationRef,
  VisualEditReceipt,
} from "../../shared/visualEditReceipt";
import {
  MAX_AUDIO_GAIN,
  NEW_MUSIC_TRACK_TARGET,
  REPLACE_MUSIC_TRACK_TARGET,
  addMusicTrack,
  audioClipEndFrame,
  audioTrackId,
  deleteAudioClip,
  insertAudioClip,
  moveAudioClip,
  normalizeAudioState,
  reclassifyAudioClip,
  removeMusicTrack,
  setAudioClipFade,
  setAudioClipGain,
  setAudioClipMuted,
  setAudioTrackGain,
  setAudioTrackMuted,
  splitAudioClip,
  trimAudioClipEnd,
  trimAudioClipStart,
  type AudioPlannerResult,
  type AudioTrackKind,
  type TimelineAudioState,
} from "../../shared/timelineAudioModel";
import {
  adoptNarrationCandidate,
  alignAndFlowSpeechTrack,
  bindSpeech,
  moveBoundSpeech,
  resolveImplicitSpeechPartnerIds,
  splitBoundSpeech,
  trimBoundSpeech,
  unbindSpeech,
  type SpeechBindingResult,
} from "../../shared/timelineSpeechBinding";
import { bindUnlinkedSfxToVideoShots } from "../../shared/timelineVisualAudioSync";
import { STORY_TIMELINE_FPS, type StoryTimelineItem } from "../../shared/storyMaterial";
import type {
  AudioMixOperation,
  AudioMixRange,
} from "../../shared/timelineAudioEditScope";
import {
  normalizeSubtitleState,
  type TimelineSubtitleState,
} from "../../shared/timelineSubtitleModel";
import {
  loadOwnedStoryTimelineEnvelope,
  loadOwnedStoryVisualAggregate,
  saveStoryTimelineExtensionCas,
} from "../persistence/storyVisualPersistence";
import { loadReadyStoryAudioAsset } from "./storyAudioAssets";
import {
  findTimelineMediaEditUndo,
  publicTimelineMediaEditReceipt,
  recordTimelineMediaEditUndo,
} from "./visualEditUndoJournal";
import { withVisualEditServiceLock } from "./visualClipEditing";
import {
  activateVisualEditSession,
  isVisualEditSessionEpochAllowed,
} from "./visualEditSessionRegistry";
import { projectStoryTimelineDocument } from "./storyMaterials";
import {
  appendDurableTimelineMediaOperation,
  findDurableTimelineMediaOperation,
} from "./timelineMediaOperationLedger";

const AUDIO_SLICE_KEY = "audioTracks";
const SUBTITLE_SLICE_KEY = "subtitleTracks";
const CONFLICT_RETRY_LIMIT = 1;

export type TimelineMediaCommandResult =
  | {
      status: "ok";
      timelineVersion: number;
      changed: boolean;
      receipt?: VisualEditReceipt;
    }
  | { status: "error"; error: string; errorKind: "conflict" | "invalid" };

function isVersionConflict(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /时间轴版本已更新|时间轴已经更新|故事已经更新/.test(message);
}

function audioStateOf(extensions: Record<string, unknown>): TimelineAudioState {
  return normalizeAudioState(extensions[AUDIO_SLICE_KEY]);
}
function subtitleStateOf(
  extensions: Record<string, unknown>
): TimelineSubtitleState {
  return normalizeSubtitleState(extensions[SUBTITLE_SLICE_KEY]);
}

type SessionGuard =
  | { status: "ok" }
  | { status: "error"; error: string; errorKind: "invalid" };

function guardSession(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
}): SessionGuard {
  if (
    !isVisualEditSessionEpochAllowed({
      storyId: input.storyId,
      userId: input.userId,
      editorSessionEpoch: input.operation.editorSessionEpoch,
    })
  ) {
    return {
      status: "error",
      error: "这个剪辑会话已经失效，请刷新后重试",
      errorKind: "invalid",
    };
  }
  return { status: "ok" };
}

/**
 * Generic media-command runner. `planner` gets the current slices + an id
 * minter and returns which slices changed. `sliceKeys` says which extension
 * keys this command is allowed to write (visual slices are always carried
 * through by the U1 codec).
 */
export async function runMediaCommand(
  input: {
    storyId: number;
    userId: number;
    operation: VisualEditOperationRef;
    commandPayload: unknown;
    mediaVersionIntent?: string;
  mediaVersionSelection?: import("../../shared/videoMediaVersions").VideoMediaSelection;
    initializeMissingTimeline?: boolean;
    /**
     * A provider job that was accepted while the epoch was active may finish
     * after the editor moved on. Only that server-owned continuation may
     * complete its already-authorized Timeline write.
     */
    allowRetiredSession?: boolean;
  },
  planner: (
    slices: {
      items: NonNullable<Awaited<ReturnType<typeof loadOwnedStoryTimelineEnvelope>>>["items"];
      audio: TimelineAudioState;
      subtitle: TimelineSubtitleState;
      extensions: Record<string, unknown>;
    },
    ids: { next: () => string }
  ) =>
    | {
        status: "ok";
        changed: boolean;
        nextExtensions: Record<string, unknown>;
      }
    | { status: "error"; message: string }
    | Promise<
        | {
            status: "ok";
            changed: boolean;
            nextExtensions: Record<string, unknown>;
          }
        | { status: "error"; message: string }
      >
): Promise<TimelineMediaCommandResult> {
  return withVisualEditServiceLock(input.storyId, input.userId, async () => {
    if (!input.allowRetiredSession) {
      const session = guardSession(input);
      if (session.status === "error") return session;
    }

    const commandDigest = createHash("sha256")
      .update(JSON.stringify(input.commandPayload))
      .digest("hex");
    const replay = findTimelineMediaEditUndo({
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
    });
    if (replay) {
      if (replay.commandDigest !== commandDigest) {
        return {
          status: "error",
          error: "操作标识已用于另一条命令",
          errorKind: "invalid",
        };
      }
      if (replay.status !== "available") {
        return {
          status: "error",
          error: "这条操作已经撤销，不能再次重放",
          errorKind: "invalid",
        };
      }
      if ("replayOnly" in replay) {
        const current = await loadOwnedStoryTimelineEnvelope({
          storyId: input.storyId,
          userId: input.userId,
        });
        return {
          status: "ok",
          timelineVersion: current?.version ?? replay.afterTimelineVersion,
          changed: false,
        };
      }
      return {
        status: "ok",
        timelineVersion: replay.afterTimelineVersion,
        changed: true,
        receipt: publicTimelineMediaEditReceipt(replay),
      };
    }

    for (let attempt = 0; ; attempt += 1) {
      let envelope = await loadOwnedStoryTimelineEnvelope({
        storyId: input.storyId,
        userId: input.userId,
      });
      let createsTimeline = false;
      if (!envelope && input.initializeMissingTimeline) {
        const aggregate = await loadOwnedStoryVisualAggregate(input);
        if (aggregate?.timeline) continue;
        if (aggregate) {
          const projected = projectStoryTimelineDocument(aggregate.story, null);
          envelope = {
            version: 0,
            items: projected.items,
            overlays: projected.overlays,
            visualLayerState: projected.visualLayerState,
            extensions: {},
          };
          createsTimeline = true;
        }
      }
      if (!envelope) {
        return {
          status: "error",
          error: "故事或时间线不存在，无法编辑音频",
          errorKind: "invalid",
        };
      }
      const durableReplay = findDurableTimelineMediaOperation(
        envelope.extensions,
        input.operation
      );
      if (durableReplay) {
        if (durableReplay.commandDigest !== commandDigest) {
          return {
            status: "error",
            error: "操作标识已用于另一条命令",
            errorKind: "invalid",
          };
        }
        return {
          status: "ok",
          timelineVersion: envelope.version,
          changed: false,
        };
      }
      const planned = await planner(
        {
          items: envelope.items,
          audio: audioStateOf(envelope.extensions),
          subtitle: subtitleStateOf(envelope.extensions),
          extensions: envelope.extensions,
        },
        { next: () => randomUUID() }
      );
      if (planned.status === "error") {
        return {
          status: "error",
          error: planned.message,
          errorKind: "invalid",
        };
      }
      if (!planned.changed) {
        return {
          status: "ok",
          timelineVersion: envelope.version,
          changed: false,
        };
      }

      try {
        const nextExtensions = appendDurableTimelineMediaOperation(
          { ...envelope.extensions, ...planned.nextExtensions },
          {
            ...input.operation,
            commandDigest,
          }
        );
        const saved = await saveStoryTimelineExtensionCas({
          mediaVersionSelection: input.mediaVersionSelection,
          mediaVersionIntent: input.mediaVersionIntent,
          storyId: input.storyId,
          userId: input.userId,
          expectedVersion: envelope.version,
          currentItems: envelope.items,
          ...(createsTimeline
            ? {
                currentOverlays: envelope.overlays,
                currentVisualLayerState: envelope.visualLayerState,
              }
            : {}),
          extensions: nextExtensions,
        });
        const receipt = recordTimelineMediaEditUndo({
          storyId: input.storyId,
          userId: input.userId,
          operation: input.operation,
          beforeExtensions: envelope.extensions,
          beforeItems: envelope.items,
          beforeTimelineVersion: envelope.version,
          afterTimelineVersion: saved.version,
          commandDigest,
        });
        return {
          status: "ok",
          timelineVersion: saved.version,
          changed: true,
          receipt: publicTimelineMediaEditReceipt(receipt),
        };
      } catch (error) {
        if (isVersionConflict(error) && attempt < CONFLICT_RETRY_LIMIT) {
          continue;
        }
        if (isVersionConflict(error)) {
          return {
            status: "error",
            error: "别处刚刚也在改这条时间线，请刷新后重试",
            errorKind: "conflict",
          };
        }
        return {
          status: "error",
          error: error instanceof Error ? error.message : "音频保存失败",
          errorKind: "invalid",
        };
      }
    }
  });
}

function audioOnly(
  result: AudioPlannerResult,
  base: Record<string, unknown>
):
  | { status: "ok"; changed: boolean; nextExtensions: Record<string, unknown> }
  | { status: "error"; message: string } {
  if (result.status === "error") return result;
  return {
    status: "ok",
    changed: result.changed,
    nextExtensions: result.changed
      ? { ...base, [AUDIO_SLICE_KEY]: result.state }
      : base,
  };
}

function bindingResult(
  result: SpeechBindingResult,
  base: Record<string, unknown>
):
  | { status: "ok"; changed: boolean; nextExtensions: Record<string, unknown> }
  | { status: "error"; message: string } {
  if (result.status === "error") return result;
  return {
    status: "ok",
    changed: result.changed,
    nextExtensions: result.changed
      ? {
          ...base,
          [AUDIO_SLICE_KEY]: result.audioState,
          [SUBTITLE_SLICE_KEY]: result.subtitleState,
        }
      : base,
  };
}

// ── Public commands ─────────────────────────────────────────────────────

export type InsertAudioClipCommand = {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  kind: AudioTrackKind;
  /** Optional target track id when multiple tracks share a kind (e.g. "music-2"). */
  trackId?: string;
  /** Optional clip id to remove atomically in the same transaction before inserting the replacement. */
  replaceClipId?: string;
  assetId: number;
  timelineStartFrame: number;
  sourceInFrame?: number;
  /** Optional explicit end; defaults to the asset's real media length. */
  sourceOutFrame?: number;
  gain?: number;
  fadeInFrames?: number;
  fadeOutFrames?: number;
  linkedVisualSourceId?: string;
  linkedShotId?: string;
  /** Mix-neutral metadata set only by server-owned generated-sound flows. */
  speakerId?: string;
  speakerLabel?: string;
  soundPlanVersionId?: string;
  soundPlanRowId?: string;
};

async function insertAudioClipForStoryWithSessionPolicy(
  input: InsertAudioClipCommand,
  allowRetiredSession: boolean
): Promise<TimelineMediaCommandResult> {
  // Asset ownership + `ready` gate happens BEFORE the CAS loop; a clip can only
  // ever reference a ready asset in the same Story.
  const asset = await loadReadyStoryAudioAsset({
    scope: { storyId: input.storyId, userId: input.userId },
    assetId: input.assetId,
  });
  if (!asset) {
    return {
      status: "error",
      error: "音频资产不存在、不属于本故事，或还没准备好",
      errorKind: "invalid",
    };
  }
  const assetDurationFrames = Math.max(1, asset.durationFrames ?? 1);
  const sourceOutFrame = Math.min(
    assetDurationFrames,
    input.sourceOutFrame ?? assetDurationFrames
  );
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      allowRetiredSession,
      commandPayload: {
        kind: "audio-insert",
        trackKind: input.kind,
        ...(input.trackId ? { trackId: input.trackId } : {}),
        ...(input.replaceClipId ? { replaceClipId: input.replaceClipId } : {}),
        assetId: input.assetId,
        timelineStartFrame: input.timelineStartFrame,
        sourceInFrame: input.sourceInFrame ?? 0,
        sourceOutFrame,
        gain: input.gain ?? 1,
        fadeInFrames: input.fadeInFrames ?? 0,
        fadeOutFrames: input.fadeOutFrames ?? 0,
        linkedVisualSourceId: input.linkedVisualSourceId ?? null,
        linkedShotId: input.linkedShotId ?? null,
        speakerId: input.speakerId ?? null,
        speakerLabel: input.speakerLabel ?? null,
        soundPlanVersionId: input.soundPlanVersionId ?? null,
        soundPlanRowId: input.soundPlanRowId ?? null,
      },
    },
    ({ audio }, ids) => {
      let targetState = audio;
      let targetTrackId = input.trackId;
      if (input.kind === "music" && input.trackId === NEW_MUSIC_TRACK_TARGET) {
        const addedTrack = addMusicTrack(audio);
        if (addedTrack.status !== "ok") return addedTrack;
        const existingIds = new Set(audio.tracks.map(audioTrackId));
        const created = addedTrack.state.tracks.find(
          candidate => !existingIds.has(audioTrackId(candidate))
        );
        if (!created) return { status: "error", message: "新增音乐轨失败" };
        targetState = addedTrack.state;
        targetTrackId = audioTrackId(created);
      } else if (
        input.kind === "music" &&
        (input.trackId === REPLACE_MUSIC_TRACK_TARGET ||
          input.trackId?.startsWith(`${REPLACE_MUSIC_TRACK_TARGET}:`))
      ) {
        const explicitId = input.trackId.includes(":")
          ? input.trackId.slice(REPLACE_MUSIC_TRACK_TARGET.length + 1).trim()
          : "";
        const match =
          audio.tracks.find(
            t => t.kind === "music" && audioTrackId(t) === (explicitId || "music")
          ) ?? audio.tracks.find(t => t.kind === "music");
        if (!match) return { status: "error", message: "未找到可替换的音乐轨" };
        const matchedId = audioTrackId(match);
        targetState = {
          ...audio,
          tracks: audio.tracks.map(t =>
            audioTrackId(t) === matchedId ? { ...t, clips: [] } : t
          ),
        };
        targetTrackId = matchedId;
      } else if (input.replaceClipId) {
        const ownerTrack = targetState.tracks.find(track =>
          track.clips.some(clip => clip.id === input.replaceClipId)
        );
        if (ownerTrack) {
          if (!targetTrackId) targetTrackId = audioTrackId(ownerTrack);
          const removed = deleteAudioClip(targetState, { clipId: input.replaceClipId });
          if (removed.status !== "ok") return removed;
          targetState = removed.state;
        }
      }
      return audioOnly(
        insertAudioClip(targetState, {
          id: ids.next(),
          kind: input.kind,
          ...(targetTrackId ? { trackId: targetTrackId } : {}),
          assetId: input.assetId,
          timelineStartFrame: input.timelineStartFrame,
          sourceInFrame: input.sourceInFrame ?? 0,
          sourceOutFrame,
          gain: input.gain,
          ...(input.fadeInFrames !== undefined ? { fadeInFrames: input.fadeInFrames } : {}),
          ...(input.fadeOutFrames !== undefined ? { fadeOutFrames: input.fadeOutFrames } : {}),
          ...(input.linkedVisualSourceId
            ? { linkedVisualSourceId: input.linkedVisualSourceId }
            : {}),
          ...(input.linkedShotId ? { linkedShotId: input.linkedShotId } : {}),
          ...(input.speakerId ? { speakerId: input.speakerId } : {}),
          ...(input.speakerLabel ? { speakerLabel: input.speakerLabel } : {}),
          ...(input.soundPlanVersionId
            ? { soundPlanVersionId: input.soundPlanVersionId }
            : {}),
          ...(input.soundPlanRowId
            ? { soundPlanRowId: input.soundPlanRowId }
            : {}),
        }),
        {}
      );
    }
  );
}

export async function insertAudioClipForStory(
  input: InsertAudioClipCommand
): Promise<TimelineMediaCommandResult> {
  return insertAudioClipForStoryWithSessionPolicy(input, false);
}

/** Confirmed book plans reuse selected music through the same CAS writer as manual edits.
 * No provider call; source assets stay owned by the book. Remember considered assets
 * even after a user removes a clip so a later plan cannot resurrect deleted music.
 */
export async function reuseBookMusicForStory(input: {
  storyId: number;
  userId: number;
  planId: string;
  assetIds: number[];
  durationFrames: number;
}): Promise<TimelineMediaCommandResult> {
  if (!Number.isSafeInteger(input.durationFrames) || input.durationFrames <= 0)
    return {
      status: "error",
      error: "视频时长无效，无法安排配乐",
      errorKind: "invalid",
    };
  const assetIds = [...new Set(input.assetIds)];
  const assets = await Promise.all(
    assetIds.map(assetId => loadReadyStoryAudioAsset({ scope: input, assetId }))
  );
  if (
    assets.some(
      a => !a || !(a.durationFrames! > 0) || a.mediaKind === "narration"
    )
  )
    return {
      status: "error",
      error: "书内配乐已不可用，请检查音乐素材后重试",
      errorKind: "invalid",
    };
  const epoch = `book-video-music:${input.planId}`;
  const activated = activateVisualEditSession({
    ...input,
    editorClientId: epoch,
    editorSessionEpoch: epoch,
    activationSequence: 0,
  });
  if (activated.status === "error")
    return { ...activated, errorKind: "invalid" };
  return runMediaCommand(
    {
      ...input,
      operation: { editorSessionEpoch: epoch, operationId: "reuse-book-music" },
      commandPayload: {
        kind: "book-music-reuse",
        assetIds,
        durationFrames: input.durationFrames,
      },
      initializeMissingTimeline: true,
    },
    ({ audio, extensions }, ids) => {
      const seen = new Set(
        Array.isArray(extensions.bookMusicReuse)
          ? (extensions.bookMusicReuse as number[])
          : []
      );
      const music = audio.tracks.find(t => t.kind === "music")!;
      // A pre-existing track is an explicit editing choice, including a muted one.
      const preserveMusic = music.clips.length > 0 || music.muted;
      let next = audio;
      let cursor = 0;
      let changed = false;
      for (const asset of assets) {
        if (!asset || seen.has(asset.id)) continue;
        seen.add(asset.id);
        changed = true;
        if (preserveMusic || cursor >= input.durationFrames) continue;
        const length = Math.min(
          asset.durationFrames!,
          input.durationFrames - cursor
        );
        const added = insertAudioClip(next, {
          id: ids.next(),
          kind: "music",
          assetId: asset.id,
          timelineStartFrame: cursor,
          sourceInFrame: 0,
          sourceOutFrame: length,
          gain: 0.25,
        });
        if (added.status === "error") return added;
        next = added.state;
        cursor += length;
      }
      return {
        status: "ok",
        changed,
        nextExtensions: { audioTracks: next, bookMusicReuse: [...seen] },
      };
    }
  );
}

/**
 * Completes a paid provider job that passed the router's session guard before
 * submission. This is intentionally not exposed as a router command: callers
 * cannot use it to start a new edit from a retired session.
 */
export async function insertGeneratedAudioClipForStory(
  input: InsertAudioClipCommand
): Promise<TimelineMediaCommandResult> {
  return insertAudioClipForStoryWithSessionPolicy(input, true);
}

type ClipCommandBase = {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  clipId: string;
};

export function moveAudioClipForStory(
  input: ClipCommandBase & { toStartFrame: number; toTrackId?: string }
): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-move",
        clipId: input.clipId,
        toStartFrame: input.toStartFrame,
        ...(input.toTrackId ? { toTrackId: input.toTrackId } : {}),
      },
    },
    ({ audio, subtitle }, ids) => {
      const narrationClip = audio.tracks
        .find(t => t.kind === "narration")
        ?.clips.find(c => c.id === input.clipId);
      if (narrationClip && (!input.toTrackId || input.toTrackId === "narration")) {
        const partner = resolveImplicitSpeechPartnerIds(subtitle, audio, {
          narrationClipId: input.clipId,
        });
        if (partner && partner.subtitleCueIds.length > 0) {
          const deltaFrames = input.toStartFrame - narrationClip.timelineStartFrame;
          if (deltaFrames === 0) {
            return { status: "ok", changed: false, nextExtensions: {} };
          }
          let workingSub = subtitle;
          let workingAudio = audio;
          let bindingId = partner.bindingId;
          if (!bindingId) {
            bindingId = ids.next();
            const cueSet = new Set(partner.subtitleCueIds);
            workingSub = {
              tracks: workingSub.tracks.map(track => ({
                ...track,
                cues: track.cues.map(c =>
                  cueSet.has(c.id) ? { ...c, speechBindingId: bindingId! } : c
                ),
              })),
            };
            workingAudio = {
              tracks: workingAudio.tracks.map(t =>
                t.kind === "narration"
                  ? {
                      ...t,
                      clips: t.clips.map(c =>
                        c.id === input.clipId ? { ...c, speechBindingId: bindingId! } : c
                      ),
                    }
                  : t
              ),
            };
          }
          return bindingResult(
            moveBoundSpeech(workingSub, workingAudio, {
              bindingId,
              deltaFrames,
            }),
            {}
          );
        }
      }
      return audioOnly(
        moveAudioClip(audio, {
          clipId: input.clipId,
          toStartFrame: input.toStartFrame,
          ...(input.toTrackId ? { toTrackId: input.toTrackId } : {}),
        }),
        {}
      );
    }
  );
}

export function trimAudioClipForStory(
  input: ClipCommandBase & { edge: "start" | "end"; deltaFrames: number }
): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-trim",
        clipId: input.clipId,
        edge: input.edge,
        deltaFrames: input.deltaFrames,
      },
    },
    async ({ audio, subtitle }, ids) => {
      const result =
        input.edge === "start"
          ? trimAudioClipStart(audio, {
              clipId: input.clipId,
              deltaFrames: input.deltaFrames,
            })
          : trimAudioClipEnd(audio, {
              clipId: input.clipId,
              deltaFrames: input.deltaFrames,
            });
      if (result.status === "error" || !result.changed) {
        return audioOnly(result, {});
      }
      const nextClip = result.state.tracks
        .flatMap(track => track.clips)
        .find(clip => clip.id === input.clipId);
      if (!nextClip) return { status: "error", message: "音频片段不存在" };
      const asset = await loadReadyStoryAudioAsset({
        scope: { storyId: input.storyId, userId: input.userId },
        assetId: nextClip.assetId,
      });
      if (!asset || asset.durationFrames == null) {
        return { status: "error", message: "音频资产不存在或时长不可用" };
      }
      if (nextClip.sourceOutFrame > asset.durationFrames) {
        return { status: "error", message: "裁剪越过素材结尾" };
      }
      const isNarration = audio.tracks
        .find(t => t.kind === "narration")
        ?.clips.some(c => c.id === input.clipId);
      if (isNarration) {
        const partner = resolveImplicitSpeechPartnerIds(subtitle, audio, {
          narrationClipId: input.clipId,
        });
        if (partner && partner.subtitleCueIds.length > 0) {
          let workingSub = subtitle;
          let workingAudio = audio;
          if (!partner.bindingId) {
            const bindingId = ids.next();
            const cueSet = new Set(partner.subtitleCueIds);
            workingSub = {
              tracks: workingSub.tracks.map(track => ({
                ...track,
                cues: track.cues.map(c =>
                  cueSet.has(c.id) ? { ...c, speechBindingId: bindingId } : c
                ),
              })),
            };
            workingAudio = {
              tracks: workingAudio.tracks.map(t =>
                t.kind === "narration"
                  ? {
                      ...t,
                      clips: t.clips.map(c =>
                        c.id === input.clipId ? { ...c, speechBindingId: bindingId } : c
                      ),
                    }
                  : t
              ),
            };
          }
          return bindingResult(
            trimBoundSpeech(workingSub, workingAudio, {
              narrationClipId: input.clipId,
              edge: input.edge,
              deltaFrames: input.deltaFrames,
            }),
            {}
          );
        }
      }
      return audioOnly(result, {});
    }
  );
}

export function splitAudioClipForStory(
  input: ClipCommandBase & { atFrame: number }
): Promise<TimelineMediaCommandResult> {
  const { storyId, userId, operation, clipId, atFrame } = input;
  return runMediaCommand(
    { storyId, userId, operation, commandPayload: { kind: "audio-split", clipId, atFrame } },
    ({ audio, subtitle }, ids) => {
      const boundNarration = audio.tracks
        .find(t => t.kind === "narration")
        ?.clips.find(c => c.id === clipId && Boolean(c.speechBindingId));
      if (boundNarration) {
        return bindingResult(
          splitBoundSpeech(subtitle, audio, {
            narrationClipId: clipId,
            atFrame,
            rightClipId: ids.next(),
            rightBindingId: ids.next(),
            rightCueId: ids.next(),
          }),
          {}
        );
      }
      return audioOnly(splitAudioClip(audio, { clipId, atFrame, rightId: ids.next() }), {});
    }
  );
}

export function deleteAudioClipForStory(
  input: ClipCommandBase
): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: { kind: "audio-delete", clipId: input.clipId },
    },
    ({ audio, subtitle }) => {
      const deletedNarr = audio.tracks
        .find(t => t.kind === "narration")
        ?.clips.find(c => c.id === input.clipId);
      const del = deleteAudioClip(audio, { clipId: input.clipId });
      if (del.status === "error") return del;
      if (deletedNarr?.speechBindingId && del.changed) {
        const bid = deletedNarr.speechBindingId;
        const nextSub = {
          tracks: subtitle.tracks.map(track => ({
            ...track,
            cues: track.cues.map(c =>
              c.speechBindingId === bid ? { ...c, speechBindingId: undefined } : c
            ),
          })),
        };
        return {
          status: "ok",
          changed: true,
          nextExtensions: {
            [AUDIO_SLICE_KEY]: del.state,
            [SUBTITLE_SLICE_KEY]: nextSub,
          },
        };
      }
      return audioOnly(del, {});
    }
  );
}

export function reclassifyAudioClipForStory(
  input: ClipCommandBase & {
    toKind: AudioTrackKind;
    toTrackId?: string;
    speakerId?: string;
    speakerLabel?: string;
  }
): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-reclassify",
        clipId: input.clipId,
        toKind: input.toKind,
        ...(input.toTrackId ? { toTrackId: input.toTrackId } : {}),
        speakerId: input.speakerId ?? null,
        speakerLabel: input.speakerLabel ?? null,
      },
    },
    ({ audio }) =>
      audioOnly(
        reclassifyAudioClip(audio, {
          clipId: input.clipId,
          toKind: input.toKind,
          ...(input.toTrackId ? { toTrackId: input.toTrackId } : {}),
          ...(input.speakerId ? { speakerId: input.speakerId } : {}),
          ...(input.speakerLabel ? { speakerLabel: input.speakerLabel } : {}),
        }),
        {}
      )
  );
}

export function setAudioClipGainForStory(
  input: ClipCommandBase & { gain: number }
): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-gain",
        clipId: input.clipId,
        gain: input.gain,
      },
    },
    ({ audio }) =>
      audioOnly(
        setAudioClipGain(audio, { clipId: input.clipId, gain: input.gain }),
        {}
      )
  );
}

export function setAudioClipMutedForStory(
  input: ClipCommandBase & { muted: boolean }
): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-mute",
        clipId: input.clipId,
        muted: input.muted,
      },
    },
    ({ audio }) =>
      audioOnly(
        setAudioClipMuted(audio, {
          clipId: input.clipId,
          muted: input.muted,
        }),
        {}
      )
  );
}

export function adjustAudioRangeForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  trackId: string;
  clipId?: string;
  range: AudioMixRange;
  startFrame: number;
  endFrame?: number;
  mixOperation: AudioMixOperation;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-adjust-range",
        trackId: input.trackId,
        ...(input.clipId ? { clipId: input.clipId } : {}),
        range: input.range,
        startFrame: Math.max(0, Math.round(input.startFrame)),
        ...(input.endFrame !== undefined
          ? { endFrame: Math.max(0, Math.round(input.endFrame)) }
          : {}),
        mixOperation: input.mixOperation,
      },
    },
    ({ audio }, ids) => {
      const beforeJson = JSON.stringify(audio);
      let state = audio;
      const findTrack = (current: TimelineAudioState) =>
        current.tracks.find(track => audioTrackId(track) === input.trackId);
      const initialTrack = findTrack(state);
      if (!initialTrack) {
        return { status: "error", message: "未找到对应的音频轨" };
      }

      const splitSpanning = (atFrame: number) => {
        const currentTrack = findTrack(state);
        if (!currentTrack) return { status: "ok" as const };
        const spanning = currentTrack.clips.find(
          clip =>
            clip.timelineStartFrame < atFrame &&
            audioClipEndFrame(clip) > atFrame
        );
        if (!spanning) return { status: "ok" as const };
        const splitRes = splitAudioClip(state, {
          clipId: spanning.id,
          atFrame,
          rightId: ids.next(),
        });
        if (splitRes.status !== "ok") return splitRes;
        state = splitRes.state;
        return { status: "ok" as const };
      };

      const startFrame = Math.max(0, Math.round(input.startFrame));
      const endFrame =
        input.endFrame !== undefined
          ? Math.max(0, Math.round(input.endFrame))
          : undefined;

      if (input.range === "from-playhead") {
        const split = splitSpanning(startFrame);
        if (split.status !== "ok") return split;
      } else if (input.range === "window") {
        if (endFrame === undefined || endFrame <= startFrame) {
          return { status: "error", message: "局部调整窗口无效" };
        }
        const splitStart = splitSpanning(startFrame);
        if (splitStart.status !== "ok") return splitStart;
        const splitEnd = splitSpanning(endFrame);
        if (splitEnd.status !== "ok") return splitEnd;
      }

      const trackAfterSplit = findTrack(state);
      if (!trackAfterSplit) {
        return { status: "error", message: "未找到对应的音频轨" };
      }
      const targetClips =
        input.range === "from-playhead"
          ? trackAfterSplit.clips.filter(
              clip => clip.timelineStartFrame >= startFrame
            )
          : input.range === "window" && endFrame !== undefined
            ? trackAfterSplit.clips.filter(
                clip =>
                  clip.timelineStartFrame < endFrame &&
                  audioClipEndFrame(clip) > startFrame
              )
            : input.range === "clip"
              ? trackAfterSplit.clips.filter(clip => clip.id === input.clipId)
              : trackAfterSplit.clips;

      if (targetClips.length === 0) {
        return { status: "error", message: "该位置没有可调整的音频片段" };
      }

      const op = input.mixOperation;
      for (const target of targetClips) {
        const live = findTrack(state)?.clips.find(clip => clip.id === target.id);
        if (!live) continue;
        let res: AudioPlannerResult;
        if (op.type === "gain-relative") {
          const nextGain = Math.min(
            MAX_AUDIO_GAIN,
            Math.max(0, Math.round(live.gain * op.multiplier * 100) / 100)
          );
          res = setAudioClipGain(state, { clipId: live.id, gain: nextGain });
        } else if (op.type === "gain-absolute") {
          const nextGain = Math.min(
            MAX_AUDIO_GAIN,
            Math.max(0, Math.round(op.gain * 100) / 100)
          );
          res = setAudioClipGain(state, { clipId: live.id, gain: nextGain });
        } else if (op.type === "mute") {
          res = setAudioClipMuted(state, { clipId: live.id, muted: op.muted });
        } else {
          const frames = Math.min(
            live.durationFrames,
            Math.max(0, Math.round(op.seconds * STORY_TIMELINE_FPS))
          );
          res = setAudioClipFade(
            state,
            op.edge === "in"
              ? { clipId: live.id, fadeInFrames: frames }
              : { clipId: live.id, fadeOutFrames: frames }
          );
        }
        if (res.status !== "ok") return res;
        state = res.state;
      }

      const changed = JSON.stringify(state) !== beforeJson;
      return audioOnly({ status: "ok", state, changed }, {});
    }
  );
}

export function setAudioClipFadeForStory(
  input: ClipCommandBase & { fadeInFrames?: number; fadeOutFrames?: number }
): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-fade",
        clipId: input.clipId,
        fadeInFrames: input.fadeInFrames ?? null,
        fadeOutFrames: input.fadeOutFrames ?? null,
      },
    },
    ({ audio }) =>
      audioOnly(
        setAudioClipFade(audio, {
          clipId: input.clipId,
          ...(input.fadeInFrames === undefined
            ? {}
            : { fadeInFrames: input.fadeInFrames }),
          ...(input.fadeOutFrames === undefined
            ? {}
            : { fadeOutFrames: input.fadeOutFrames }),
        }),
        {}
      )
  );
}

export function setAudioTrackMutedForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  kind: AudioTrackKind;
  trackId?: string;
  muted: boolean;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-track-mute",
        trackKind: input.kind,
        ...(input.trackId ? { trackId: input.trackId } : {}),
        muted: input.muted,
      },
    },
    ({ audio }) =>
      audioOnly(
        setAudioTrackMuted(audio, {
          kind: input.kind,
          ...(input.trackId ? { trackId: input.trackId } : {}),
          muted: input.muted,
        }),
        {}
      )
  );
}

export function setAudioTrackGainForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  kind: AudioTrackKind;
  trackId?: string;
  gain: number;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-track-gain",
        trackKind: input.kind,
        ...(input.trackId ? { trackId: input.trackId } : {}),
        gain: input.gain,
      },
    },
    ({ audio }) =>
      audioOnly(
        setAudioTrackGain(audio, {
          kind: input.kind,
          ...(input.trackId ? { trackId: input.trackId } : {}),
          gain: input.gain,
        }),
        {}
      )
  );
}

export function addMusicTrackForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  label?: string;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-music-track-add",
        label: input.label ?? null,
      },
    },
    ({ audio }) => audioOnly(addMusicTrack(audio, { label: input.label }), {})
  );
}

export function removeMusicTrackForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  trackId: string;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "audio-music-track-remove",
        trackId: input.trackId,
      },
    },
    ({ audio }) =>
      audioOnly(removeMusicTrack(audio, { trackId: input.trackId }), {})
  );
}

// ── Speech binding (writes both slices in one CAS) ───────────────────────

export function bindSpeechForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  subtitleCueId: string;
  narrationClipId: string;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "speech-bind",
        subtitleCueId: input.subtitleCueId,
        narrationClipId: input.narrationClipId,
      },
    },
    ({ audio, subtitle }, ids) =>
      bindingResult(
        bindSpeech(subtitle, audio, {
          subtitleCueId: input.subtitleCueId,
          narrationClipId: input.narrationClipId,
          bindingId: ids.next(),
        }),
        {}
      )
  );
}

export function unbindSpeechForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  bindingId: string;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: { kind: "speech-unbind", bindingId: input.bindingId },
    },
    ({ audio, subtitle }) =>
      bindingResult(
        unbindSpeech(subtitle, audio, { bindingId: input.bindingId }),
        {}
      )
  );
}

export function moveBoundSpeechForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  bindingId: string;
  deltaFrames: number;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "speech-move",
        bindingId: input.bindingId,
        deltaFrames: input.deltaFrames,
      },
    },
    ({ audio, subtitle }) =>
      bindingResult(
        moveBoundSpeech(subtitle, audio, {
          bindingId: input.bindingId,
          deltaFrames: input.deltaFrames,
        }),
        {}
      )
  );
}

/**
 * Adopt is the only command allowed to turn a ready TTS candidate into a
 * formal narration clip. Candidate provenance is checked by storyNarration;
 * this writer repeats the ready/ownership gate and applies both media slices
 * in one CAS/undo entry.
 */
export async function adoptNarrationCandidateForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  subtitleCueId: string;
  expectedTextRevision: number;
  bindingId: string;
  candidateAssetId: number;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "narration-adopt",
        subtitleCueId: input.subtitleCueId,
        expectedTextRevision: input.expectedTextRevision,
        bindingId: input.bindingId,
        candidateAssetId: input.candidateAssetId,
      },
    },
    async ({ audio, subtitle }, ids) => {
      // This ready/ownership check deliberately runs inside the shared Story
      // edit lock. Candidate discard uses the same lock, so it cannot mark the
      // asset failed and remove its bytes between this check and the CAS.
      const asset = await loadReadyStoryAudioAsset({
        scope: { storyId: input.storyId, userId: input.userId },
        assetId: input.candidateAssetId,
      });
      if (!asset || asset.sourceKind !== "tts" || !asset.durationFrames) {
        return {
          status: "error",
          message: "旁白候选不存在、不属于本故事，或还没准备好",
        };
      }
      return bindingResult(
        adoptNarrationCandidate(subtitle, audio, {
          subtitleCueId: input.subtitleCueId,
          expectedTextRevision: input.expectedTextRevision,
          bindingId: input.bindingId,
          narrationClipId: ids.next(),
          assetId: input.candidateAssetId,
          assetDurationFrames: asset.durationFrames,
        }),
        {}
      );
    }
  );
}

export function flowSpeechForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  flowContinuous?: boolean;
  targetGapFrames?: number;
  maxGapFrames?: number;
  mediaVersionIntent?: string;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      mediaVersionIntent: input.mediaVersionIntent ?? "人声连贯与字幕对齐",
      commandPayload: {
        kind: "speech-flow",
        flowContinuous: input.flowContinuous ?? true,
        targetGapFrames: input.targetGapFrames ?? 18,
        maxGapFrames: input.maxGapFrames ?? 45,
      },
    },
    ({ audio, subtitle }, ids) =>
      bindingResult(
        alignAndFlowSpeechTrack(subtitle, audio, {
          flowContinuous: input.flowContinuous ?? true,
          targetGapFrames: input.targetGapFrames,
          maxGapFrames: input.maxGapFrames,
          nextBindingId: () => ids.next(),
        }),
        {}
      )
  );
}

export function alignSfxToVideoForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  mediaVersionIntent?: string;
}): Promise<TimelineMediaCommandResult> {
  return runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      mediaVersionIntent: input.mediaVersionIntent ?? "音效与视频镜头对齐",
      commandPayload: { kind: "sfx-align-video" },
    },
    ({ items, audio }) => {
      const visualItems = Array.isArray(items)
        ? (items as StoryTimelineItem[])
        : [];
      const res = bindUnlinkedSfxToVideoShots(visualItems, audio);
      return {
        status: "ok",
        changed: res.changed,
        nextExtensions: res.changed ? { [AUDIO_SLICE_KEY]: res.state } : {},
      };
    }
  );
}

// Undo is unified: the client routes a media Cmd+Z to
// `timelineMedia.undoLatestMediaEdit` -> `undoLatestTimelineMediaEditForStory`
// in timelineSubtitleEditing.ts, which restores every media slice
// (subtitle + audio) from the pre-command snapshot.
export { undoLatestTimelineMediaEditForStory } from "./timelineSubtitleEditing";
