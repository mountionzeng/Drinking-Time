/**
 * The single server writer for the formal subtitle track (U3).
 *
 * Every command runs the same loop: hold the shared timeline edit lock, check
 * the editor session epoch, dedupe by operation id + canonical payload, load
 * the full latest timeline for `storyId + userId`, run a pure planner from
 * `shared/timelineSubtitleModel`, and — only when the planner actually changed
 * something — persist the subtitle slice with one CAS that carries every
 * visual slice through untouched, then record one media undo entry.
 *
 * The client sends object identity + intent only: no `expectedVersion`, no full
 * `subtitleTracks`, no next Story body. The version lives here.
 */
import { getChapter } from "../repositories/chapters";
import { writingModuleTexts } from "../../shared/bookWritingStyle";
import { shotOutputSource, shotCaptionSpans } from "../../shared/bookShotActions";
import { createHash, randomUUID } from "node:crypto";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import { generatedScreenTextTrack } from "../../shared/bookScreenText";
import { generatedSubtitleSpans } from "../../shared/generatedSubtitles";
import type { VisualEditOperationRef } from "../../shared/visualEditReceipt";
import type { VisualEditReceipt } from "../../shared/visualEditReceipt";
import {
  SCREEN_TEXT_TRACK_ID,
  SUBTITLE_TRACK_ID,
  allSubtitleCues,
  deleteSubtitleCue,
  editSubtitleText,
  initializeSubtitleCues,
  mergeSubtitleCue,
  moveSubtitleCue,
  normalizeSubtitleState,
  splitSubtitleCue,
  trimSubtitleCueEnd,
  trimSubtitleCueStart,
  type SubtitleCandidate,
  type SubtitleCue,
  type SubtitleMergeDirection,
  type SubtitlePlannerResult,
  type SubtitleTrack,
  type TimelineSubtitleState,
} from "../../shared/timelineSubtitleModel";
import { normalizeAudioState, type TimelineAudioState } from "../../shared/timelineAudioModel";
import {
  alignSubtitlesToNarrationClip,
  findCuesByBinding,
  markBoundNarrationTextStale,
  moveBoundSpeech,
  resolveImplicitSpeechPartnerIds,
} from "../../shared/timelineSpeechBinding";
import {
  loadOwnedStoryVisualAggregate,
  loadOwnedStoryTimelineEnvelope,
  saveStoryTimelineExtensionCas,
  type OwnedStoryTimelineEnvelope,
} from "../persistence/storyVisualPersistence";
import { projectStoryTimelineDocument } from "./storyMaterials";
import { projectLegacyTimelineMedia } from "./legacyTimelineMedia";
import {
  consumeTimelineMediaEditUndo,
  findTimelineMediaEditUndo,
  latestAvailableTimelineMediaEditUndo,
  publicTimelineMediaEditReceipt,
  rebaseLatestTimelineMediaEditUndoAfterVersion,
  recordTimelineMediaEditUndo,
} from "./visualEditUndoJournal";
import { withVisualEditServiceLock } from "./visualClipEditing";
import { isVisualEditSessionEpochAllowed } from "./visualEditSessionRegistry";
import {
  appendDurableTimelineMediaOperation,
  findDurableTimelineMediaOperation,
} from "./timelineMediaOperationLedger";

const SUBTITLE_SLICE_KEY = "subtitleTracks";
const AUDIO_SLICE_KEY = "audioTracks";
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

function staleBindingIdsFromTextChange(
  before: TimelineSubtitleState,
  after: TimelineSubtitleState
): string[] {
  const beforeCues = before.tracks.flatMap(track => track.cues);
  const afterCues = after.tracks.flatMap(track => track.cues);
  const beforeById = new Map<string, SubtitleCue>(
    beforeCues.map(cue => [cue.id, cue])
  );
  const afterById = new Map<string, SubtitleCue>(
    afterCues.map(cue => [cue.id, cue])
  );
  const ids = new Set<string>();
  for (const cue of afterCues) {
    if (!cue.speechBindingId) continue;
    const prior = beforeById.get(cue.id);
    if (!prior || cue.textRevision > prior.textRevision || cue.text !== prior.text) {
      ids.add(cue.speechBindingId);
    }
  }
  for (const prior of beforeCues) {
    if (!prior.speechBindingId) continue;
    const next = afterById.get(prior.id);
    if (!next || next.text !== prior.text) {
      ids.add(prior.speechBindingId);
    }
  }
  return [...ids];
}

function subtitleStateFromExtensions(
  extensions: Record<string, unknown>
): TimelineSubtitleState {
  return normalizeSubtitleState(extensions[SUBTITLE_SLICE_KEY]);
}

