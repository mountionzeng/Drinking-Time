import type { ImageSignal } from "../../drizzle/schema";
import { jsonRecord } from "./storyValues";

export function manualImageChoice(signal: ImageSignal) {
  return signal.action === "swipe_right" &&
    !/auto|generation|migration|backfill/i.test(String(jsonRecord(signal.metadata).source ?? ""));
}

function priority(signal: ImageSignal) {
  if (manualImageChoice(signal) || signal.action === "swipe_left") return 2;
  return signal.action === "swipe_right" ? 1 : 0;
}

/** Editing and automatic preview events cannot undo a person's choice on the same image. */
export function imageChoiceSignals(signals: ImageSignal[]) {
  const chosen = new Map<number, ImageSignal>();
  for (const signal of signals) {
    if (signal.imageId == null) continue;
    const prev = chosen.get(signal.imageId);
    if (prev) {
      const rank = priority(signal) - priority(prev);
      const order = signal.createdAt.getTime() - prev.createdAt.getTime() || signal.id - prev.id;
      if (rank < 0 || (rank === 0 && order <= 0)) continue;
    }
    chosen.set(signal.imageId, signal);
  }
  return chosen;
}
