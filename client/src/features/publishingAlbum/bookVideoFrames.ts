import type { RouterOutputs } from "@/lib/trpc";
import { bookImageUrl } from "@shared/bookImageBlock";
import { bookPictureSlots } from "@shared/bookShotActions";
import type { WritingBlock } from "./chapterBlockTree";

type PictureShot = RouterOutputs["chapters"]["shotPictures"][number];

export function displayedBookFrame(shot: PictureShot | undefined, partIds: readonly string[], placedUrl?: string | null) {
  const candidates = shot?.choices.filter(choice => choice.sourceModuleIds?.some(id => partIds.includes(id)));
  const candidate = candidates?.find(choice => choice.status === "current" || choice.status === "page")
    ?? candidates?.reduce((latest, choice) => choice.id > latest.id ? choice : latest, candidates[0]);
  const displayed = placedUrl ? shot?.choices.find(choice => choice.url === placedUrl) : candidate;
  return { displayed, url: placedUrl ?? candidate?.url, isCandidate: Boolean(!placedUrl && candidate) };
}

/** The clicked revision replaces just its own slot for this quote. */
export function videoFramesFromBookPicture(shot: PictureShot, moduleId: string, imageId: number) {
  const slots = [...(shot.plan ?? [])].sort((a,b)=>a.number-b.number);
  if (slots.length < 2) return;
  if (slots.length > 5) throw Error("本镜超过五张图，请选择本次要制作的图位。");
  const ids = slots.map(slot => {
    if (slot.moduleId === moduleId) return imageId;
    const {displayed} = displayedBookFrame(shot, [slot.moduleId,...(slot.partIds ?? [])],slot.url);
    if (!displayed) throw Error(`本镜第 ${slot.number} 张还缺可用图片，请先为这个图位选图。`);
    return displayed.id;
  });
  if (new Set(ids).size !== ids.length) throw Error("多个图位指向同一张图，请核对本镜的画面顺序。");
  return ids;
}

export function shotVideoCandidateFrames(rows: WritingBlock[], shotId: string, shot: PictureShot | undefined, table = false, durationSec = 0) {
  if (!shot || shot.moduleId !== shotId) return;
  const slots = bookPictureSlots(rows, shotId);
  const frames = slots.map(slot => {
    const saved = table && shot.plan?.find(p => p.moduleId === slot.moduleId);
    const placedUrl = saved ? saved.url : slot.placed && bookImageUrl(slot.placed.text);
    return {number: slot.number, moduleId: slot.moduleId, ...displayedBookFrame(shot, [...slot.partIds], placedUrl)};
  }).sort((a,b) => a.number - b.number);
  if (frames.length > 2) return frames;
  if (durationSec > 10) {
    const placed = frames.filter(frame => frame.url && !frame.isCandidate);
    if (placed.length === 2) return placed;
  }
  return frames.some(frame => frame.isCandidate) ? frames : undefined;
}