type SubtitlePlanner = (
  state: TimelineSubtitleState,
  ids: { next: () => string },
  timeline: OwnedStoryTimelineEnvelope
) =>
  | (SubtitlePlannerResult & { nextAudioState?: TimelineAudioState })
  | Promise<SubtitlePlannerResult & { nextAudioState?: TimelineAudioState }>;

async function runSubtitleCommand(
  input: {
    storyId: number;
    userId: number;
    operation: VisualEditOperationRef;
    commandPayload: unknown;
  },
  planner: SubtitlePlanner,
  options: {
    markBoundNarrationStale?: boolean;
    initializeMissingTimeline?: boolean;
    preserveExistingTrack?: boolean;
  } = {}
): Promise<TimelineMediaCommandResult> {
  return withVisualEditServiceLock(input.storyId, input.userId, async () => {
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
        if (options.preserveExistingTrack) {
          const current = await loadOwnedStoryTimelineEnvelope(input);
          return {
            status: "ok",
            timelineVersion: current?.version ?? 0,
            changed: false,
          };
        }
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
      if (!envelope && options.initializeMissingTimeline) {
        const aggregate = await loadOwnedStoryVisualAggregate({
          storyId: input.storyId,
          userId: input.userId,
        });
        if (!aggregate) {
          return {
            status: "error",
            error: "故事不存在或无权操作",
            errorKind: "invalid",
          };
        }

        // A Timeline may have appeared between the first read and this owned
        // aggregate read. Retry from the raw stored envelope instead of
        // normalizing and rewriting an existing visual document.
        if (aggregate.timeline) continue;

        // The editor already projects a missing Timeline from Story shots.
        // Persist that exact visual projection together with the first
        // subtitle slice so old Stories gain one canonical Timeline without
        // ever passing a transient, visually empty row through the system.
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
      if (!envelope) {
        return {
          status: "error",
          error: "故事或时间线不存在，无法编辑字幕",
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
      const beforeState = subtitleStateFromExtensions(envelope.extensions);
      // An intentional empty track is just as authoritative as edited captions.
      if (
        options.preserveExistingTrack &&
        Object.prototype.hasOwnProperty.call(
          envelope.extensions,
          SUBTITLE_SLICE_KEY
        )
      ) {
        return {
          status: "ok",
          timelineVersion: envelope.version,
          changed: false,
        };
      }
      const result = await planner(
        beforeState,
        { next: () => randomUUID() },
        envelope
      );
      if (result.status === "error") {
        return { status: "error", error: result.message, errorKind: "invalid" };
      }
      if (!result.changed) {
        return {
          status: "ok",
          timelineVersion: envelope.version,
          changed: false,
        };
      }

      // R8: a text change on a bound cue marks its narration `text-stale` in the
      // SAME CAS — never a TTS call, never an audio delete.
      const nextExtensions: Record<string, unknown> = {
        [SUBTITLE_SLICE_KEY]: result.state,
      };
      let audioState =
        result.nextAudioState ??
        normalizeAudioState(envelope.extensions[AUDIO_SLICE_KEY]);
      let audioChanged = Boolean(result.nextAudioState);
      if (options.markBoundNarrationStale) {
        const bindingIds = staleBindingIdsFromTextChange(
          beforeState,
          result.state
        );
        if (bindingIds.length > 0) {
          for (const bindingId of bindingIds) {
            const marked = markBoundNarrationTextStale(audioState, {
              bindingId,
            });
            audioState = marked.state;
            audioChanged ||= marked.changed;
          }
        }
      }
      if (audioChanged) nextExtensions[AUDIO_SLICE_KEY] = audioState;

      try {
        const persistedExtensions = appendDurableTimelineMediaOperation(
          { ...envelope.extensions, ...nextExtensions },
          {
            ...input.operation,
            commandDigest,
          }
        );
        const saved = await saveStoryTimelineExtensionCas({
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
          extensions: persistedExtensions,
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
          error: error instanceof Error ? error.message : "字幕保存失败",
          errorKind: "invalid",
        };
      }
    }
  });
}

// ── Public commands ──────────────────────────────────────────────────────

const SCREEN_TEXT_PLACEMENT = {
  left: 0.1,
  top: 0.15,
  width: 0.8,
  fontSize: 0.045,
} as const;

type LoadedChapterRows = {
  version: number;
  rows: Array<{ id: string; text: string; format: string; parentId: string | null; videoRole?: string; pictureBeat?: any }>;
};

async function resolveAuthoritativeSubtitleTracks(params: {
  aggregate: NonNullable<Awaited<ReturnType<typeof loadOwnedStoryVisualAggregate>>>;
  timeline: OwnedStoryTimelineEnvelope;
  userId: number;
  preferredChapterId?: number;
  ids: { next: () => string };
}): Promise<{
  subtitleState: TimelineSubtitleState;
  nextAudioState?: TimelineAudioState;
}> {
  const { aggregate, timeline, userId, preferredChapterId, ids } = params;
  const audioState = normalizeAudioState(timeline.extensions[AUDIO_SLICE_KEY]);
  const narrationClips = [
    ...(audioState.tracks.find(t => t.kind === "narration")?.clips ?? []),
  ].sort((a, b) => a.timelineStartFrame - b.timelineStartFrame);
  const usedNarrationIds = new Set<string>();
  const pendingBindings: Array<{ narrationClipId: string; cueIds: string[] }> = [];
  const body = aggregate.story.body as {
    shots?: Array<{
      stableShotId?: string;
      dialogue?: string;
      scriptText?: string;
      publishingVideo?: { draftShotId?: string };
    }>;
    _revision?: number;
  } | null;

  const shotById = new Map<
    string,
    { stableShotId: string; dialogue?: string; scriptText?: string; publishingVideo?: { draftShotId?: string } }
  >();
  for (const raw of Array.isArray(body?.shots) ? body.shots : []) {
    if (raw && typeof raw === "object" && typeof raw.stableShotId === "string") {
      shotById.set(raw.stableShotId, { ...raw, stableShotId: raw.stableShotId });
    }
  }

  const projected = projectStoryTimelineDocument(aggregate.story, timeline);
  const activeRows = buildTimelineLayout(
    projected.items.filter(item => item.included !== false)
  );

  const chapterIds = new Set<number>();
  if (preferredChapterId && Number.isInteger(preferredChapterId) && preferredChapterId > 0) {
    chapterIds.add(preferredChapterId);
  }
  for (const row of activeRows) {
    const draftShotId = shotById.get(row.item.stableShotId)?.publishingVideo?.draftShotId;
    const match = typeof draftShotId === "string" ? /^book-shot-(\d+)-(.+)$/.exec(draftShotId) : null;
    if (match) chapterIds.add(Number(match[1]));
  }

  const chaptersById = new Map<number, LoadedChapterRows>();
  if (chapterIds.size > 0) {
    const loaded = await Promise.all(
      [...chapterIds].map(async cid => ({ cid, chapter: await getChapter(cid, userId) }))
    );
    for (const { cid, chapter } of loaded) {
      if (!chapter || chapter.storyId !== aggregate.story.id || chapter.blocks.manuscriptArchived) {
        continue;
      }
      const texts = writingModuleTexts(chapter.blocks.body, chapter.blocks.writingStyle);
      const rows = (chapter.blocks.writingStyle ?? []).map((r, i) => ({
        ...r,
        text: texts[i] ?? "",
      }));
      chaptersById.set(cid, { version: chapter.version, rows });
    }
  }

  const dialogueCues: SubtitleCue[] = [];
  const screenTextCues: SubtitleCue[] = [];
  const standaloneScreenShots: Parameters<typeof generatedScreenTextTrack>[0]["shots"] = [];
  const standaloneSpans: Parameters<typeof generatedScreenTextTrack>[0]["spans"] = [];

  for (const row of activeRows) {
    const shot = shotById.get(row.item.stableShotId);
    const draftShotId = shot?.publishingVideo?.draftShotId;
    const bookMatch =
      typeof draftShotId === "string"
        ? /^book-shot-(\d+)-(.+)$/.exec(draftShotId)
        : null;
    const chapter = bookMatch ? chaptersById.get(Number(bookMatch[1])) : undefined;
    const ownerId = bookMatch?.[2];

    const findMatchingNarration = () => {
      if (bookMatch) {
        const expectedClipId = `sound-narration-${createHash("sha256")
          .update(`${bookMatch[1]}:${bookMatch[2]}`)
          .digest("hex")
          .slice(0, 32)}`;
        const byId = narrationClips.find(
          c => !usedNarrationIds.has(c.id) && c.id === expectedClipId
        );
        if (byId) return byId;
      }
      return narrationClips.find(
        c =>
          !usedNarrationIds.has(c.id) &&
          Math.max(
            0,
            Math.min(row.endFrame, c.timelineStartFrame + c.durationFrames) -
              Math.max(row.startFrame, c.timelineStartFrame)
          ) > 0
      );
    };

    if (chapter && ownerId) {
      const shotIdx = chapter.rows.findIndex(r => r.id === ownerId);
      if (shotIdx >= 0) {
        const mainSource = shotOutputSource(chapter.rows, shotIdx, "subtitle");
        if (mainSource && mainSource.prompt.trim()) {
          if (mainSource.label === "屏幕文字") {
            const spans = shotCaptionSpans(
              mainSource.prompt,
              mainSource.label,
              row.durationFrames
            );
            for (const span of spans) {
              screenTextCues.push({
                id: ids.next(),
                startFrame: row.startFrame + span.startFrame,
                durationFrames: span.durationFrames,
                text: span.text,
                provenance: {
                  kind: "shot-screen-text",
                  stableShotId: row.item.stableShotId,
                },
                sourceTextRevision: chapter.version,
                textRevision: 1,
                textEdited: false,
                timingEdited: false,
              });
            }
          } else {
            const matchedNarration = findMatchingNarration();
            const spans = matchedNarration
              ? generatedSubtitleSpans(
                  mainSource.prompt,
                  0,
                  matchedNarration.durationFrames
                )
              : shotCaptionSpans(
                  mainSource.prompt,
                  mainSource.label,
                  row.durationFrames
                );
            const anchorStart = matchedNarration
              ? matchedNarration.timelineStartFrame
              : row.startFrame;
            const shotCueIds: string[] = [];
            for (const span of spans) {
              const cueId = ids.next();
              shotCueIds.push(cueId);
              dialogueCues.push({
                id: cueId,
                startFrame: anchorStart + span.startFrame,
                durationFrames: span.durationFrames,
                text: span.text,
                provenance: {
                  kind: "shot-dialogue",
                  stableShotId: row.item.stableShotId,
                },
                sourceTextRevision: chapter.version,
                textRevision: 1,
                textEdited: false,
                timingEdited: false,
              });
            }
            if (matchedNarration && shotCueIds.length > 0) {
              usedNarrationIds.add(matchedNarration.id);
              pendingBindings.push({
                narrationClipId: matchedNarration.id,
                cueIds: shotCueIds,
              });
            }
          }
        }
        const seenScreenModules = new Set<string>();
        if (mainSource?.label === "屏幕文字") {
          seenScreenModules.add(mainSource.moduleId);
        }
        for (let idx = 0; idx < chapter.rows.length; idx++) {
          const child = chapter.rows[idx];
          if (child.parentId !== ownerId) continue;
          const childSource = shotOutputSource(chapter.rows, idx, "subtitle");
          if (
            !childSource ||
            childSource.label !== "屏幕文字" ||
            seenScreenModules.has(childSource.moduleId) ||
            !childSource.prompt.trim()
          ) {
            continue;
          }
          seenScreenModules.add(childSource.moduleId);
          const spans = shotCaptionSpans(
            childSource.prompt,
            childSource.label,
            row.durationFrames
          );
          for (const span of spans) {
            screenTextCues.push({
              id: ids.next(),
              startFrame: row.startFrame + span.startFrame,
              durationFrames: span.durationFrames,
              text: span.text,
              provenance: {
                kind: "shot-screen-text",
                stableShotId: row.item.stableShotId,
              },
              sourceTextRevision: chapter.version,
              textRevision: 1,
              textEdited: false,
              timingEdited: false,
            });
          }
        }
        continue;
      }
    }

    const dialogue = shot?.dialogue?.trim();
    if (dialogue) {
      const matchedNarration = narrationClips.find(
        c =>
          !usedNarrationIds.has(c.id) &&
          Math.max(0, Math.min(row.endFrame, c.timelineStartFrame + c.durationFrames) - Math.max(row.startFrame, c.timelineStartFrame)) > 0
      );
      const targetStart = matchedNarration ? matchedNarration.timelineStartFrame : row.startFrame;
      const targetDuration = matchedNarration ? matchedNarration.durationFrames : row.durationFrames;
      const shotCueIds: string[] = [];
      for (const span of generatedSubtitleSpans(
        dialogue,
        targetStart,
        targetDuration
      )) {
        const cueId = ids.next();
        shotCueIds.push(cueId);
        dialogueCues.push({
          id: cueId,
          startFrame: span.startFrame,
          durationFrames: span.durationFrames,
          text: span.text,
          provenance: {
            kind: "shot-dialogue",
            stableShotId: row.item.stableShotId,
          },
          sourceTextRevision: body?._revision ?? 0,
          textRevision: 1,
          textEdited: false,
          timingEdited: false,
        });
      }
      if (matchedNarration && shotCueIds.length > 0) {
        usedNarrationIds.add(matchedNarration.id);
        pendingBindings.push({
          narrationClipId: matchedNarration.id,
          cueIds: shotCueIds,
        });
      }
    }
    if (shot) {
      standaloneScreenShots.push(shot);
      standaloneSpans.push({
        stableShotId: row.item.stableShotId,
        startFrame: row.startFrame,
        durationFrames: row.durationFrames,
      });
    }
  }

  const standaloneScreen = generatedScreenTextTrack({
    shots: standaloneScreenShots,
    spans: standaloneSpans,
    revision: body?._revision ?? 0,
    nextId: ids.next,
  });
  if (standaloneScreen) {
    screenTextCues.push(...standaloneScreen.cues);
  }

  const tracks: SubtitleTrack[] = [
    {
      id: SUBTITLE_TRACK_ID,
      cues: dialogueCues.sort((a, b) => a.startFrame - b.startFrame),
    },
  ];
  if (screenTextCues.length > 0) {
    tracks.push({
      id: SCREEN_TEXT_TRACK_ID,
      name: "Screen text",
      placement: { ...SCREEN_TEXT_PLACEMENT },
      cues: screenTextCues.sort((a, b) => a.startFrame - b.startFrame),
    });
  }
  let finalSubtitle: TimelineSubtitleState = { tracks };
  let finalAudio: TimelineAudioState | undefined;
  if (pendingBindings.length > 0) {
    let workingAudio = audioState;
    for (const pair of pendingBindings) {
      const existingClip = workingAudio.tracks
        .find(t => t.kind === "narration")
        ?.clips.find(c => c.id === pair.narrationClipId);
      const bindingId = existingClip?.speechBindingId ?? ids.next();
      const aligned = alignSubtitlesToNarrationClip(finalSubtitle, workingAudio, {
        narrationClipId: pair.narrationClipId,
        subtitleCueIds: pair.cueIds,
        bindingId,
      });
      if (aligned.status === "ok" && aligned.changed) {
        finalSubtitle = aligned.subtitleState;
        workingAudio = aligned.audioState;
        finalAudio = workingAudio;
      }
    }
  }
  return {
    subtitleState: finalSubtitle,
    ...(finalAudio ? { nextAudioState: finalAudio } : {}),
  };
}

/** Initial captions are part of confirming a generated storyboard, never a page-load write. */
export function initializeGeneratedSubtitlesForStory(input: {
  storyId: number;
  userId: number;
  generationId: string;
}): Promise<TimelineMediaCommandResult> {
  const generationKey = createHash("sha256")
    .update(input.generationId)
    .digest("hex")
    .slice(0, 32);
  return runSubtitleCommand(
    {
      ...input,
      operation: {
        editorSessionEpoch: `generated-subtitles-${generationKey}`,
        operationId: "initialize",
      },
      commandPayload: {
        kind: "initialize-generated",
        generationId: input.generationId,
      },
    },
    async (state, ids, timeline) => {
      const aggregate = await loadOwnedStoryVisualAggregate(input);
      if (!aggregate)
        return { status: "error", message: "故事不存在或无权操作" };
      // Existing imported captions remain authoritative through their read-only adapter.
      if (
        projectLegacyTimelineMedia(
          aggregate.story.body
        ).subtitleState.tracks.some(track => track.cues.length)
      ) {
        return { status: "ok", state, changed: false };
      }
      if (allSubtitleCues(state).length > 0) {
        return { status: "ok", state, changed: false };
      }
      const next = await resolveAuthoritativeSubtitleTracks({
        aggregate,
        timeline,
        userId: input.userId,
        ids,
      });
      if (allSubtitleCues(next.subtitleState).length === 0) {
        return { status: "ok", state, changed: false };
      }
      return {
        status: "ok",
        changed: true,
        state: next.subtitleState,
        ...(next.nextAudioState ? { nextAudioState: next.nextAudioState } : {}),
      };
    },
    { initializeMissingTimeline: true, preserveExistingTrack: true }
  );
}

/**
 * Single authoritative subtitle sync command from active timeline shots
 * (prefers book-shot manuscript sources when linked, falling back to story shots).
 */
export function syncSubtitlesFromSourceForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  chapterId?: number;
  mode?: "initialize" | "replace";
}): Promise<TimelineMediaCommandResult> {
  const mode = input.mode ?? "initialize";
  return runSubtitleCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "sync-from-source",
        chapterId: input.chapterId ?? null,
        mode,
      },
    },
    async (state, ids, timeline) => {
      const aggregate = await loadOwnedStoryVisualAggregate(input);
      if (!aggregate) {
        return { status: "error", message: "故事不存在或无权操作" };
      }
      if (
        !Object.hasOwn(timeline.extensions, SUBTITLE_SLICE_KEY) &&
        projectLegacyTimelineMedia(
          aggregate.story.body
        ).subtitleState.tracks.some(track => track.cues.length)
      ) {
        return { status: "ok", state, changed: false };
      }
      if (mode === "initialize" && allSubtitleCues(state).length > 0) {
        return { status: "ok", state, changed: false };
      }
      const next = await resolveAuthoritativeSubtitleTracks({
        aggregate,
        timeline,
        userId: input.userId,
        preferredChapterId: input.chapterId,
        ids,
      });
      if (mode === "initialize" && allSubtitleCues(next.subtitleState).length === 0) {
        return { status: "ok", state, changed: false };
      }
      const serializeCues = (s: TimelineSubtitleState) =>
        s.tracks.map(t => ({
          id: t.id,
          cues: t.cues.map(c => ({
            startFrame: c.startFrame,
            durationFrames: c.durationFrames,
            text: c.text,
            provenance: c.provenance,
          })),
        }));
      if (
        mode === "replace" &&
        !next.nextAudioState &&
        JSON.stringify(serializeCues(state)) ===
          JSON.stringify(serializeCues(next.subtitleState))
      ) {
        return { status: "ok", state, changed: false };
      }
      return {
        status: "ok",
        changed: true,
        state: next.subtitleState,
        ...(next.nextAudioState ? { nextAudioState: next.nextAudioState } : {}),
      };
    },
    {
      initializeMissingTimeline: true,
      markBoundNarrationStale: mode === "replace",
    }
  );
}

