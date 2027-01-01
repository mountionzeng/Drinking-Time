import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import {
  SCREEN_TEXT_TRACK_ID,
  subtitleMergeAvailability,
  subtitleSplitAvailability,
  type SubtitleCue,
  type TimelineSubtitleState,
} from "@shared/timelineSubtitleModel";
import {
  formatTimelineSecond,
  resolveAudioInlineAction,
  type AudioMixOperation,
  type AudioMixRange,
} from "@shared/timelineAudioEditScope";
import {
  audioClipEndFrame,
  audioTrackId,
  type AudioClip,
  type AudioTrack,
} from "@shared/timelineAudioModel";
import type { AddTimelineMediaOptions } from "../timelineMedia/AddTimelineMediaMenu";
import type { VisualObjectCommand } from "@shared/visualObjectCapabilities";
import type { VisualObjectRef } from "@shared/visualObject";
import { effectiveItemVisualLayer } from "@shared/timelineLayout";
import {
  findVisualGapAtPlayhead,
  type PlayheadVisualGap,
  type TimelineVisualGapKind,
} from "@shared/timelineVisualGaps";
import {
  resolveSelectedVideoPlaybackRate,
  resolveSelectedVideoReverse,
} from "../timelineVideoSpeed";
import { TimelineVideoSpeedControl } from "./TimelineVideoSpeedControl";
import {
  defaultTransitionSeamSide,
  resolveShotTransitionSeams,
  TimelineTransitionControl,
} from "./TimelineTransitionControl";
import type { TimelineTransitionKind } from "@shared/storyMaterial";
import { timelineMediaKindProfile } from "../timelineMedia/timelineMediaCapabilities";
import { sendPlayheadFrameToChat } from "../frameNavigation";
import {
  getContextBarActionRankingVersion,
  orderContextBarActions,
  recordContextBarActionUsage,
  subscribeContextBarActionRanking,
} from "../contextBarActionRanking";
import {
  executeTimelineUndo,
  hasTimelineUndo,
  subscribeTimelineUndo,
} from "../timelineUndoStore";
import type { StoryboardEditAction } from "../storyboardEditRow";
import type {
  StoryboardEditShot,
  StoryboardTransitionSeam,
} from "./StoryboardVisualLayerRow";
import {
  shouldSubmitSubtitleBlur,
  shouldSubmitSubtitleEnter,
  type SubtitleTrackBinding,
} from "../timelineMedia/SubtitleTrackRow";

export type TimelineContextBarSelectionDomain = "visual" | "subtitle" | "audio";

export type TimelineContextBarDomain =
  | "multi-select"
  | "read-only"
  | "subtitle"
  | "audio"
  | "visual-clip"
  | "gap"
  | "shot"
  | "idle";

export type TimelineContextSelectedAudio = {
  track: AudioTrack;
  clip: AudioClip;
};

export type TimelineContextGap = {
  kind?: TimelineVisualGapKind;
  startFrame?: number;
  endFrame?: number;
  durationFrames?: number;
  beforeStableShotId: string | null;
  afterStableShotId: string | null;
};

export function findTimelineContextAudio(
  tracks: readonly AudioTrack[] | undefined,
  selectedId: string | null | undefined
): TimelineContextSelectedAudio | null {
  if (!tracks || !selectedId) return null;
  for (const track of tracks) {
    const clip = track.clips.find(candidate => candidate.id === selectedId);
    if (clip) return { track, clip };
  }
  return null;
}

export function findTimelineContextGap(
  timings: ReadonlyArray<{
    stableShotId: string;
    startMs: number;
    endMs: number;
    startFrame?: number;
    durationFrames?: number;
    visualSpans?: ReadonlyArray<{
      startMs: number;
      endMs: number;
      startFrame?: number;
      endFrame?: number;
    }>;
  }>,
  playheadMs: number,
  enabled: boolean,
  totalMs?: number | null
): TimelineContextGap | null {
  if (!enabled) return null;
  return findVisualGapAtPlayhead({ timings, playheadMs, totalMs });
}

export function resolveTimelineContextBarDomain(input: {
  multiSelect: boolean;
  isReadOnlyEdition: boolean;
  lastSelectedDomain: TimelineContextBarSelectionDomain;
  selectedVisualObject: VisualObjectRef | null;
  selectedShotContainsPlayhead?: boolean;
  hasActiveShot: boolean;
  hasSelectedSubtitle: boolean;
  hasSelectedAudio: boolean;
  hasGapAtPlayhead: boolean;
}): TimelineContextBarDomain {
  if (input.multiSelect) return "multi-select";
  if (input.isReadOnlyEdition) return "read-only";
  if (input.lastSelectedDomain === "subtitle" && input.hasSelectedSubtitle) {
    return "subtitle";
  }
  if (input.lastSelectedDomain === "audio" && input.hasSelectedAudio) {
    return "audio";
  }
  if (
    input.selectedVisualObject &&
    input.selectedVisualObject.type !== "story-shot"
  ) {
    return "visual-clip";
  }
  // 空白区域优先于「激活镜头」或已不在播放头上的旧选中镜头：用户此时需要填满空白。
  const shotSelectionBlocksGap =
    input.selectedVisualObject != null &&
    !(
      input.selectedVisualObject.type === "story-shot" &&
      input.selectedShotContainsPlayhead === false
    );
  if (input.hasGapAtPlayhead && !shotSelectionBlocksGap) {
    return "gap";
  }
  if (input.selectedVisualObject?.type === "story-shot" || input.hasActiveShot) {
    return "shot";
  }
  if (input.hasSelectedSubtitle) return "subtitle";
  if (input.hasSelectedAudio) return "audio";
  return "idle";
}

