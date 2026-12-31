import { TimelinePositionView } from "../useTimelinePlaybackClock";
import { useTrackHeaderRail } from "../views/StoryboardHeaderRailContext";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
/**
 * 字幕轨：主画面之下、声音之上的唯一一条可编辑字幕行。
 *
 * 这个组件只做「把 cue 画成块 + 收集用户意图」。所有规则（帧、拆分、合并、
 * 文字权威性）都在 shared/timelineSubtitleModel，所有写入都经由父级传进来的
 * 窄命令回调 → timelineMedia 路由。它自己不算下一份文档、不持有版本号。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  frameToPx,
  pxDeltaToFrame,
  type TimelineViewport,
} from "@shared/timelineViewport";
import {
  MIN_SUBTITLE_CUE_FRAMES,
  SCREEN_TEXT_TRACK_ID,
  SUBTITLE_TRACK_ID,
  subtitleCueEndFrame,
  type SubtitleCandidate,
  type SubtitleCue,
  type SubtitleTrack,
  type SubtitleMergeDirection,
} from "@shared/timelineSubtitleModel";
import { storyboardEditPlayheadPx } from "../storyboardEditRow";
import { cancelTimelinePointerDrag } from "./timelinePointerDrag";
import { VideoMediaVersionSelect, type VideoMediaVersionBinding } from "./VideoMediaVersionSelect";

/** 起拖阈值：低于它算点击，避免选中时轻微抖动就发出一条移动命令。 */
const DRAG_THRESHOLD_PX = 4;

export type SubtitleTrackBinding = {
  readOnly?: boolean;
  versions?: VideoMediaVersionBinding;
  tracks?: readonly SubtitleTrack[];
  cues: readonly SubtitleCue[];
  selectedCueId: string | null;
  onSelectCue: (cueId: string | null) => void;
  pending: boolean;
  error: string | null;
  /** 可用于「从当前文字生成字幕」的候选；空数组表示没有可用文字。 */
  candidates: readonly SubtitleCandidate[];
  /** 是否存在可从当前分镜/书稿文字生成字幕的来源。 */
  canGenerateFromText?: boolean;
  /** 来源文字比 cue 更新时的提示；只提示，不覆盖人工稿。 */
  sourceUpdatedHint?: string | null;
  onGenerateFromText: () => Promise<void> | void;
  onEditText: (input: {
    cueId: string;
    text: string;
    expectedTextRevision: number;
  }) => Promise<boolean | void> | boolean | void;
  onMove: (input: {
    cueId: string;
    toStartFrame: number;
  }) => Promise<void> | void;
  onTrim: (input: {
    cueId: string;
    edge: "start" | "end";
    toFrame: number;
  }) => Promise<void> | void;
  onSplit: (input: {
    cueId: string;
    splitFrame: number;
    caretIndex: number;
    expectedTextRevision: number;
  }) => Promise<void> | void;
  onMerge: (input: {
    cueId: string;
    direction: SubtitleMergeDirection;
  }) => Promise<void> | void;
  onDelete: (cueId: string) => Promise<void> | void;
};

export function shouldSubmitSubtitleBlur(composing: boolean): boolean {
  return !composing;
}

/**
 * Enter 到底算不算「保存」。
 *
 * 只看这一次按键事件自己带的组字标记 `isComposing`，加上旧浏览器用 keyCode 229
 * 表示「这一下是给输入法的」。故意不看组件里的 composing state：
 * compositionstart 之后不保证有配对的 compositionend，真漏掉的话粘住的 state
 * 会让这个输入框再也保存不了。这是防御性选择，不是复现过的线上故障。
 */
export function shouldSubmitSubtitleEnter(event: {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode?: number;
}): boolean {
  if (event.key !== "Enter") return false;
  if (event.isComposing || event.keyCode === 229) return false;
  return !event.shiftKey;
}

export function subtitleSaveStatus(saved: boolean | void): string {
  return saved === false ? "字幕保存失败，请按提示重试" : "字幕已保存";
}

