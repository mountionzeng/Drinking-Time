import { TimelinePositionContext, TimelinePositionView, timelinePlaybackFrame } from "../useTimelinePlaybackClock";
import { useTrackHeaderRail } from "../views/StoryboardHeaderRailContext";
import { TimelineClipMenu } from "../views/TimelineClipMenu";
import { formatStoryboardTimestamp } from "@/features/storyAgent/storyboardTiming";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
/**
 * Formal U6 audio lanes. They share the Storyboard viewport and interaction
 * shell, but every mutation remains a narrow intent handled by timelineMedia.
 * This component never constructs the next Timeline document or owns assets.
 */
import { startTransition, useCallback, useContext, useEffect, useRef, useState } from "react";
import { FolderOpen, Layers, Music2, Plus, Trash2, Volume2, VolumeX } from "lucide-react";
import { VideoMediaVersionSelect, type VideoMediaVersionBinding } from "./VideoMediaVersionSelect";
import {
  audioClipEndFrame,
  audioTrackId,
  type AudioClip,
  type AudioTrack,
  type TimelineAudioState,
} from "@shared/timelineAudioModel";
import { previewSubtitleCueSpeechMove } from "@shared/timelineSpeechBinding";
import type { TimelineSubtitleState } from "@shared/timelineSubtitleModel";
import type { SubtitleMovePreview } from "./SubtitleTrackRow";
import {
  frameToPx,
  pxDeltaToFrame,
  type TimelineViewport,
} from "@shared/timelineViewport";
import { timelineFramesToMs } from "@shared/storyMaterial";
import { storyboardEditPlayheadPx } from "../storyboardEditRow";
import {
  StoryboardAudioWaveformFill,
  type StoryboardAudioClip,
} from "../views/StoryboardAudioWaveform";
import {
  AUDIO_KIND_ORDER,
  timelineMediaKindProfile,
} from "./timelineMediaCapabilities";
import { cancelTimelinePointerDrag } from "./timelinePointerDrag";
import type {
  TimelineAudioAssetLibraryItem,
  TimelineNarrationCandidate,
} from "./useTimelineMediaController";

const DRAG_THRESHOLD_PX = 4;

type AudioDragKind = "move" | "trim-start" | "trim-end";
type AudioDragState = {
  clipId: string;
  kind: AudioDragKind;
  pointerId: number;
  originX: number;
  viewport: TimelineViewport;
  clip: AudioClip;
  deltaFrames: number;
  passedThreshold: boolean;
};

export type AudioTrackRowCallbacks = {
  onSplit?: (input: { clipId: string; atFrame: number }) => Promise<void> | void;
  onPause?: () => void;
  onSelectClip: (clipId: string | null) => void;
  onMove: (input: {
    clipId: string;
    toStartFrame: number;
  }) => Promise<void> | void;
  onTrim: (input: {
    clipId: string;
    edge: "start" | "end";
    deltaFrames: number;
  }) => Promise<void> | void;
  onDelete: (clipId: string) => Promise<void> | void;
};

export type AudioTrackBinding = AudioTrackRowCallbacks & {
  versions?: VideoMediaVersionBinding;
  storyId: number;
  audioState: TimelineAudioState;
  selectedClipId: string | null;
  pending: boolean;
  error: string | null;
  onSetGain: (input: { clipId: string; gain: number }) => Promise<void> | void;
  onSetMuted: (input: {
    clipId: string;
    muted: boolean;
  }) => Promise<void> | void;
  onSetFade: (input: {
    clipId: string;
    fadeInFrames?: number;
    fadeOutFrames?: number;
  }) => Promise<void> | void;
  onAdjustAudioRange?: (input: {
    trackId: string;
    clipId?: string;
    range: import("@shared/timelineAudioEditScope").AudioMixRange;
    startFrame: number;
    endFrame?: number;
    mixOperation: import("@shared/timelineAudioEditScope").AudioMixOperation;
  }) => Promise<boolean>;
  onReclassify: (input: {
    clipId: string;
    toKind: AudioTrack["kind"];
  }) => Promise<void> | void;
  narrationCandidates?: TimelineNarrationCandidate[];
  onGenerateNarration?: (subtitleCueId: string) => Promise<boolean>;
  onAdoptNarrationCandidate?: (input: {
    subtitleCueId: string;
    candidateAssetId: number;
    expectedTextRevision: number;
  }) => Promise<void> | void;
  onDiscardNarrationCandidate?: (candidateAssetId: number) => Promise<boolean>;
  audioAssets?: TimelineAudioAssetLibraryItem[];
  onRequestDeleteTrack?: (input: {
    trackNumber: number;
    kind: AudioTrack["kind"];
    label: string;
    clipIds: string[];
    onDismissEmpty?: () => void;
  }) => void;
  onInsertAsset?: (
    asset: TimelineAudioAssetLibraryItem,
    targetTrackId?: string
  ) => Promise<void> | void;
  onDiscardAsset?: (assetId: number) => Promise<boolean>;
  onRequestGenerateMusic?: (trackId?: string) => void;
  onAddMusicTrack?: () => Promise<void> | void;
  onRemoveMusicTrack?: (trackId: string) => Promise<void> | void;
  onSetTrackMuted?: (input: {
    kind: AudioTrack["kind"];
    trackId?: string;
    muted: boolean;
  }) => Promise<void> | void;
  onSetTrackGain?: (input: {
    kind: AudioTrack["kind"];
    trackId?: string;
    gain: number;
  }) => Promise<void> | void;
};

