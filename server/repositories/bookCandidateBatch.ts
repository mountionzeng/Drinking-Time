import type { BookModuleImageCandidate } from "../../shared/bookModuleImageTask";

type Candidate = { imageUrl: string; imageKey?: string | null; candidateIndex?: number };

/** Called inside the task's storage lock. The provider's slot, not arrival order, identifies a candidate. */
export async function storeCandidateBatch<T extends Candidate>(
  previous: BookModuleImageCandidate[], incoming: T[],
  insert: (images: T[]) => Promise<BookModuleImageCandidate[]>,
) {
  if (!incoming.length) {
    if (previous.length) return previous;
    throw Error("图片候选数量无效");
  }
  if (incoming.length > 4) throw Error("图片候选数量无效");
  if (!previous.length && incoming.every(image => image.candidateIndex === undefined)) return insert(incoming);
  const byIndex = new Map(previous.map((image, i) => [image.candidateIndex ?? i, image]));
  const slots = incoming.map((image, i) => ({image, index: image.candidateIndex ?? i}));
  if (slots.some(({index}) => !Number.isInteger(index) || index < 0 || index > 3) || new Set(slots.map(slot => slot.index)).size !== slots.length) {
    throw Error("图片候选序号无效");
  }
  const missing = slots.filter(({index}) => !byIndex.has(index));
  if (missing.length) {
    const rows = await insert(missing.map(({image}) => image));
    missing.forEach(({index}, i) => byIndex.set(index, {...rows[i], candidateIndex:index}));
  }
  return [...byIndex.entries()].sort(([a], [b]) => a-b).map(([,image]) => image);
}
