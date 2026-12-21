import React, { type ReactNode } from "react";
import {
  subtitleMergeAvailability,
  subtitleSplitAvailability,
  type SubtitleCue,
  type TimelineSubtitleState,
} from "@shared/timelineSubtitleModel";
import {
  audioClipEndFrame,
  type AudioClip,
  type AudioTrack,
} from "@shared/timelineAudioModel";
import { timelineImageClipStartFrame } from "@shared/storyMaterial";
import { imageClipId, shotClipId } from "@shared/visualClipModel";
import type { VisualObjectCommand } from "@shared/visualObjectCapabilities";
import type { VisualObjectRef } from "@shared/visualObject";
import { effectiveItemVisualLayer } from "@shared/timelineLayout";
import { resolveSelectedVideoPlaybackRate } from "../timelineVideoSpeed";
import { TimelineVideoSpeedControl } from "./TimelineVideoSpeedControl";
import { timelineMediaKindProfile } from "../timelineMedia/timelineMediaCapabilities";
import { sendPlayheadFrameToChat } from "../frameNavigation";
import {
  storyboardOwnedClipNudgeBase,
  type StoryboardEditAction,
} from "../storyboardEditRow";
import type {
  StoryboardEditShot,
  StoryboardTimelineAnchor,
} from "./StoryboardVisualLayerRow";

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
  beforeStableShotId: string;
  afterStableShotId: string;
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
  timings: ReadonlyArray<{ stableShotId: string; startMs: number; endMs: number }>,
  playheadMs: number,
  enabled: boolean
): TimelineContextGap | null {
  if (!enabled) return null;
  const sorted = [...timings].sort((a, b) => a.startMs - b.startMs);
  const before = [...sorted].reverse().find(t => t.endMs <= playheadMs);
  const after = sorted.find(t => t.startMs >= playheadMs);
  if (
    before &&
    after &&
    before.endMs < after.startMs &&
    playheadMs > before.endMs &&
    playheadMs < after.startMs
  ) {
    return {
      beforeStableShotId: before.stableShotId,
      afterStableShotId: after.stableShotId,
    };
  }
  return null;
}

export function visualObjectLayerNudgeInput(
  shots: readonly StoryboardEditShot[],
  object: VisualObjectRef,
  deltaVisualLayers: number
) {
  if (object.type === "story-shot") {
    const shot = shots.find(s => s.stableShotId === object.stableShotId);
    if (!shot) return null;
    return {
      clipId: shotClipId(shot.stableShotId),
      startVisualLayer: Math.max(0, shot.timelineItem?.visualLayer ?? 0),
      deltaVisualLayers,
      startFrame: shot.timing.startFrame,
      deltaFrames: 0,
    };
  }
  const owner = shots.find(s => s.stableShotId === object.ownerStableShotId);
  if (!owner) return null;
  if (object.type === "image-clip") {
    const clip = owner.timelineItem?.imageClips?.find(c => c.id === object.clipId);
    if (!clip) return null;
    return {
      clipId: imageClipId(clip.id),
      startVisualLayer: Math.max(0, clip.visualLayer),
      deltaVisualLayers,
      startFrame: timelineImageClipStartFrame(clip, owner.timing.startFrame),
      deltaFrames: 0,
    };
  }
  const clip = owner.timelineItem?.visualClips?.find(c => c.id === object.clipId);
  if (!clip) return null;
  return {
    ...storyboardOwnedClipNudgeBase({
      ownerStartFrame: owner.timing.startFrame,
      clip,
    }),
    deltaVisualLayers,
    deltaFrames: 0,
  };
}

