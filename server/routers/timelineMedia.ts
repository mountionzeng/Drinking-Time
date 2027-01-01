import {
  generateAndPlaceWholeFilmNarration,
  quoteWholeFilmNarration,
} from "../services/wholeFilmNarration";
import { editTimelineSoundFromChat } from "../services/timelineSoundChat";
import { wholeBookSoundSchema } from "../../shared/bookSound";
import { getMediaTaskStatus, mediaTaskAsyncSubmitEnabled, runSyncMediaInBackground } from "../services/mediaTaskSwitch";
import { listChapters, listChapterVersions } from "../repositories/chapters";
import { readBookAudio } from "../../shared/bookAudioBlock";
/**
 * Narrow domain commands for non-visual timeline media (subtitles in U3, audio
 * in U9). Each procedure takes object identity + intent only: no
 * `expectedVersion`, no full `subtitleTracks`/`items` array, no next Story
 * body. `userId` is injected from the session; the service owns the version,
 * the CAS, and the undo receipt.
 */
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  MIN_SUBTITLE_CUE_FRAMES,
  type SubtitleProvenance,
} from "../../shared/timelineSubtitleModel";
import {
  deleteSubtitleCueForStory,
  editSubtitleTextForStory,
  initializeSubtitlesForStory,
  bookShotSubtitlesForStory,
  mergeSubtitleCueForStory,
  moveSubtitleCueForStory,
  splitSubtitleCueForStory,
  syncSubtitlesFromSourceForStory,
  trimSubtitleCueForStory,
  undoLatestTimelineMediaEditForStory,
} from "../services/timelineSubtitleEditing";
import { AUDIO_TRACK_KINDS, normalizeAudioState } from "../../shared/timelineAudioModel";
import {
  MAX_LOCAL_AUDIO_BYTES,
  acquireLocalAudioImportPermit,
  importAudioBytes,
} from "../services/storyAudioImport";
import {
  addMusicTrackForStory,
  adjustAudioRangeForStory,
  bindSpeechForStory,
  deleteAudioClipForStory,
  insertAudioClipForStory,
  moveAudioClipForStory,
  moveBoundSpeechForStory,
  reclassifyAudioClipForStory,
  removeMusicTrackForStory,
  setAudioClipFadeForStory,
  setAudioClipGainForStory,
  setAudioClipMutedForStory,
  setAudioTrackGainForStory,
  setAudioTrackMutedForStory,
  trimAudioClipForStory,
  splitAudioClipForStory,
  unbindSpeechForStory,
} from "../services/timelineAudioEditing";
import {
  adoptStoryNarrationCandidate,
  discardStoryNarrationCandidate,
  generateStoryNarrationCandidate,
  listStoryNarrationCandidates,
  quoteStoryNarration,
} from "../services/storyNarration";
import {
  generateStorySceneAudio,
  quoteStorySceneAudio,
} from "../services/storyAudioGeneration";
import {
  getStorySceneAudioOverview,
  planStorySceneAudio,
} from "../services/sceneAudioPlan";
import { isVisualEditSessionEpochAllowed } from "../services/visualEditSessionRegistry";
import {
  discardReadyStoryAudioAsset,
  listOwnedStoryAudioAssets,
} from "../services/storyAudioAssets";
import { loadOwnedStoryTimelineEnvelope } from "../persistence/storyVisualPersistence";
import { withVisualEditServiceLock } from "../services/visualClipEditing";
import { VIDEO_MEDIA_KINDS, videoMediaHistoryAssetIds } from "../../shared/videoMediaVersions";
import { getStoryById } from "../repositories/stories";
import { getVideoMediaVersions, restoreVideoMediaVersion } from "../services/videoMediaVersions";

const operationInput = z.object({
  editorSessionEpoch: z.string().min(1).max(80),
  operationId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
});

const storyId = z.number().int().positive();
const audioKind = z.enum(AUDIO_TRACK_KINDS);
const gainInput = z.number().min(0).max(4);
const frameDelta = z.number().int();
const cueId = z.string().min(1).max(200);
const clipId = z.string().min(1).max(240);
const frame = z.number().int().min(0);
const generatedAudioKind = z.enum(["music", "ambience", "sfx"]);

