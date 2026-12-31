import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { frameToPx, pxDeltaToFrame, pxToMs, type TimelineViewport } from "@shared/timelineViewport";
import {
  resolveTimelineSelectionAutoLinks,
  type TimelineMultiSelection,
} from "@shared/timelineSelectionMove";
import type { TimelineSubtitleState } from "@shared/timelineSubtitleModel";
import type { TimelineAudioState } from "@shared/timelineAudioModel";
import type { VisualEditDocument } from "@shared/visualClipModel";
import { visualObjectRefKey, type VisualObjectRef } from "@shared/visualObject";

export type MarqueeRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type MultiSelectionSummary = {
  visualCount: number;
  subtitleCount: number;
  audioCount: number;
  linkedCount: number;
};

export type MultiCarvedSlicePreview = {
  movedStart: number;
  movedEnd: number;
};

const EMPTY_SELECTION: TimelineMultiSelection = {
  visualObjects: [],
  subtitleCueIds: [],
  audioClipIds: [],
};

const MARQUEE_THRESHOLD_PX = 5;
const MULTI_DRAG_THRESHOLD_PX = 4;

export function rectsIntersect(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number }
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function selectionTotalCount(sel: TimelineMultiSelection): number {
  return sel.visualObjects.length + sel.subtitleCueIds.length + sel.audioClipIds.length;
}

export function mergeSelections(
  base: TimelineMultiSelection,
  added: TimelineMultiSelection
): TimelineMultiSelection {
  const seenVisual = new Set(base.visualObjects.map(visualObjectRefKey));
  const visualObjects = [...base.visualObjects];
  for (const ref of added.visualObjects) {
    const key = visualObjectRefKey(ref);
    if (!seenVisual.has(key)) {
      seenVisual.add(key);
      visualObjects.push(ref);
    }
  }
  return {
    visualObjects,
    subtitleCueIds: Array.from(new Set([...base.subtitleCueIds, ...added.subtitleCueIds])),
    audioClipIds: Array.from(new Set([...base.audioClipIds, ...added.audioClipIds])),
  };
}

function matchVisualFromElement(
  el: HTMLElement,
  selectableVisuals: ReadonlyArray<{ object: VisualObjectRef; layer: number }>
): { object: VisualObjectRef; layer: number } | undefined {
  const type = el.dataset.visualObjectType;
  const id = el.dataset.visualObjectId;
  const owner = el.dataset.visualOwner;
  return selectableVisuals.find(
    ({ object }) =>
      object.type === type &&
      (object.type === "story-shot"
        ? object.stableShotId === id
        : object.clipId === id && object.ownerStableShotId === owner)
  );
}

export function collectMarqueeSelection(
  root: ParentNode,
  box: { left: number; top: number; right: number; bottom: number },
  selectableVisuals: ReadonlyArray<{ object: VisualObjectRef; layer: number }>
): TimelineMultiSelection {
  const visualObjects: VisualObjectRef[] = [];
  const seenVisual = new Set<string>();
  root.querySelectorAll<HTMLElement>("[data-visual-object-type]").forEach(el => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || !rectsIntersect(box, rect)) return;
    const match = matchVisualFromElement(el, selectableVisuals);
    if (!match) return;
    const key = visualObjectRefKey(match.object);
    if (seenVisual.has(key)) return;
    seenVisual.add(key);
    visualObjects.push(match.object);
  });

  const subtitleCueIds: string[] = [];
  root.querySelectorAll<HTMLElement>('[data-testid^="storyboard-subtitle-cue-"]').forEach(el => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || !rectsIntersect(box, rect)) return;
    const cueId = el.dataset.testid?.slice("storyboard-subtitle-cue-".length);
    if (cueId) subtitleCueIds.push(cueId);
  });

  const audioClipIds: string[] = [];
  root.querySelectorAll<HTMLElement>('[data-testid^="storyboard-audio-clip-"]').forEach(el => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || !rectsIntersect(box, rect)) return;
    const clipId = el.dataset.testid?.slice("storyboard-audio-clip-".length);
    if (clipId) audioClipIds.push(clipId);
  });

  return {
    visualObjects,
    subtitleCueIds: Array.from(new Set(subtitleCueIds)),
    audioClipIds: Array.from(new Set(audioClipIds)),
  };
}

