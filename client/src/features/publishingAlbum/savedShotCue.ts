import { bookPictureSlots, resolveShotAction, shotActionHeading, shotOutputSource, type ShotOutput } from "@shared/bookShotActions";
import { pictureCastDescription } from "@shared/bookCharacters";
import { writingModuleTexts } from "@shared/bookWritingStyle";
import type { ManuscriptContent } from "@shared/bookWorkflow";
import { readProductionSeconds } from "@shared/bookShotProduction";
import { bookImageUrl } from "@shared/bookImageBlock";

type CueRows = Parameters<typeof shotOutputSource>[0];

// A saved manuscript omits database chapter IDs. Match the original shot or picture within its edition.
export function savedStoryboardChapterLookup(chapters: readonly {id: number; blocks: ManuscriptContent["blocks"]}[]) {
  const targets = new Map<string, {chapterId: number; shotId: string | null; description: string} | null>();
  for (const {id,blocks} of chapters) {
    const texts = writingModuleTexts(blocks.body, blocks.writingStyle);
    const rows = blocks.writingStyle?.map((row,i) => ({...row, text:texts[i]})) ?? [];
    rows.forEach((row,i) => {
      if (row.format !== "shot" && shotActionHeading(row.text)?.output !== "image") return;
      const key = JSON.stringify([blocks.shotTextOrigin?.trialId, row.id]);
      const source = row.format === "shot" ? undefined : resolveShotAction(rows,i);
      const description = row.format === "shot" ? row.text : source && pictureCastDescription(source.parts, source.prompt).description;
      targets.set(key, targets.has(key) || description === undefined ? null : {chapterId:id, shotId:row.parentId, description});
    });
  }
  return (origin: string | undefined, moduleId: string, shotId: string | null, description: string) => {
    const live = targets.get(JSON.stringify([origin, moduleId]));
    return live && live.shotId === shotId && live.description === description ? live.chapterId : undefined;
  };
}

/** Compare the selected production inputs across a saved reading and the live editor. */
export function shotCueSourceKey(rows: CueRows, index: number, kind: ShotOutput, displayedFrames?: readonly {blockId:string;url:string}[]) {
  const source = shotOutputSource(rows, index, kind);
  if (!source) return;
  const video = kind === "video" ? {
    images: displayedFrames ? displayedFrames.map(frame => [frame.blockId,frame.url]) : source.images.map(row => [row.id,bookImageUrl(row.text)]),
    motion: shotOutputSource(rows,rows.indexOf(source.owner),"video")?.prompt,
    pictures: bookPictureSlots(rows,source.owner.id).map(slot=>[slot.moduleId,slot.prompt]),
    seconds: readProductionSeconds(rows.filter(row => row.parentId === source.owner.id).map(row => row.text)),
  } : undefined;
  return JSON.stringify([source.owner.id, source.owner.text, source.label, source.prompt,
    source.parts.map(part => [part.id, part.text]), video]);
}