export function bookShotSubtitlesForStory(input:{storyId:number;userId:number;chapterId:number;moduleId:string;text:string;heading:string;operation:VisualEditOperationRef}) {
  return runSubtitleCommand({...input,commandPayload:{kind:"book-shot-subtitles",chapterId:input.chapterId,moduleId:input.moduleId,text:input.text,heading:input.heading}},
    async (state,ids,timeline)=>{
      const [chapter,aggregate]=await Promise.all([getChapter(input.chapterId,input.userId),loadOwnedStoryVisualAggregate(input)]);
      if (!aggregate || !chapter || chapter.storyId!==input.storyId || chapter.blocks.manuscriptArchived) return {status:"error",message:"分镜已变化，请重新打开"};
      const texts=writingModuleTexts(chapter.blocks.body,chapter.blocks.writingStyle);
      const rows=(chapter.blocks.writingStyle ?? []).map((r,i)=>({...r,text:texts[i]}));
      const source=shotOutputSource(rows,rows.findIndex(r=>r.id===input.moduleId),"subtitle");
      if (!source || source.moduleId!==input.moduleId || source.prompt!==input.text || source.label!==input.heading) return {status:"error",message:"台词已更新，请重新生成字幕"};
      const body=aggregate.story.body as {shots?:{stableShotId?:string;publishingVideo?:{draftShotId?:string}}[]};
      const target=body?.shots?.find(s=>s.publishingVideo?.draftShotId===`book-shot-${input.chapterId}-${source.owner.id}`)?.stableShotId;
      const row=target && buildTimelineLayout(projectStoryTimelineDocument(aggregate.story,timeline).items.filter(i=>i.included!==false)).find(r=>r.item.stableShotId===target);
      if (!target || !row) return {status:"error",message:"本镜还没有放入剪辑线。可先下载本镜字幕，或从书页将这版分镜放入视频。"};
      if (!Object.hasOwn(timeline.extensions,"subtitleTracks") && projectLegacyTimelineMedia(aggregate.story.body).subtitleState.tracks.some(t=>t.cues.length)) return {status:"error",message:"剪辑线已在使用导入的字幕，可下载本镜字幕进行比较。"};
      const trackId=source.label==="屏幕文字" ? SCREEN_TEXT_TRACK_ID : state.tracks.find(t=>t.id!==SCREEN_TEXT_TRACK_ID)?.id ?? SUBTITLE_TRACK_ID;
      const provenance={kind:source.label==="屏幕文字" ? "shot-screen-text" as const : "shot-dialogue" as const,stableShotId:target};
      const spans=shotCaptionSpans(source.prompt,source.label,row.durationFrames);
      if (!spans.length) return {status:"error",message:"开口时间超过剪辑镜头时长，请先调整时间。"};
      const existing=state.tracks.flatMap(t=>t.cues).filter(c=>c.provenance.kind===provenance.kind && "stableShotId" in c.provenance && c.provenance.stableShotId===target);
      if(existing.length) {
        if (existing.map(c=>c.text).join("")===spans.map(s=>s.text).join("")) return {status:"ok",changed:false,state};
        return {status:"error",message:"本镜已有另一版字幕，可在剪辑线编辑，或下载这版字幕。"};
      }
      const cues=spans.map(span=>({...span,id:ids.next(),startFrame:row.startFrame+span.startFrame,provenance,sourceTextRevision:chapter.version,textRevision:1,textEdited:false,timingEdited:false}));
      const other=state.tracks.find(t=>t.id===trackId);
      const track={
        ...other,
        id:trackId,
        ...(trackId===SCREEN_TEXT_TRACK_ID ? { name: other?.name ?? "Screen text", placement: other?.placement ?? { ...SCREEN_TEXT_PLACEMENT } } : {}),
        cues:[...(other?.cues ?? []),...cues].sort((a,b)=>a.startFrame-b.startFrame),
      };
      return {status:"ok",changed:true,state:{tracks:other ? state.tracks.map(t=>t.id===trackId?track:t) : [...state.tracks,track]}};
    },{initializeMissingTimeline:true});
}