function isInteractiveOrItemTarget(target: HTMLElement): boolean {
  return Boolean(
    target.closest(
      '[data-visual-object-type], [data-testid^="storyboard-subtitle-cue-"], [data-testid^="storyboard-audio-clip-"], button, input, textarea, select, [role="slider"]:not([data-testid="storyboard-edit-track"]), [role="menu"], [role="dialog"], [data-testid="storyboard-edit-anchor"], [data-testid="storyboard-gap-transition-trigger"]'
    )
  );
}

function applyDragTransform(dx: number): void {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
  const value = dx !== 0 ? `translateX(${dx}px)` : "";
  document
    .querySelectorAll<HTMLElement>('[data-batch-selected="true"], [data-multi-linked="true"]')
    .forEach(el => {
      el.style.transform = value;
      if (dx !== 0) {
        el.style.zIndex = "35";
        el.style.transition = "none";
      } else {
        el.style.zIndex = "";
        el.style.transition = "";
      }
    });
}

export function TimelineMarqueeOverlay({ rect }: { rect: MarqueeRect | null }) {
  if (!rect) return null;
  return (
    <div
      data-testid="timeline-marquee-box"
      aria-hidden="true"
      className="pointer-events-none fixed z-[60] rounded-[2px] border border-amber-500 bg-amber-400/15"
      style={{
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      }}
    />
  );
}