export function audioAssetUrl(storyId: number, assetId: number): string {
  return `/api/story-audio-asset/${storyId}/${assetId}`;
}

export function audioClipPlacement(
  clip: Pick<AudioClip, "timelineStartFrame" | "durationFrames">,
  viewport: TimelineViewport
): { leftPx: number; widthPx: number } {
  const leftPx = frameToPx(viewport, clip.timelineStartFrame);
  return {
    leftPx,
    widthPx: Math.max(
      4,
      frameToPx(viewport, clip.timelineStartFrame + clip.durationFrames) -
        leftPx
    ),
  };
}

/** Preview a gesture while preserving the no-speed source-duration identity. */
export function audioClipDragGhost(
  clip: AudioClip,
  drag: Pick<AudioDragState, "kind" | "deltaFrames" | "passedThreshold"> | null
): AudioClip {
  if (!drag || !drag.passedThreshold || drag.deltaFrames === 0) return clip;
  if (drag.kind === "move") {
    return {
      ...clip,
      timelineStartFrame: Math.max(
        0,
        clip.timelineStartFrame + drag.deltaFrames
      ),
    };
  }
  if (drag.kind === "trim-start") {
    const minDelta = Math.max(-clip.sourceInFrame, -clip.timelineStartFrame);
    const maxDelta = clip.durationFrames - 1;
    const delta = Math.max(minDelta, Math.min(maxDelta, drag.deltaFrames));
    return {
      ...clip,
      timelineStartFrame: clip.timelineStartFrame + delta,
      sourceInFrame: clip.sourceInFrame + delta,
      durationFrames: clip.durationFrames - delta,
    };
  }
  const delta = Math.max(-(clip.durationFrames - 1), drag.deltaFrames);
  return {
    ...clip,
    sourceOutFrame: clip.sourceOutFrame + delta,
    durationFrames: clip.durationFrames + delta,
  };
}

function waveformClip(
  storyId: number,
  kind: AudioTrack["kind"],
  clip: AudioClip
): StoryboardAudioClip {
  return {
    id: clip.id,
    name: `素材-${clip.assetId}`,
    kind:
      kind === "dialogue" || kind === "narration"
        ? "voice"
        : kind === "music"
          ? "music"
          : "source",
    audioUrl: audioAssetUrl(storyId, clip.assetId),
    startMs: timelineFramesToMs(clip.timelineStartFrame),
    endMs: timelineFramesToMs(audioClipEndFrame(clip)),
    sourceInMs: timelineFramesToMs(clip.sourceInFrame),
    sourceOutMs: timelineFramesToMs(clip.sourceOutFrame),
  };
}

type AudioMenuTarget = { clip: AudioClip; frame: number; x: number; y: number };

function AudioClipMenu({ target, clip, label, pending, onClose, onSplit, onTrim, onDelete }: {
  target: AudioMenuTarget;
  clip: AudioClip;
  label: string;
  pending: boolean;
  onClose: () => void;
} & Pick<AudioTrackRowCallbacks, "onSplit" | "onTrim" | "onDelete">) {
  const ui = useDesktopUiText();
  const fromStart = target.frame - clip.timelineStartFrame;
  const fromEnd = target.frame - audioClipEndFrame(clip);
  const inside = fromStart > 0 && fromEnd < 0;
  const actions = [
    {
      label: ui("在这里切一刀"), enabled: inside && !!onSplit && !clip.speechBindingId,
      hint: clip.speechBindingId ? ui("请先解除旁白与字幕的绑定再切割") : undefined,
      run: () => onSplit?.({ clipId: clip.id, atFrame: target.frame }),
    },
    { label: ui("剪掉此点之前"), enabled: inside, run: () => onTrim({ clipId: clip.id, edge: "start", deltaFrames: fromStart }) },
    { label: ui("剪掉此点之后"), enabled: inside, run: () => onTrim({ clipId: clip.id, edge: "end", deltaFrames: fromEnd }) },
    { label: ui("删除此声音片段"), enabled: true, run: () => onDelete(clip.id) },
  ];
  return (
    <TimelineClipMenu x={target.x} y={target.y} onClose={onClose}
      label={ui("{0}剪辑菜单", [label])} testId="storyboard-audio-menu">
      <div className="border-b border-border/60 px-3 pb-1 text-[9px] text-muted-foreground">
        {label} · {formatStoryboardTimestamp(timelineFramesToMs(target.frame))}
      </div>
      {actions.map(action => (
        <button key={action.label} type="button" role="menuitem" disabled={pending || !action.enabled} title={action.hint}
          className="block w-full px-3 py-1 text-left text-[11px] enabled:hover:bg-muted disabled:opacity-40"
          onClick={() => { onClose(); void action.run(); }}>
          {action.label}
        </button>
      ))}
    </TimelineClipMenu>
  );
}

export type LinkedMovePreview = NonNullable<ReturnType<typeof previewSubtitleCueSpeechMove>>;