export function SubtitleRowHeader({
  actions,
  versions,
  label,
  trackNumber = 1,
  readOnly,
  onDeleteTrack,
  canDeleteTrack = false,
  isEmpty = false,
}: {
  readOnly?: boolean;
  actions?: React.ReactNode;
  versions?: VideoMediaVersionBinding;
  label?: string;
  trackNumber?: number;
  onDeleteTrack?: () => void;
  canDeleteTrack?: boolean;
  isEmpty?: boolean;
}) {
  const _ui = useDesktopUiText();
  const rail = useTrackHeaderRail();
  const expanded = rail.expanded;
  return (
    <div
      role="rowheader"
      data-storyboard-header-rail="true"
      data-header-expanded={expanded ? "true" : "false"}
      className={`sticky left-0 h-11 min-w-0 border-b border-r text-[10px] font-medium text-muted-foreground ${
        expanded ? "z-50" : "z-20"
      }`}
      style={{
        borderColor: "color-mix(in srgb, var(--panel-border) 62%, transparent)",
        background: "var(--background)",
      }}
      data-testid="storyboard-subtitle-row-header"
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
          className={`flex items-center gap-0.5 ${
            expanded ? "w-full justify-between" : "justify-center"
          }`}
        >
          <span className="flex min-w-0 items-center gap-1 whitespace-nowrap">
            <span className="shrink-0 font-mono text-[10px] font-medium text-muted-foreground">
              C{trackNumber}
            </span>
            <span className={expanded ? "truncate" : "sr-only"}>
              {label ?? _ui("字幕")}
            </span>
          </span>
          <span className={expanded ? "flex shrink-0 items-center gap-0.5" : "sr-only"}>
            <VideoMediaVersionSelect kind="subtitles" binding={versions} />
            {onDeleteTrack && canDeleteTrack ? (
              <button
                type="button"
                data-testid={`storyboard-subtitle-header-delete-${trackNumber}`}
                className="flex size-5 shrink-0 items-center justify-center rounded-sm text-destructive transition hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={onDeleteTrack}
                aria-label={isEmpty ? _ui("删除字幕轨 {0}", [trackNumber]) : _ui("清空字幕轨 {0}", [trackNumber])}
                title={isEmpty ? _ui("删除这条空字幕轨") : _ui("清空这一条字幕轨的全部内容")}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            ) : null}
          </span>
        </div>
        <div
          className={`items-center justify-between gap-1 ${
            expanded ? "flex w-full" : "sr-only"
          }`}
        >
          <span className="text-[9px] font-normal text-muted-foreground/70">
            {readOnly ? _ui("只读") : _ui("点块改字")}
          </span>
          {actions}
        </div>
      </div>
    </div>
  );
}

type DragState = {
  cueId: string;
  kind: "move" | "trim-start" | "trim-end";
  pointerId: number;
  originX: number;
  /** 手势开始时冻结的 viewport：拖动途中缩放变化不改变换算。 */
  viewport: TimelineViewport;
  startFrame: number;
  endFrame: number;
  deltaFrames: number;
  passedThreshold: boolean;
};

export function subtitleCuePlacement(
  cue: Pick<SubtitleCue, "startFrame" | "durationFrames">,
  viewport: TimelineViewport
): { leftPx: number; widthPx: number } {
  const leftPx = frameToPx(viewport, cue.startFrame);
  const widthPx = Math.max(
    2,
    frameToPx(viewport, cue.startFrame + cue.durationFrames) - leftPx
  );
  return { leftPx, widthPx };
}

/**
 * 拖动中的瞬态形状。低于 4px 阈值时**原样返回**权威 cue —— 松手不会发命令，
 * 界面也不该先动；这是「点一下选中」和「拖一下移动」的分界。
 * 时长下限在这里就夹住，免得预览显示出一个服务端根本不会接受的形状。
 */
