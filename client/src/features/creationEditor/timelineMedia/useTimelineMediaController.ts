import { registerSoundChatRunner } from "./soundChatBridge";
import { formatComputeQuote } from "@shared/computeMoney";
import { awaitMediaTask } from "@/lib/mediaTaskPolling";
/**
 * The single client entry point for subtitle (U3) and, later, audio (U9)
 * timeline-media commands.
 *
 * It owns selection, a pending/error surface, operation tracking and query
 * invalidation — never a copy of the document. Every command sends object
 * identity + intent with a fresh `operationId`; the server owns the version and
 * the CAS. On a real change it records one client undo slot (tagged `media`) so
 * a single Cmd+Z stack interleaves visual and media edits in operation order.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import {
  normalizeSubtitleState as normalizeSubtitleStateModel,
  resolveSubtitleCuesAtFrame as resolveSubtitleCuesAtFrameModel,
  type SubtitleCandidate as SubtitleCandidateModel,
  type SubtitleCue as SubtitleCueModel,
  type SubtitleMergeDirection as SubtitleMergeDirectionModel,
  type TimelineSubtitleState as TimelineSubtitleStateModel,
} from "@shared/timelineSubtitleModel";
import {
  normalizeAudioState as normalizeAudioStateModel,
  resolveAudioClipsAtFrame as resolveAudioClipsAtFrameModel,
  type ActiveAudioClip as ActiveAudioClipModel,
  type AudioTrackKind as AudioTrackKindModel,
  type TimelineAudioState as TimelineAudioStateModel,
} from "@shared/timelineAudioModel";
import {
  recordTimelineCommandUndo,
  trackCreationEditorOperation,
} from "../timelineUndoStore";
import { isPersistedStoryId } from "@shared/persistedStoryId";
import type { VideoMediaVersionBinding } from "./VideoMediaVersionSelect";

export type MediaCommandResult =
  | {
      status: "ok";
      changed: boolean;
      timelineVersion: number;
      receipt?: unknown;
    }
  | { status: "error"; error: string; errorKind: "conflict" | "invalid" };

/**
 * Pure reducer for a timeline-media command result. Kept out of the hook so it
 * can be unit-tested without a React renderer: a real change records exactly
 * one client undo slot tagged `media` and triggers a refetch; a no-op records
 * nothing; an error is surfaced and nothing is recorded.
 */
export async function handleMediaCommandResult(
  storyId: number,
  result: MediaCommandResult,
  deps: {
    recordUndo: (storyId: number, receipt: unknown) => void;
    onChanged: () => Promise<unknown> | unknown;
    setError: (message: string) => void;
  }
): Promise<{ recorded: boolean; refetched: boolean; error: string | null }> {
  if (result.status !== "ok") {
    deps.setError(result.error);
    return { recorded: false, refetched: false, error: result.error };
  }
  if (!result.changed) {
    return { recorded: false, refetched: false, error: null };
  }
  if (!result.receipt) {
    const error = "媒体操作缺少可撤销回执，请刷新后重试";
    deps.setError(error);
    await deps.onChanged();
    return { recorded: false, refetched: true, error };
  }
  deps.recordUndo(storyId, result.receipt);
  await deps.onChanged();
  return { recorded: true, refetched: true, error: null };
}

export type TimelineMediaControllerInput = {
  storyId: number | null;
  editorSessionEpoch: string;
  /** Raw `timeline.extensions` from the story material query. */
  extensions: Record<string, unknown> | undefined;
  /** Called after any command that actually changed the document. */
  onChanged: () => Promise<unknown> | unknown;
};

export type TimelineNarrationCandidate = {
  assetId: number;
  subtitleCueId: string;
  textRevision: number;
  bindingId: string;
  provider: string;
  voice: string;
  durationFrames: number;
  audioUrl: string;
  requestedAt: number;
  adopted: boolean;
  adoptable: boolean;
  unavailableReason?: string;
};

export type TimelineAudioAssetLibraryItem = {
  id: number;
  displayName: string;
  mediaKind: "narration" | "music" | "ambience" | "sfx" | "source" | "unknown";
  durationFrames: number;
  createdAt: string | Date;
  referenced: boolean;
  audioUrl: string;
};

export type TimelineGeneratedAudioKind = "music" | "ambience" | "sfx";