export function initializeSubtitlesForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  candidates: SubtitleCandidate[];
}): Promise<TimelineMediaCommandResult> {
  return runSubtitleCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "initialize",
        candidates: input.candidates,
      },
    },
    (state, ids) =>
      initializeSubtitleCues(state, {
        candidates: input.candidates.map(candidate => ({
          ...candidate,
          id: ids.next(),
        })),
      }),
    { initializeMissingTimeline: true }
  );
}

export function editSubtitleTextForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  cueId: string;
  text: string;
  expectedTextRevision: number;
}): Promise<TimelineMediaCommandResult> {
  return runSubtitleCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "edit-text",
        cueId: input.cueId,
        text: input.text,
        expectedTextRevision: input.expectedTextRevision,
      },
    },
    state =>
      editSubtitleText(state, {
        cueId: input.cueId,
        text: input.text,
        expectedTextRevision: input.expectedTextRevision,
      }),
    { markBoundNarrationStale: true }
  );
}

export function moveSubtitleCueForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  cueId: string;
  toStartFrame: number;
}): Promise<TimelineMediaCommandResult> {
  return runSubtitleCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "move",
        cueId: input.cueId,
        toStartFrame: input.toStartFrame,
      },
    },
    (state, ids, timeline) => {
      const cue = allSubtitleCues(state).find(c => c.id === input.cueId);
      if (cue) {
        const audio = normalizeAudioState(timeline.extensions[AUDIO_SLICE_KEY]);
        const partner = resolveImplicitSpeechPartnerIds(state, audio, {
          cueId: input.cueId,
        });
        if (partner && partner.narrationClipId) {
          const deltaFrames = input.toStartFrame - cue.startFrame;
          if (deltaFrames === 0) {
            return { status: "ok", state, changed: false };
          }
          let workingSub = state;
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
                        c.id === partner.narrationClipId
                          ? { ...c, speechBindingId: bindingId! }
                          : c
                      ),
                    }
                  : t
              ),
            };
          }
          const moved = moveBoundSpeech(workingSub, workingAudio, {
            bindingId,
            deltaFrames,
          });
          if (moved.status === "error") return moved;
          return {
            status: "ok",
            state: moved.subtitleState,
            nextAudioState: moved.audioState,
            changed: moved.changed,
          };
        }
      }
      return moveSubtitleCue(state, {
        cueId: input.cueId,
        toStartFrame: input.toStartFrame,
      });
    }
  );
}