export function subtitleDragGhost(
  cue: SubtitleCue,
  drag: Pick<DragState, "kind" | "deltaFrames" | "passedThreshold"> | null
): SubtitleCue {
  if (!drag || !drag.passedThreshold || drag.deltaFrames === 0) return cue;
  const end = subtitleCueEndFrame(cue);
  if (drag.kind === "move") {
    return {
      ...cue,
      startFrame: Math.max(0, cue.startFrame + drag.deltaFrames),
    };
  }
  if (drag.kind === "trim-start") {
    const startFrame = Math.max(
      0,
      Math.min(end - MIN_SUBTITLE_CUE_FRAMES, cue.startFrame + drag.deltaFrames)
    );
    return { ...cue, startFrame, durationFrames: end - startFrame };
  }
  return {
    ...cue,
    durationFrames: Math.max(
      MIN_SUBTITLE_CUE_FRAMES,
      cue.durationFrames + drag.deltaFrames
    ),
  };
}

export type SubtitleMovePreview = {
  cueId: string;
  deltaFrames: number;
};

export function SubtitleTrackRow({
  binding,
  viewport,
  playheadMs,
  disabled = false,
  trackId = SUBTITLE_TRACK_ID,
  hasAnySubtitles = false,
  onDragMovePreview,
  multiSelectedCueIds,
  multiLinkedCueIds,
}: {
  binding: SubtitleTrackBinding;
  viewport: TimelineViewport;
  playheadMs: number;
  disabled?: boolean;
  trackId?: string;
  hasAnySubtitles?: boolean;
  onDragMovePreview?: (preview: SubtitleMovePreview | null) => void;
  multiSelectedCueIds?: ReadonlySet<string>;
  multiLinkedCueIds?: ReadonlySet<string>;
}) {
  const _ui = useDesktopUiText();
  const [editingCueId, setEditingCueId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [composing, setComposing] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const submittedRef = useRef(false);
  const originalCue = useRef<Pick<SubtitleCue, "text" | "textRevision"> | null>(null);
  const cues = binding.cues;

  const editingCue = useMemo(
    () => cues.find(cue => cue.id === editingCueId) ?? null,
    [cues, editingCueId]
  );

  // 切故事 / cue 消失时收掉编辑态，避免把草稿写到别的 cue 上。
  useEffect(() => {
    if (editingCueId && !cues.some(cue => cue.id === editingCueId)) {
      originalCue.current = null;
      setEditingCueId(null);
      setDraft("");
    }
  }, [cues, editingCueId]);

  useEffect(() => {
    if (binding.error) setStatus(binding.error);
  }, [binding.error]);

  useEffect(() => {
    if (!onDragMovePreview) return;
    if (drag?.kind === "move" && drag.passedThreshold && drag.deltaFrames !== 0) {
      onDragMovePreview({ cueId: drag.cueId, deltaFrames: drag.deltaFrames });
    } else {
      onDragMovePreview(null);
    }
    return () => {
      onDragMovePreview(null);
    };
  }, [drag, onDragMovePreview]);

  const beginEdit = useCallback((cue: SubtitleCue) => {
    if (originalCue.current) return;
    originalCue.current = { text: cue.text, textRevision: cue.textRevision };
    submittedRef.current = false;
    setEditingCueId(cue.id);
    setDraft(cue.text);
  }, []);

  const cancelEdit = useCallback(() => {
    originalCue.current = null;
    submittedRef.current = true;
    setEditingCueId(null);
    setDraft("");
  }, []);

  /** Enter 与失焦共用这一个提交函数，重复调用只生效一次。 */
  const submitEdit = useCallback(async () => {
    const base = originalCue.current;
    if (submittedRef.current || !editingCue || !base) return;
    const next = draft;
    if (next === base.text || next === editingCue.text) return cancelEdit();
    if (editingCue.textRevision !== base.textRevision || editingCue.text !== base.text) {
      setStatus("字幕已在另一端更新。请复制草稿，按 Esc 查看新版。");
      return;
    }
    if (!next.trim()) {
      setStatus("字幕文字不能为空，已保留原文");
      return;
    }
    submittedRef.current = true;
    setStatus("正在保存字幕…");
    try {
      const saved = await binding.onEditText({
        cueId: editingCue.id,
        text: next,
        expectedTextRevision: base.textRevision,
      });
      if (originalCue.current !== base) return;
      if (saved !== false) cancelEdit();
      setStatus(subtitleSaveStatus(saved));
    } catch {
      if (originalCue.current === base) setStatus(subtitleSaveStatus(false));
    } finally {
      if (originalCue.current === base) submittedRef.current = false;
    }
  }, [binding, draft, editingCue, cancelEdit]);

  const commitDrag = useCallback(
    async (state: DragState) => {
      if (!state.passedThreshold || state.deltaFrames === 0) return;
      if (state.kind === "move") {
        await binding.onMove({
          cueId: state.cueId,
          toStartFrame: Math.max(0, state.startFrame + state.deltaFrames),
        });
        return;
      }
      if (state.kind === "trim-start") {
        await binding.onTrim({
          cueId: state.cueId,
          edge: "start",
          toFrame: Math.max(
            0,
            Math.min(
              state.endFrame - MIN_SUBTITLE_CUE_FRAMES,
              state.startFrame + state.deltaFrames
            )
          ),
        });
        return;
      }
      await binding.onTrim({
        cueId: state.cueId,
        edge: "end",
        toFrame: Math.max(
          state.startFrame + MIN_SUBTITLE_CUE_FRAMES,
          state.endFrame + state.deltaFrames
        ),
      });
    },
    [binding]
  );

  const onPointerDown = useCallback(
    (
      event: React.PointerEvent<HTMLElement>,
      cue: SubtitleCue,
      kind: DragState["kind"]
    ) => {
      if (disabled || binding.readOnly || editingCueId) return;
      if (event.button !== 0) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      binding.onSelectCue(cue.id);
      setDrag({
        cueId: cue.id,
        kind,
        pointerId: event.pointerId,
        originX: event.clientX,
        viewport,
        startFrame: cue.startFrame,
        endFrame: subtitleCueEndFrame(cue),
        deltaFrames: 0,
        passedThreshold: false,
      });
    },
    [binding, disabled, editingCueId, viewport]
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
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
    },
    []
  );

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const state = drag;
      setDrag(null);
      if (!state || state.pointerId !== event.pointerId) return;
      void commitDrag(state);
    },
    [commitDrag, drag]
  );
  const onPointerCancel = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      setDrag(current => cancelTimelinePointerDrag(current, event.pointerId));
    },
    []
  );

  const nudge = useCallback(
    (cue: SubtitleCue, kind: DragState["kind"], deltaFrames: number) => {
      if (kind === "move") {
        void binding.onMove({
          cueId: cue.id,
          toStartFrame: Math.max(0, cue.startFrame + deltaFrames),
        });
        return;
      }
      if (kind === "trim-start") {
        void binding.onTrim({
          cueId: cue.id,
          edge: "start",
          toFrame: Math.max(
            0,
            Math.min(
              subtitleCueEndFrame(cue) - MIN_SUBTITLE_CUE_FRAMES,
              cue.startFrame + deltaFrames
            )
          ),
        });
        return;
      }
      void binding.onTrim({
        cueId: cue.id,
        edge: "end",
        toFrame: Math.max(
          cue.startFrame + MIN_SUBTITLE_CUE_FRAMES,
          subtitleCueEndFrame(cue) + deltaFrames
        ),
      });
    },
    [binding]
  );

  const onBlockKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>, cue: SubtitleCue) => {
      if (disabled) return;
      if (event.key === "Enter") {
        event.preventDefault();
        beginEdit(cue);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        void binding.onDelete(cue.id);
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        nudge(cue, "move", event.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        binding.onSelectCue(null);
      }
    },
    [beginEdit, binding, disabled, nudge]
  );

  const onHandleKeyDown = useCallback(
    (
      event: React.KeyboardEvent<HTMLElement>,
      cue: SubtitleCue,
      kind: "trim-start" | "trim-end"
    ) => {
      if (disabled) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      event.stopPropagation();
      nudge(cue, kind, event.key === "ArrowLeft" ? -1 : 1);
    },
    [disabled, nudge]
  );

  const selectedIndex = cues.findIndex(cue => cue.id === binding.selectedCueId);
  const rovingId =
    binding.selectedCueId ?? (cues.length > 0 ? cues[0].id : null);
  const isScreenText = trackId === SCREEN_TEXT_TRACK_ID;
  const showGenerateCta =
    !binding.readOnly && !isScreenText && !hasAnySubtitles;
  const canGenerate =
    binding.canGenerateFromText ?? binding.candidates.length > 0;

  return (
    <div
      className="relative isolate h-11 min-w-0 overflow-hidden border-b border-r bg-muted/10"
      style={{
        borderColor: "color-mix(in srgb, var(--panel-border) 62%, transparent)",
      }}
      aria-label={isScreenText ? _ui("屏幕文字轨") : _ui("字幕轨")}
      data-testid="storyboard-subtitle-track"
      data-timeline-marquee-surface="true"
      data-storyboard-subtitle-track-id={disabled || binding.readOnly ? undefined : trackId}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {cues.length === 0 ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 text-[9px] text-muted-foreground/80">
          <div className="flex items-center justify-center gap-2">
            <span>{isScreenText ? _ui("还没有屏幕文字") : _ui("还没有字幕")}</span>
            {showGenerateCta ? (
              <button
                type="button"
                disabled={disabled || binding.pending || !canGenerate}
                onClick={() => void binding.onGenerateFromText()}
                data-testid="storyboard-subtitle-generate"
                className="rounded-sm border border-primary/40 px-2 py-0.5 text-[9px] font-medium text-primary transition enabled:hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {_ui("从当前文字生成字幕")}</button>
            ) : null}
            {showGenerateCta && !canGenerate ? (
              <span className="text-[8px] text-muted-foreground/60">
                {_ui("（镜头里还没有可用的对白文字）")}</span>
            ) : null}
          </div>
          {binding.error ? (
            <span
              role="alert"
              data-testid="storyboard-subtitle-error"
              className="max-w-full truncate px-2 text-[8px] text-destructive"
              title={binding.error}
            >
              {binding.error}
            </span>
          ) : null}
        </div>
      ) : null}

      {cues.map((cue, index) => {
        const dragging = drag?.cueId === cue.id && drag.passedThreshold;
        const ghost = subtitleDragGhost(cue, dragging ? drag : null);
        const { leftPx, widthPx } = subtitleCuePlacement(ghost, viewport);
        const selected = cue.id === binding.selectedCueId;
        const editing = cue.id === editingCueId;
        return (
          <div
            key={cue.id}
            role="button"
            tabIndex={cue.id === rovingId ? 0 : -1}
            aria-label={_ui("字幕 {0}：{1}", [index + 1, cue.text])}
            title={cue.text}
            aria-selected={selected}
            data-timeline-media-keyboard="true"
            data-testid={`storyboard-subtitle-cue-${cue.id}`}
            data-selected={selected ? "true" : "false"}
            data-batch-selected={multiSelectedCueIds?.has(cue.id) ? "true" : undefined}
            data-multi-linked={multiLinkedCueIds?.has(cue.id) ? "true" : undefined}
            className={`absolute bottom-0 top-0 overflow-visible rounded-[2px] border text-[9px] transition-colors ${
              selected
                ? "border-primary bg-primary/15 text-foreground"
                : "border-sky-500/45 bg-sky-500/10 text-sky-700"
            } ${!disabled && !binding.readOnly && !editing ? "cursor-grab active:cursor-grabbing" : ""} ${dragging ? "opacity-70" : ""}`}
            style={{ left: leftPx, width: widthPx }}
            onPointerDown={event => onPointerDown(event, cue, "move")}
            onClick={() => binding.onSelectCue(cue.id)}
            onDoubleClick={disabled || binding.readOnly ? undefined : () => beginEdit(cue)}
            onKeyDown={event => onBlockKeyDown(event, cue)}
          >
            {editing ? (
              <textarea
                autoFocus
                value={draft}
                data-testid={`storyboard-subtitle-editor-${cue.id}`}
                aria-label={_ui("修改字幕文字")}
                className="absolute inset-0 z-10 h-full w-full resize-none rounded-[2px] border border-primary bg-[var(--background)] px-1 py-0.5 text-[9px] leading-tight text-foreground outline-none"
                onChange={event => { if (!submittedRef.current) setDraft(event.target.value); }}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={() => setComposing(false)}
                onPointerDown={event => event.stopPropagation()}
                // 输入期间不让全局剪辑快捷键（Delete/Space/方向键）拿到按键。
                onKeyDown={event => {
                  event.stopPropagation();
                  if (event.key === "Escape") {
                    event.preventDefault();
                    cancelEdit();
                    return;
                  }
                  if (event.key !== "Enter") return;
                  if (
                    !shouldSubmitSubtitleEnter({
                      key: event.key,
                      shiftKey: event.shiftKey,
                      isComposing: event.nativeEvent.isComposing,
                      keyCode: event.keyCode,
                    })
                  ) {
                    return; // 组字中交给输入法；Shift+Enter 换行
                  }
                  event.preventDefault();
                  void submitEdit();
                }}
                onBlur={() => {
                  if (shouldSubmitSubtitleBlur(composing)) void submitEdit();
                }}
              />
            ) : (
              <>
                <span
                  role="slider"
                  tabIndex={selected ? 0 : -1}
                  aria-label={_ui("字幕入点")}
                  aria-valuenow={cue.startFrame}
                  aria-valuemin={0}
                  aria-valuemax={
                    subtitleCueEndFrame(cue) - MIN_SUBTITLE_CUE_FRAMES
                  }
                  data-testid={`storyboard-subtitle-handle-start-${cue.id}`}
                  className="absolute bottom-0 left-0 top-0 w-1.5 cursor-ew-resize bg-primary/50 opacity-0 focus:opacity-100 group-hover:opacity-100 data-[selected=true]:opacity-100"
                  data-selected={selected ? "true" : "false"}
                  onPointerDown={event =>
                    onPointerDown(event, cue, "trim-start")
                  }
                  onKeyDown={event => onHandleKeyDown(event, cue, "trim-start")}
                />
                <span className="pointer-events-none absolute inset-x-1.5 top-0.5 line-clamp-2 whitespace-pre-line break-all text-left leading-tight">
                  {cue.text}
                </span>
                <span
                  role="slider"
                  tabIndex={selected ? 0 : -1}
                  aria-label={_ui("字幕出点")}
                  aria-valuenow={subtitleCueEndFrame(cue)}
                  aria-valuemin={cue.startFrame + MIN_SUBTITLE_CUE_FRAMES}
                  aria-valuemax={Number.MAX_SAFE_INTEGER}
                  data-testid={`storyboard-subtitle-handle-end-${cue.id}`}
                  className="absolute bottom-0 right-0 top-0 w-1.5 cursor-ew-resize bg-primary/50 opacity-0 focus:opacity-100 data-[selected=true]:opacity-100"
                  data-selected={selected ? "true" : "false"}
                  onPointerDown={event => onPointerDown(event, cue, "trim-end")}
                  onKeyDown={event => onHandleKeyDown(event, cue, "trim-end")}
                />
              </>
            )}
          </div>
        );
      })}

      <TimelinePositionView fallbackMs={playheadMs}>{ms => {
        const playheadPx = storyboardEditPlayheadPx(ms, viewport);
        return playheadPx != null ? (
        <span
          className="pointer-events-none absolute bottom-0 top-0 z-30 w-px -translate-x-1/2 bg-rose-500"
          style={{ left: playheadPx }}
          data-testid="storyboard-subtitle-playhead"
        />
      ) : null;
      }}</TimelinePositionView>

      {binding.sourceUpdatedHint ? (
        <span
          className="pointer-events-none absolute right-1 top-0.5 rounded-sm bg-amber-500/15 px-1 text-[7px] text-amber-700"
          data-testid="storyboard-subtitle-source-hint"
        >
          {binding.sourceUpdatedHint}
        </span>
      ) : null}

      <span
        aria-live="polite"
        className="sr-only"
        data-testid="storyboard-subtitle-status"
      >
        {binding.pending ? _ui("字幕保存中") : (status ?? "")}
      </span>

      {/* Split 需要播放头 + caret，交互入口在 Inspector；这里只暴露当前帧供它使用。 */}
      <TimelinePositionView fallbackMs={playheadMs}>{ms => <span
        hidden
        data-testid="storyboard-subtitle-playhead-frame"
        data-frame={Math.max(0, Math.round((ms * 30) / 1_000))}
        data-selected-index={selectedIndex}
      />}</TimelinePositionView>
    </div>
  );
}