export type TimelineMediaController = {
  mediaVersions: VideoMediaVersionBinding;
  /** The persisted slice is authoritative even when it contains no cues. */
  subtitleSlicePresent: boolean;
  subtitleState: TimelineSubtitleStateModel;
  cues: SubtitleCueModel[];
  selectedCueId: string | null;
  selectCue: (cueId: string | null) => void;
  activeCuesAtFrame: (frame: number) => SubtitleCueModel[];
  pending: boolean;
  lastError: string | null;
  clearError: () => void;
  initializeSubtitles: (candidates: SubtitleCandidateModel[]) => Promise<void>;
  syncSubtitlesFromSource: (input?: {
    chapterId?: number;
    mode?: "initialize" | "replace";
  }) => Promise<void>;
  editSubtitleText: (input: {
    cueId: string;
    text: string;
    expectedTextRevision: number;
  }) => Promise<boolean>;
  moveSubtitleCue: (input: {
    cueId: string;
    toStartFrame: number;
  }) => Promise<void>;
  trimSubtitleCue: (input: {
    cueId: string;
    edge: "start" | "end";
    toFrame: number;
  }) => Promise<void>;
  splitSubtitleCue: (input: {
    cueId: string;
    splitFrame: number;
    caretIndex: number;
    expectedTextRevision: number;
  }) => Promise<void>;
  mergeSubtitleCue: (input: {
    cueId: string;
    direction: SubtitleMergeDirectionModel;
  }) => Promise<void>;
  deleteSubtitleCue: (cueId: string) => Promise<void>;

  // ── Audio (U9) ──────────────────────────────────────────────────────
  /** The persisted slice is authoritative even when all five tracks are empty. */
  audioSlicePresent: boolean;
  audioState: TimelineAudioStateModel;
  selectedAudioClipId: string | null;
  selectAudioClip: (clipId: string | null) => void;
  activeAudioAtFrame: (frame: number) => ActiveAudioClipModel[];
  importLocalAudio: (input: {
    kind: "music" | "ambience" | "sfx";
    trackId?: string;
    file: File;
    timelineStartFrame: number;
  }) => Promise<boolean>;
  insertAudioClip: (input: {
    kind: AudioTrackKindModel;
    trackId?: string;
    assetId: number;
    timelineStartFrame: number;
    sourceInFrame?: number;
    sourceOutFrame?: number;
    gain?: number;
    linkedVisualSourceId?: string;
  }) => Promise<void>;
  moveAudioClip: (input: {
    clipId: string;
    toStartFrame: number;
    toTrackId?: string;
  }) => Promise<void>;
  trimAudioClip: (input: {
    clipId: string;
    edge: "start" | "end";
    deltaFrames: number;
  }) => Promise<void>;
  deleteAudioClip: (clipId: string) => Promise<void>;
  splitAudioClip: (input: { clipId: string; atFrame: number }) => Promise<void>;
  reclassifyAudioClip: (input: {
    clipId: string;
    toKind: AudioTrackKindModel;
    toTrackId?: string;
    speakerId?: string;
    speakerLabel?: string;
  }) => Promise<void>;
  setAudioClipGain: (input: { clipId: string; gain: number }) => Promise<void>;
  setAudioClipMuted: (input: {
    clipId: string;
    muted: boolean;
  }) => Promise<void>;
  adjustAudioRange: (input: {
    trackId: string;
    clipId?: string;
    range: import("@shared/timelineAudioEditScope").AudioMixRange;
    startFrame: number;
    endFrame?: number;
    mixOperation: import("@shared/timelineAudioEditScope").AudioMixOperation;
  }) => Promise<boolean>;
  setAudioClipFade: (input: {
    clipId: string;
    fadeInFrames?: number;
    fadeOutFrames?: number;
  }) => Promise<void>;
  setAudioTrackMuted: (input: {
    kind: AudioTrackKindModel;
    trackId?: string;
    muted: boolean;
  }) => Promise<void>;
  setAudioTrackGain: (input: {
    kind: AudioTrackKindModel;
    trackId?: string;
    gain: number;
  }) => Promise<void>;
  addMusicTrack: (input?: { label?: string }) => Promise<void>;
  removeMusicTrack: (trackId: string) => Promise<void>;
  bindSpeech: (input: {
    subtitleCueId: string;
    narrationClipId: string;
  }) => Promise<void>;
  unbindSpeech: (bindingId: string) => Promise<void>;
  moveBoundSpeech: (input: {
    bindingId: string;
    deltaFrames: number;
  }) => Promise<void>;
  generateSceneAudio: (input: {
    kind: TimelineGeneratedAudioKind;
    targetFrame: number;
    scope?: "clip" | "shot" | "from-shot" | "story";
    windowDurationFrames?: number;
    replaceClipId?: string;
    trackId?: string;
    intent?: string;
    reviewQuote: (summary: string) => Promise<boolean>;
  }) => Promise<boolean>;

  // ── Narration candidates (U5) ─────────────────────────────────────
  narrationCandidates: TimelineNarrationCandidate[];
  audioAssets: TimelineAudioAssetLibraryItem[];
  discardAudioAsset: (assetId: number) => Promise<boolean>;
  generateNarration: (subtitleCueId: string) => Promise<boolean>;
  adoptNarrationCandidate: (input: {
    subtitleCueId: string;
    candidateAssetId: number;
    expectedTextRevision: number;
  }) => Promise<void>;
  discardNarrationCandidate: (candidateAssetId: number) => Promise<boolean>;
};