export function resolveTimelineContextBarDomain(input: {
  multiSelect: boolean;
  isReadOnlyEdition: boolean;
  lastSelectedDomain: TimelineContextBarSelectionDomain;
  selectedVisualObject: VisualObjectRef | null;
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
  if (!input.selectedVisualObject && input.hasGapAtPlayhead) {
    return "gap";
  }
  // 空白区域优先于「激活镜头」：镜头常是默认激活的，而播放头落在没有画面的
  // 空白处时，用户真正需要的是补齐空白，而不是对镜头做切割。
  if (input.hasGapAtPlayhead && !input.selectedVisualObject) {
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
  onNudgeSelectedLayer?: (object: VisualObjectRef, deltaLayers: number) => void;

  canSplitAt?: (ms: number) => boolean;
  canExtractAt?: (ms: number) => boolean;
  canInsertShot?: boolean;
  canDeleteShot?: boolean;
  anchorAtPlayhead?: StoryboardTimelineAnchor | null;
  canAnchorAtPlayhead?: boolean;
  onRunShotAction?: (
    action: StoryboardEditAction,
    shot: StoryboardEditShot,
    atMs: number
  ) => void;

  subtitleState: TimelineSubtitleState | null;
  selectedSubtitleCue: SubtitleCue | null;
  onClearSubtitleSelection?: () => void;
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
  onDeleteAudio?: (clipId: string) => void;

  gapAtPlayhead: TimelineContextGap | null;
  onCreateGapTransition?: (gap: TimelineContextGap) => void;

  canPasteVisualObject?: boolean;
  onPasteAtPlayhead?: () => void;
  canAddMusicTrack?: boolean;
  onAddMusicTrack?: () => void;
};

// 样式抄「基于当前内容生成」那类按钮（见 StudioCreateMenu）：圆角 pill、
// 边框 --panel-border、文字 --nayin-accent，随五行风格切换。
const BTN_CLASS =
  "shrink-0 whitespace-nowrap rounded-full border border-[var(--panel-border)] bg-background px-2 py-0.5 text-[11px] font-medium text-[var(--nayin-accent)] transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nayin-accent)] disabled:cursor-not-allowed disabled:opacity-40";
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
  const domain = resolveTimelineContextBarDomain({
    multiSelect: props.multiSelect,
    isReadOnlyEdition,
    lastSelectedDomain: props.lastSelectedDomain,
    selectedVisualObject: props.selectedVisualObject,
    hasActiveShot: Boolean(targetedShot),
    hasSelectedSubtitle: Boolean(props.selectedSubtitleCue && props.subtitleState),
    hasSelectedAudio: Boolean(props.selectedAudio),
    hasGapAtPlayhead: Boolean(props.gapAtPlayhead && props.onCreateGapTransition),
  });

  if (
    domain === "idle" &&
    !props.canPasteVisualObject &&
    !props.canAddMusicTrack
  ) {
    return null;
  }

  const visualLayerCount = Math.max(1, props.visualLayerCount);

  const busy =
    props.batchPending ||
    props.writePending ||
    props.pendingAction != null ||
    props.visualCommandPending ||
    props.subtitlePending ||
    props.audioPending ||
    props.gapPending ||
    props.pastePending;

  const badge = (text: string) => (
    <span
      data-testid="context-bar-target-badge"
      className="shrink-0 whitespace-nowrap text-[11px] font-medium text-foreground/70"
    >
      {text}
    </span>
  );

  let domainControls: ReactNode = null;

  if (domain === "multi-select") {
    domainControls = (
      <>
        {badge(
          props.batchSelection
            ? ui("V{0} · 已选 {1} 项", [
                props.batchSelection.layer + 1,
                props.batchSelection.objects.length,
              ])
            : ui("多选模式")
        )}
        {Array.from({ length: props.visualLayerCount }, (_, layer) => {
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
        })}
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
    domainControls = (
      <>
        {badge(
          ui("字幕 · 「{0}」", [snippetText(cue.text) || ui("空白字幕")])
        )}
        {props.onSplitSubtitle ? (
          <button
            type="button"
            data-testid="context-bar-subtitle-split"
            className={BTN_CLASS}
            disabled={busy || !split.enabled}
            title={
              (split.enabled ? ui("在播放头处拆分成两条字幕") : split.reason) ??
              undefined
            }
            onClick={() =>
              props.onSplitSubtitle?.({
                cueId: cue.id,
                splitFrame: props.playheadFrame,
                caretIndex,
                expectedTextRevision: cue.textRevision,
              })
            }
          >
            {ui("拆分")}
          </button>
        ) : null}
        {props.onMergeSubtitle ? (
          <>
            <button
              type="button"
              data-testid="context-bar-subtitle-merge-prev"
              className={BTN_CLASS}
              disabled={busy || !mergePrev.enabled}
              title={
                mergePrev.enabled ? undefined : (mergePrev.reason ?? undefined)
              }
              onClick={() =>
                props.onMergeSubtitle?.({
                  cueId: cue.id,
                  direction: "previous",
                })
              }
            >
              {ui("合并上一条")}
            </button>
            <button
              type="button"
              data-testid="context-bar-subtitle-merge-next"
              className={BTN_CLASS}
              disabled={busy || !mergeNext.enabled}
              title={
                mergeNext.enabled ? undefined : (mergeNext.reason ?? undefined)
              }
              onClick={() =>
                props.onMergeSubtitle?.({
                  cueId: cue.id,
                  direction: "next",
                })
              }
            >
              {ui("合并下一条")}
            </button>
          </>
        ) : null}
        {props.onDeleteSubtitle ? (
          <button
            type="button"
            data-testid="context-bar-subtitle-delete"
            className={BTN_DANGER_CLASS}
            disabled={busy}
            onClick={() => props.onDeleteSubtitle?.(cue.id)}
          >
            {ui("删除字幕")}
          </button>
        ) : null}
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
    domainControls = (
      <>
        {badge(
          clip.muted ? `${label} · ${ui("已静音")}` : `${label} · ${gainPct}%`
        )}
        {props.onSplitAudio ? (
          <button
            type="button"
            data-testid="context-bar-audio-split"
            className={BTN_CLASS}
            disabled={busy || !canSplitAudio}
            title={
              canSplitAudio ? ui("在播放头处切开音频") : ui("请将播放头移到音频片段内部")
            }
            onClick={() =>
              props.onSplitAudio?.({
                clipId: clip.id,
                atFrame: props.playheadFrame,
              })
            }
          >
            {ui("切开")}
          </button>
        ) : null}
        {props.onSetAudioMuted ? (
          <button
            type="button"
            data-testid="context-bar-audio-mute"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() =>
              props.onSetAudioMuted?.({
                clipId: clip.id,
                muted: !clip.muted,
              })
            }
          >
            {clip.muted ? ui("取消静音") : ui("静音")}
          </button>
        ) : null}
        {props.onSetAudioGain ? (
          <>
            <button
              type="button"
              data-testid="context-bar-audio-gain-down"
              className={BTN_CLASS}
              disabled={busy || clip.gain <= 0}
              onClick={() =>
                props.onSetAudioGain?.({
                  clipId: clip.id,
                  gain: Math.max(0, Math.round((clip.gain - 0.1) * 100) / 100),
                })
              }
            >
              {ui("音量 -")}
            </button>
            <button
              type="button"
              data-testid="context-bar-audio-gain-up"
              className={BTN_CLASS}
              disabled={busy || clip.gain >= 2}
              onClick={() =>
                props.onSetAudioGain?.({
                  clipId: clip.id,
                  gain: Math.min(2, Math.round((clip.gain + 0.1) * 100) / 100),
                })
              }
            >
              {ui("音量 +")}
            </button>
          </>
        ) : null}
        {props.onDeleteAudio ? (
          <button
            type="button"
            data-testid="context-bar-audio-delete"
            className={BTN_DANGER_CLASS}
            disabled={busy}
            onClick={() => props.onDeleteAudio?.(clip.id)}
          >
            {ui("删除音频")}
          </button>
        ) : null}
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

    domainControls = (
      <>
        {badge(
          `V${layer + 1} · ${obj.type === "image-clip" ? ui("图片") : ui("视频片段")}`
        )}
        {obj.type === "owned-video-clip" && props.onRunVisualCommand ? (
          <button
            type="button"
            data-testid="context-bar-visual-split"
            className={BTN_CLASS}
            disabled={busy || !can("split")}
            onClick={() => props.onRunVisualCommand?.(obj, "split", ctx)}
          >
            {ui("切一刀")}
          </button>
        ) : null}
        {props.onRunVisualCommand ? (
          <>
            <button
              type="button"
              data-testid="context-bar-visual-extract"
              className={BTN_CLASS}
              disabled={busy || !can("extract-frame")}
              onClick={() =>
                props.onRunVisualCommand?.(obj, "extract-frame", ctx)
              }
            >
              {ui("抽帧")}
            </button>
            <button
              type="button"
              data-testid="context-bar-visual-chat"
              className={BTN_CLASS}
              disabled={busy || !can("chat")}
              title={ui("把播放头这一帧放进对话框，接着说想怎么改")}
              onClick={() => {
                // 和输入框里的「播放头」按钮是同一件事：把这一帧引进对话框。
                // 对话框没接住（比如没暂停、没打开对话）时，退回原来的选中逻辑。
                if (sendPlayheadFrameToChat()) return;
                props.onRunVisualCommand?.(obj, "chat", ctx);
              }}
            >
              {ui("引用到对话")}
            </button>
            {can("copy") ? (
              <button
                type="button"
                data-testid="context-bar-visual-copy"
                className={BTN_CLASS}
                disabled={busy}
                onClick={() => props.onRunVisualCommand?.(obj, "copy", ctx)}
              >
                {ui("复制")}
              </button>
            ) : null}
          </>
        ) : null}
        {clipSpeed && props.onSetVideoPlaybackRate ? (
          <TimelineVideoSpeedControl
            target={clipSpeed.target}
            playbackRate={clipSpeed.playbackRate}
            disabled={busy}
            buttonClassName={BTN_CLASS}
            onChangeRate={props.onSetVideoPlaybackRate}
          />
        ) : null}
        {props.onNudgeSelectedLayer && visualLayerCount > 1 ? (
          <button
            type="button"
            data-testid={
              layer > 0
                ? "context-bar-visual-layer-down"
                : "context-bar-visual-layer-up"
            }
            title={layer > 0 ? ui("移到下一层") : ui("移到上一层")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => props.onNudgeSelectedLayer?.(obj, layer > 0 ? -1 : 1)}
          >
            {layer > 0 ? ui("下移") : ui("上移")}
          </button>
        ) : null}
        {props.onRunVisualCommand && can("set-anchor") ? (
          <button
            type="button"
            data-testid="context-bar-visual-anchor"
            title={ui("在播放头钉锚点")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => props.onRunVisualCommand?.(obj, "set-anchor", ctx)}
          >
            {ui("锚点")}
          </button>
        ) : null}
        {props.canDeleteSelectedVisualObjects ? (
          <button
            type="button"
            data-testid="delete-selected-visual-object"
            title={ui("删除 V{0} 所选片段", [layer + 1])}
            className={BTN_DANGER_CLASS}
            disabled={props.batchPending || props.writePending}
            onClick={() => props.onRequestSingleDelete?.(obj)}
          >
            {ui("删除")}
          </button>
        ) : null}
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
    domainControls = (
      <>
        {badge(ui("空白处"))}
        <button
          type="button"
          data-testid="context-bar-gap-fill"
          title={ui("生成衔接过渡方案")}
          className="shrink-0 whitespace-nowrap rounded border border-primary/50 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-40"
          disabled={busy || !props.onCreateGapTransition}
          onClick={() => props.onCreateGapTransition?.(gap)}
        >
          {ui("空白补齐")}
        </button>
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

    domainControls = (
      <>
        {badge(ui("第 {0} 镜 · V{1}", [shot.shotLabel, shotLayer + 1]))}
        {props.onRunShotAction ? (
          <>
            {splitReady ? (
              <button
                type="button"
                data-testid="context-bar-shot-split"
                className={BTN_CLASS}
                disabled={busy}
                title={ui("在播放头处切开这一镜")}
                onClick={() =>
                  props.onRunShotAction?.("split", shot, props.playheadMs)
                }
              >
                {ui("切一刀")}
              </button>
            ) : null}
            {extractReady ? (
              <button
                type="button"
                data-testid="context-bar-shot-extract"
                className={BTN_CLASS}
                disabled={busy}
                title={ui("抽取当前帧画面")}
                onClick={() => props.onRunShotAction?.("extract", shot, actionMs)}
              >
                {ui("抽帧")}
              </button>
            ) : null}
            <button
              type="button"
              data-testid="context-bar-shot-chat"
              className={BTN_CLASS}
              disabled={busy}
              title={ui("把播放头这一帧放进对话框，接着说想怎么改")}
              onClick={() => {
                if (sendPlayheadFrameToChat()) return;
                props.onRunShotAction?.("selectShot", shot, actionMs);
              }}
            >
              {ui("引用到对话")}
            </button>
          </>
        ) : null}
        {canCopyShot ? (
          <button
            type="button"
            data-testid="context-bar-shot-copy"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => props.onRunVisualCommand?.(shotObj, "copy", shotCtx)}
          >
            {ui("复制")}
          </button>
        ) : null}
        {shotSpeed && props.onSetVideoPlaybackRate ? (
          <TimelineVideoSpeedControl
            target={shotSpeed.target}
            playbackRate={shotSpeed.playbackRate}
            disabled={busy}
            buttonClassName={BTN_CLASS}
            onChangeRate={props.onSetVideoPlaybackRate}
          />
        ) : null}
        {props.onNudgeSelectedLayer && visualLayerCount > 1 ? (
          // 这一镜只可能在上移和下移之间二选一（V1 只能上移，顶层只能下移），
          // 所以合并为一个按钮。
          <button
            type="button"
            data-testid={
              shotLayer > 0
                ? "context-bar-shot-layer-down"
                : "context-bar-shot-layer-up"
            }
            title={shotLayer > 0 ? ui("移到下一层") : ui("移到上一层")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() =>
              props.onNudgeSelectedLayer?.(shotObj, shotLayer > 0 ? -1 : 1)
            }
          >
            {shotLayer > 0 ? ui("下移") : ui("上移")}
          </button>
        ) : null}
        {props.onRunShotAction && props.anchorAtPlayhead ? (
          <button
            type="button"
            data-testid="context-bar-shot-remove-anchor"
            title={ui("取消锚点")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() =>
              props.onRunShotAction?.("removeAnchor", shot, props.playheadMs)
            }
          >
            {ui("取消锚点")}
          </button>
        ) : props.onRunShotAction && props.canAnchorAtPlayhead ? (
          <button
            type="button"
            data-testid="context-bar-shot-add-anchor"
            title={ui("在播放头钉锚点")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() =>
              props.onRunShotAction?.("addAnchor", shot, props.playheadMs)
            }
          >
            {ui("锚点")}
          </button>
        ) : null}
        {props.onRunShotAction && props.canInsertShot ? (
          <button
            type="button"
            data-testid="context-bar-shot-insert-after"
            title={ui("在后面插入一镜")}
            className={BTN_CLASS}
            disabled={busy}
            onClick={() =>
              props.onRunShotAction?.("insertAfter", shot, actionMs)
            }
          >
            {ui("加镜")}
          </button>
        ) : null}
        {props.onRunShotAction && props.canDeleteShot ? (
          <button
            type="button"
            data-testid="context-bar-shot-delete"
            title={ui("删除这一镜")}
            className={BTN_DANGER_CLASS}
            disabled={busy}
            onClick={() => props.onRunShotAction?.("delete", shot, actionMs)}
          >
            {ui("删除")}
          </button>
        ) : null}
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
        {showTrailingActions && props.canAddMusicTrack && props.onAddMusicTrack ? (
          <button
            type="button"
            data-testid="context-bar-add-music-track"
            className={BTN_CLASS}
            disabled={busy}
            onClick={() => props.onAddMusicTrack?.()}
          >
            {ui("+ 音乐轨")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