export function trimSubtitleCueForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  cueId: string;
  edge: "start" | "end";
  toFrame: number;
}): Promise<TimelineMediaCommandResult> {
  return runSubtitleCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "trim",
        cueId: input.cueId,
        edge: input.edge,
        toFrame: input.toFrame,
      },
    },
    state =>
      input.edge === "start"
        ? trimSubtitleCueStart(state, {
            cueId: input.cueId,
            toStartFrame: input.toFrame,
          })
        : trimSubtitleCueEnd(state, {
            cueId: input.cueId,
            toEndFrame: input.toFrame,
          })
  );
}

export function splitSubtitleCueForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  cueId: string;
  splitFrame: number;
  caretIndex: number;
  expectedTextRevision: number;
}): Promise<TimelineMediaCommandResult> {
  return runSubtitleCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "split",
        cueId: input.cueId,
        splitFrame: input.splitFrame,
        caretIndex: input.caretIndex,
        expectedTextRevision: input.expectedTextRevision,
      },
    },
    (state, ids) =>
      splitSubtitleCue(state, {
        cueId: input.cueId,
        splitFrame: input.splitFrame,
        caretIndex: input.caretIndex,
        expectedTextRevision: input.expectedTextRevision,
        newCueId: ids.next(),
      }),
    { markBoundNarrationStale: true }
  );
}