const subtitleProvenanceInput: z.ZodType<SubtitleProvenance> = z.union([
  z.object({
    kind: z.enum(["shot-dialogue", "shot-screen-text"]),
    stableShotId: z.string().min(1).max(200),
  }),
  z.object({
    kind: z.literal("chatcut-cue"),
    cueCode: z.string().min(1).max(200),
  }),
  z.object({ kind: z.literal("manual") }),
]);

const subtitleCandidateInput = z.object({
  startFrame: frame,
  durationFrames: z.number().int().min(MIN_SUBTITLE_CUE_FRAMES),
  text: z.string().max(2000),
  provenance: subtitleProvenanceInput,
  sourceTextRevision: z.number().int().min(0),
});

export const timelineMediaRouter = router({
  editSoundFromChat: protectedProcedure.input(z.object({ storyId, operation: operationInput, instruction: z.string().trim().min(1).max(2000) }))
    .mutation(({ ctx, input }) => editTimelineSoundFromChat({ ...input, userId: ctx.user.id })),
  versions: protectedProcedure.input(z.object({ storyId })).query(({ ctx, input }) =>
    getVideoMediaVersions({ ...input, userId: ctx.user.id, name: ctx.user.name ?? undefined })),
  restoreVersion: protectedProcedure.input(z.object({ storyId, operation: operationInput,
    kind: z.enum(VIDEO_MEDIA_KINDS), versionId: z.string().min(1).max(100), expectedCurrentId: z.string().max(100).nullable() }))
    .mutation(({ ctx, input }) => restoreVideoMediaVersion({ ...input, userId: ctx.user.id })),
  bookShotSubtitles: protectedProcedure.input(z.object({storyId, chapterId:z.number().int().positive(),
    moduleId:z.string().min(1).max(200), text:z.string().min(1).max(30000), heading:z.string().max(1000), operation:operationInput}))
    .mutation(({ctx,input})=>bookShotSubtitlesForStory({...input,userId:ctx.user.id})),
  /** Seed the subtitle track from upstream candidates. No-op once cues exist. */
  initializeSubtitles: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        candidates: z.array(subtitleCandidateInput).max(500),
      })
    )
    .mutation(({ ctx, input }) =>
      initializeSubtitlesForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        candidates: input.candidates,
      })
    ),

  /** Unified subtitle sync from active book-shot manuscript or story shots. */
  syncSubtitlesFromSource: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        chapterId: z.number().int().positive().optional(),
        mode: z.enum(["initialize", "replace"]).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      syncSubtitlesFromSourceForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        ...(input.chapterId === undefined ? {} : { chapterId: input.chapterId }),
        ...(input.mode === undefined ? {} : { mode: input.mode }),
      })
    ),

  editSubtitleText: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        cueId,
        text: z.string().max(2000),
        expectedTextRevision: z.number().int().min(0),
      })
    )
    .mutation(({ ctx, input }) =>
      editSubtitleTextForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        cueId: input.cueId,
        text: input.text,
        expectedTextRevision: input.expectedTextRevision,
      })
    ),

  moveSubtitleCue: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        cueId,
        toStartFrame: frame,
      })
    )
    .mutation(({ ctx, input }) =>
      moveSubtitleCueForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        cueId: input.cueId,
        toStartFrame: input.toStartFrame,
      })
    ),

  trimSubtitleCue: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        cueId,
        edge: z.enum(["start", "end"]),
        toFrame: frame,
      })
    )
    .mutation(({ ctx, input }) =>
      trimSubtitleCueForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        cueId: input.cueId,
        edge: input.edge,
        toFrame: input.toFrame,
      })
    ),

  splitSubtitleCue: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        cueId,
        splitFrame: frame,
        caretIndex: z.number().int().min(0),
        expectedTextRevision: z.number().int().min(0),
      })
    )
    .mutation(({ ctx, input }) =>
      splitSubtitleCueForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        cueId: input.cueId,
        splitFrame: input.splitFrame,
        caretIndex: input.caretIndex,
        expectedTextRevision: input.expectedTextRevision,
      })
    ),

  mergeSubtitleCue: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        cueId,
        direction: z.enum(["previous", "next"]),
      })
    )
    .mutation(({ ctx, input }) =>
      mergeSubtitleCueForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        cueId: input.cueId,
        direction: input.direction,
      })
    ),

  deleteSubtitleCue: protectedProcedure
    .input(z.object({ storyId, operation: operationInput, cueId }))
    .mutation(({ ctx, input }) =>
      deleteSubtitleCueForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        cueId: input.cueId,
      })
    ),

  // ── Audio (U9) ────────────────────────────────────────────────────────
  addMusicTrack: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        label: z.string().min(1).max(40).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      addMusicTrackForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        ...(input.label ? { label: input.label } : {}),
      })
    ),

  removeMusicTrack: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        trackId: z.string().min(1).max(80),
      })
    )
    .mutation(({ ctx, input }) =>
      removeMusicTrackForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        trackId: input.trackId,
      })
    ),

  insertAudioClip: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        kind: audioKind,
        trackId: z.string().min(1).max(80).optional(),
        assetId: z.number().int().positive(),
        timelineStartFrame: frame,
        sourceInFrame: frame.optional(),
        sourceOutFrame: z.number().int().min(1).optional(),
        gain: gainInput.optional(),
        linkedVisualSourceId: z.string().min(1).max(200).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      insertAudioClipForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        kind: input.kind,
        ...(input.trackId ? { trackId: input.trackId } : {}),
        assetId: input.assetId,
        timelineStartFrame: input.timelineStartFrame,
        ...(input.sourceInFrame === undefined
          ? {}
          : { sourceInFrame: input.sourceInFrame }),
        ...(input.sourceOutFrame === undefined
          ? {}
          : { sourceOutFrame: input.sourceOutFrame }),
        ...(input.gain === undefined ? {} : { gain: input.gain }),
        ...(input.linkedVisualSourceId === undefined
          ? {}
          : { linkedVisualSourceId: input.linkedVisualSourceId }),
      })
    ),

  /**
   * Import local audio bytes into a managed `ready` asset (U2 staged import).
   * base64 is capped well under the Express body limit; the client never sends
   * a path or URL. Returns the asset id for a follow-up insertAudioClip.
   */
  importLocalAudio: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        fileName: z.string().min(1).max(200),
        mimeType: z.string().max(120).optional(),
        // Base64 is capped to a 16MB source before Buffer allocation.
        fileBase64: z
          .string()
          .min(1)
          .max(Math.ceil((MAX_LOCAL_AUDIO_BYTES * 4) / 3) + 4),
        mediaKind: z.enum(["music", "ambience", "sfx"]).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (
        !isVisualEditSessionEpochAllowed({
          storyId: input.storyId,
          userId: ctx.user.id,
          editorSessionEpoch: input.operation.editorSessionEpoch,
        })
      ) {
        return {
          status: "error" as const,
          error: "这个剪辑会话已经失效，请刷新后重试",
          failureCode: "invalid-session",
        };
      }
      const release = acquireLocalAudioImportPermit(ctx.user.id);
      if (!release) {
        return {
          status: "error" as const,
          error: "当前音频导入较多，请稍后重试",
          failureCode: "import-busy",
        };
      }
      try {
        const bytes = Buffer.from(input.fileBase64, "base64");
        const result = await importAudioBytes({
          scope: { storyId: input.storyId, userId: ctx.user.id },
          operationId: input.operation.operationId,
          sourceKind: "local-upload",
          displayName: input.fileName,
          bytes,
          mediaKind: input.mediaKind ?? "unknown",
          provenance: {
            fileName: input.fileName,
            mimeType: input.mimeType ?? null,
          },
        });
        return result.status === "ready"
          ? {
              status: "ok" as const,
              assetId: result.asset.id,
              durationFrames: result.asset.durationFrames,
              reused: result.reused,
            }
          : {
              status: "error" as const,
              error: result.reason,
              failureCode: result.failureCode,
            };
      } finally {
        release();
      }
    }),

  moveAudioClip: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        clipId,
        toStartFrame: frame,
        toTrackId: z.string().min(1).max(80).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      moveAudioClipForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        clipId: input.clipId,
        toStartFrame: input.toStartFrame,
        ...(input.toTrackId ? { toTrackId: input.toTrackId } : {}),
      })
    ),

  trimAudioClip: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        clipId,
        edge: z.enum(["start", "end"]),
        deltaFrames: frameDelta,
      })
    )
    .mutation(({ ctx, input }) =>
      trimAudioClipForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        clipId: input.clipId,
        edge: input.edge,
        deltaFrames: input.deltaFrames,
      })
    ),

  splitAudioClip: protectedProcedure
    .input(z.object({ storyId, operation: operationInput, clipId, atFrame: frame }))
    .mutation(({ ctx, input }) => splitAudioClipForStory({ ...input, userId: ctx.user.id })),

  deleteAudioClip: protectedProcedure
    .input(z.object({ storyId, operation: operationInput, clipId }))
    .mutation(({ ctx, input }) =>
      deleteAudioClipForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        clipId: input.clipId,
      })
    ),

  reclassifyAudioClip: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        clipId,
        toKind: audioKind,
        toTrackId: z.string().min(1).max(80).optional(),
        speakerId: z.string().min(1).max(200).optional(),
        speakerLabel: z.string().min(1).max(200).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      reclassifyAudioClipForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        clipId: input.clipId,
        toKind: input.toKind,
        ...(input.toTrackId ? { toTrackId: input.toTrackId } : {}),
        ...(input.speakerId ? { speakerId: input.speakerId } : {}),
        ...(input.speakerLabel ? { speakerLabel: input.speakerLabel } : {}),
      })
    ),

  setAudioClipGain: protectedProcedure
    .input(
      z.object({ storyId, operation: operationInput, clipId, gain: gainInput })
    )
    .mutation(({ ctx, input }) =>
      setAudioClipGainForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        clipId: input.clipId,
        gain: input.gain,
      })
    ),

  setAudioClipMuted: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        clipId,
        muted: z.boolean(),
      })
    )
    .mutation(({ ctx, input }) =>
      setAudioClipMutedForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        clipId: input.clipId,
        muted: input.muted,
      })
    ),

  adjustAudioRange: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        trackId: z.string().min(1).max(64),
        clipId: clipId.optional(),
        range: z.enum(["from-playhead", "window", "clip", "track"]),
        startFrame: frame,
        endFrame: frame.optional(),
        mixOperation: z.discriminatedUnion("type", [
          z.object({
            type: z.literal("gain-relative"),
            multiplier: z.number().min(0.05).max(4),
          }),
          z.object({
            type: z.literal("gain-absolute"),
            gain: gainInput,
          }),
          z.object({
            type: z.literal("mute"),
            muted: z.boolean(),
          }),
          z.object({
            type: z.literal("fade"),
            edge: z.enum(["in", "out"]),
            seconds: z.number().min(0.2).max(30),
          }),
        ]),
      })
    )
    .mutation(({ ctx, input }) =>
      adjustAudioRangeForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        trackId: input.trackId,
        ...(input.clipId ? { clipId: input.clipId } : {}),
        range: input.range,
        startFrame: input.startFrame,
        ...(input.endFrame !== undefined ? { endFrame: input.endFrame } : {}),
        mixOperation: input.mixOperation,
      })
    ),

  setAudioClipFade: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        clipId,
        fadeInFrames: z.number().int().min(0).optional(),
        fadeOutFrames: z.number().int().min(0).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      setAudioClipFadeForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        clipId: input.clipId,
        ...(input.fadeInFrames === undefined
          ? {}
          : { fadeInFrames: input.fadeInFrames }),
        ...(input.fadeOutFrames === undefined
          ? {}
          : { fadeOutFrames: input.fadeOutFrames }),
      })
    ),

  setAudioTrackMuted: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        kind: audioKind,
        trackId: z.string().min(1).max(80).optional(),
        muted: z.boolean(),
      })
    )
    .mutation(({ ctx, input }) =>
      setAudioTrackMutedForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        kind: input.kind,
        ...(input.trackId ? { trackId: input.trackId } : {}),
        muted: input.muted,
      })
    ),

  setAudioTrackGain: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        kind: audioKind,
        trackId: z.string().min(1).max(80).optional(),
        gain: gainInput,
      })
    )
    .mutation(({ ctx, input }) =>
      setAudioTrackGainForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        kind: input.kind,
        ...(input.trackId ? { trackId: input.trackId } : {}),
        gain: input.gain,
      })
    ),

  // ── Speech binding (U9) ───────────────────────────────────────────────
  bindSpeech: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        subtitleCueId: cueId,
        narrationClipId: clipId,
      })
    )
    .mutation(({ ctx, input }) =>
      bindSpeechForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        subtitleCueId: input.subtitleCueId,
        narrationClipId: input.narrationClipId,
      })
    ),

  unbindSpeech: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        bindingId: z.string().min(1).max(200),
      })
    )
    .mutation(({ ctx, input }) =>
      unbindSpeechForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        bindingId: input.bindingId,
      })
    ),

  moveBoundSpeech: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        bindingId: z.string().min(1).max(200),
        deltaFrames: frameDelta,
      })
    )
    .mutation(({ ctx, input }) =>
      moveBoundSpeechForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        bindingId: input.bindingId,
        deltaFrames: input.deltaFrames,
      })
    ),

  // ── Shot-aware 302 music / ambience / SFX generation ────────────────
  sceneAudioContext: protectedProcedure
    .input(
      z.object({
        storyId,
        kind: generatedAudioKind,
        targetFrame: frame,
        scope: z.enum(["clip", "shot", "from-shot", "story"]).default("shot"),
        windowDurationFrames: z.number().int().min(15).max(30 * 300).optional(),
      })
    )
    .query(({ ctx, input }) =>
      getStorySceneAudioOverview({
        storyId: input.storyId,
        userId: ctx.user.id,
        kind: input.kind,
        targetFrame: input.targetFrame,
        scope: input.scope,
        ...(input.windowDurationFrames !== undefined
          ? { windowDurationFrames: input.windowDurationFrames }
          : {}),
      })
    ),

  planSceneAudio: protectedProcedure
    .input(
      z.object({
        storyId,
        kind: generatedAudioKind,
        targetFrame: frame,
        scope: z.enum(["clip", "shot", "from-shot", "story"]).default("shot"),
        windowDurationFrames: z.number().int().min(15).max(30 * 300).optional(),
        targetTrackId: z.string().min(1).max(64).optional(),
        userIdea: z.string().trim().max(1000).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      planStorySceneAudio({
        storyId: input.storyId,
        userId: ctx.user.id,
        kind: input.kind,
        targetFrame: input.targetFrame,
        scope: input.scope,
        ...(input.windowDurationFrames !== undefined
          ? { windowDurationFrames: input.windowDurationFrames }
          : {}),
        targetTrackId: input.targetTrackId,
        userIdea: input.userIdea,
      })
    ),

  quoteSceneAudio: protectedProcedure
    .input(
      z.object({
        storyId,
        kind: generatedAudioKind,
        soundEffectSeconds: z.number().int().min(1).max(30).optional(),
        targetFrame: frame,
        stableShotId: z.string().min(1).max(200).optional(),
        scope: z.enum(["clip", "shot", "from-shot", "story", "book"]).default("shot"),
        windowDurationFrames: z.number().int().min(15).max(30 * 300).optional(),
        replaceClipId: z.string().min(1).max(120).optional(),
        trackId: z.string().min(1).max(64).optional(),
        bookTarget: z.object({wholeBook:wholeBookSoundSchema.optional(),chapterId:z.number().int().positive(),moduleId:z.string().min(1).max(100),moduleIds:z.array(z.string().min(1).max(100)).min(2).max(50).optional()}).optional(),
        intent: z.string().trim().max(800).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      quoteStorySceneAudio({
        storyId: input.storyId,
        userId: ctx.user.id,
        kind: input.kind,
        targetFrame: input.targetFrame,
        stableShotId: input.stableShotId,
        scope: input.scope,
        ...(input.windowDurationFrames !== undefined
          ? { windowDurationFrames: input.windowDurationFrames }
          : {}),
        ...(input.replaceClipId ? { replaceClipId: input.replaceClipId } : {}),
        ...(input.trackId ? { trackId: input.trackId } : {}),
        bookTarget: input.bookTarget,
        soundEffectSeconds: input.soundEffectSeconds,
        intent: input.intent,
      })
    ),

  generateSceneAudio: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        quoteToken: z.string().min(40).max(65_536),
      })
    )
    .mutation(({ ctx, input }) => {
      if (
        !isVisualEditSessionEpochAllowed({
          storyId: input.storyId,
          userId: ctx.user.id,
          editorSessionEpoch: input.operation.editorSessionEpoch,
        })
      ) {
        return {
          status: "error" as const,
          message: "这个剪辑会话已经失效，请刷新后重试",
        };
      }
      const run = () =>
        generateStorySceneAudio({
          storyId: input.storyId,
          userId: ctx.user.id,
          operation: input.operation,
          quoteToken: input.quoteToken,
        });
      // Switch off = original synchronous call. On = return 进行中 at once; client polls mediaTaskStatus.
      return mediaTaskAsyncSubmitEnabled()
        ? runSyncMediaInBackground({ userId: ctx.user.id, storyId: input.storyId, kind: "music", operationId: input.operation.operationId, run })
        : run();
    }),

  mediaTaskStatus: protectedProcedure
    .input(z.object({ mediaTaskId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const view = await getMediaTaskStatus(ctx.user.id, input.mediaTaskId);
      return view ?? { state: "missing" as const, mediaTaskId: input.mediaTaskId };
    }),

  // ── Narration generation/candidates (U5) ─────────────────────────────
  quoteNarration: protectedProcedure
    .input(z.object({ storyId, subtitleCueId: cueId }))
    .mutation(({ ctx, input }) =>
      quoteStoryNarration({
        storyId: input.storyId,
        userId: ctx.user.id,
        subtitleCueId: input.subtitleCueId,
      })
    ),

  generateNarrationCandidate: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        subtitleCueId: cueId,
        quoteToken: z.string().min(40).max(24_576),
      })
    )
    .mutation(({ ctx, input }) => {
      if (
        !isVisualEditSessionEpochAllowed({
          storyId: input.storyId,
          userId: ctx.user.id,
          editorSessionEpoch: input.operation.editorSessionEpoch,
        })
      ) {
        return {
          status: "error" as const,
          message: "这个剪辑会话已经失效，请刷新后重试",
        };
      }
      const run = () =>
        generateStoryNarrationCandidate({
          storyId: input.storyId,
          userId: ctx.user.id,
          subtitleCueId: input.subtitleCueId,
          operationId: input.operation.operationId,
          quoteToken: input.quoteToken,
        });
      return mediaTaskAsyncSubmitEnabled()
        ? runSyncMediaInBackground({ userId: ctx.user.id, storyId: input.storyId, kind: "narration", operationId: input.operation.operationId, run })
        : run();
    }),

  narrationCandidates: protectedProcedure
    .input(z.object({ storyId, subtitleCueId: cueId.optional() }))
    .query(({ ctx, input }) =>
      listStoryNarrationCandidates({
        storyId: input.storyId,
        userId: ctx.user.id,
        ...(input.subtitleCueId ? { subtitleCueId: input.subtitleCueId } : {}),
      })
    ),

  audioAssetLibrary: protectedProcedure
    .input(z.object({ storyId }))
    .query(async ({ ctx, input }) => {
      const [assets, envelope, story] = await Promise.all([
        listOwnedStoryAudioAssets({ storyId: input.storyId, userId: ctx.user.id }),
        loadOwnedStoryTimelineEnvelope({ storyId: input.storyId, userId: ctx.user.id }),
        getStoryById(input.storyId, ctx.user.id),
      ]);
      const referenced = new Set(
        normalizeAudioState(envelope?.extensions.audioTracks).tracks.flatMap(track =>
          track.clips.map(clip => clip.assetId)
        )
      );
      for (const id of videoMediaHistoryAssetIds(story?.body, envelope?.extensions ?? {})) referenced.add(id);
      return assets
        .filter(asset => asset.status === "ready")
        .map(asset => ({
          id: asset.id,
          displayName: asset.displayName,
          stableShotId: audioWarehouseShotId(asset.provenance, envelope?.extensions.subtitleTracks),
          mediaKind: asset.mediaKind,
          durationFrames: Math.max(1, asset.durationFrames ?? 1),
          createdAt: asset.createdAt,
          referenced: referenced.has(asset.id),
          audioUrl: `/api/story-audio-asset/${asset.storyId}/${asset.id}`,
        }))
        .sort((a, b) => b.id - a.id);
    }),

  discardAudioAsset: protectedProcedure
    .input(z.object({ storyId, operation: operationInput, assetId: z.number().int().positive() }))
    .mutation(({ ctx, input }) =>
      withVisualEditServiceLock(input.storyId, ctx.user.id, async () => {
        if (!isVisualEditSessionEpochAllowed({
          storyId: input.storyId,
          userId: ctx.user.id,
          editorSessionEpoch: input.operation.editorSessionEpoch,
        })) return { status: "error" as const, message: "这个剪辑会话已经失效，请刷新后重试" };
        const envelope = await loadOwnedStoryTimelineEnvelope({ storyId: input.storyId, userId: ctx.user.id });
        const used = normalizeAudioState(envelope?.extensions.audioTracks).tracks.some(track =>
          track.clips.some(clip => clip.assetId === input.assetId)
        );
        if (used) return { status: "error" as const, message: "这份声音正在时间线上使用，请先删除时间线片段" };
        const story = await getStoryById(input.storyId, ctx.user.id);
        if (videoMediaHistoryAssetIds(story?.body, envelope?.extensions ?? {}).has(input.assetId))
          return { status: "error" as const, message: "这份声音保存在历史版本中，不能删除素材。" };
        const chapters = await listChapters(input.storyId, ctx.user.id, "all");
        for (const chapter of chapters) {
          const versions = await listChapterVersions(chapter.id, ctx.user.id);
          if ([chapter, ...versions].some(row => row.blocks.body.split('\n').some(line => {
            const audio = readBookAudio(line); return audio?.storyId === input.storyId && audio.assetId === input.assetId;
          }))) return {status:"error" as const, message:"这份音乐保存在书稿或历史版本中，暂不能删除素材"};
        }
        const discarded = await discardReadyStoryAudioAsset({
          scope: { storyId: input.storyId, userId: ctx.user.id },
          assetId: input.assetId,
          reason: "用户从声音素材库删除",
        });
        return discarded
          ? { status: "ok" as const }
          : { status: "error" as const, message: "声音素材删除失败，请稍后重试" };
      })
    ),

  adoptNarrationCandidate: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        subtitleCueId: cueId,
        candidateAssetId: z.number().int().positive(),
        expectedTextRevision: z.number().int().min(0),
      })
    )
    .mutation(({ ctx, input }) =>
      adoptStoryNarrationCandidate({
        storyId: input.storyId,
        userId: ctx.user.id,
        subtitleCueId: input.subtitleCueId,
        candidateAssetId: input.candidateAssetId,
        expectedTextRevision: input.expectedTextRevision,
        operation: input.operation,
      })
    ),

  discardNarrationCandidate: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        candidateAssetId: z.number().int().positive(),
      })
    )
    .mutation(({ ctx, input }) =>
      discardStoryNarrationCandidate({
        storyId: input.storyId,
        userId: ctx.user.id,
        candidateAssetId: input.candidateAssetId,
        operation: input.operation,
      })
    ),

  /** Whole-film single-take narration quote (no provider call). */
  quoteWholeFilmNarration: protectedProcedure
    .input(
      z.object({
        storyId,
        voiceGender: z.enum(["male", "female"]).optional(),
        customLines: z
          .array(
            z.object({
              stableShotId: z.string().min(1).max(200),
              text: z.string().min(1).max(2000),
            })
          )
          .max(300)
          .optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      quoteWholeFilmNarration({
        storyId: input.storyId,
        userId: ctx.user.id,
        voiceGender: input.voiceGender,
        customLines: input.customLines,
      })
    ),

  /** Single-take synthesize -> master (-16 LUFS) -> align -> atomic J/L-cut placement. */
  generateWholeFilmNarration: protectedProcedure
    .input(
      z.object({
        storyId,
        operation: operationInput,
        quoteToken: z.string().min(1).max(200_000),
      })
    )
    .mutation(({ ctx, input }) =>
      generateAndPlaceWholeFilmNarration({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
        quoteToken: input.quoteToken,
      })
    ),

  /** Undo the newest timeline-media command in this editor session. */
  undoLatestMediaEdit: protectedProcedure
    .input(z.object({ storyId, operation: operationInput }))
    .mutation(({ ctx, input }) =>
      undoLatestTimelineMediaEditForStory({
        storyId: input.storyId,
        userId: ctx.user.id,
        operation: input.operation,
      })
    ),
});
import { audioWarehouseShotId } from "../../shared/audioWarehouseShot";