export type TimelineContextActionBarProps = {
  ui: (
    key: string,
    values?: readonly (string | number | null | undefined)[]
  ) => string;
  multiSelect: boolean;
  batchPending: boolean;
  writePending: boolean;
  pendingAction: StoryboardEditAction | null;
  visualCommandPending: boolean;
  subtitlePending: boolean;
  audioPending: boolean;
  gapPending: boolean;
  pastePending: boolean;
  selectableVisuals: ReadonlyArray<{ object: VisualObjectRef; layer: number }>;
  visualLayerCount: number;
  batchSelection: { layer: number; objects: VisualObjectRef[] } | null;
  multiSelectionSummary?: {
    visualCount: number;
    subtitleCount: number;
    audioCount: number;
    linkedCount: number;
  } | null;
  onSelectAllLayer?: (layer: number, objects: VisualObjectRef[]) => void;
  onDeleteBatch?: () => void;
  onCancelMultiSelect?: () => void;

  lastSelectedDomain: TimelineContextBarSelectionDomain;
  selectedVisualObject: VisualObjectRef | null;
  selectedSingleLayer: number | null;
  shots?: readonly StoryboardEditShot[];
  activeShot: StoryboardEditShot | null;
  selectedVisualShot: StoryboardEditShot | null;
  playheadMs: number;
  playheadFrame: number;

  canDeleteSelectedVisualObjects: boolean;
  onRequestSingleDelete?: (object: VisualObjectRef) => void;
  onClearVisualSelection?: () => void;

  canEditVisuals: boolean;
  onOpenInCurrentCut?: () => void;
  onSetVideoPlaybackRate?: (
    target: VisualObjectRef,
    playbackRate: number
  ) => Promise<void> | void;
  onToggleVideoReverse?: (
    target: VisualObjectRef,
    nextReverse: boolean
  ) => Promise<void> | void;
  onRunVisualCommand?: (
    object: VisualObjectRef,
    command: VisualObjectCommand,
    context: { timelineFrame: number; visualLayer: number }
  ) => void;
  isVisualCommandAvailable?: (
    object: VisualObjectRef,
    command: VisualObjectCommand,
    context: { timelineFrame: number; visualLayer: number }
  ) => boolean;

  canSplitAt?: (ms: number) => boolean;
  canExtractAt?: (ms: number) => boolean;
  canInsertShot?: boolean;
  canDeleteShot?: boolean;
  onRunShotAction?: (
    action: StoryboardEditAction,
    shot: StoryboardEditShot,
    atMs: number
  ) => void;
  transitionSeams?: readonly StoryboardTransitionSeam[];
  onSetTransition?: (
    seam: StoryboardTransitionSeam,
    kind: TimelineTransitionKind | null
  ) => void;

  subtitleState: TimelineSubtitleState | null;
  selectedSubtitleCue: SubtitleCue | null;
  onClearSubtitleSelection?: () => void;
  onEditSubtitleText?: (input: {
    cueId: string;
    text: string;
    expectedTextRevision: number;
  }) => Promise<boolean | void> | boolean | void;
  subtitleNeedsVoiceUpdate?: boolean;
  onUpdateSubtitleVoice?: (cueId: string) => Promise<boolean | void> | void;
  onSplitSubtitle?: (input: {
    cueId: string;
    splitFrame: number;
    caretIndex: number;
    expectedTextRevision: number;
  }) => void;
  onMergeSubtitle?: (input: {
    cueId: string;
    direction: "previous" | "next";
  }) => void;
  onDeleteSubtitle?: (cueId: string) => void;

  selectedAudio: TimelineContextSelectedAudio | null;
  onClearAudioSelection?: () => void;
  onSplitAudio?: (input: { clipId: string; atFrame: number }) => void;
  onSetAudioMuted?: (input: { clipId: string; muted: boolean }) => void;
  onSetAudioGain?: (input: { clipId: string; gain: number }) => void;
  onAdjustAudioRange?: (input: {
    trackId: string;
    clipId?: string;
    range: AudioMixRange;
    startFrame: number;
    endFrame?: number;
    mixOperation: AudioMixOperation;
  }) => Promise<boolean>;
  onDeleteAudio?: (clipId: string) => void;

  gapAtPlayhead: TimelineContextGap | null;
  onFillGapWithShot?: (gap: PlayheadVisualGap) => void;
  onCreateGapTransition?: (gap: TimelineContextGap) => void;

  canPasteVisualObject?: boolean;
  onPasteAtPlayhead?: () => void;
  canAddMusicTrack?: boolean;
  onAddMusicTrack?: () => void;
  onOpenAudioCreation?: (
    kind: "music" | "ambience" | "sfx",
    options?: AddTimelineMediaOptions
  ) => void;
  canUndo?: boolean;
  undoPending?: boolean;
  onUndo?: () => void;
};

export function useTimelineUndoAction(
  storyId: number | null | undefined,
  enabled: boolean
): Pick<TimelineContextActionBarProps, "canUndo" | "undoPending" | "onUndo"> {
  const canUndo = useSyncExternalStore(
    subscribeTimelineUndo,
    () => (enabled ? hasTimelineUndo(storyId) : false),
    () => false
  );
  useSyncExternalStore(
    subscribeContextBarActionRanking,
    getContextBarActionRankingVersion,
    () => 0
  );
  const [undoPending, setUndoPending] = useState(false);
  const handleUndo = useCallback(() => {
    if (storyId == null || undoPending) return;
    setUndoPending(true);
    void executeTimelineUndo(storyId)
      .then(result => {
        if (result === "undone") toast.success("已撤销上一步");
        else if (result === "empty") toast.info("当前没有可撤销的操作");
      })
      .catch(error => {
        toast.error(error instanceof Error ? error.message : "撤销失败");
      })
      .finally(() => {
        setUndoPending(false);
      });
  }, [storyId, undoPending]);
  return {
    canUndo,
    undoPending,
    onUndo: enabled && storyId != null ? handleUndo : undefined,
  };
}

export function isScreenTextSubtitleCue(
  state: TimelineSubtitleState | null | undefined,
  cueId: string
): boolean {
  if (!state) return false;
  return state.tracks.some(
    track =>
      track.id === SCREEN_TEXT_TRACK_ID &&
      track.cues.some(cue => cue.id === cueId)
  );
}

function findSubtitleCueInBinding(
  subtitle:
    | Pick<SubtitleTrackBinding, "cues" | "tracks">
    | null
    | undefined,
  cueId: string
): SubtitleCue | undefined {
  if (!subtitle) return undefined;
  const fromTracks = subtitle.tracks
    ?.flatMap(track => track.cues)
    .find(cue => cue.id === cueId);
  return fromTracks ?? subtitle.cues.find(cue => cue.id === cueId);
}

export function useTimelineSubtitleContextActions(input: {
  storySessionKey?: string | null;
  subtitle?: Pick<
    SubtitleTrackBinding,
    "readOnly" | "cues" | "tracks" | "onEditText"
  > | null;
  selectedSubtitleCue: SubtitleCue | null;
  onGenerateNarration?: (subtitleCueId: string) => Promise<boolean>;
}): Pick<
  TimelineContextActionBarProps,
  "onEditSubtitleText" | "subtitleNeedsVoiceUpdate" | "onUpdateSubtitleVoice"
> {
  const { storySessionKey, subtitle, selectedSubtitleCue, onGenerateNarration } =
    input;
  const [editedOriginalTextByCueId, setEditedOriginalTextByCueId] = useState<
    Record<string, string>
  >({});

  useEffect(() => {
    setEditedOriginalTextByCueId({});
  }, [storySessionKey]);

  const handleEditSubtitleText = useCallback(
    async (args: {
      cueId: string;
      text: string;
      expectedTextRevision: number;
    }) => {
      if (!subtitle || subtitle.readOnly) return false;
      const previousText = findSubtitleCueInBinding(subtitle, args.cueId)?.text;
      const saved = await subtitle.onEditText(args);
      if (saved !== false && previousText !== undefined && args.text !== previousText) {
        setEditedOriginalTextByCueId(prev => {
          const original = prev[args.cueId] ?? previousText;
          if (args.text === original) {
            if (!(args.cueId in prev)) return prev;
            const next = { ...prev };
            delete next[args.cueId];
            return next;
          }
          if (prev[args.cueId] === original) return prev;
          return { ...prev, [args.cueId]: original };
        });
      }
      return saved;
    },
    [subtitle]
  );

  const handleUpdateSubtitleVoice = useCallback(
    async (cueId: string) => {
      if (!onGenerateNarration) return false;
      const generated = await onGenerateNarration(cueId);
      if (generated) {
        setEditedOriginalTextByCueId(prev => {
          if (!(cueId in prev)) return prev;
          const next = { ...prev };
          delete next[cueId];
          return next;
        });
        toast.success("旁白候选已生成，请在下方「属性」栏试听并采用");
      }
      return generated;
    },
    [onGenerateNarration]
  );

  const isScreenText = selectedSubtitleCue
    ? isScreenTextSubtitleCue(
        subtitle?.tracks ? { tracks: [...subtitle.tracks] } : null,
        selectedSubtitleCue.id
      )
    : false;
  const subtitleNeedsVoiceUpdate = Boolean(
    selectedSubtitleCue &&
      !isScreenText &&
      onGenerateNarration &&
      editedOriginalTextByCueId[selectedSubtitleCue.id] !== undefined
  );

  return {
    onEditSubtitleText:
      subtitle && !subtitle.readOnly ? handleEditSubtitleText : undefined,
    subtitleNeedsVoiceUpdate,
    onUpdateSubtitleVoice: onGenerateNarration
      ? handleUpdateSubtitleVoice
      : undefined,
  };
}