export function AudioTrackRow({
  storyId,
  track,
  audioAssets = [],
  viewport,
  playheadMs,
  selectedClipId,
  pending,
  error,
  linkedMovePreview,
  multiSelectedClipIds,
  multiLinkedClipIds,
  multiCarvedPreviews,
  onSelectClip,
  onMove,
  onTrim,
  onSplit,
  onPause,
  onDelete,
}: {
  storyId: number;
  track: AudioTrack;
  audioAssets?: readonly TimelineAudioAssetLibraryItem[];
  viewport: TimelineViewport;
  playheadMs: number;
  selectedClipId: string | null;
  pending: boolean;
  error: string | null;
  linkedMovePreview?: LinkedMovePreview | null;
  multiSelectedClipIds?: ReadonlySet<string>;
  multiLinkedClipIds?: ReadonlySet<string>;
  multiCarvedPreviews?: ReadonlyArray<{ movedStart: number; movedEnd: number }>;
} & AudioTrackRowCallbacks) {
  const _ui = useDesktopUiText();
  const [drag, setDrag] = useState<AudioDragState | null>(null);
  const profile = timelineMediaKindProfile(track.kind);
  const position = useContext(TimelinePositionContext);
  const [menu, setMenu] = useState<AudioMenuTarget | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const closeMenu = useCallback(() => {
    setMenu(null);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);
  const menuClip = menu && track.clips.find(c => c.id === menu.clip.id &&
    c.timelineStartFrame === menu.clip.timelineStartFrame && c.sourceInFrame === menu.clip.sourceInFrame &&
    c.sourceOutFrame === menu.clip.sourceOutFrame);
  useEffect(() => {
    if (menu && !menuClip) setMenu(null);
  }, [menu, menuClip]);
  const openMenu = (clip: AudioClip, target: HTMLElement, frame: number, x: number, y: number) => {
    triggerRef.current = target;
    onPause?.();
    setMenu({ clip, frame, x, y });
    // Paint the local menu before rendering the workspace-wide audio inspector.
    startTransition(() => onSelectClip(clip.id));
  };

  const beginDrag = useCallback(
    (
      event: React.PointerEvent<HTMLElement>,
      clip: AudioClip,
      kind: AudioDragKind
    ) => {
      if (pending || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture?.(event.pointerId);
      onSelectClip(clip.id);
      setDrag({
        clipId: clip.id,
        kind,
        pointerId: event.pointerId,
        originX: event.clientX,
        viewport,
        clip,
        deltaFrames: 0,
        passedThreshold: false,
      });
    },
    [onSelectClip, pending, viewport]
  );

  const updateDrag = useCallback((event: React.PointerEvent<HTMLElement>) => {
    setDrag(current => {
      if (!current || current.pointerId !== event.pointerId) return current;
      const dx = event.clientX - current.originX;
      const passedThreshold =
        current.passedThreshold || Math.abs(dx) >= DRAG_THRESHOLD_PX;
      if (!passedThreshold) return current;
      return {
        ...current,
        passedThreshold,
        deltaFrames: pxDeltaToFrame(current.viewport, dx),
      };
    });
  }, []);

  const finishDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const current = drag;
      setDrag(null);
      if (
        !current ||
        current.pointerId !== event.pointerId ||
        !current.passedThreshold
      ) {
        return;
      }
      const ghost = audioClipDragGhost(current.clip, current);
      if (current.kind === "move") {
        if (ghost.timelineStartFrame !== current.clip.timelineStartFrame) {
          void onMove({
            clipId: current.clipId,
            toStartFrame: ghost.timelineStartFrame,
          });
        }
        return;
      }
      const deltaFrames =
        current.kind === "trim-start"
          ? ghost.sourceInFrame - current.clip.sourceInFrame
          : ghost.sourceOutFrame - current.clip.sourceOutFrame;
      if (deltaFrames !== 0) {
        void onTrim({
          clipId: current.clipId,
          edge: current.kind === "trim-start" ? "start" : "end",
          deltaFrames,
        });
      }
    },
    [drag, onMove, onTrim]
  );
  const cancelDrag = useCallback((event: React.PointerEvent<HTMLElement>) => {
    setDrag(current => cancelTimelinePointerDrag(current, event.pointerId));
  }, []);

  const onClipKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>, clip: AudioClip) => {
      if (pending) return;
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        void onDelete(clip.id);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onSelectClip(null);
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const delta = event.key === "ArrowLeft" ? -1 : 1;
        void onMove({
          clipId: clip.id,
          toStartFrame: Math.max(0, clip.timelineStartFrame + delta),
        });
      }
    },
    [onDelete, onMove, onSelectClip, pending]
  );

  const onHandleKeyDown = useCallback(
    (
      event: React.KeyboardEvent<HTMLElement>,
      clip: AudioClip,
      edge: "start" | "end"
    ) => {
      if (pending) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      event.stopPropagation();
      const desired = event.key === "ArrowLeft" ? -1 : 1;
      const ghost = audioClipDragGhost(clip, {
        kind: edge === "start" ? "trim-start" : "trim-end",
        deltaFrames: desired,
        passedThreshold: true,
      });
      const deltaFrames =
        edge === "start"
          ? ghost.sourceInFrame - clip.sourceInFrame
          : ghost.sourceOutFrame - clip.sourceOutFrame;
      if (deltaFrames !== 0)
        void onTrim({ clipId: clip.id, edge, deltaFrames });
    },
    [onTrim, pending]
  );

  const rovingId = track.clips.some(clip => clip.id === selectedClipId)
    ? selectedClipId
    : (track.clips[0]?.id ?? null);
  const trackId = audioTrackId(track);
  const trackDisplayLabel = track.label ? _ui(track.label) : _ui(profile.label);

  return (
    <div
      className="relative isolate h-12 min-w-0 overflow-hidden border-b border-r bg-muted/10"
      style={{
        borderColor: "color-mix(in srgb, var(--panel-border) 62%, transparent)",
      }}
      aria-label={_ui("{0}轨", [trackDisplayLabel])}
      data-storyboard-audio-layer={track.kind}
      data-storyboard-audio-track-id={trackId}
      data-timeline-marquee-surface="true"
      data-testid={`storyboard-audio-track-${trackId}`}
      onPointerMove={updateDrag}
      onPointerUp={finishDrag}
      onPointerCancel={cancelDrag}
    >
      {track.clips.map(clip => {
        const activeDrag = drag?.clipId === clip.id ? drag : null;
        const linkedFullShift =
          linkedMovePreview?.isFullClip &&
          linkedMovePreview.narrationClipId === clip.id
            ? linkedMovePreview.deltaFrames
            : 0;
        const baseGhost = audioClipDragGhost(clip, activeDrag);
        const ghost =
          linkedFullShift !== 0
            ? { ...baseGhost, timelineStartFrame: baseGhost.timelineStartFrame + linkedFullShift }
            : baseGhost;
        const placement = audioClipPlacement(ghost, viewport);
        const selected = selectedClipId === clip.id;
        const assetName = audioAssets.find(asset => asset.id === clip.assetId)?.displayName;
        const clipLabel = assetName || `${_ui(profile.label)} ${_ui("· 素材 #")}${clip.assetId}`;
        return (
          <div
            key={clip.id}
            role="button"
            tabIndex={clip.id === rovingId ? 0 : -1}
            aria-label={_ui("{0} · 素材 {1}", [_ui(profile.label), clip.assetId])}
            title={`${clipLabel} · ${(clip.durationFrames / 30).toFixed(1)}s`}
            aria-selected={selected}
            data-timeline-media-keyboard="true"
            aria-haspopup="menu"
            aria-keyshortcuts="Shift+F10 ContextMenu Delete Backspace"
            data-testid={`storyboard-audio-clip-${clip.id}`}
            data-selected={selected ? "true" : "false"}
            data-batch-selected={multiSelectedClipIds?.has(clip.id) ? "true" : undefined}
            data-multi-linked={multiLinkedClipIds?.has(clip.id) ? "true" : undefined}
            className={`absolute bottom-0 top-0 overflow-hidden rounded-[2px] border ${profile.tone} ${clip.muted || track.muted ? "opacity-45" : ""} ${activeDrag?.passedThreshold ? "opacity-70" : ""} ${linkedFullShift !== 0 ? "opacity-70 ring-1 ring-primary/60" : ""}`}
            style={{ left: placement.leftPx, width: placement.widthPx }}
            onPointerDown={event => beginDrag(event, clip, "move")}
            onClick={() => onSelectClip(clip.id)}
            onContextMenu={event => {
              event.preventDefault();
              event.stopPropagation();
              const rect = event.currentTarget.getBoundingClientRect();
              const frame = clip.timelineStartFrame + pxDeltaToFrame(viewport, event.clientX - rect.left);
              openMenu(clip, event.currentTarget, frame, event.clientX, event.clientY);
            }}
            onKeyDown={event => {
              if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                event.preventDefault();
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                const frame = timelinePlaybackFrame(position?.getTimeMs() ?? playheadMs);
                openMenu(clip, event.currentTarget, frame, rect.left + rect.width / 2, rect.bottom);
                return;
              }
              onClipKeyDown(event, clip);
            }}
          >
            <StoryboardAudioWaveformFill
              clip={waveformClip(storyId, track.kind, ghost)}
            />
            {selected ? (
              <span className="pointer-events-none absolute left-3 right-3 top-0.5 truncate text-center text-[7px] font-medium leading-3 text-current drop-shadow-sm">
                {_ui("拖右侧展开后续素材")}</span>
            ) : null}
            <span
              role="slider"
              tabIndex={selected ? 0 : -1}
              aria-label={_ui("{0}入点", [_ui(profile.label)])}
              aria-valuenow={clip.sourceInFrame}
              title={_ui("向右拖动，从原始素材更后的位置开始")}
              data-visible={selected ? "true" : "false"}
              data-testid={`storyboard-audio-handle-start-${clip.id}`}
              className={`absolute bottom-0 left-0 top-0 z-10 w-3 cursor-ew-resize border-r border-current bg-[var(--background)]/55 transition-opacity focus:opacity-100 ${selected ? "opacity-80" : "opacity-0 hover:opacity-70"}`}
              onPointerDown={event => beginDrag(event, clip, "trim-start")}
              onKeyDown={event => onHandleKeyDown(event, clip, "start")}
            />
            <span className="pointer-events-none absolute bottom-0 left-3 max-w-[calc(100%-24px)] truncate rounded-sm bg-[var(--background)]/85 px-1 text-[10px] font-medium leading-4">
              {clipLabel}
              {track.kind === "dialogue"
                ? ` · ${clip.speakerLabel ?? (clip.speakerId === "unassigned" ? _ui("未分配人物") : clip.speakerId)}`
                : ""}
              {clip.textStale ? _ui(" · 文字已变化") : ""}
            </span>
            <span
              role="slider"
              tabIndex={selected ? 0 : -1}
              aria-label={_ui("{0}出点", [_ui(profile.label)])}
              aria-valuenow={clip.sourceOutFrame}
              title={_ui("向右拖动，展开原始素材的后续内容")}
              data-visible={selected ? "true" : "false"}
              data-testid={`storyboard-audio-handle-end-${clip.id}`}
              className={`absolute bottom-0 right-0 top-0 z-10 w-3 cursor-ew-resize border-l border-current bg-[var(--background)]/55 transition-opacity focus:opacity-100 ${selected ? "opacity-80" : "opacity-0 hover:opacity-70"}`}
              onPointerDown={event => beginDrag(event, clip, "trim-end")}
              onKeyDown={event => onHandleKeyDown(event, clip, "end")}
            />
          </div>
        );
      })}
      {linkedMovePreview && !linkedMovePreview.isFullClip ? (
        <div
          data-testid="storyboard-audio-linked-move-preview"
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 top-0 z-20 rounded-[2px] border border-dashed border-primary bg-primary/15"
          style={(() => {
            const p = audioClipPlacement(
              {
                timelineStartFrame: linkedMovePreview.movedStart,
                durationFrames: Math.max(
                  1,
                  linkedMovePreview.movedEnd - linkedMovePreview.movedStart
                ),
              },
              viewport
            );
            return { left: p.leftPx, width: p.widthPx };
          })()}
        />
      ) : null}
      {multiCarvedPreviews?.map((slice, idx) => {
        const p = audioClipPlacement(
          {
            timelineStartFrame: slice.movedStart,
            durationFrames: Math.max(1, slice.movedEnd - slice.movedStart),
          },
          viewport
        );
        return (
          <div
            key={`multi-carved-${idx}`}
            data-testid="storyboard-audio-multi-carved-preview"
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 top-0 z-20 rounded-[2px] border border-dashed border-amber-500 bg-amber-400/20"
            style={{ left: p.leftPx, width: p.widthPx }}
          />
        );
      })}
      {menu && menuClip && (
        <AudioClipMenu target={menu} clip={menuClip} label={_ui(profile.label)} pending={pending}
          onClose={closeMenu} onSplit={onSplit} onTrim={onTrim} onDelete={onDelete} />
      )}
      <TimelinePositionView fallbackMs={playheadMs}>{ms => {
        const playheadPx = storyboardEditPlayheadPx(ms, viewport);
        return playheadPx != null ? (
        <span
          className="pointer-events-none absolute bottom-0 top-0 z-30 w-px -translate-x-1/2 bg-rose-500"
          style={{ left: playheadPx }}
          data-testid={`storyboard-audio-playhead-${trackId}`}
        />
      ) : null;
      }}</TimelinePositionView>
      <span aria-live="polite" className={selectedClipId && track.clips.some(c => c.id === selectedClipId) && (pending || error)
        ? "pointer-events-none sticky left-1 z-30 rounded-sm bg-background px-1 text-[10px]" : "sr-only"}>
        {pending ? _ui("{0}保存中", [_ui(profile.label)]) : (error ?? "")}
      </span>
    </div>
  );
}