export function mergeSubtitleCueForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  cueId: string;
  direction: SubtitleMergeDirection;
}): Promise<TimelineMediaCommandResult> {
  return runSubtitleCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: {
        kind: "merge",
        cueId: input.cueId,
        direction: input.direction,
      },
    },
    state =>
      mergeSubtitleCue(state, {
        cueId: input.cueId,
        direction: input.direction,
      })
  );
}

export function deleteSubtitleCueForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  cueId: string;
}): Promise<TimelineMediaCommandResult> {
  return runSubtitleCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      commandPayload: { kind: "delete", cueId: input.cueId },
    },
    (state, _ids, timeline) => {
      const deletedCue = allSubtitleCues(state).find(c => c.id === input.cueId);
      const result = deleteSubtitleCue(state, { cueId: input.cueId });
      if (result.status === "error" || !result.changed) return result;
      if (
        deletedCue?.speechBindingId &&
        findCuesByBinding(result.state, deletedCue.speechBindingId).length === 0
      ) {
        const bid = deletedCue.speechBindingId;
        const audio = normalizeAudioState(timeline.extensions[AUDIO_SLICE_KEY]);
        const nextAudioState: TimelineAudioState = {
          tracks: audio.tracks.map(t =>
            t.kind === "narration"
              ? {
                  ...t,
                  clips: t.clips.map(c =>
                    c.speechBindingId === bid
                      ? { ...c, speechBindingId: undefined, textStale: undefined }
                      : c
                  ),
                }
              : t
          ),
        };
        return { ...result, nextAudioState };
      }
      return result;
    }
  );
}

