import type { ShotField } from "@shared/bookShotFormat";

const sourceFields = {
  scriptText: "title",
  promptDraft: "picture",
  videoPrompt: "motion",
  cameraMove: "motion",
  dialogue: "voice",
  sound: "sound",
} as const satisfies Record<string, ShotField | "title">;

export type BookSourceField = (typeof sourceFields)[keyof typeof sourceFields];
export type BookSourceCell = { chapterId: number; shotId: string; field: BookSourceField };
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