export function useTimelineSelectionController(input: {
  storySessionKey?: string;
  document: VisualEditDocument;
  subtitleState: TimelineSubtitleState | null;
  audioState: TimelineAudioState | null;
  selectableVisuals: ReadonlyArray<{ object: VisualObjectRef; layer: number }>;
  selectedVisualObject: VisualObjectRef | null;
  selectedSingleLayer: number | null;
  selectedSubtitleCueId?: string | null;
  selectedAudioClipId?: string | null;
  viewport: TimelineViewport;
  writePending: boolean;
  isNudgePending: () => boolean;
  isCurrentSession: () => boolean;
  onMoveTimelineSelection?: (
    selection: TimelineMultiSelection,
    deltaFrames: number
  ) => Promise<{ applied: boolean; reason?: string }> | { applied: boolean; reason?: string };
  onDeleteSelectedVisualObjects?: (
    objects: VisualObjectRef[],
    visualLayer: number
  ) => Promise<void>;
  onSeek?: (ms: number) => void;
  setStatusMessage: (msg: string | null) => void;
}) {
  const {
    storySessionKey,
    document: visualDoc,
    subtitleState,
    audioState,
    selectableVisuals,
    selectedVisualObject,
    selectedSingleLayer,
    selectedSubtitleCueId,
    selectedAudioClipId,
    viewport,
    writePending,
    isNudgePending,
    isCurrentSession,
    onMoveTimelineSelection,
    onDeleteSelectedVisualObjects,
    onSeek,
    setStatusMessage,
  } = input;

  const [multiSelect, setMultiSelect] = useState(false);
  const [multiSelection, setMultiSelection] =
    useState<TimelineMultiSelection>(EMPTY_SELECTION);
  const [batchPending, setBatchPending] = useState(false);
  const [confirmBatch, setConfirmBatch] = useState<{
    objects: VisualObjectRef[];
    layer: number;
  } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const [multiDragDeltaFrames, setMultiDragDeltaFrames] = useState(0);
  const batchLock = useRef(false);
  const suppressNextClickRef = useRef(false);
  const sessionKeyRef = useRef(storySessionKey);
  const cleanupGestureRef = useRef<(() => void) | null>(null);
  const latestRef = useRef({
    multiSelection,
    multiSelect,
    selectableVisuals,
    viewport,
    writePending,
    onMoveTimelineSelection,
    onSeek,
    isCurrentSession,
    setStatusMessage,
  });
  latestRef.current = {
    multiSelection,
    multiSelect,
    selectableVisuals,
    viewport,
    writePending,
    onMoveTimelineSelection,
    onSeek,
    isCurrentSession,
    setStatusMessage,
  };

  const resetAll = useCallback(() => {
    cleanupGestureRef.current?.();
    cleanupGestureRef.current = null;
    applyDragTransform(0);
    setMarqueeRect(null);
    setMultiDragDeltaFrames(0);
    setMultiSelect(false);
    setMultiSelection(EMPTY_SELECTION);
    setBatchPending(false);
    setConfirmBatch(null);
    setDeleteError(null);
    batchLock.current = false;
  }, []);

  useEffect(() => {
    if (sessionKeyRef.current === storySessionKey) return;
    sessionKeyRef.current = storySessionKey;
    resetAll();
  }, [storySessionKey, resetAll]);

  useEffect(() => () => {
    cleanupGestureRef.current?.();
    applyDragTransform(0);
  }, []);

  // Clear selection on Escape when not focused in an input/textarea.
  useEffect(() => {
    if (!multiSelect || typeof window?.addEventListener !== "function") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const active =
        typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
      if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
      event.preventDefault();
      resetAll();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [multiSelect, resetAll]);

  // Prune removed IDs when timeline contents change.
  const selectionFingerprint = useMemo(
    () =>
      [
        selectableVisuals.map(({ object, layer }) => `${visualObjectRefKey(object)}@${layer}`).join("|"),
        subtitleState?.tracks.flatMap(t => t.cues.map(c => c.id)).join(",") ?? "",
        audioState?.tracks.flatMap(t => t.clips.map(c => c.id)).join(",") ?? "",
      ].join("#"),
    [selectableVisuals, subtitleState, audioState]
  );

  useEffect(() => {
    setMultiSelection(prev => {
      if (selectionTotalCount(prev) === 0) return prev;
      const validVisualKeys = new Set(selectableVisuals.map(v => visualObjectRefKey(v.object)));
      const validCueIds = new Set(subtitleState?.tracks.flatMap(t => t.cues.map(c => c.id)) ?? []);
      const validAudioIds = new Set(audioState?.tracks.flatMap(t => t.clips.map(c => c.id)) ?? []);
      const visualObjects = prev.visualObjects.filter(o => validVisualKeys.has(visualObjectRefKey(o)));
      const subtitleCueIds = prev.subtitleCueIds.filter(id => validCueIds.has(id));
      const audioClipIds = prev.audioClipIds.filter(id => validAudioIds.has(id));
      if (
        visualObjects.length === prev.visualObjects.length &&
        subtitleCueIds.length === prev.subtitleCueIds.length &&
        audioClipIds.length === prev.audioClipIds.length
      ) {
        return prev;
      }
      const next = { visualObjects, subtitleCueIds, audioClipIds };
      if (selectionTotalCount(next) === 0) setMultiSelect(false);
      return next;
    });
  }, [selectionFingerprint]);

  // Derive same-layer visual batchSelection for existing delete-batch compatibility.
  const batchSelection = useMemo<{ objects: VisualObjectRef[]; layer: number } | null>(() => {
    if (
      multiSelection.visualObjects.length === 0 ||
      multiSelection.subtitleCueIds.length > 0 ||
      multiSelection.audioClipIds.length > 0
    ) {
      return null;
    }
    const layers = multiSelection.visualObjects
      .map(obj => selectableVisuals.find(s => visualObjectRefKey(s.object) === visualObjectRefKey(obj))?.layer)
      .filter((layer): layer is number => layer != null);
    if (layers.length !== multiSelection.visualObjects.length) return null;
    const firstLayer = layers[0];
    if (!layers.every(layer => layer === firstLayer)) return null;
    return { layer: firstLayer, objects: multiSelection.visualObjects };
  }, [multiSelection, selectableVisuals]);

  const setBatchSelection = useCallback(
    (next: { objects: VisualObjectRef[]; layer: number } | null, enterMultiSelect = true) => {
      if (!next || next.objects.length === 0) {
        setMultiSelection(EMPTY_SELECTION);
        setMultiSelect(false);
        return;
      }
      if (enterMultiSelect) setMultiSelect(true);
      setMultiSelection({
        visualObjects: next.objects,
        subtitleCueIds: [],
        audioClipIds: [],
      });
    },
    []
  );

  const autoLinks = useMemo(() => {
    if (!multiSelect || selectionTotalCount(multiSelection) === 0) {
      return {
        linkedAudioClipIds: [] as string[],
        linkedSubtitleCueIds: [] as string[],
        carvedNarrationSlices: [] as Array<{
          narrationClipId: string;
          sliceStart: number;
          sliceEnd: number;
        }>,
        minStartFrame: 0,
      };
    }
    return resolveTimelineSelectionAutoLinks({
      document: visualDoc,
      subtitleState: subtitleState ?? { tracks: [] },
      audioState: audioState ?? { tracks: [] },
      selection: multiSelection,
    });
  }, [multiSelect, multiSelection, visualDoc, subtitleState, audioState]);

  const latestAutoLinksRef = useRef(autoLinks);
  latestAutoLinksRef.current = autoLinks;

  const multipleSelectedKeys = useMemo(
    () => new Set(multiSelection.visualObjects.map(visualObjectRefKey)),
    [multiSelection.visualObjects]
  );
  const multiSelectedCueIds = useMemo(
    () => new Set(multiSelection.subtitleCueIds),
    [multiSelection.subtitleCueIds]
  );
  const multiLinkedCueIds = useMemo(
    () => new Set(autoLinks.linkedSubtitleCueIds),
    [autoLinks.linkedSubtitleCueIds]
  );
  const multiSelectedClipIds = useMemo(
    () => new Set(multiSelection.audioClipIds),
    [multiSelection.audioClipIds]
  );
  const multiLinkedClipIds = useMemo(
    () => new Set(autoLinks.linkedAudioClipIds),
    [autoLinks.linkedAudioClipIds]
  );
  const multiCarvedPreviews = useMemo<MultiCarvedSlicePreview[]>(() => {
    if (multiDragDeltaFrames === 0 || autoLinks.carvedNarrationSlices.length === 0) return [];
    return autoLinks.carvedNarrationSlices.map(slice => ({
      movedStart: Math.max(0, slice.sliceStart + multiDragDeltaFrames),
      movedEnd: Math.max(1, slice.sliceEnd + multiDragDeltaFrames),
    }));
  }, [autoLinks.carvedNarrationSlices, multiDragDeltaFrames]);

  const multiSelectionSummary = useMemo<MultiSelectionSummary | null>(() => {
    if (!multiSelect) return null;
    return {
      visualCount: multiSelection.visualObjects.length,
      subtitleCount: multiSelection.subtitleCueIds.length,
      audioCount: multiSelection.audioClipIds.length,
      linkedCount:
        autoLinks.linkedAudioClipIds.length +
        autoLinks.linkedSubtitleCueIds.length +
        autoLinks.carvedNarrationSlices.length,
    };
  }, [multiSelect, multiSelection, autoLinks]);

  const clearMultiSelection = useCallback(() => {
    setMultiSelection(EMPTY_SELECTION);
    setMultiSelect(false);
  }, []);

  const toggleInSelection = useCallback(
    (
      kind: "visual" | "subtitle" | "audio",
      item: VisualObjectRef | string
    ) => {
      setMultiSelection(prev => {
        let base = prev;
        if (!multiSelect && selectionTotalCount(prev) === 0) {
          base = {
            visualObjects:
              selectedVisualObject && selectedSingleLayer != null ? [selectedVisualObject] : [],
            subtitleCueIds: selectedSubtitleCueId ? [selectedSubtitleCueId] : [],
            audioClipIds: selectedAudioClipId ? [selectedAudioClipId] : [],
          };
        }
        let next: TimelineMultiSelection;
        if (kind === "visual") {
          const ref = item as VisualObjectRef;
          const key = visualObjectRefKey(ref);
          const exists = base.visualObjects.some(o => visualObjectRefKey(o) === key);
          next = {
            ...base,
            visualObjects: exists
              ? base.visualObjects.filter(o => visualObjectRefKey(o) !== key)
              : [...base.visualObjects, ref],
          };
        } else if (kind === "subtitle") {
          const id = item as string;
          const exists = base.subtitleCueIds.includes(id);
          next = {
            ...base,
            subtitleCueIds: exists
              ? base.subtitleCueIds.filter(c => c !== id)
              : [...base.subtitleCueIds, id],
          };
        } else {
          const id = item as string;
          const exists = base.audioClipIds.includes(id);
          next = {
            ...base,
            audioClipIds: exists
              ? base.audioClipIds.filter(c => c !== id)
              : [...base.audioClipIds, id],
          };
        }
        setMultiSelect(selectionTotalCount(next) > 0);
        return next;
      });
    },
    [
      multiSelect,
      selectedVisualObject,
      selectedSingleLayer,
      selectedSubtitleCueId,
      selectedAudioClipId,
    ]
  );

  const startMultiDrag = useCallback((event: React.PointerEvent) => {
    if (typeof window?.addEventListener !== "function") return;
    event.stopPropagation();
    event.preventDefault();
    cleanupGestureRef.current?.();
    const pointerId = event.pointerId;
    const originX = event.clientX;
    let passed = false;
    let lastDeltaFrames = 0;

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const dx = moveEvent.clientX - originX;
      if (!passed && Math.abs(dx) < MULTI_DRAG_THRESHOLD_PX) return;
      passed = true;
      const rawFrames = pxDeltaToFrame(latestRef.current.viewport, dx);
      const clampedFrames = Math.max(-latestAutoLinksRef.current.minStartFrame, rawFrames) || 0;
      const clampedDx =
        clampedFrames === rawFrames
          ? dx
          : frameToPx(latestRef.current.viewport, clampedFrames) -
            frameToPx(latestRef.current.viewport, 0);
      applyDragTransform(clampedDx);
      if (clampedFrames !== lastDeltaFrames) {
        lastDeltaFrames = clampedFrames;
        setMultiDragDeltaFrames(clampedFrames);
      }
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      cleanupGestureRef.current = null;
    };
    const onCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== pointerId) return;
      cleanup();
      applyDragTransform(0);
      setMultiDragDeltaFrames(0);
    };
    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      cleanup();
      applyDragTransform(0);
      setMultiDragDeltaFrames(0);
      if (!passed) return;
      suppressNextClickRef.current = true;
      const { onMoveTimelineSelection: commit, multiSelection: sel, writePending: busy, isCurrentSession: isCurrent, setStatusMessage: setStatus } =
        latestRef.current;
      if (lastDeltaFrames === 0 || !commit || busy) return;
      setStatus("正在整体移动所选内容…");
      void Promise.resolve(commit(sel, lastDeltaFrames))
        .then(result => {
          if (!isCurrent()) return;
          if (result.applied) {
            setStatus("已整体移动所选内容及关联内容");
            toast.success("已整体移动所选内容及关联内容（⌘Z 可撤销）");
          } else {
            const msg = result.reason ?? "多选移动失败";
            setStatus(msg);
            toast.error(msg);
          }
        })
        .catch(error => {
          if (!isCurrent()) return;
          const msg = error instanceof Error ? error.message : "多选移动失败";
          setStatus(msg);
          toast.error(msg);
        });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    cleanupGestureRef.current = cleanup;
  }, []);

  const startMarquee = useCallback((event: React.PointerEvent, surface: HTMLElement) => {
    if (typeof window?.addEventListener !== "function") return;
    cleanupGestureRef.current?.();
    const pointerId = event.pointerId;
    const originX = event.clientX;
    const originY = event.clientY;
    const additive = event.shiftKey || event.metaKey || event.ctrlKey;
    const baseSelection = additive ? latestRef.current.multiSelection : EMPTY_SELECTION;
    const visualTrackEl = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-testid="storyboard-edit-track"]'
    );
    const scopeRoot =
      surface.closest<HTMLElement>('[role="grid"], [role="rowgroup"]') ?? document;
    let passed = false;

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const dx = moveEvent.clientX - originX;
      const dy = moveEvent.clientY - originY;
      if (!passed && Math.hypot(dx, dy) < MARQUEE_THRESHOLD_PX) return;
      passed = true;
      const left = Math.min(originX, moveEvent.clientX);
      const top = Math.min(originY, moveEvent.clientY);
      const right = Math.max(originX, moveEvent.clientX);
      const bottom = Math.max(originY, moveEvent.clientY);
      setMarqueeRect({ left, top, width: right - left, height: bottom - top });
      const hit = collectMarqueeSelection(
        scopeRoot,
        { left, top, right, bottom },
        latestRef.current.selectableVisuals
      );
      const next = additive ? mergeSelections(baseSelection, hit) : hit;
      setMultiSelection(next);
      setMultiSelect(selectionTotalCount(next) > 0);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      cleanupGestureRef.current = null;
    };
    const onCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== pointerId) return;
      cleanup();
      setMarqueeRect(null);
    };
    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      cleanup();
      setMarqueeRect(null);
      if (passed) {
        suppressNextClickRef.current = true;
        return;
      }
      if (!additive) {
        setMultiSelection(EMPTY_SELECTION);
        setMultiSelect(false);
      }
      if (visualTrackEl && latestRef.current.onSeek) {
        const rect = visualTrackEl.getBoundingClientRect();
        latestRef.current.onSeek(
          Math.max(0, pxToMs(latestRef.current.viewport, upEvent.clientX - rect.left))
        );
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    cleanupGestureRef.current = cleanup;
  }, []);

  const captureSelection = useCallback(
    (event: React.MouseEvent | React.PointerEvent, isClick: boolean) => {
      if (isClick && suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        event.stopPropagation();
        event.preventDefault();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (!target || typeof target.closest !== "function") return;
      const modifier = event.metaKey || event.ctrlKey || event.shiftKey;

      const visualEl = target.closest<HTMLElement>("[data-visual-object-type]");
      const cueEl = target.closest<HTMLElement>('[data-testid^="storyboard-subtitle-cue-"]');
      const audioEl = target.closest<HTMLElement>('[data-testid^="storyboard-audio-clip-"]');
      const itemEl = visualEl ?? cueEl ?? audioEl;

      if (!isClick) {
        const pointerEvent = event as React.PointerEvent;
        if (pointerEvent.button !== 0 || writePending || batchLock.current) return;
        const innerControl = target.closest('[role="slider"], input, textarea, button');
        const hitInnerControl = Boolean(innerControl && itemEl && itemEl.contains(innerControl));
        if (
          itemEl &&
          !modifier &&
          multiSelect &&
          itemEl.dataset.batchSelected === "true" &&
          !hitInnerControl
        ) {
          startMultiDrag(pointerEvent);
          return;
        }
        if (itemEl && modifier) {
          event.stopPropagation();
          return;
        }
        const surface = target.closest<HTMLElement>('[data-timeline-marquee-surface="true"]');
        if (surface && !isInteractiveOrItemTarget(target)) {
          event.stopPropagation();
          startMarquee(pointerEvent, surface);
        }
        return;
      }

      // Click phase: handle modifier multi-select toggle across V/C/A tracks.
      if (!itemEl) {
        if (!modifier && multiSelect && !isInteractiveOrItemTarget(target)) {
          clearMultiSelection();
        }
        return;
      }
      if (!(modifier || multiSelect)) {
        if (selectionTotalCount(multiSelection) > 0) clearMultiSelection();
        return;
      }
      event.stopPropagation();
      event.preventDefault();
      if (writePending || batchLock.current) return;
      if (visualEl) {
        const match = matchVisualFromElement(visualEl, selectableVisuals);
        if (!match) return;
        visualEl.focus?.({ preventScroll: true });
        toggleInSelection("visual", match.object);
      } else if (cueEl) {
        const cueId = cueEl.dataset.testid?.slice("storyboard-subtitle-cue-".length);
        if (cueId) toggleInSelection("subtitle", cueId);
      } else if (audioEl) {
        const clipId = audioEl.dataset.testid?.slice("storyboard-audio-clip-".length);
        if (clipId) toggleInSelection("audio", clipId);
      }
    },
    [
      writePending,
      multiSelect,
      multiSelection,
      selectableVisuals,
      startMultiDrag,
      startMarquee,
      clearMultiSelection,
      toggleInSelection,
    ]
  );

  const deleteBatch = useCallback(
    async (confirmed = false) => {
      const selection = confirmed ? confirmBatch : batchSelection;
      if (!selection?.objects.length || !onDeleteSelectedVisualObjects || batchLock.current) return;
      if (
        confirmed &&
        (!batchSelection ||
          selection.layer !== batchSelection.layer ||
          selection.objects.length !== batchSelection.objects.length ||
          selection.objects.some(
            (obj, i) => visualObjectRefKey(obj) !== visualObjectRefKey(batchSelection.objects[i])
          ))
      ) {
        setDeleteError("所选画面已删除或换层，请重新选择后删除");
        return;
      }
      if (writePending || isNudgePending()) {
        (confirmed ? setDeleteError : setStatusMessage)("另一个剪辑操作仍在保存");
        return;
      }
      setDeleteError(null);
      if (!confirmed) {
        setConfirmBatch(batchSelection);
        return;
      }
      const { objects, layer } = selection;
      batchLock.current = true;
      setBatchPending(true);
      try {
        await onDeleteSelectedVisualObjects(objects, layer);
        if (isCurrentSession()) {
          setConfirmBatch(null);
          clearMultiSelection();
          setStatusMessage("已删除所选画面，可撤销或从历史版本恢复");
        }
      } catch (error) {
        if (isCurrentSession())
          setDeleteError(error instanceof Error ? error.message : "删除失败");
      } finally {
        if (isCurrentSession()) {
          batchLock.current = false;
          setBatchPending(false);
        }
      }
    },
    [
      confirmBatch,
      batchSelection,
      onDeleteSelectedVisualObjects,
      writePending,
      isNudgePending,
      setStatusMessage,
      isCurrentSession,
      clearMultiSelection,
    ]
  );

  return {
    multiSelect,
    multiSelection,
    batchSelection,
    setBatchSelection,
    batchPending,
    confirmBatch,
    setConfirmBatch,
    deleteError,
    setDeleteError,
    batchLock,
    multipleSelectedKeys,
    multiSelectedCueIds,
    multiLinkedCueIds,
    multiSelectedClipIds,
    multiLinkedClipIds,
    multiCarvedPreviews,
    multiSelectionSummary,
    marqueeRect,
    captureSelection,
    deleteBatch,
    clearMultiSelection,
    resetAll,
  };
}
