import { useMemo, useSyncExternalStore } from "react";
import { bookImageEditSteps, type BookCrop } from "./bookImageCropIntent";
import type { BookMediaSession } from "./bookMediaSession";

export type BookImageWork = {
  request: string;
  chatId?: string;
  confirmedCny?: number;
  phase: "crop" | "quote" | "sending" | "unknown" | "failed" | "review" | "done" | "dismissed";
  pausedFrom?: "crop" | "quote" | "sending" | "unknown" | "failed";
  cropChoice?: BookCrop;
  cropped?: boolean;
  resultUrl?: string;
  taskId?: string;
  attemptId?: string;
  submittedAt?: number;
  retryMayDuplicate?: boolean;
  message?: string;
};
export function reopenBookImageWork(work: BookImageWork): BookImageWork {
  if (work.phase !== "dismissed") return work;
  // Older dismissals did not record their previous phase. Preserve any receipt first.
  let phase = work.pausedFrom;
  if (!phase) {
    if (work.taskId) phase = "sending";
    else if (work.message) phase = "unknown";
    else phase = !work.cropped && bookImageEditSteps(work.request).crop ? "crop" : "quote";
  }
  return {...work,phase,pausedFrom:undefined};
}
export function continueBookImageWork(work: BookImageWork): BookImageWork | null {
  const active = reopenBookImageWork(work);
  if (active.phase !== "failed" &&
      (active.taskId || (active.phase !== "unknown" && active.phase !== "sending"))) return null;
  return {
    request: active.request, phase: "quote", cropped: active.cropped, cropChoice: active.cropChoice,
    retryMayDuplicate: active.phase !== "failed",
  };
}

type Target = Pick<BookMediaSession, "accountId" | "storyId" | "chapterId" | "moduleId" | "imageUrl">;
export function bookImageWorkKey(target: Target) {
  return "dt:book-image-work:1:" + JSON.stringify([target.accountId, target.storyId, target.chapterId, target.moduleId, target.imageUrl]);
}
const fallback = new Map<string, string>();
const listeners = new Set<() => void>();
function subscribe(notify: () => void) {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => { listeners.delete(notify); window.removeEventListener("storage", notify); };
}
function snapshot(key: string) {
  try { return fallback.get(key) ?? localStorage.getItem(key); }
  catch { return fallback.get(key) ?? null; }
}
export function saveBookImageWork(key: string, work: BookImageWork) {
  const value = JSON.stringify(work);
  try { localStorage.setItem(key, value); fallback.delete(key); }
  catch { fallback.set(key, value); }
  listeners.forEach(notify => notify());
}
function parse(value: string | null): BookImageWork | null {
  try {
    const work = value && JSON.parse(value);
    return work && typeof work.request === "string" && work.request.length <= 2000 &&
      ["crop","quote","sending","unknown","failed","review","done","dismissed"].includes(work.phase) ? work : null;
  } catch { return null; }
}
export function useBookImageWork(key: string) {
  const value = useSyncExternalStore(subscribe, () => snapshot(key), () => null);
  return useMemo(() => parse(value), [value]);
}

export async function transitionBookImageWork(key: string, expected: BookImageWork, next: BookImageWork) {
  const transition = () => {
    const current = parse(snapshot(key));
    if (!current || JSON.stringify(current) !== JSON.stringify(expected)) return false;
    saveBookImageWork(key, next);
    return true;
  };
  return navigator.locks ? navigator.locks.request(key, transition) : transition();
}