function TimelineContextSubtitleInput({
  cue,
  label,
  disabled,
  ui,
  onCommit,
}: {
  cue: SubtitleCue;
  label: string;
  disabled: boolean;
  ui: TimelineContextActionBarProps["ui"];
  onCommit: NonNullable<TimelineContextActionBarProps["onEditSubtitleText"]>;
}) {
  const [draft, setDraft] = useState(cue.text);
  const [saving, setSaving] = useState(false);
  const composingRef = useRef(false);
  const submittedRef = useRef(false);
  const canceledRef = useRef(false);

  useEffect(() => {
    setDraft(cue.text);
    submittedRef.current = false;
    canceledRef.current = false;
  }, [cue.id, cue.text, cue.textRevision]);

  const commit = useCallback(async () => {
    if (submittedRef.current || saving) return;
    if (draft === cue.text) return;
    if (!draft.trim()) {
      setDraft(cue.text);
      toast.info(ui("字幕文字不能为空，已保留原文"));
      return;
    }
    submittedRef.current = true;
    setSaving(true);
    try {
      const saved = await onCommit({
        cueId: cue.id,
        text: draft,
        expectedTextRevision: cue.textRevision,
      });
      if (saved === false) {
        toast.error(ui("字幕保存失败，请重试"));
      }
    } catch {
      toast.error(ui("字幕保存失败，请重试"));
    } finally {
      submittedRef.current = false;
      setSaving(false);
    }
  }, [cue.id, cue.text, cue.textRevision, draft, onCommit, saving, ui]);

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      {renderDomainBadge("text", `${label} ·`, ui)}
      <input
        type="text"
        data-testid="context-bar-subtitle-input"
        data-timeline-media-keyboard="true"
        aria-label={ui("编辑字幕文字")}
        title={ui("直接修改字幕文字，回车或失焦保存")}
        placeholder={ui("输入字幕文字")}
        value={draft}
        disabled={disabled || saving}
        className="h-6 min-w-[160px] w-[240px] max-w-[40vw] shrink-0 rounded-full border border-[var(--panel-border)] bg-background px-2.5 text-[11px] text-foreground transition-colors hover:border-[var(--nayin-accent)]/60 focus:border-[var(--nayin-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--nayin-accent)] disabled:cursor-not-allowed disabled:opacity-50"
        onChange={event => {
          canceledRef.current = false;
          setDraft(event.target.value);
        }}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
        }}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            canceledRef.current = true;
            setDraft(cue.text);
            event.currentTarget.blur();
            return;
          }
          if (shouldSubmitSubtitleEnter(event.nativeEvent)) {
            event.preventDefault();
            void commit();
            event.currentTarget.blur();
          }
        }}
        onBlur={() => {
          if (canceledRef.current) {
            canceledRef.current = false;
            return;
          }
          if (shouldSubmitSubtitleBlur(composingRef.current)) {
            void commit();
          }
        }}
      />
    </span>
  );
}

type ContextDomainCategory = "visual" | "text" | "audio" | "neutral";

const DOMAIN_PILL_META: Record<
  Exclude<ContextDomainCategory, "neutral">,
  { label: string; className: string }
> = {
  visual: {
    label: "画面",
    className:
      "border-emerald-600/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  text: {
    label: "文字",
    className:
      "border-sky-600/25 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  audio: {
    label: "声音",
    className:
      "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
};

function renderDomainBadge(
  category: ContextDomainCategory,
  detail: string,
  ui: (text: string, values?: readonly (string | number)[]) => string
) {
  const meta = category === "neutral" ? null : DOMAIN_PILL_META[category];
  return (
    <span
      data-testid="context-bar-target-badge"
      data-context-badge-category={category}
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-foreground/75"
    >
      {meta ? (
        <span
          className={`inline-flex h-4 items-center rounded-full border px-1.5 text-[10px] font-semibold leading-none ${meta.className}`}
        >
          {ui(meta.label)}
        </span>
      ) : null}
      <span>{detail}</span>
    </span>
  );
}

function TimelineContextAudioInput({
  track,
  clip,
  playheadFrame,
  label,
  gainPct,
  disabled,
  ui,
  onOpenAudioCreation,
  onAdjustAudioRange,
}: {
  track: AudioTrack;
  clip: AudioClip;
  playheadFrame: number;
  label: string;
  gainPct: number;
  disabled: boolean;
  ui: (text: string, values?: readonly (string | number)[]) => string;
  onOpenAudioCreation?: (
    kind: "music" | "ambience" | "sfx",
    options?: AddTimelineMediaOptions
  ) => void;
  onAdjustAudioRange?: (input: {
    trackId: string;
    clipId?: string;
    range: AudioMixRange;
    startFrame: number;
    endFrame?: number;
    mixOperation: AudioMixOperation;
  }) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState("");
  const [applying, setApplying] = useState(false);
  const composingRef = useRef(false);
  const isGeneratable =
    track.kind === "music" ||
    track.kind === "ambience" ||
    track.kind === "sfx";
  const secondText = formatTimelineSecond(playheadFrame);
  const statusDetail = clip.muted
    ? `${label} · ${secondText} · ${ui("已静音")}`
    : `${label} · ${secondText} · ${gainPct}%`;
  const liveAction = resolveAudioInlineAction({
    trackKind: track.kind,
    trackId: audioTrackId(track),
    trackLabel: label,
    instruction: draft,
    playheadFrame,
    selectedClip: {
      id: clip.id,
      timelineStartFrame: clip.timelineStartFrame,
      durationFrames: clip.durationFrames,
      linkedShotId: clip.linkedShotId,
      gain: clip.gain,
    },
  });

  const canRunLiveAction = Boolean(
    liveAction &&
      ((liveAction.kind === "mix-edit" && onAdjustAudioRange) ||
        (liveAction.kind === "generate" && isGeneratable && onOpenAudioCreation))
  );

  const runAction = useCallback(async () => {
    if (!liveAction || disabled || applying) return;
    if (liveAction.kind === "mix-edit") {
      if (!onAdjustAudioRange) return;
      setApplying(true);
      try {
        const ok = await onAdjustAudioRange({
          trackId: liveAction.trackId,
          ...(liveAction.range === "clip" ? { clipId: clip.id } : {}),
          range: liveAction.range,
          startFrame: liveAction.startFrame,
          ...(liveAction.endFrame !== undefined
            ? { endFrame: liveAction.endFrame }
            : {}),
          mixOperation: liveAction.operation,
        });
        if (ok) {
          toast.success(ui(liveAction.summaryLabel));
          setDraft("");
        }
      } finally {
        setApplying(false);
      }
      return;
    }
    if (!isGeneratable || !onOpenAudioCreation) return;
    const trimmed = draft.trim();
    const { plan } = liveAction;
    onOpenAudioCreation(track.kind as "music" | "ambience" | "sfx", {
      trackId: plan.trackId,
      scope: plan.scope,
      targetFrame: plan.targetFrame,
      ...(plan.windowDurationFrames !== undefined
        ? { windowDurationFrames: plan.windowDurationFrames }
        : {}),
      ...(plan.replaceClipId ? { replaceClipId: plan.replaceClipId } : {}),
      ...(trimmed ? { intent: trimmed } : {}),
      scopeReason: plan.reasonLabel,
    });
  }, [
    applying,
    clip.id,
    disabled,
    draft,
    isGeneratable,
    liveAction,
    onAdjustAudioRange,
    onOpenAudioCreation,
    track.kind,
    ui,
  ]);

  const fallbackLabel =
    track.kind === "music"
      ? ui("重做配乐")
      : track.kind === "ambience"
        ? ui("改环境声")
        : track.kind === "sfx"
          ? ui("改音效")
          : ui("执行");
  const actionLabel = liveAction ? ui(liveAction.actionLabel) : fallbackLabel;
  const placeholder =
    track.kind === "music"
      ? ui("说说 {0} 音量怎么调或想换什么音乐，回车执行…", [secondText])
      : track.kind === "ambience"
        ? ui("说说 {0} 环境声想怎么改，回车执行…", [secondText])
        : track.kind === "sfx"
          ? ui("说说 {0} 这1秒要改什么音效，回车执行…", [secondText])
          : ui("说说 {0} 音量想怎么调（如从这边降低），回车执行…", [secondText]);
  const actionTitle =
    liveAction?.kind === "mix-edit"
      ? ui("免费直接修改时间线音量/静音（0 算力，可 ⌘Z 撤销）")
      : liveAction?.kind === "generate"
        ? liveAction.plan.reasonLabel
        : ui("输入如「从这边开始降低音量」或描述想换的声音");

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      {renderDomainBadge("audio", statusDetail, ui)}
      <input
        type="text"
        data-testid="context-bar-audio-input"
        data-timeline-media-keyboard="true"
        aria-label={ui("描述声音修改要求")}
        title={ui("可直接说「从这边开始降低音量」（0算力）或「从这边开始换成更紧张的音乐」（出方案）")}
        placeholder={placeholder}
        value={draft}
        disabled={disabled || applying}
        className="h-6 min-w-[165px] w-[245px] max-w-[36vw] shrink-0 rounded-full border border-[var(--panel-border)] bg-background px-2.5 text-[11px] text-foreground transition-colors hover:border-[var(--nayin-accent)]/60 focus:border-[var(--nayin-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--nayin-accent)] disabled:cursor-not-allowed disabled:opacity-50"
        onChange={event => setDraft(event.target.value)}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
        }}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            setDraft("");
            event.currentTarget.blur();
            return;
          }
          if (shouldSubmitSubtitleEnter(event.nativeEvent)) {
            event.preventDefault();
            event.currentTarget.blur();
            void runAction();
          }
        }}
      />
      {(isGeneratable && onOpenAudioCreation) || canRunLiveAction ? (
        <button
          type="button"
          data-testid="context-bar-audio-generate"
          data-audio-action-kind={liveAction?.kind ?? "idle"}
          className={BTN_ACTIVE_CLASS}
          disabled={disabled || applying || !canRunLiveAction}
          title={actionTitle}
          onClick={() => void runAction()}
        >
          {applying ? ui("处理中…") : actionLabel}
        </button>
      ) : null}
    </span>
  );
}

