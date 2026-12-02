import { answeredSeconds } from "../../shared/bookShotProduction";
import { bookPictureSlots, shotOutputSource } from "../../shared/bookShotActions";
import type { BookShotChapter } from "../../shared/bookShotDocument";
import { writingModuleTexts } from "../../shared/bookWritingStyle";
import { bookImageUrl } from "../../shared/bookImageBlock";
import type { ImageAsset } from "../../shared/imageAsset";

const ordinalDigits = String.raw`\d+|[一二三四五六七八九十两百]+`;
const ordinalText = String.raw`(?:第\s*(?:${ordinalDigits})\s*|下一|另一)[张幅]`;
const pictureOrdinal = new RegExp("^" + ordinalText, "u");
const pictureNumber = new RegExp(String.raw`^第\s*(${ordinalDigits})`, "u");
const namedPicture = ordinalText + String.raw`(?:图|画面|(?=$|[\s\p{P}]|后|再|停|开始|继续))`;
const otherShot = /^(?:(?:上一|下一|后一|前一|相邻|另一)(?:个)?镜|第\s*[0-9一二三四五六七八九十百]+\s*镜)/u;
const cutCue = new RegExp(String.raw`(不要|不用|无需|不|别)?\s*(?:直接|立刻|马上)?\s*(?:硬切|切换|切)(?:(?:到|至|向|回|入)\s*(${namedPicture}|[^\s\p{P}]+)|\s*(${namedPicture}|大特写|特写|近景|中景|远景|全景|空镜|反打))`, "gu");

export const bookPictureCutModel = "ffmpeg-book-picture-cut-v1";
type PreviewImage = Pick<ImageAsset, "id" | "imageUrl">;
export type BookPictureCutPlan = { atSec: number; firstCamera: "push" | "hold"; firstImage: PreviewImage; secondImage: PreviewImage };

/** Resolve a single hard cut using the stills in manuscript order. */
export function inspectBookPictureCut(prompt: string, blocks: BookShotChapter["blocks"], moduleId: string) {
  const cues = Array.from(prompt.matchAll(cutCue)).flatMap(match => {
    const [text, negation, linked, direct] = match;
    const target = linked ?? direct;
    if (negation || otherShot.test(target)) return [];
    const named = pictureOrdinal.test(target);
    return [{ offset: match.index + text.search(/(?:硬切|切换|切)/u), named, ordinal: named ? pictureNumber.exec(target)?.[1] : undefined }];
  });
  if (!cues.length) return;
  const texts = writingModuleTexts(blocks.body, blocks.writingStyle);
  const rows = (blocks.writingStyle ?? []).map((row, index) => ({ ...row, text: texts[index] ?? "" }));
  const shot = shotOutputSource(rows, rows.findIndex(row => row.id === moduleId), "video");
  const slots = shot ? bookPictureSlots(rows, shot.owner.id) : [];
  if (!cues.some(cue => cue.named) && (!shot || (shot.images.length < 2 && slots.length < 2))) return;
  return { cues, images: shot?.images ?? [], slots };
}

export function planBookPictureCut(input: {
  cut: NonNullable<ReturnType<typeof inspectBookPictureCut>>;
  moduleId: string;
  imageId: number;
  durationSec: number;
  storyId: number;
  userId: number;
  prompt: string;
  assets: readonly ImageAsset[];
}): { plan: BookPictureCutPlan } | { issue: string } {
  const { cues, images, slots } = input.cut;
  if (cues.length !== 1 || images.length > 2 || slots.length > 2) return { issue: "本地切换预览目前支持两张分镜图和一个切点。" };
  if (cues[0].ordinal && answeredSeconds(cues[0].ordinal) !== 2) return { issue: "本地切换预览会按正文顺序从第一张切到第二张。" };
  if (images.length !== 2 || (slots.length === 2 && slots.some(slot => !slot.placed)))
    return { issue: "双图切换需要两张已放入本镜的图片。请先补齐画面。" };
  if (images[0].id !== input.moduleId) return { issue: "要预览这次切换，请从正文的第一张图开始。" };

  const firstUrl = bookImageUrl(images[0].text);
  const secondUrl = bookImageUrl(images[1].text);
  const usable = (asset: ImageAsset) => asset.storyId === input.storyId && asset.userId === input.userId && asset.availability !== "missing";
  const first = input.assets.find(asset => asset.id === input.imageId && asset.imageUrl === firstUrl && usable(asset));
  const second = input.assets.find(asset => asset.imageUrl === secondUrl && usable(asset));
  if (!first || !second || first.id === second.id) return { issue: "无法读取本镜的两张不同原图，请核对分镜图位。" };

  const opening = input.prompt.slice(0, cues[0].offset);
  const openingTime = /^\s*前\s*(\d+|[一二两三四五六七八九十])\s*秒(?:钟)?\s*([^。！？；;\n]*)/u.exec(opening);
  const cutClause = opening.split(/[。！？；;\n]/u).at(-1) ?? "";
  const explicitTime = /(?:第|在)\s*(\d+|[一二两三四五六七八九十])\s*秒/u.exec(cutClause);
  const times = [openingTime?.[1], explicitTime?.[1]].flatMap(value => value ? [answeredSeconds(value)] : []);
  const atSec = times[0];
  if (!atSec || atSec >= input.durationSec || !times.every(time => time === atSec)) return { issue: "请在运镜里标明一个切换时间，例如「第 4 秒切到第二张」。" };
  const firstCamera = /推近|贴着[^。！？；]*向前/u.test(openingTime?.[2] ?? opening) ? "push" : "hold";
  return { plan: { atSec, firstCamera, firstImage: { id: first.id, imageUrl: first.imageUrl }, secondImage: { id: second.id, imageUrl: second.imageUrl } } };
}