function newOperationId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function readAudioFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("读取音频失败"));
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      const separator = value.indexOf(",");
      if (separator < 0) reject(new Error("音频编码失败"));
      else resolve(value.slice(separator + 1));
    };
    reader.readAsDataURL(file);
  });
}

const NO_NARRATION_CANDIDATES: TimelineNarrationCandidate[] = [];
const NO_AUDIO_ASSETS: TimelineAudioAssetLibraryItem[] = [];

/**
 * 这些函数的结果取决于状态(字幕/音频文档)，它们在 live 控制器里已经按真实依赖
 * 做了 useCallback，身份只在状态变化时才变，所以原样透传，保证下游 useMemo 能感知变化。
 */
const PASSTHROUGH_MEMBERS: ReadonlySet<string> = new Set([
  "activeCuesAtFrame",
  "activeAudioAtFrame",
  "selectCue",
  "selectAudioClip",
  "clearError",
]);

/**
 * 对外返回引用稳定的控制器：react-query 的 mutation 对象每次渲染都换身份，
 * live 控制器里几十个 useCallback 因此每次渲染都是新函数，导致依赖它的整块
 * 分镜板在每次播放头提交时整体重渲染。这里让命令函数委托给“最新的 live 控制器”，
 * 自身身份保持不变；数据字段只在值真正变化时才产生新对象。
 */
