import { createContext, useContext, type RefObject } from "react";
import { timelineFramesToMs, timelineImageClipStartFrame } from "@shared/storyMaterial";
import type { CreationEditorShot } from "../creationEditor/types";
import type { StoryboardTimingRow } from "../storyAgent/storyboardTiming";

export type BookCutSelection = { sourceId: string; pictureBlockId?: string; snapshot?: boolean };
export const BookCutSelectionContext = createContext<RefObject<BookCutSelection | null> | null>(null);
export const useBookCutSelection = () => useContext(BookCutSelectionContext);

export function selectedPictureBlock(target: EventTarget) {
  return target instanceof Element
    ? target.closest<HTMLElement>("[data-book-cut-picture]")?.dataset.bookCutPicture
    : undefined;
}

export function bookCutPosition(selection: BookCutSelection, shots: readonly CreationEditorShot[], timings: readonly StoryboardTimingRow[]) {
  const source = (shot: CreationEditorShot) => shot.publishingVideo?.draftShotId ??
    (shot.stableShotId?.startsWith("edition-book-shot-") ? shot.stableShotId.slice("edition-".length) : undefined);
  // Saved book chapters have snapshot-local numbers. A linked video keeps the original chapter ID.
  const moduleId = (id?: string) => id?.replace(/^book-shot-\d+-/u, "");
  const matches = shots.filter(shot => selection.snapshot && !shot.stableShotId?.startsWith("edition-book-shot-")
    ? moduleId(source(shot)) === moduleId(selection.sourceId) : source(shot) === selection.sourceId);
  if (matches.length !== 1) return;
  const shot = matches[0];
  const timing = timings.find(row => row.shotNo === shot.shotNo);
  if (!timing) return;
  const clip = selection.pictureBlockId && shot.timelineItem?.imageClips?.find(c => c.id === "book-frame:" + selection.pictureBlockId);
  const start = clip ? timelineImageClipStartFrame(clip, timing.startFrame) : timing.startFrame;
  return { shotNo: shot.shotNo, ms: start >= timing.startFrame && start < timing.startFrame + timing.durationFrames ? timelineFramesToMs(start) : timing.startMs };
}
