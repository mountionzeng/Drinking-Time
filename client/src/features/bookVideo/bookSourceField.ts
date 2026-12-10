import type { ShotField } from "@shared/bookShotFormat";
import { bookPictureSlots } from "@shared/bookShotActions";
import { readBookShotChapter, type BookShotChapter } from "@shared/bookShotDocument";

const sourceFields = {
  scriptText: "title",
  promptDraft: "picture",
  videoPrompt: "motion",
  cameraMove: "motion",
  dialogue: "voice",
  sound: "sound",
} as const satisfies Record<string, ShotField | "title">;

export type BookSourceField = (typeof sourceFields)[keyof typeof sourceFields];
export type BookSourceCell = {
  chapterId: number;
  shotId: string;
  field: BookSourceField;
  picture?: { text: string; sourceModuleIds: readonly string[] };
};
export type BookSourceFocus = {
  chapterId: number;
  shotId: string;
  moduleId?: string;
  field: BookSourceField;
};

/** Only adopted manuscript shots carry both stable source references. */
export function bookSourceCell(
  link: { draftShotId?: string; sourceModuleIds?: readonly string[] } | undefined,
  field: string
): BookSourceCell | undefined {
  if (!link || !Object.hasOwn(sourceFields, field)) return;
  const match = /^book-shot-([1-9]\d*)-(.+)$/u.exec(link.draftShotId ?? "");
  if (
    !match ||
    !Array.isArray(link.sourceModuleIds) ||
    !link.sourceModuleIds.includes(match[1] + ":" + match[2])
  )
    return;
  return {
    chapterId: Number(match[1]),
    shotId: match[2],
    field: sourceFields[field as keyof typeof sourceFields],
  };
}

export function resolveBookSourceFocus(chapter: BookShotChapter, cell: BookSourceCell): BookSourceFocus | undefined {
  if (chapter.id !== cell.chapterId) return;
  const document = readBookShotChapter(chapter);
  const shot = document.shots.find(row => row.moduleId === cell.shotId);
  if (!shot) return;
  const { field, chapterId, shotId, picture } = cell;
  const style = chapter.blocks.writingStyle ?? [];
  let moduleId = field === "title" ? shotId : shot.targets[field]?.moduleId;
  if (field === "voice") {
    moduleId = style.find(block => block.videoRole === "dialogue" && document.nodes.get(block.id)?.shot === shotId)?.id ?? moduleId;
  }
  if (field === "picture" && picture) {
    const rows = style.map((block, i) => ({ ...block, text: document.texts[i] ?? "" }));
    const slots = bookPictureSlots(rows, shotId);
    if (slots.length) {
      const linked = slots.filter(slot => picture.sourceModuleIds.includes(chapterId + ":" + slot.moduleId));
      const text = picture.text.trim();
      const matches = linked.filter(slot => slot.prompt.trim() === text || slot.authored.trim() === text);
      // An aggregate or ambiguous matrix cell opens the shot for manual selection.
      moduleId = matches.length === 1 ? matches[0].moduleId : shotId;
    } else if (!moduleId || !picture.sourceModuleIds.includes(chapterId + ":" + moduleId)) {
      moduleId = shotId;
    }
  }
  return { chapterId, shotId, field, moduleId };
}