export function useTimelineMediaController(
  input: TimelineMediaControllerInput
): TimelineMediaController {
  const live = useLiveTimelineMediaController(input);
  const liveRef = useRef(live);
  liveRef.current = live;
  const wrappersRef = useRef(new Map<string, (...args: unknown[]) => unknown>());

  const mediaVersions = useMemo<VideoMediaVersionBinding>(
    () => ({
      history: live.mediaVersions.history,
      pending: live.mediaVersions.pending,
      onRestore: (...args) => liveRef.current.mediaVersions.onRestore(...args),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live.mediaVersions.history, live.mediaVersions.pending]
  );

  const entries = Object.entries(live).filter(([key]) => key !== "mediaVersions");
  const dataDeps = entries.map(([key, value]) =>
    typeof value === "function" && !PASSTHROUGH_MEMBERS.has(key) ? null : value
  );
  return useMemo(() => {
    const stable: Record<string, unknown> = { mediaVersions };
    for (const [key, value] of entries) {
      if (typeof value !== "function" || PASSTHROUGH_MEMBERS.has(key)) {
        stable[key] = value;
        continue;
      }
      let wrapper = wrappersRef.current.get(key);
      if (!wrapper) {
        wrapper = (...args: unknown[]) =>
          (liveRef.current as unknown as Record<string, (...a: unknown[]) => unknown>)[key](...args);
        wrappersRef.current.set(key, wrapper);
      }
      stable[key] = wrapper;
    }
    return stable as unknown as TimelineMediaController;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaVersions, ...dataDeps]);
}

function useLiveTimelineMediaController(
  input: TimelineMediaControllerInput
): TimelineMediaController {
  const { storyId, editorSessionEpoch, extensions, onChanged } = input;
  const subtitleSlicePresent = Object.prototype.hasOwnProperty.call(
    extensions ?? {},
    "subtitleTracks"
  );
  const audioSlicePresent = Object.prototype.hasOwnProperty.call(
    extensions ?? {},
    "audioTracks"
  );

  const subtitleState = useMemo<TimelineSubtitleStateModel>(
    () => normalizeSubtitleStateModel(extensions?.subtitleTracks),
    [extensions]
  );
  const cues = useMemo(
    () => subtitleState.tracks.flatMap(track => track.cues),
    [subtitleState]
  );
  const audioState = useMemo<TimelineAudioStateModel>(
    () => normalizeAudioStateModel(extensions?.audioTracks),
    [extensions]
  );

  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [selectedAudioClipId, setSelectedAudioClipId] = useState<string | null>(
    null
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const renderedSessionKey = `${storyId ?? "none"}:${editorSessionEpoch}`;
  const sessionKeyRef = useRef(renderedSessionKey);
  sessionKeyRef.current = renderedSessionKey;

  useEffect(() => {
    setSelectedCueId(null);
    setSelectedAudioClipId(null);
    setPendingCount(0);
    setLastError(null);
  }, [renderedSessionKey]);

  const initMut = trpc.timelineMedia.initializeSubtitles.useMutation();
  const syncSubtitlesMut = trpc.timelineMedia.syncSubtitlesFromSource.useMutation();
  const editMut = trpc.timelineMedia.editSubtitleText.useMutation();
  const moveMut = trpc.timelineMedia.moveSubtitleCue.useMutation();
  const trimMut = trpc.timelineMedia.trimSubtitleCue.useMutation();
  const splitMut = trpc.timelineMedia.splitSubtitleCue.useMutation();
  const mergeMut = trpc.timelineMedia.mergeSubtitleCue.useMutation();
  const deleteMut = trpc.timelineMedia.deleteSubtitleCue.useMutation();
  const audioInsertMut = trpc.timelineMedia.insertAudioClip.useMutation();
  const addMusicTrackMut = trpc.timelineMedia.addMusicTrack.useMutation();
  const removeMusicTrackMut = trpc.timelineMedia.removeMusicTrack.useMutation();
  const audioImportMut = trpc.timelineMedia.importLocalAudio.useMutation();
  const audioMoveMut = trpc.timelineMedia.moveAudioClip.useMutation();
  const audioTrimMut = trpc.timelineMedia.trimAudioClip.useMutation();
  const audioSplitMut = trpc.timelineMedia.splitAudioClip.useMutation();
  const audioDeleteMut = trpc.timelineMedia.deleteAudioClip.useMutation();
  const audioReclassifyMut =
    trpc.timelineMedia.reclassifyAudioClip.useMutation();
  const audioGainMut = trpc.timelineMedia.setAudioClipGain.useMutation();
  const audioMutedMut = trpc.timelineMedia.setAudioClipMuted.useMutation();
  const audioAdjustRangeMut = trpc.timelineMedia.adjustAudioRange.useMutation();
  const audioFadeMut = trpc.timelineMedia.setAudioClipFade.useMutation();
  const audioTrackMutedMut =
    trpc.timelineMedia.setAudioTrackMuted.useMutation();
  const audioTrackGainMut = trpc.timelineMedia.setAudioTrackGain.useMutation();
  const bindSpeechMut = trpc.timelineMedia.bindSpeech.useMutation();
  const unbindSpeechMut = trpc.timelineMedia.unbindSpeech.useMutation();
  const moveBoundSpeechMut = trpc.timelineMedia.moveBoundSpeech.useMutation();
  const quoteSceneAudioMut = trpc.timelineMedia.quoteSceneAudio.useMutation();
  const mediaTaskUtils = trpc.useUtils();
  const fetchMediaTask = (mediaTaskId: string) =>
    mediaTaskUtils.timelineMedia.mediaTaskStatus.fetch({ mediaTaskId }, { staleTime: 0 });
  const generateSceneAudioMut =
    trpc.timelineMedia.generateSceneAudio.useMutation();
  const quoteNarrationMut = trpc.timelineMedia.quoteNarration.useMutation();
  const generateNarrationMut =
    trpc.timelineMedia.generateNarrationCandidate.useMutation();
  const adoptNarrationMut =
    trpc.timelineMedia.adoptNarrationCandidate.useMutation();
  const discardNarrationMut =
    trpc.timelineMedia.discardNarrationCandidate.useMutation();
  const narrationCandidatesQuery =
    trpc.timelineMedia.narrationCandidates.useQuery(
      { storyId: storyId ?? 0 },
      { enabled: isPersistedStoryId(storyId) }
    );
  const audioAssetsQuery = trpc.timelineMedia.audioAssetLibrary.useQuery(
    { storyId: storyId ?? 0 },
    { enabled: isPersistedStoryId(storyId) }
  );
  const discardAudioAssetMut = trpc.timelineMedia.discardAudioAsset.useMutation();
  const soundChatMut = trpc.timelineMedia.editSoundFromChat.useMutation();
  const restoreVersionMut = trpc.timelineMedia.restoreVersion.useMutation();
  const versionsQuery = trpc.timelineMedia.versions.useQuery(
    { storyId: storyId ?? 0 },
    { enabled: isPersistedStoryId(storyId) }
  );
  useEffect(() => {
    if (isPersistedStoryId(storyId)) {
      void mediaTaskUtils.timelineMedia.versions.invalidate({ storyId });
    }
  }, [storyId, extensions, mediaTaskUtils]);

  const runForResult = useCallback(
    async (call: () => Promise<MediaCommandResult>): Promise<boolean> => {
      if (storyId == null) {
        setLastError("故事尚未加载，无法编辑时间线媒体");
        return false;
      }
      setPendingCount(count => count + 1);
      setLastError(null);
      const commandSessionKey = renderedSessionKey;
      try {
        const result = await trackCreationEditorOperation(storyId, call());
        if (sessionKeyRef.current !== commandSessionKey) return false;
        const outcome = await handleMediaCommandResult(storyId, result, {
          recordUndo: (id, receipt) =>
            recordTimelineCommandUndo(
              id,
              receipt as Parameters<typeof recordTimelineCommandUndo>[1],
              "media"
            ),
          onChanged,
          setError: setLastError,
        });
        return outcome.error == null;
      } catch (error) {
        if (sessionKeyRef.current !== commandSessionKey) return false;
        setLastError(error instanceof Error ? error.message : "媒体操作失败");
        return false;
      } finally {
        if (sessionKeyRef.current === commandSessionKey) {
          setPendingCount(count => Math.max(0, count - 1));
        }
      }
    },
    [storyId, onChanged, renderedSessionKey]
  );
  const run = useCallback(
    async (call: () => Promise<MediaCommandResult>): Promise<void> => {
      await runForResult(call);
    },
    [runForResult]
  );

  const operation = useCallback(
    () => ({ editorSessionEpoch, operationId: newOperationId() }),
    [editorSessionEpoch]
  );

  useEffect(() => {
    if (!isPersistedStoryId(storyId)) return;
    return registerSoundChatRunner(storyId, async (instruction, intent) => {
      let result: MediaCommandResult | undefined;
      const succeeded = await runForResult(async () => {
        result = await soundChatMut.mutateAsync({ storyId, instruction, operation: operation() });
        return result;
      });
      if (intent.type === "add-music-track") {
        return {
          handled: true,
          reply: succeeded
            ? "已免费新增一条音乐剪辑栏（音乐轨），可在时间线里叠加配乐并独立控制音量与静音，实时播放与导出都会同时混音；也可以说“撤销”。"
            : result?.status === "error"
              ? `新增音乐轨未完成：${result.error}`
              : "新增音乐轨未完成，请稍后重试。",
        };
      }
      if (intent.type === "flow-speech") {
        return {
          handled: true,
          reply: succeeded
            ? result?.status === "ok" && result.changed
              ? intent.flowContinuous
                ? "已免费整理人声与字幕组：将人声与对应字幕精确对齐并压缩机械停顿，跨视频切点自然连贯；也可以说“撤销”。"
                : "已免费将字幕与真实人声起止对齐并绑定成组；也可以说“撤销”。"
              : "当前人声与字幕已经对齐连贯，无需修改。"
            : result?.status === "error"
              ? `人声与字幕对齐未完成：${result.error}`
              : "人声与字幕对齐未完成，请稍后重试。",
        };
      }
      if (intent.type === "align-sfx-video") {
        return {
          handled: true,
          reply: succeeded
            ? result?.status === "ok" && result.changed
              ? "已免费将音效绑定到对应视频镜头并收口对齐，后续移动、裁剪、拆分或删除视频时会同步联动；也可以说“撤销”。"
              : "当前音效已与对应视频镜头对齐，无需修改。"
            : result?.status === "error"
              ? `音效与视频对齐未完成：${result.error}`
              : "音效与视频对齐未完成，请稍后重试。",
        };
      }
      return { handled: true, reply: succeeded
        ? result?.status === "ok" && result.changed
          ? "已调整当前视频的声音，保存了新的声音子版本；旧版本可以在版本菜单恢复，也可以说“撤销”。"
          : "当前声音已经是这个设置，无需新增版本。"
        : result?.status === "error" ? `声音未修改：${result.error}` : "声音修改未完成，请稍后重试。" };
    });
  }, [storyId, runForResult, operation, soundChatMut.mutateAsync]);

  return {
    mediaVersions: {
      history: versionsQuery.data,
      pending: pendingCount > 0 || versionsQuery.isFetching,
      onRestore: async (kind, versionId) => {
        const restored = await runForResult(() => restoreVersionMut.mutateAsync({
          storyId: storyId as number, operation: operation(), kind, versionId,
          expectedCurrentId: versionsQuery.data?.current[kind] ?? null,
        }));
        if (sessionKeyRef.current !== renderedSessionKey) return;
        if (restored) { setSelectedCueId(null); setSelectedAudioClipId(null); }
        await mediaTaskUtils.timelineMedia.versions.invalidate({ storyId: storyId as number });
      },
    },
    subtitleSlicePresent,
    subtitleState,
    cues,
    selectedCueId,
    selectCue: useCallback((cueId: string | null) => {
      setSelectedCueId(cueId);
      if (cueId) setSelectedAudioClipId(null);
    }, []),
    activeCuesAtFrame: useCallback(
      (frame: number) => resolveSubtitleCuesAtFrameModel(subtitleState, frame),
      [subtitleState]
    ),
    pending: pendingCount > 0,
    lastError: lastError ?? versionsQuery.error?.message ?? null,
    clearError: useCallback(() => setLastError(null), []),
    initializeSubtitles: useCallback(
      (candidates: SubtitleCandidateModel[]) =>
        run(() =>
          initMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            candidates,
          })
        ),
      [run, initMut, storyId, operation]
    ),
    syncSubtitlesFromSource: useCallback(
      (inputArgs?: { chapterId?: number; mode?: "initialize" | "replace" }) =>
        run(() =>
          syncSubtitlesMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...(inputArgs?.chapterId === undefined
              ? {}
              : { chapterId: inputArgs.chapterId }),
            ...(inputArgs?.mode === undefined ? {} : { mode: inputArgs.mode }),
          })
        ),
      [run, syncSubtitlesMut, storyId, operation]
    ),
    editSubtitleText: useCallback(
      inputArgs =>
        runForResult(() =>
          editMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [runForResult, editMut, storyId, operation]
    ),
    moveSubtitleCue: useCallback(
      inputArgs =>
        run(() =>
          moveMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, moveMut, storyId, operation]
    ),
    trimSubtitleCue: useCallback(
      inputArgs =>
        run(() =>
          trimMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, trimMut, storyId, operation]
    ),
    splitSubtitleCue: useCallback(
      inputArgs =>
        run(() =>
          splitMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, splitMut, storyId, operation]
    ),
    mergeSubtitleCue: useCallback(
      inputArgs =>
        run(() =>
          mergeMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, mergeMut, storyId, operation]
    ),
    deleteSubtitleCue: useCallback(
      (cueId: string) =>
        run(() =>
          deleteMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            cueId,
          })
        ),
      [run, deleteMut, storyId, operation]
    ),

    audioSlicePresent,
    audioState,
    selectedAudioClipId,
    selectAudioClip: useCallback((clipId: string | null) => {
      setSelectedAudioClipId(clipId);
      if (clipId) setSelectedCueId(null);
    }, []),
    activeAudioAtFrame: useCallback(
      (frame: number) => resolveAudioClipsAtFrameModel(audioState, frame),
      [audioState]
    ),
    importLocalAudio: useCallback(
      async inputArgs => {
        if (storyId == null) {
          setLastError("故事尚未加载，无法导入音频");
          return false;
        }
        setPendingCount(count => count + 1);
        setLastError(null);
        const commandSessionKey = renderedSessionKey;
        try {
          const imported = await audioImportMut.mutateAsync({
            storyId,
            operation: operation(),
            fileName: inputArgs.file.name,
            mimeType: inputArgs.file.type || undefined,
            fileBase64: await readAudioFileBase64(inputArgs.file),
            mediaKind: inputArgs.kind,
          });
          if (imported.status !== "ok") {
            if (sessionKeyRef.current === commandSessionKey) {
              setLastError(imported.error);
            }
            return false;
          }
          const result = await trackCreationEditorOperation(
            storyId,
            audioInsertMut.mutateAsync({
              storyId,
              operation: operation(),
              kind: inputArgs.kind,
              ...(inputArgs.trackId ? { trackId: inputArgs.trackId } : {}),
              assetId: imported.assetId,
              timelineStartFrame: inputArgs.timelineStartFrame,
            })
          );
          if (sessionKeyRef.current !== commandSessionKey) return false;
          const outcome = await handleMediaCommandResult(storyId, result, {
            recordUndo: (id, receipt) =>
              recordTimelineCommandUndo(
                id,
                receipt as Parameters<typeof recordTimelineCommandUndo>[1],
                "media"
              ),
            onChanged,
            setError: setLastError,
          });
          return outcome.error == null;
        } catch (error) {
          if (sessionKeyRef.current !== commandSessionKey) return false;
          setLastError(error instanceof Error ? error.message : "音频导入失败");
          return false;
        } finally {
          if (sessionKeyRef.current === commandSessionKey) {
            setPendingCount(count => Math.max(0, count - 1));
          }
        }
      },
      [
        audioImportMut,
        audioInsertMut,
        onChanged,
        operation,
        renderedSessionKey,
        storyId,
      ]
    ),
    insertAudioClip: useCallback(
      inputArgs =>
        run(() =>
          audioInsertMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, audioInsertMut, storyId, operation]
    ),
    moveAudioClip: useCallback(
      inputArgs =>
        run(() =>
          audioMoveMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, audioMoveMut, storyId, operation]
    ),
    trimAudioClip: useCallback(
      inputArgs =>
        run(() =>
          audioTrimMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, audioTrimMut, storyId, operation]
    ),
    deleteAudioClip: useCallback(
      (clipId: string) =>
        run(() =>
          audioDeleteMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            clipId,
          })
        ),
      [run, audioDeleteMut, storyId, operation]
    ),
    splitAudioClip: useCallback(
      args => run(() => audioSplitMut.mutateAsync({ storyId: storyId as number, operation: operation(), ...args })),
      [run, audioSplitMut, storyId, operation]
    ),
    reclassifyAudioClip: useCallback(
      inputArgs =>
        run(() =>
          audioReclassifyMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, audioReclassifyMut, storyId, operation]
    ),
    setAudioClipGain: useCallback(
      inputArgs =>
        run(() =>
          audioGainMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, audioGainMut, storyId, operation]
    ),
    setAudioClipMuted: useCallback(
      inputArgs =>
        run(() =>
          audioMutedMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, audioMutedMut, storyId, operation]
    ),
    adjustAudioRange: useCallback(
      inputArgs =>
        runForResult(() =>
          audioAdjustRangeMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [runForResult, audioAdjustRangeMut, storyId, operation]
    ),
    setAudioClipFade: useCallback(
      inputArgs =>
        run(() =>
          audioFadeMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, audioFadeMut, storyId, operation]
    ),
    setAudioTrackMuted: useCallback(
      inputArgs =>
        run(() =>
          audioTrackMutedMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, audioTrackMutedMut, storyId, operation]
    ),
    setAudioTrackGain: useCallback(
      inputArgs =>
        run(() =>
          audioTrackGainMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, audioTrackGainMut, storyId, operation]
    ),
    addMusicTrack: useCallback(
      (inputArgs?: { label?: string }) =>
        run(() =>
          addMusicTrackMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...(inputArgs?.label ? { label: inputArgs.label } : {}),
          })
        ),
      [run, addMusicTrackMut, storyId, operation]
    ),
    removeMusicTrack: useCallback(
      (trackId: string) =>
        run(() =>
          removeMusicTrackMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            trackId,
          })
        ),
      [run, removeMusicTrackMut, storyId, operation]
    ),
    bindSpeech: useCallback(
      inputArgs =>
        run(() =>
          bindSpeechMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, bindSpeechMut, storyId, operation]
    ),
    unbindSpeech: useCallback(
      (bindingId: string) =>
        run(() =>
          unbindSpeechMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            bindingId,
          })
        ),
      [run, unbindSpeechMut, storyId, operation]
    ),
    moveBoundSpeech: useCallback(
      inputArgs =>
        run(() =>
          moveBoundSpeechMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        ),
      [run, moveBoundSpeechMut, storyId, operation]
    ),
    generateSceneAudio: useCallback(
      async inputArgs => {
        if (storyId == null) {
          setLastError("故事尚未加载，无法生成声音");
          return false;
        }
        setPendingCount(count => count + 1);
        setLastError(null);
        const commandSessionKey = renderedSessionKey;
        try {
          const quote = await quoteSceneAudioMut.mutateAsync({
            storyId,
            kind: inputArgs.kind,
            targetFrame: inputArgs.targetFrame,
            scope: inputArgs.scope ?? "shot",
            ...(inputArgs.windowDurationFrames !== undefined
              ? { windowDurationFrames: inputArgs.windowDurationFrames }
              : {}),
            ...(inputArgs.replaceClipId
              ? { replaceClipId: inputArgs.replaceClipId }
              : {}),
            ...(inputArgs.trackId ? { trackId: inputArgs.trackId } : {}),
            intent: inputArgs.intent,
          });
          if (sessionKeyRef.current !== commandSessionKey) return false;
          const kindLabel =
            inputArgs.kind === "music"
              ? "音乐"
              : inputArgs.kind === "ambience"
                ? "环境声"
                : "音效";
          const startSec = quote.context.startFrame / 30;
          const endSec =
            (quote.context.startFrame + quote.context.durationFrames) / 30;
          const shotRange =
            quote.context.shotNo === quote.context.endShotNo
              ? `SH${String(quote.context.shotNo).padStart(2, "0")}`
              : `SH${String(quote.context.shotNo).padStart(2, "0")}–SH${String(quote.context.endShotNo).padStart(2, "0")}`;
          // 报价里同时显示渲染依据：台词、前后镜音乐衔接、全片位置。
          const basisLines = [
            quote.context.dialogue ? `台词与旁白：${quote.context.dialogue}` : "",
            quote.context.previousShotMusic ? `前一镜音乐：${quote.context.previousShotMusic}` : "",
            quote.context.nextShotMusic ? `后一镜音乐：${quote.context.nextShotMusic}` : "",
            quote.context.filmPosition ? `全片位置：${quote.context.filmPosition}` : "",
          ].filter(Boolean);
          const accepted = await inputArgs.reviewQuote(
            [
              `${shotRange} · ${startSec.toFixed(1)}–${endSec.toFixed(1)} 秒`,
              `${kindLabel} · ${quote.provider} / ${quote.model}`,
              ...(inputArgs.replaceClipId
                ? ["确认后将原位替换该声音片段（旧版仍保留在仓库）"]
                : []),
              ...(basisLines.length ? ["渲染依据：", ...basisLines] : []),
              `预计最高 ${formatComputeQuote(quote.estimatedCny)}`,
            ].join("\n")
          );
          if (!accepted || sessionKeyRef.current !== commandSessionKey) return false;
          const operationRef = operation();
          const result = await trackCreationEditorOperation(
            storyId,
            generateSceneAudioMut
              .mutateAsync({
                storyId,
                operation: operationRef,
                quoteToken: quote.quoteToken,
              })
              .then(first => awaitMediaTask(first, fetchMediaTask))
          );
          if (sessionKeyRef.current !== commandSessionKey) return false;
          if (result.status !== "ready") {
            setLastError(result.message);
            return false;
          }
          if (!result.timeline) { await audioAssetsQuery.refetch(); return true; }
          const outcome = await handleMediaCommandResult(
            storyId,
            result.timeline,
            {
              recordUndo: (id, receipt) =>
                recordTimelineCommandUndo(
                  id,
                  receipt as Parameters<typeof recordTimelineCommandUndo>[1],
                  "media"
                ),
              onChanged,
              setError: setLastError,
            }
          );
          await audioAssetsQuery.refetch();
          return outcome.error == null;
        } catch (error) {
          if (sessionKeyRef.current !== commandSessionKey) return false;
          setLastError(error instanceof Error ? error.message : "声音生成失败");
          return false;
        } finally {
          if (sessionKeyRef.current === commandSessionKey) {
            setPendingCount(count => Math.max(0, count - 1));
          }
        }
      },
      [
        generateSceneAudioMut,
        audioAssetsQuery,
        onChanged,
        operation,
        quoteSceneAudioMut,
        renderedSessionKey,
        storyId,
      ]
    ),
    narrationCandidates: narrationCandidatesQuery.data ?? NO_NARRATION_CANDIDATES,
    audioAssets: audioAssetsQuery.data ?? NO_AUDIO_ASSETS,
    discardAudioAsset: useCallback(async assetId => {
      if (storyId == null) return false;
      setPendingCount(count => count + 1);
      setLastError(null);
      try {
        const result = await discardAudioAssetMut.mutateAsync({ storyId, operation: operation(), assetId });
        if (result.status !== "ok") {
          setLastError(result.message);
          return false;
        }
        await audioAssetsQuery.refetch();
        return true;
      } catch (error) {
        setLastError(error instanceof Error ? error.message : "删除声音素材失败");
        return false;
      } finally {
        setPendingCount(count => Math.max(0, count - 1));
      }
    }, [audioAssetsQuery, discardAudioAssetMut, operation, storyId]),
    generateNarration: useCallback(
      async (subtitleCueId: string) => {
        if (storyId == null) {
          setLastError("故事尚未加载，无法生成旁白");
          return false;
        }
        setPendingCount(count => count + 1);
        setLastError(null);
        const commandSessionKey = renderedSessionKey;
        try {
          const quote = await quoteNarrationMut.mutateAsync({
            storyId,
            subtitleCueId,
          });
          if (sessionKeyRef.current !== commandSessionKey) return false;
          const accepted = window.confirm(
            `将按当前字幕生成一份旁白候选，预计最高 ${formatComputeQuote(quote.estimatedCny)}。候选不会自动替换时间线，是否继续？`
          );
          if (!accepted) return false;
          const result = await awaitMediaTask(
            await generateNarrationMut.mutateAsync({
              storyId,
              subtitleCueId,
              operation: operation(),
              quoteToken: quote.quoteToken,
            }),
            fetchMediaTask
          );
          if (sessionKeyRef.current !== commandSessionKey) return false;
          if (result.status !== "candidate-ready") {
            setLastError(result.message);
            return false;
          }
          await narrationCandidatesQuery.refetch();
          return true;
        } catch (error) {
          if (sessionKeyRef.current !== commandSessionKey) return false;
          setLastError(error instanceof Error ? error.message : "旁白生成失败");
          return false;
        } finally {
          if (sessionKeyRef.current === commandSessionKey) {
            setPendingCount(count => Math.max(0, count - 1));
          }
        }
      },
      [
        generateNarrationMut,
        narrationCandidatesQuery,
        operation,
        quoteNarrationMut,
        renderedSessionKey,
        storyId,
      ]
    ),
    adoptNarrationCandidate: useCallback(
      async inputArgs => {
        await run(() =>
          adoptNarrationMut.mutateAsync({
            storyId: storyId as number,
            operation: operation(),
            ...inputArgs,
          })
        );
        await narrationCandidatesQuery.refetch();
      },
      [run, adoptNarrationMut, storyId, operation, narrationCandidatesQuery]
    ),
    discardNarrationCandidate: useCallback(
      async candidateAssetId => {
        if (storyId == null) return false;
        setPendingCount(count => count + 1);
        setLastError(null);
        const commandSessionKey = renderedSessionKey;
        try {
          const result = await discardNarrationMut.mutateAsync({
            storyId,
            operation: operation(),
            candidateAssetId,
          });
          if (sessionKeyRef.current !== commandSessionKey) return false;
          if (result.status !== "ok") {
            setLastError(result.message);
            return false;
          }
          await narrationCandidatesQuery.refetch();
          return true;
        } catch (error) {
          if (sessionKeyRef.current !== commandSessionKey) return false;
          setLastError(
            error instanceof Error ? error.message : "删除旁白候选失败"
          );
          return false;
        } finally {
          if (sessionKeyRef.current === commandSessionKey) {
            setPendingCount(count => Math.max(0, count - 1));
          }
        }
      },
      [
        discardNarrationMut,
        narrationCandidatesQuery,
        operation,
        renderedSessionKey,
        storyId,
      ]
    ),
  };
}
