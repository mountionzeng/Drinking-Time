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

export function shotVideoCandidateFrames(rows: WritingBlock[], shotId: string, shot: PictureShot | undefined, table = false) {
  if (!shot || shot.moduleId !== shotId) return;
  const slots = bookPictureSlots(rows, shotId);
  const frames = slots.map(slot => {
    const saved = table && shot.plan?.find(p => p.moduleId === slot.moduleId);
    const placedUrl = saved ? saved.url : slot.placed && bookImageUrl(slot.placed.text);
    return {number: slot.number, moduleId: slot.moduleId, ...displayedBookFrame(shot, [...slot.partIds], placedUrl)};
  }).sort((a,b) => a.number - b.number);
  return frames.some(frame => frame.isCandidate) ? frames : undefined;
}