function AudioTrackHeader({
  sourceLabel,
  kind,
  trackId,
  trackNumber,
  muted,
  onToggleMute,
  onRemove,
  onGenerateMusic,
  pending,
  action,
  tools,
  versions,
  onDeleteTrack,
  canDeleteTrack = false,
  isEmpty = false,
}: {
  versions?: VideoMediaVersionBinding;
  sourceLabel?: string;
  kind: AudioTrack["kind"] | null;
  trackId?: string;
  trackNumber?: number;
  muted?: boolean;
  onToggleMute?: () => void;
  onRemove?: () => void;
  onGenerateMusic?: () => void;
  pending?: boolean;
  action?: React.ReactNode;
  tools?: React.ReactNode;
  onDeleteTrack?: () => void;
  canDeleteTrack?: boolean;
  isEmpty?: boolean;
}) {
  const _ui = useDesktopUiText();
  const rail = useTrackHeaderRail();
  const expanded = rail.expanded;
  const label = sourceLabel ?? (kind ? timelineMediaKindProfile(kind).label : "声音");
  const headerTestId = trackId
    ? `storyboard-audio-header-${trackId}`
    : kind
      ? `storyboard-audio-header-${kind}`
      : undefined;
  return (
    <div
      role="rowheader"
      data-storyboard-header-rail="true"
      data-header-expanded={expanded ? "true" : "false"}
      className={`sticky left-0 h-12 min-w-0 border-b border-r text-[10px] font-medium text-muted-foreground ${
        expanded ? "z-50" : "z-20"
      }`}
      style={{
        borderColor: "color-mix(in srgb, var(--panel-border) 62%, transparent)",
        background: "var(--background)",
      }}
      data-testid={headerTestId}
      onPointerEnter={rail.onPointerEnter}
      onPointerLeave={rail.onPointerLeave}
      onFocusCapture={rail.onFocusCapture}
      onBlurCapture={rail.onBlurCapture}
    >
      <div
        className={`absolute inset-y-0 left-0 flex flex-col justify-center gap-0.5 border-r transition-[width,box-shadow] duration-150 ${
          expanded
            ? "w-[176px] px-1.5 py-1 shadow-md"
            : "w-12 items-center overflow-hidden px-1 py-1"
        }`}
        style={{
          borderColor: expanded
            ? "color-mix(in srgb, var(--panel-border) 72%, transparent)"
            : "transparent",
          background: "var(--background)",
        }}
      >
        <div
          className={`flex min-w-0 items-center gap-0.5 ${
            expanded ? "w-full justify-between" : "justify-center"
          }`}
        >
          <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            {trackNumber != null ? (
              <span className="font-mono text-[10px] font-medium text-muted-foreground">
                A{trackNumber}
              </span>
            ) : !expanded ? (
              <span className="font-mono text-[10px] font-medium text-muted-foreground">
                A
              </span>
            ) : null}
            <span className={expanded ? "" : "sr-only"}>{_ui(label)}</span>
          </span>
          {kind ? (
            <span className={expanded ? "flex shrink-0 items-center gap-0.5" : "sr-only"}>
              {kind === "music" && onGenerateMusic ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={onGenerateMusic}
                  data-testid="audio-library-generate-music"
                  title={_ui("生成或导入此轨配乐")}
                  aria-label={_ui("生成或导入此轨配乐")}
                  className="flex size-4 shrink-0 items-center justify-center rounded-sm text-[var(--nayin-accent)] transition hover:bg-muted disabled:opacity-40"
                >
                  <Music2 className="size-2.5" />
                </button>
              ) : null}
              {onToggleMute ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={onToggleMute}
                  aria-pressed={muted}
                  aria-label={muted ? _ui("取消静音 {0}", [_ui(label)]) : _ui("静音 {0}", [_ui(label)])}
                  title={muted ? _ui("取消静音") : _ui("静音此轨")}
                  data-testid={trackId ? `audio-track-mute-${trackId}` : undefined}
                  className={`flex size-4 shrink-0 items-center justify-center rounded-sm transition hover:bg-muted disabled:opacity-40 ${muted ? "text-destructive" : ""}`}
                >
                  {muted ? <VolumeX className="size-2.5" /> : <Volume2 className="size-2.5" />}
                </button>
              ) : null}
              {onRemove ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={onRemove}
                  aria-label={_ui("删除 {0}", [_ui(label)])}
                  title={_ui("删除新增音乐轨")}
                  data-testid={trackId ? `audio-remove-track-${trackId}` : undefined}
                  className="flex size-4 shrink-0 items-center justify-center rounded-sm text-destructive/80 transition hover:bg-muted hover:text-destructive disabled:opacity-40"
                >
                  <Trash2 className="size-2.5" />
                </button>
              ) : null}
              {!trackId || trackId === kind ? (
                <VideoMediaVersionSelect kind={kind} binding={versions} />
              ) : null}
              {onDeleteTrack && canDeleteTrack && !onRemove ? (
                <button
                  type="button"
                  data-testid={`storyboard-audio-header-delete-${kind}`}
                  className="flex size-5 shrink-0 items-center justify-center rounded-sm text-destructive transition hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={onDeleteTrack}
                  aria-label={isEmpty ? _ui("删除音轨 {0}", [label]) : _ui("清空音轨 {0}", [label])}
                  title={isEmpty ? _ui("删除这条空音轨") : _ui("清空这一条音轨的全部片段")}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          ) : null}
        </div>
        {tools || action ? (
          <div
            className={`items-center justify-between gap-1 ${
              expanded ? "flex w-full" : "sr-only"
            }`}
          >
            {tools}
            {action}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * 「删除空音轨」只是把这条空轨藏起来。空轨之所以会显示，是因为它有版本历史；
 * 记录只放在组件内存里时，刷新或换会话就丢了，用户删过的空轨会原样回来。
 * 所以按故事存进本机，和协作画面轨的隐藏偏好一致。轨里一旦有片段，仍然会显示。
 */
const dismissedEmptyAudioKey = (storyId: number) => `dt:audio-dismissed-empty:${storyId}`;

export function readDismissedEmptyAudioKinds(storyId: number): ReadonlySet<AudioTrack["kind"]> {
  try {
    const raw = window.localStorage.getItem(dismissedEmptyAudioKey(storyId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? (parsed.filter(item => typeof item === "string") as AudioTrack["kind"][]) : []);
  } catch {
    return new Set();
  }
}

function writeDismissedEmptyAudioKinds(storyId: number, kinds: ReadonlySet<AudioTrack["kind"]>) {
  try {
    window.localStorage.setItem(dismissedEmptyAudioKey(storyId), JSON.stringify(Array.from(kinds)));
  } catch {
    // 存储被禁用时只在本次会话内生效。
  }
}

/** Render content tracks by default; all five empty tracks collapse to one row. */
export function AudioTrackSection({
  versions,
  storyId,
  audioState,
  viewport,
  playheadMs,
  selectedClipId,
  pending,
  error,
  onSelectClip,
  onMove,
  onTrim,
  onSplit,
  onPause,
  onDelete,
  onRequestAdd,
  addControl,
  audioAssets = [],
  onRequestDeleteTrack,
  onInsertAsset,
  onDiscardAsset,
  onRequestGenerateMusic,
  onAddMusicTrack,
  onRemoveMusicTrack,
  onSetTrackMuted,
  subtitleState,
  subtitleMovePreview,
  multiSelectedClipIds,
  multiLinkedClipIds,
  multiCarvedPreviews,
  columnSpan = 1,
}: {
  versions?: VideoMediaVersionBinding;
  storyId: number;
  audioState: TimelineAudioState;
  subtitleState?: TimelineSubtitleState | null;
  subtitleMovePreview?: SubtitleMovePreview | null;
  multiSelectedClipIds?: ReadonlySet<string>;
  multiLinkedClipIds?: ReadonlySet<string>;
  multiCarvedPreviews?: ReadonlyArray<{ movedStart: number; movedEnd: number }>;
  viewport: TimelineViewport;
  playheadMs: number;
  selectedClipId: string | null;
  pending: boolean;
  error: string | null;
  onRequestAdd: () => void;
  addControl?: React.ReactNode;
  audioAssets?: TimelineAudioAssetLibraryItem[];
  onRequestDeleteTrack?: (input: {
    trackNumber: number;
    kind: AudioTrack["kind"];
    label: string;
    clipIds: string[];
    onDismissEmpty?: () => void;
  }) => void;
  onInsertAsset?: (
    asset: TimelineAudioAssetLibraryItem,
    targetTrackId?: string
  ) => Promise<void> | void;
  onDiscardAsset?: (assetId: number) => Promise<boolean>;
  onRequestGenerateMusic?: (trackId?: string) => void;
  onAddMusicTrack?: () => Promise<void> | void;
  onRemoveMusicTrack?: (trackId: string) => Promise<void> | void;
  onSetTrackMuted?: (input: {
    kind: AudioTrack["kind"];
    trackId?: string;
    muted: boolean;
  }) => Promise<void> | void;
  columnSpan?: number;
} & AudioTrackRowCallbacks) {
  const _ui = useDesktopUiText();
  const [showEmpty, setShowEmpty] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [dismissedKinds, setDismissedKinds] = useState<ReadonlySet<AudioTrack["kind"]>>(() =>
    readDismissedEmptyAudioKinds(storyId)
  );
  const orderedTracks = AUDIO_KIND_ORDER.flatMap(kind =>
    audioState.tracks.filter(track => track.kind === kind)
  );
  const musicTracks = orderedTracks.filter(track => track.kind === "music");
  const contentTracks = orderedTracks.filter(track => {
    const id = audioTrackId(track);
    const isExtraMusic = track.kind === "music" && id !== "music";
    return Boolean(
      isExtraMusic ||
        track.clips.length ||
        (!dismissedKinds.has(track.kind) &&
          versions?.history?.entries.some(entry => entry.kind === track.kind))
    );
  });

  const controls = (
    <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
      {onAddMusicTrack ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => void onAddMusicTrack()}
          data-testid="audio-add-music-track"
          title={_ui("新增音乐轨（免费叠加一层音乐剪辑栏）")}
          aria-label={_ui("新增音乐轨")}
          className="flex size-5 shrink-0 items-center justify-center rounded-sm border border-border/70 text-foreground transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
        >
          <Plus className="size-3 shrink-0" />
        </button>
      ) : null}
      {onRequestGenerateMusic && musicTracks.length === 0 ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => onRequestGenerateMusic()}
          data-testid="audio-library-generate-music"
          title={_ui("生成新音乐 / New music")}
          aria-label={_ui("生成新音乐 / New music")}
          className="flex size-5 shrink-0 items-center justify-center rounded-sm text-[var(--nayin-accent)] transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
        >
          <Music2 className="size-3 shrink-0" />
        </button>
      ) : null}
      <div className="flex items-center justify-between gap-0.5">
        <button
          type="button"
          aria-expanded={showLibrary}
          aria-label={_ui("声音素材库，{0} 份素材", [audioAssets.length])}
          onClick={() => setShowLibrary(value => !value)}
          data-testid="audio-library-toggle"
          className="flex h-6 min-w-0 items-center gap-0.5 whitespace-nowrap rounded-sm text-[9px] font-normal transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <FolderOpen className="size-2.5 shrink-0" />
          {_ui("素材")}{audioAssets.length}
        </button>
        <button
          type="button"
          onClick={() => setShowEmpty(value => !value)}
          aria-pressed={showEmpty}
          aria-label={showEmpty ? _ui("收起空轨") : _ui("显示空轨")}
          title={showEmpty ? _ui("收起空轨") : _ui("显示空轨")}
          className="flex size-5 shrink-0 items-center justify-center rounded-sm transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Layers className="size-3" />
        </button>
      </div>
    </div>
  );

  if (contentTracks.length === 0 && audioAssets.length === 0) {
    return (
      <>
        <AudioTrackHeader
          kind={null}
          action={
            addControl ?? (
              <button
                type="button"
                disabled={pending}
                onClick={onRequestAdd}
                className="rounded-sm border border-border px-1.5 py-0.5 text-[8px] font-medium text-foreground disabled:opacity-40"
              >
                {_ui("添加声音")}</button>
            )
          }
        />
        <div
          role="cell"
          style={{ gridColumn: `span ${Math.max(1, columnSpan)}` }}
          data-testid="storyboard-audio-empty-row"
          data-storyboard-audio-layer=""
          className="flex h-12 items-center justify-center border-b border-r text-[8px] text-muted-foreground/70"
        >
          {_ui("对白、旁白、音乐、环境声、音效和原声会显示在这里")}</div>
      </>
    );
  }

  const visibleTracksUnsorted = showEmpty ? orderedTracks : contentTracks;
  const visibleTracks = [...visibleTracksUnsorted].sort((a, b) => (a.sourceTrack?.index ?? 100) - (b.sourceTrack?.index ?? 100));
  const linkedNarrationMovePreview =
    subtitleState && subtitleMovePreview
      ? previewSubtitleCueSpeechMove(subtitleState, audioState, subtitleMovePreview)
      : null;
  return (
    <>
      {audioAssets.length > 0 ? (
        <div className={showLibrary ? "contents" : "hidden"}>
          <AudioTrackHeader kind={null} />
          <div
            role="cell"
            style={{ gridColumn: `span ${Math.max(1, columnSpan)}` }}
            className="flex min-h-20 gap-2 overflow-x-auto border-b border-r bg-muted/5 p-2"
            data-testid="storyboard-audio-asset-library"
          >
            {audioAssets.map(asset => (
              <div
                key={asset.id}
                className="flex min-w-[240px] max-w-[320px] flex-col gap-1 rounded-sm border border-border/60 bg-background p-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[9px]">
                  <span className="truncate font-medium">
                    {asset.displayName || _ui("声音素材 #{0}", [asset.id])}
                  </span>
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {(asset.durationFrames / 30).toFixed(1)}s
                  </span>
                </div>
                <audio
                  controls
                  preload="none"
                  src={asset.audioUrl}
                  className="h-7 w-full"
                  aria-label={_ui("试听声音素材 {0}", [asset.id])}
                />
                <div className="flex flex-wrap items-center gap-1 text-[8px]">
                  {asset.mediaKind === "music" && musicTracks.length > 1 ? (
                    musicTracks.map((mt, mtIdx) => {
                      const mtId = audioTrackId(mt);
                      const mtLabel = mt.label ?? `音乐 ${mtIdx + 1}`;
                      return (
                        <button
                          key={mtId}
                          type="button"
                          disabled={pending || !onInsertAsset}
                          onClick={() => void onInsertAsset?.(asset, mtId)}
                          data-testid={`audio-asset-insert-${asset.id}-${mtId}`}
                          className="rounded-sm border border-border px-1.5 py-0.5 disabled:opacity-40"
                        >
                          {_ui("放入{0}", [_ui(mtLabel)])}
                        </button>
                      );
                    })
                  ) : (
                    <button
                      type="button"
                      disabled={pending || !onInsertAsset}
                      onClick={() => void onInsertAsset?.(asset)}
                      className="rounded-sm border border-border px-1.5 py-0.5 disabled:opacity-40"
                    >
                      {asset.referenced ? _ui("再次放入播放头") : _ui("放入播放头")}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pending || asset.referenced || !onDiscardAsset}
                    title={
                      asset.referenced
                        ? _ui("时间线或历史版本正在使用此素材")
                        : _ui("删除这份完整素材")
                    }
                    onClick={() => void onDiscardAsset?.(asset.id)}
                    className="rounded-sm border border-destructive/40 px-1.5 py-0.5 text-destructive disabled:opacity-40"
                  >
                    {_ui("删除素材")}</button>
                  {asset.referenced ? (
                    <span className="text-muted-foreground">{_ui("版本中使用")}</span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {visibleTracks.length === 0 ? (
        <>
          <AudioTrackHeader kind={null} tools={addControl} action={controls} />
          <div data-storyboard-audio-layer=""
            role="cell"
            style={{ gridColumn: `span ${Math.max(1, columnSpan)}` }}
            className="flex h-12 items-center justify-center border-b border-r text-[8px] text-muted-foreground/70"
          >
            {_ui("把完整素材放到播放头后，可在时间线上裁剪和调整")}</div>
        </>
      ) : null}
      {visibleTracks.map((track, index) => {
        const trackId = audioTrackId(track);
        const isExtraMusic = track.kind === "music" && trackId !== "music";
        const musicIndex =
          track.kind === "music" ? musicTracks.indexOf(track) : -1;
        const headerLabel =
          track.sourceTrack?.label ??
          track.label ??
          (track.kind === "music" && musicTracks.length > 1 && musicIndex >= 0
            ? `音乐 ${musicIndex + 1}`
            : undefined);
        return (
          <div key={trackId} className="contents">
            <AudioTrackHeader
              kind={track.kind}
              trackId={trackId}
              trackNumber={track.sourceTrack?.index ?? index + 1}
              sourceLabel={headerLabel}
              muted={track.muted}
              pending={pending}
              canDeleteTrack={!pending}
              isEmpty={track.clips.length === 0}
              onDeleteTrack={() => {
                if (pending) return;
                const trackNumber = track.sourceTrack?.index ?? index + 1;
                const trackLabel =
                  headerLabel ?? timelineMediaKindProfile(track.kind).label;
                const clipIds = track.clips.map(clip => clip.id);
                const dismissEmpty = () =>
                  setDismissedKinds(prev => {
                    const next = new Set(prev);
                    next.add(track.kind);
                    writeDismissedEmptyAudioKinds(storyId, next);
                    return next;
                  });
                if (onRequestDeleteTrack) {
                  onRequestDeleteTrack({
                    trackNumber,
                    kind: track.kind,
                    label: trackLabel,
                    clipIds,
                    onDismissEmpty: dismissEmpty,
                  });
                  return;
                }
                if (clipIds.length === 0) {
                  dismissEmpty();
                  return;
                }
                void (async () => {
                  for (const clipId of clipIds) {
                    await onDelete(clipId);
                  }
                })();
              }}
              onToggleMute={
                track.kind === "music" && onSetTrackMuted
                  ? () =>
                      void onSetTrackMuted({
                        kind: track.kind,
                        trackId,
                        muted: !track.muted,
                      })
                  : undefined
              }
              onGenerateMusic={
                track.kind === "music" && onRequestGenerateMusic
                  ? () => onRequestGenerateMusic(trackId)
                  : undefined
              }
              onRemove={
                isExtraMusic && onRemoveMusicTrack
                  ? () => void onRemoveMusicTrack(trackId)
                  : undefined
              }
              versions={versions}
              tools={index === 0 ? addControl : undefined}
              action={index === 0 ? controls : undefined}
            />
            <div
              role="cell"
              style={{ gridColumn: `span ${Math.max(1, columnSpan)}` }}
            >
              <AudioTrackRow
                storyId={storyId}
                track={track}
                audioAssets={audioAssets}
                viewport={viewport}
                playheadMs={playheadMs}
                selectedClipId={selectedClipId}
                pending={pending}
                error={error}
                linkedMovePreview={track.kind === "narration" ? linkedNarrationMovePreview : null}
                multiSelectedClipIds={multiSelectedClipIds}
                multiLinkedClipIds={multiLinkedClipIds}
                multiCarvedPreviews={track.kind === "narration" ? multiCarvedPreviews : undefined}
                onSelectClip={onSelectClip}
                onMove={onMove}
                onTrim={onTrim}
                onSplit={onSplit}
                onPause={onPause}
                onDelete={onDelete}
              />
            </div>
          </div>
        );
      })}
    </>
  );
}
