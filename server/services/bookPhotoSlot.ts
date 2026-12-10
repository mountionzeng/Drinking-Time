import { getChapter } from "../repositories/chapters";
import { bookPictureSlots } from "../../shared/bookShotActions";
import { readBookShotChapter } from "../../shared/bookShotDocument";
import { TRPCError } from "@trpc/server";

export async function assertBookPhotoSlot(
  owner: number,
  storyId: number | undefined,
  target: { chapterId: number; moduleId: string; expectedVersion?: number }
) {
  const chapter = await getChapter(target.chapterId, owner);
  if (
    chapter &&
    chapter.storyId === storyId &&
    !chapter.blocks.manuscriptArchived &&
    (target.expectedVersion === undefined ||
      target.expectedVersion === chapter.version)
  ) {
    const doc = readBookShotChapter(chapter);
    const rows = (chapter.blocks.writingStyle ?? []).map((style, i) => ({
      ...style,
      text: doc.texts[i] ?? "",
    }));
    if (
      doc.shots.some(shot =>
        bookPictureSlots(rows, shot.moduleId).some(slot =>
          slot.partIds.has(target.moduleId)
        )
      )
    )
      return;
  }
  throw new TRPCError({
    code: "CONFLICT",
    message: "目标图位已变化，请回到当前书稿重新报价。",
  });
}
