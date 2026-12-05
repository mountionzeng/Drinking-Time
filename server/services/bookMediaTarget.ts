import { writingModuleTexts } from "../../shared/bookWritingStyle";
import { getChapter } from "../repositories/chapters";
import { getStoryById } from "../repositories/stories";
import { getGeneratedImageById } from "../repositories/images";
import { readBookImage } from "../../shared/bookImageBlock";
import { bookShotPictures } from "./bookShotPictures";

export type BookMediaTarget = {
  storyId: number;
  userId: number;
  imageId: number;
  chapterId: number;
  moduleId: string;
  candidateClip?: true;
};
export async function bookMediaTargetIsCurrent(
  input: BookMediaTarget
): Promise<boolean> {
  const [story, chapter, image] = await Promise.all([
    getStoryById(input.storyId, input.userId),
    getChapter(input.chapterId, input.userId),
    getGeneratedImageById(input.imageId),
  ]);
  if (
    !story ||
    !chapter ||
    chapter.storyId !== input.storyId ||
    !image ||
    image.userId !== input.userId ||
    image.storyId !== input.storyId
  )
    return false;
  if (input.candidateClip) {
    // A standalone clip can also start from a warehouse image outside the manuscript.
    if (input.moduleId === "image-" + image.id) return true;
    const shots = await bookShotPictures({storyId:input.storyId,userId:input.userId});
    return shots.some(shot => shot.chapterId === input.chapterId && shot.plan?.some(slot =>
      slot.moduleId === input.moduleId && (slot.url === image.imageUrl || shot.choices.some(choice =>
        choice.id === image.id && choice.sourceModuleIds?.some(id => id === slot.moduleId || slot.partIds?.includes(id))))));
  }
  const index =
    chapter.blocks.writingStyle?.findIndex(
      block => block.id === input.moduleId
    ) ?? -1;
  if (index < 0) return false;
  const media = readBookImage(
    writingModuleTexts(chapter.blocks.body,chapter.blocks.writingStyle)[index] ?? ""
  );
  return Boolean(media && media.url === image.imageUrl);
}