/**
 * Undo the newest timeline-media command in this editor session. The client is
 * responsible for global Cmd+Z ordering across visual and media commands; this
 * only restores the media entry it is handed.
 */
export async function undoLatestTimelineMediaEditForStory(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
}): Promise<TimelineMediaCommandResult> {
  return withVisualEditServiceLock(input.storyId, input.userId, async () => {
    if (
      !isVisualEditSessionEpochAllowed({
        storyId: input.storyId,
        userId: input.userId,
        editorSessionEpoch: input.operation.editorSessionEpoch,
      })
    ) {
      return {
        status: "error",
        error: "这个剪辑会话已经失效，不能撤销其中的操作",
        errorKind: "invalid",
      };
    }
    const found = findTimelineMediaEditUndo({
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
    });
    const entry =
      found ??
      latestAvailableTimelineMediaEditUndo({
        storyId: input.storyId,
        userId: input.userId,
        editorSessionEpoch: input.operation.editorSessionEpoch,
      });
    if (!entry) {
      return {
        status: "error",
        error: "没有可撤销的字幕操作",
        errorKind: "invalid",
      };
    }
    if (
      entry.status === "consumed" &&
      entry.undoResultTimelineVersion !== undefined
    ) {
      return {
        status: "ok",
        timelineVersion: entry.undoResultTimelineVersion,
        changed: true,
      };
    }
    if ("replayOnly" in entry) {
      return {
        status: "error",
        error: "这条操作已超出可撤销范围",
        errorKind: "invalid",
      };
    }
    const latest = latestAvailableTimelineMediaEditUndo({
      storyId: input.storyId,
      userId: input.userId,
      editorSessionEpoch: entry.editorSessionEpoch,
    });
    if (entry.status !== "available" || latest !== entry) {
      return {
        status: "error",
        error: "只能撤销当前最新的字幕操作",
        errorKind: "invalid",
      };
    }
    const envelope = await loadOwnedStoryTimelineEnvelope({
      storyId: input.storyId,
      userId: input.userId,
    });
    if (!envelope || envelope.version !== entry.afterTimelineVersion) {
      return {
        status: "error",
        error: "时间线已变化，无法撤销这条字幕操作",
        errorKind: "conflict",
      };
    }
    try {
      // A media command can touch the subtitle slice, the audio slice, or both
      // (a speech-binding command). Restore every media slice from the
      // pre-command snapshot; a key absent from `beforeExtensions` clears.
      const restoredSlices: Record<string, unknown> = {
        [SUBTITLE_SLICE_KEY]:
          entry.beforeExtensions[SUBTITLE_SLICE_KEY] ?? undefined,
        [AUDIO_SLICE_KEY]: entry.beforeExtensions[AUDIO_SLICE_KEY] ?? undefined,
      };
      const saved = await saveStoryTimelineExtensionCas({
        storyId: input.storyId,
        userId: input.userId,
        expectedVersion: entry.afterTimelineVersion,
        currentItems: envelope.items,
        extensions: restoredSlices,
      });
      consumeTimelineMediaEditUndo(entry, saved.version);
      rebaseLatestTimelineMediaEditUndoAfterVersion({
        storyId: input.storyId,
        userId: input.userId,
        editorSessionEpoch: entry.editorSessionEpoch,
        afterTimelineVersion: saved.version,
      });
      return { status: "ok", timelineVersion: saved.version, changed: true };
    } catch (error) {
      return {
        status: "error",
        error: error instanceof Error ? error.message : "撤销失败",
        errorKind: "conflict",
      };
    }
  });
}