// 样式抄「基于当前内容生成」那类按钮（见 StudioCreateMenu）：圆角 pill、
// 边框 --panel-border、文字 --nayin-accent，随五行风格切换。
const BTN_CLASS =
  "shrink-0 whitespace-nowrap rounded-full border border-[var(--panel-border)] bg-background px-2 py-0.5 text-[11px] font-medium text-[var(--nayin-accent)] transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)] disabled:cursor-not-allowed disabled:opacity-40";
const BTN_ACTIVE_CLASS =
  "shrink-0 whitespace-nowrap rounded-full border border-[var(--nayin-accent)] bg-[var(--nayin-accent)]/12 px-2 py-0.5 text-[11px] font-medium text-[var(--nayin-accent)] transition-colors hover:bg-[var(--nayin-accent)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)] disabled:cursor-not-allowed disabled:opacity-40";
const BTN_DANGER_CLASS =
  "shrink-0 whitespace-nowrap rounded-full border border-[var(--panel-border)] bg-background px-2 py-0.5 text-[11px] font-medium text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive disabled:cursor-not-allowed disabled:opacity-40";

function snippetText(value: string, maxChars = 10): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars)}…`;
}

function clampSubtitleCaretIndex(cue: SubtitleCue, splitFrame: number): number {
  const textLen = cue.text.length;
  if (textLen <= 1) return 1;
  const ratio =
    (splitFrame - cue.startFrame) / Math.max(1, cue.durationFrames);
  const estimate = Math.round(textLen * ratio);
  return Math.max(1, Math.min(textLen - 1, estimate));
}

function formatAudioTrackLabel(track: AudioTrack): string {
  if (track.label?.trim()) return track.label.trim();
  if (track.sourceTrack?.label?.trim()) return track.sourceTrack.label.trim();
  return timelineMediaKindProfile(track.kind).label;
}

/**
 * 通用时间线情境操作条（导出为纯渲染函数而非 JSX 子组件，以便 `StoryboardEditRow.selection.test.tsx` 的浅层树遍历直接看到按钮节点）。
 */
export function renderTimelineContextActionBar(
  props: TimelineContextActionBarProps
): ReactNode {
  const { ui } = props;
  const targetedShot =
    props.selectedVisualObject?.type === "story-shot"
      ? (props.selectedVisualShot ?? props.activeShot)
      : props.activeShot;
  const isReadOnlyEdition = Boolean(props.onOpenInCurrentCut);
  const selectedShotContainsPlayhead =
    props.selectedVisualObject?.type === "story-shot" &&
    props.selectedVisualShot != null
      ? props.selectedVisualShot.timing.visualSpans !== undefined
        ? props.selectedVisualShot.timing.visualSpans.some(
            span => props.playheadMs >= span.startMs && props.playheadMs <= span.endMs
          )
        : props.playheadMs >= props.selectedVisualShot.timing.startMs &&
          props.playheadMs <= props.selectedVisualShot.timing.endMs
      : true;
  const canFillWithShot = Boolean(
    props.onFillGapWithShot &&
      props.gapAtPlayhead?.startFrame != null &&
      props.gapAtPlayhead?.durationFrames != null
  );
  const canBridgeGap = Boolean(
    props.onCreateGapTransition &&
      props.gapAtPlayhead?.beforeStableShotId &&
      props.gapAtPlayhead?.afterStableShotId
  );
  const domain = resolveTimelineContextBarDomain({
    multiSelect: props.multiSelect,
    isReadOnlyEdition,
    lastSelectedDomain: props.lastSelectedDomain,
    selectedVisualObject: props.selectedVisualObject,
    selectedShotContainsPlayhead,
    hasActiveShot: Boolean(targetedShot),
    hasSelectedSubtitle: Boolean(props.selectedSubtitleCue && props.subtitleState),
    hasSelectedAudio: Boolean(props.selectedAudio),
    hasGapAtPlayhead: Boolean(
      props.gapAtPlayhead && (canFillWithShot || canBridgeGap)
    ),
  });

  if (
    domain === "idle" &&
    !props.canPasteVisualObject &&
    !props.canAddMusicTrack &&
    !(props.onUndo && props.canUndo)
  ) {
    return null;
  }

  const busy =
    props.batchPending ||
    props.writePending ||
    props.pendingAction != null ||
    props.visualCommandPending ||
    props.subtitlePending ||
    props.audioPending ||
    props.gapPending ||
    props.pastePending ||
    Boolean(props.undoPending);

  const badge = (text: string, category: ContextDomainCategory = "neutral") =>
    renderDomainBadge(category, text, ui);

  let domainControls: ReactNode = null;

  if (domain === "multi-select") {
    const summary = props.multiSelectionSummary;
    const isCrossDomain = Boolean(
      summary && (summary.subtitleCount > 0 || summary.audioCount > 0 || (!props.batchSelection && summary.visualCount > 0))
    );
    const totalCount = summary
      ? summary.visualCount + summary.subtitleCount + summary.audioCount
      : props.batchSelection?.objects.length ?? 0;
    const parts = summary
      ? [
          summary.visualCount > 0 ? ui("{0} 画面", [summary.visualCount]) : "",
          summary.subtitleCount > 0 ? ui("{0} 字幕", [summary.subtitleCount]) : "",
          summary.audioCount > 0 ? ui("{0} 音频", [summary.audioCount]) : "",
        ].filter(Boolean)
      : [];
    const badgeText = isCrossDomain
      ? `${ui("已选 {0} 项", [totalCount])}${parts.length ? `（${parts.join(" · ")}）` : ""}${summary?.linkedCount ? ` · +${summary.linkedCount} ${ui("关联")}` : ""} · ${ui("拖动任一项一起移动")}`
      : props.batchSelection
        ? ui("V{0} · 已选 {1} 项", [
            props.batchSelection.layer + 1,
            props.batchSelection.objects.length,
          ])
        : ui("多选模式");
    domainControls = (
      <>
        {badge(badgeText)}
        {!isCrossDomain
          ? Array.from({ length: props.visualLayerCount }, (_, layer) => {
              const layerObjects = props.selectableVisuals
                .filter(item => item.layer === layer)
                .map(item => item.object);
              if (!layerObjects.length) return null;
              return (
                <button
                  key={layer}
                  type="button"
                  className={BTN_CLASS}
                  disabled={props.batchPending || props.writePending}
                  onClick={() => props.onSelectAllLayer?.(layer, layerObjects)}
                >
                  {ui("全选 V{0}", [layer + 1])}
                </button>
              );
            })
          : null}
        {!isCrossDomain ? (
          <button
            type="button"
            className={BTN_DANGER_CLASS}
            disabled={
              !props.batchSelection?.objects.length ||
              props.batchPending ||
              props.writePending
            }
            onClick={() => props.onDeleteBatch?.()}
          >
            {props.batchPending
              ? ui("正在删除…")
              : props.batchSelection?.objects.length
                ? ui("批量删除 ({0})", [props.batchSelection.objects.length])
                : ui("批量删除")}
          </button>
        ) : null}
        <button
          type="button"
          data-testid="context-bar-cancel-multi-select"
          className={BTN_CLASS}
          disabled={props.batchPending}
          onClick={() => props.onCancelMultiSelect?.()}
        >
          {ui("取消")}
        </button>
      </>
    );
  } else if (domain === "read-only") {
    domainControls = (
      <>
        {badge(ui("预览版"))}
        {props.onOpenInCurrentCut ? (
          <button
            type="button"
            data-testid="context-bar-open-current-cut"
            className="shrink-0 whitespace-nowrap rounded border border-primary/50 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20"
            onClick={() => props.onOpenInCurrentCut?.()}
          >
            {ui("在当前剪辑中编辑")}
          </button>
        ) : null}
        {targetedShot && props.onRunShotAction ? (
          <button
            type="button"
            data-testid="context-bar-shot-chat"
            className={BTN_CLASS}
            title={ui("把播放头这一帧放进对话框，接着说想怎么改")}
            onClick={() => {
              if (sendPlayheadFrameToChat()) return;
              props.onRunShotAction?.(
                "selectShot",
                targetedShot,
                Math.round(
                  (targetedShot.timing.startMs + targetedShot.timing.endMs) / 2
                )
              );
            }}
          >
            {ui("引用到对话")}
          </button>
        ) : null}
      </>
    );
  } else if (
    domain === "subtitle" &&
    props.selectedSubtitleCue &&
    props.subtitleState
  ) {
    const cue = props.selectedSubtitleCue;
    const caretIndex = clampSubtitleCaretIndex(cue, props.playheadFrame);
    const split = subtitleSplitAvailability(props.subtitleState, {
      cueId: cue.id,
      splitFrame: props.playheadFrame,
      caretIndex,
    });
    const mergePrev = subtitleMergeAvailability(props.subtitleState, {
      cueId: cue.id,
      direction: "previous",
    });
    const mergeNext = subtitleMergeAvailability(props.subtitleState, {
      cueId: cue.id,
      direction: "next",
    });
    const subtitleActions: Array<{ id: string; node: ReactNode }> = [];
    if (props.onSplitSubtitle && split.enabled) {
      subtitleActions.push({
        id: "split",
        node: (
          <button
            key="split"
            type="button"
            data-testid="context-bar-subtitle-split"
            className={BTN_CLASS}
            disabled={busy}
            title={ui("在播放头处拆分成两条字幕")}
            onClick={() => {
              recordContextBarActionUsage("subtitle", "split");
              props.onSplitSubtitle?.({
                cueId: cue.id,
                splitFrame: props.playheadFrame,
                caretIndex,
                expectedTextRevision: cue.textRevision,
              });
            }}
          >
            {ui("拆分")}
          </button>
        ),
      });
    }
    if (props.onMergeSubtitle && mergePrev.enabled) {
      subtitleActions.push({
        id: "merge-prev",
        node: (
          <button
            key="merge-prev"
            type="button"
            data-testid="context-bar-subtitle-merge-prev"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("subtitle", "merge-prev");
              props.onMergeSubtitle?.({
                cueId: cue.id,
                direction: "previous",
              });
            }}
          >
            {ui("合并上一条")}
          </button>
        ),
      });
    }
    if (props.onMergeSubtitle && mergeNext.enabled) {
      subtitleActions.push({
        id: "merge-next",
        node: (
          <button
            key="merge-next"
            type="button"
            data-testid="context-bar-subtitle-merge-next"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("subtitle", "merge-next");
              props.onMergeSubtitle?.({
                cueId: cue.id,
                direction: "next",
              });
            }}
          >
            {ui("合并下一条")}
          </button>
        ),
      });
    }
    if (props.onDeleteSubtitle) {
      subtitleActions.push({
        id: "delete",
        node: (
          <button
            key="delete"
            type="button"
            data-testid="context-bar-subtitle-delete"
            className={BTN_DANGER_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("subtitle", "delete");
              props.onDeleteSubtitle?.(cue.id);
            }}
          >
            {ui("删除字幕")}
          </button>
        ),
      });
    }
    const isScreenText = isScreenTextSubtitleCue(props.subtitleState, cue.id);
    const label = isScreenText ? ui("屏幕文字") : ui("字幕");
    domainControls = (
      <>
        {props.onEditSubtitleText ? (
          <TimelineContextSubtitleInput
            key={cue.id}
            cue={cue}
            label={label}
            disabled={busy}
            ui={ui}
            onCommit={props.onEditSubtitleText}
          />
        ) : (
          badge(
            ui("{0} · 「{1}」", [label, snippetText(cue.text) || ui("空白字幕")]),
            "text"
          )
        )}
        {props.subtitleNeedsVoiceUpdate &&
        props.onUpdateSubtitleVoice &&
        !isScreenText ? (
          <button
            type="button"
            data-testid="context-bar-subtitle-update-voice"
            className={BTN_ACTIVE_CLASS}
            disabled={busy}
            title={ui("文字已修改，点击重新生成对应旁白声音")}
            onClick={() => void props.onUpdateSubtitleVoice?.(cue.id)}
          >
            {ui("更新对应声音？")}
          </button>
        ) : null}
        {orderContextBarActions("subtitle", subtitleActions).map(item => item.node)}
        {props.onClearSubtitleSelection ? (
          <button
            type="button"
            data-testid="context-bar-clear-selection"
            aria-label={ui("取消选中")}
            title={ui("取消选中")}
            className={BTN_CLASS}
            onClick={() => props.onClearSubtitleSelection?.()}
          >
            ×
          </button>
        ) : null}
      </>
    );
  } else if (domain === "audio" && props.selectedAudio) {
    const { track, clip } = props.selectedAudio;
    const clipEndFrame = audioClipEndFrame(clip);
    const canSplitAudio =
      props.playheadFrame > clip.timelineStartFrame &&
      props.playheadFrame < clipEndFrame;
    const label = formatAudioTrackLabel(track);
    const gainPct = Math.round(clip.gain * 100);
    const audioActions: Array<{ id: string; node: ReactNode }> = [];
    if (props.onSplitAudio && canSplitAudio) {
      audioActions.push({
        id: "split",
        node: (
          <button
            key="split"
            type="button"
            data-testid="context-bar-audio-split"
            className={BTN_CLASS}
            disabled={busy}
            title={ui("在播放头处切开音频")}
            onClick={() => {
              recordContextBarActionUsage("audio", "split");
              props.onSplitAudio?.({
                clipId: clip.id,
                atFrame: props.playheadFrame,
              });
            }}
          >
            {ui("切开")}
          </button>
        ),
      });
    }
    if (props.onSetAudioMuted) {
      audioActions.push({
        id: "mute",
        node: (
          <button
            key="mute"
            type="button"
            data-testid="context-bar-audio-mute"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("audio", "mute");
              props.onSetAudioMuted?.({
                clipId: clip.id,
                muted: !clip.muted,
              });
            }}
          >
            {clip.muted ? ui("取消静音") : ui("静音")}
          </button>
        ),
      });
    }
    if (props.onSetAudioGain && clip.gain > 0) {
      audioActions.push({
        id: "gain-down",
        node: (
          <button
            key="gain-down"
            type="button"
            data-testid="context-bar-audio-gain-down"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("audio", "gain-down");
              props.onSetAudioGain?.({
                clipId: clip.id,
                gain: Math.max(0, Math.round((clip.gain - 0.1) * 100) / 100),
              });
            }}
          >
            {ui("音量 -")}
          </button>
        ),
      });
    }
    if (props.onSetAudioGain && clip.gain < 2) {
      audioActions.push({
        id: "gain-up",
        node: (
          <button
            key="gain-up"
            type="button"
            data-testid="context-bar-audio-gain-up"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("audio", "gain-up");
              props.onSetAudioGain?.({
                clipId: clip.id,
                gain: Math.min(2, Math.round((clip.gain + 0.1) * 100) / 100),
              });
            }}
          >
            {ui("音量 +")}
          </button>
        ),
      });
    }
    if (props.onDeleteAudio) {
      audioActions.push({
        id: "delete",
        node: (
          <button
            key="delete"
            type="button"
            data-testid="context-bar-audio-delete"
            className={BTN_DANGER_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("audio", "delete");
              props.onDeleteAudio?.(clip.id);
            }}
          >
            {ui("删除音频")}
          </button>
        ),
      });
    }
    const canInlineAudioEdit = Boolean(
      props.onAdjustAudioRange ||
        (props.onOpenAudioCreation &&
          (track.kind === "music" ||
            track.kind === "ambience" ||
            track.kind === "sfx"))
    );
    const secondText = formatTimelineSecond(props.playheadFrame);
    domainControls = (
      <>
        {canInlineAudioEdit ? (
          <TimelineContextAudioInput
            key={clip.id}
            track={track}
            clip={clip}
            playheadFrame={props.playheadFrame}
            label={label}
            gainPct={gainPct}
            disabled={busy}
            ui={ui}
            onOpenAudioCreation={props.onOpenAudioCreation}
            onAdjustAudioRange={props.onAdjustAudioRange}
          />
        ) : (
          badge(
            clip.muted
              ? `${label} · ${secondText} · ${ui("已静音")}`
              : `${label} · ${secondText} · ${gainPct}%`,
            "audio"
          )
        )}
        {orderContextBarActions("audio", audioActions).map(item => item.node)}
        {props.onClearAudioSelection ? (
          <button
            type="button"
            data-testid="context-bar-clear-selection"
            aria-label={ui("取消选中")}
            title={ui("取消选中")}
            className={BTN_CLASS}
            onClick={() => props.onClearAudioSelection?.()}
          >
            ×
          </button>
        ) : null}
      </>
    );
  } else if (
    domain === "visual-clip" &&
    props.selectedVisualObject &&
    props.selectedVisualObject.type !== "story-shot" &&
    props.selectedSingleLayer != null
  ) {
    const obj = props.selectedVisualObject;
    const layer = props.selectedSingleLayer;
    const ctx = { timelineFrame: props.playheadFrame, visualLayer: layer };
    const can = (cmd: VisualObjectCommand) =>
      !props.isVisualCommandAvailable ||
      props.isVisualCommandAvailable(obj, cmd, ctx);
    const clipSpeed =
      obj.type === "owned-video-clip" && props.onSetVideoPlaybackRate
        ? resolveSelectedVideoPlaybackRate({
            shots: props.shots ?? [],
            selectedVisualObject: obj,
            targetedShot: null,
          })
        : null;
    const clipReverse =
      obj.type === "owned-video-clip" && props.onToggleVideoReverse
        ? resolveSelectedVideoReverse({
            shots: props.shots ?? [],
            selectedVisualObject: obj,
            targetedShot: null,
          })
        : null;

    const clipOwnerShot =
      obj.type === "owned-video-clip"
        ? props.shots?.find(s => s.stableShotId === obj.ownerStableShotId)
        : undefined;
    const ownedClip = clipOwnerShot?.timelineItem?.visualClips?.find(
      c => c.id === obj.clipId
    );
    const clipBadgeLabel =
      clipOwnerShot && ownedClip?.label?.trim()
        ? ui("第 {0} 镜 · {1} · V{2}", [
            clipOwnerShot.shotLabel,
            ownedClip.label.trim(),
            layer + 1,
          ])
        : `V${layer + 1} · ${obj.type === "image-clip" ? ui("图片") : ui("视频片段")}`;

    const visualClipActions: Array<{ id: string; node: ReactNode }> = [];
    if (obj.type === "owned-video-clip" && props.onRunVisualCommand && can("split")) {
      visualClipActions.push({
        id: "split",
        node: (
          <button
            key="split"
            type="button"
            data-testid="context-bar-visual-split"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("visual-clip", "split");
              props.onRunVisualCommand?.(obj, "split", ctx);
            }}
          >
            {ui("切一刀")}
          </button>
        ),
      });
    }
    if (props.onRunVisualCommand && can("extract-frame")) {
      visualClipActions.push({
        id: "extract",
        node: (
          <button
            key="extract"
            type="button"
            data-testid="context-bar-visual-extract"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("visual-clip", "extract");
              props.onRunVisualCommand?.(obj, "extract-frame", ctx);
            }}
          >
            {ui("抽帧")}
          </button>
        ),
      });
    }
    const clipSeams =
      obj.type === "owned-video-clip" &&
      clipOwnerShot &&
      props.onSetTransition &&
      props.transitionSeams
        ? resolveShotTransitionSeams(
            clipOwnerShot,
            props.shots ?? [clipOwnerShot],
            props.transitionSeams,
            props.playheadFrame
          )
        : null;
    const clipTransitionControl =
      clipOwnerShot && clipSeams && (clipSeams.incoming || clipSeams.outgoing) ? (
        <TimelineTransitionControl
          key="transition"
          seams={clipSeams}
          defaultSide={defaultTransitionSeamSide(
            clipSeams,
            clipOwnerShot.timing,
            props.playheadMs
          )}
          disabled={busy}
          buttonClassName={BTN_CLASS}
          activeButtonClassName={BTN_ACTIVE_CLASS}
          testId="context-bar-visual-transition"
          onSelectTransition={(seam, kind) => {
            props.onSetTransition?.(seam, kind);
          }}
        />
      ) : null;
    if (props.onRunVisualCommand && can("chat")) {
      visualClipActions.push({
        id: "chat",
        node: (
          <button
            key="chat"
            type="button"
            data-testid="context-bar-visual-chat"
            className={BTN_CLASS}
            disabled={busy}
            title={ui("把播放头这一帧放进对话框，接着说想怎么改")}
            onClick={() => {
              recordContextBarActionUsage("visual-clip", "chat");
              // 和输入框里的「播放头」按钮是同一件事：把这一帧引进对话框。
              // 对话框没接住（比如没暂停、没打开对话）时，退回原来的选中逻辑。
              if (sendPlayheadFrameToChat()) return;
              props.onRunVisualCommand?.(obj, "chat", ctx);
            }}
          >
            {ui("引用到对话")}
          </button>
        ),
      });
    }
    if (props.onRunVisualCommand && can("copy")) {
      visualClipActions.push({
        id: "copy",
        node: (
          <button
            key="copy"
            type="button"
            data-testid="context-bar-visual-copy"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("visual-clip", "copy");
              props.onRunVisualCommand?.(obj, "copy", ctx);
            }}
          >
            {ui("复制")}
          </button>
        ),
      });
    }
    if (clipSpeed && props.onSetVideoPlaybackRate) {
      visualClipActions.push({
        id: "speed",
        node: (
          <TimelineVideoSpeedControl
            key="speed"
            target={clipSpeed.target}
            playbackRate={clipSpeed.playbackRate}
            disabled={busy}
            buttonClassName={BTN_CLASS}
            onChangeRate={(target, nextRate) => {
              recordContextBarActionUsage("visual-clip", "speed");
              return props.onSetVideoPlaybackRate?.(target, nextRate);
            }}
          />
        ),
      });
    }
    if (clipReverse && props.onToggleVideoReverse) {
      visualClipActions.push({
        id: "reverse",
        node: (
          <button
            key="reverse"
            type="button"
            data-testid="context-bar-visual-reverse"
            aria-pressed={clipReverse.reversed}
            title={
              clipReverse.reversed
                ? ui("当前为倒放，点击恢复正放")
                : ui("将当前视频设为倒放")
            }
            className={clipReverse.reversed ? BTN_ACTIVE_CLASS : BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("visual-clip", "reverse");
              void Promise.resolve(
                props.onToggleVideoReverse?.(
                  clipReverse.target,
                  !clipReverse.reversed
                )
              ).catch(error => {
                toast.error(
                  error instanceof Error ? error.message : ui("切换倒放失败")
                );
              });
            }}
          >
            {clipReverse.reversed ? ui("已倒放") : ui("倒放")}
          </button>
        ),
      });
    }
    if (props.canDeleteSelectedVisualObjects) {
      visualClipActions.push({
        id: "delete",
        node: (
          <button
            key="delete"
            type="button"
            data-testid="delete-selected-visual-object"
            title={ui("删除 V{0} 所选片段", [layer + 1])}
            className={BTN_DANGER_CLASS}
            disabled={props.batchPending || props.writePending}
            onClick={() => {
              recordContextBarActionUsage("visual-clip", "delete");
              props.onRequestSingleDelete?.(obj);
            }}
          >
            {ui("删除")}
          </button>
        ),
      });
    }
    domainControls = (
      <>
        {badge(clipBadgeLabel, "visual")}
        {clipTransitionControl}
        {orderContextBarActions("visual-clip", visualClipActions).map(item => item.node)}
        {props.onClearVisualSelection ? (
          <button
            type="button"
            data-testid="context-bar-clear-selection"
            aria-label={ui("取消选中")}
            title={ui("取消选中")}
            className={BTN_CLASS}
            onClick={() => props.onClearVisualSelection?.()}
          >
            ×
          </button>
        ) : null}
      </>
    );
  } else if (domain === "gap" && props.gapAtPlayhead) {
    const gap = props.gapAtPlayhead;
    const gapActions: Array<{ id: string; node: ReactNode }> = [];
    if (canFillWithShot) {
      gapActions.push({
        id: "new-shot",
        node: (
          <button
            key="new-shot"
            type="button"
            data-testid="context-bar-gap-new-shot"
            title={ui("新建一个镜头填满这段空白区域")}
            className="shrink-0 whitespace-nowrap rounded border border-primary/50 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("gap", "new-shot");
              props.onFillGapWithShot?.({
                kind: gap.kind ?? "between",
                startFrame: gap.startFrame!,
                endFrame: gap.endFrame ?? gap.startFrame! + gap.durationFrames!,
                durationFrames: gap.durationFrames!,
                beforeStableShotId: gap.beforeStableShotId,
                afterStableShotId: gap.afterStableShotId,
              });
            }}
          >
            {ui("新建镜头")}
          </button>
        ),
      });
    }
    if (canBridgeGap) {
      gapActions.push({
        id: "bridge",
        node: (
          <button
            key="bridge"
            type="button"
            data-testid="context-bar-gap-fill"
            title={ui("生成衔接过渡方案")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("gap", "bridge");
              props.onCreateGapTransition?.(gap);
            }}
          >
            {ui("空白补齐")}
          </button>
        ),
      });
    }
    domainControls = (
      <>
        {badge(
          gap.durationFrames != null
            ? ui("空白处 · {0}s", [(gap.durationFrames / 30).toFixed(1)])
            : ui("空白处")
        )}
        {orderContextBarActions("gap", gapActions).map(item => item.node)}
      </>
    );
  } else if (domain === "shot" && targetedShot) {
    const shot = targetedShot;
    const shotLayer = Math.max(
      0,
      shot.timelineItem
        ? effectiveItemVisualLayer(shot.timelineItem)
        : (shot.timing.visualLayer ?? 0)
    );
    const shotSpeed = props.onSetVideoPlaybackRate
      ? resolveSelectedVideoPlaybackRate({
          shots: props.shots ?? [shot],
          selectedVisualObject: props.selectedVisualObject,
          targetedShot: shot,
        })
      : null;
    const shotReverse = props.onToggleVideoReverse
      ? resolveSelectedVideoReverse({
          shots: props.shots ?? [shot],
          selectedVisualObject: props.selectedVisualObject,
          targetedShot: shot,
        })
      : null;
    const playheadInsideShot =
      props.playheadMs >= shot.timing.startMs &&
      props.playheadMs <= shot.timing.endMs;
    const actionMs = playheadInsideShot
      ? props.playheadMs
      : Math.round((shot.timing.startMs + shot.timing.endMs) / 2);
    const splitReady =
      props.playheadMs > shot.timing.startMs &&
      props.playheadMs < shot.timing.endMs &&
      (props.canSplitAt ? props.canSplitAt(props.playheadMs) : false);
    const extractReady = props.canExtractAt
      ? props.canExtractAt(actionMs)
      : false;
    const shotObj: VisualObjectRef =
      props.selectedVisualObject?.type === "story-shot"
        ? props.selectedVisualObject
        : {
            type: "story-shot",
            stableShotId: shot.stableShotId,
            shotNo: shot.shotNo,
          };
    const shotCtx = {
      timelineFrame: props.playheadFrame,
      visualLayer: shotLayer,
    };
    const canCopyShot =
      props.onRunVisualCommand != null &&
      (!props.isVisualCommandAvailable ||
        props.isVisualCommandAvailable(shotObj, "copy", shotCtx));

    const shotActions: Array<{ id: string; node: ReactNode }> = [];
    if (props.onRunShotAction && splitReady) {
      shotActions.push({
        id: "split",
        node: (
          <button
            key="split"
            type="button"
            data-testid="context-bar-shot-split"
            className={BTN_CLASS}
            disabled={busy}
            title={ui("在播放头处切开这一镜")}
            onClick={() => {
              recordContextBarActionUsage("shot", "split");
              props.onRunShotAction?.("split", shot, props.playheadMs);
            }}
          >
            {ui("切一刀")}
          </button>
        ),
      });
    }
    if (props.onRunShotAction && extractReady) {
      shotActions.push({
        id: "extract",
        node: (
          <button
            key="extract"
            type="button"
            data-testid="context-bar-shot-extract"
            className={BTN_CLASS}
            disabled={busy}
            title={ui("抽取当前帧画面")}
            onClick={() => {
              recordContextBarActionUsage("shot", "extract");
              props.onRunShotAction?.("extract", shot, actionMs);
            }}
          >
            {ui("抽帧")}
          </button>
        ),
      });
    }
    const shotSeams =
      props.onSetTransition && props.transitionSeams
        ? resolveShotTransitionSeams(
            shot,
            props.shots ?? [shot],
            props.transitionSeams,
            props.playheadFrame
          )
        : null;
    const shotTransitionControl =
      shotSeams && (shotSeams.incoming || shotSeams.outgoing) ? (
        <TimelineTransitionControl
          key="transition"
          seams={shotSeams}
          defaultSide={defaultTransitionSeamSide(
            shotSeams,
            shot.timing,
            props.playheadMs
          )}
          disabled={busy}
          buttonClassName={BTN_CLASS}
          activeButtonClassName={BTN_ACTIVE_CLASS}
          onSelectTransition={(seam, kind) => {
            props.onSetTransition?.(seam, kind);
          }}
        />
      ) : null;
    if (props.onRunShotAction) {
      shotActions.push({
        id: "chat",
        node: (
          <button
            key="chat"
            type="button"
            data-testid="context-bar-shot-chat"
            className={BTN_CLASS}
            disabled={busy}
            title={ui("把播放头这一帧放进对话框，接着说想怎么改")}
            onClick={() => {
              recordContextBarActionUsage("shot", "chat");
              if (sendPlayheadFrameToChat()) return;
              props.onRunShotAction?.("selectShot", shot, actionMs);
            }}
          >
            {ui("引用到对话")}
          </button>
        ),
      });
    }
    if (canCopyShot) {
      shotActions.push({
        id: "copy",
        node: (
          <button
            key="copy"
            type="button"
            data-testid="context-bar-shot-copy"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("shot", "copy");
              props.onRunVisualCommand?.(shotObj, "copy", shotCtx);
            }}
          >
            {ui("复制")}
          </button>
        ),
      });
    }
    if (shotSpeed && props.onSetVideoPlaybackRate) {
      shotActions.push({
        id: "speed",
        node: (
          <TimelineVideoSpeedControl
            key="speed"
            target={shotSpeed.target}
            playbackRate={shotSpeed.playbackRate}
            disabled={busy}
            buttonClassName={BTN_CLASS}
            onChangeRate={(target, nextRate) => {
              recordContextBarActionUsage("shot", "speed");
              return props.onSetVideoPlaybackRate?.(target, nextRate);
            }}
          />
        ),
      });
    }
    if (shotReverse && props.onToggleVideoReverse) {
      shotActions.push({
        id: "reverse",
        node: (
          <button
            key="reverse"
            type="button"
            data-testid="context-bar-shot-reverse"
            aria-pressed={shotReverse.reversed}
            title={
              shotReverse.reversed
                ? ui("当前为倒放，点击恢复正放")
                : ui("将当前视频设为倒放")
            }
            className={shotReverse.reversed ? BTN_ACTIVE_CLASS : BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("shot", "reverse");
              void Promise.resolve(
                props.onToggleVideoReverse?.(
                  shotReverse.target,
                  !shotReverse.reversed
                )
              ).catch(error => {
                toast.error(
                  error instanceof Error ? error.message : ui("切换倒放失败")
                );
              });
            }}
          >
            {shotReverse.reversed ? ui("已倒放") : ui("倒放")}
          </button>
        ),
      });
    }
    if (props.onRunShotAction && props.canInsertShot) {
      shotActions.push({
        id: "insert-after",
        node: (
          <button
            key="insert-after"
            type="button"
            data-testid="context-bar-shot-insert-after"
            title={ui("在后面插入一镜")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("shot", "insert-after");
              props.onRunShotAction?.("insertAfter", shot, actionMs);
            }}
          >
            {ui("加镜")}
          </button>
        ),
      });
    }
    if (props.onRunShotAction && props.canDeleteShot) {
      shotActions.push({
        id: "delete",
        node: (
          <button
            key="delete"
            type="button"
            data-testid="context-bar-shot-delete"
            title={ui("删除这一镜")}
            className={BTN_DANGER_CLASS}
            disabled={busy}
            onClick={() => {
              recordContextBarActionUsage("shot", "delete");
              props.onRunShotAction?.("delete", shot, actionMs);
            }}
          >
            {ui("删除")}
          </button>
        ),
      });
    }
    domainControls = (
      <>
        {badge(ui("第 {0} 镜 · V{1}", [shot.shotLabel, shotLayer + 1]), "visual")}
        {shotTransitionControl}
        {orderContextBarActions("shot", shotActions).map(item => item.node)}
      </>
    );
  } else {
    domainControls = badge(ui("点击任意轨道片段即可修改"));
  }

  const showTrailingActions =
    domain !== "multi-select" && domain !== "read-only";

  return (
    <div
      role="cell"
      style={{ gridColumn: "1 / -1" }}
      data-testid="timeline-context-action-bar"
      data-context-domain={domain}
      className="min-h-7 bg-transparent text-xs"
      aria-label="画面多选操作"
    >
      {/* 这一行占满整张时间轴的宽度，直接 overflow 不会生效，按钮多了只会跟着整片横向滚走。
          钉在可视区左边，宽度取滚动视口（100cqw，见 StoryboardReviewBoard 的 container-type），
          超出的按钮在栏内单独横向滚动，且不再把滚动传给整条时间轴。 */}
      <div
        data-testid="timeline-context-action-bar-scroller"
        data-own-horizontal-scroll=""
        className="sticky left-0 flex min-h-7 w-[100cqw] flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain px-2 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {showTrailingActions && props.onUndo && props.canUndo ? (
          <button
            type="button"
            data-testid="context-bar-undo"
            title={ui("撤销上一步（⌘Z）")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => props.onUndo?.()}
          >
            {ui("撤销")}
          </button>
        ) : null}
        {domainControls}
        {showTrailingActions && props.canPasteVisualObject && props.onPasteAtPlayhead ? (
          <button
            type="button"
            data-testid="context-bar-paste"
            title={ui("粘贴到播放头")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => props.onPasteAtPlayhead?.()}
          >
            {ui("粘贴")}
          </button>
        ) : null}
        {showTrailingActions &&
        props.canAddMusicTrack &&
        (props.onOpenAudioCreation || props.onAddMusicTrack) ? (
          <button
            type="button"
            data-testid="context-bar-add-music-track"
            className={BTN_CLASS}
            disabled={busy}
            title={
              props.onOpenAudioCreation
                ? ui("生成或导入背景音乐、叠加多层音乐轨")
                : undefined
            }
            onClick={() =>
              props.onOpenAudioCreation
                ? props.onOpenAudioCreation("music", { scope: "story" })
                : props.onAddMusicTrack?.()
            }
          >
            {props.onOpenAudioCreation ? ui("+ 配乐") : ui("+ 音乐轨")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
