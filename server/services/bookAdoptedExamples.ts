import { stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { readBookAudio } from "../../shared/bookAudioBlock";
import { bookProductionChapters } from "../../shared/bookShotFormat";
import { readBookImage } from "../../shared/bookImageBlock";
import {
  bookPictureSlots,
  suggestBookPictureSequence,
} from "../../shared/bookShotActions";
import {
  readBookShotChapter,
  type BookShotChapter,
} from "../../shared/bookShotDocument";
import type { ImageAsset } from "../../shared/imageAsset";
import { manuscriptRows } from "../repositories/bookWorkflow";
import { listChapters } from "../repositories/chapters";
import { getStoryImageAssets, localImagePathForUrl } from "./imageAssets";
import { bookPictureLookup } from "./bookPictureVersions";
import { readBookPalette } from "./bookPaletteContinuity";
import { visualNouns } from "./bookPictureRelations";
import { readOwnedImageBytes } from "./ownedImageBytes";

type Asset = Pick<
  ImageAsset,
  "id" | "storyId" | "userId" | "imageUrl" | "availability" | "status"
>;
type Scope = {
  storyId: number;
  userId: number;
  chapterId?: number;
  moduleId?: string;
  shotNo?: number;
  imageId?: number;
  referenceImageIds?: number[];
  preferShotPalette?: boolean;
};
type Example = {
  manuallySelected: boolean;
  imageId: number;
  chapterId: number;
  moduleId: string;
  shotNo?: number;
  title: string;
  caption: string;
  url: string;
};
const terms = (text: string) =>
  new Set(visualNouns(text).map(w => w.toLowerCase()));
const compact = (text: string) =>
  text.replace(/\s+/gu, " ").trim().slice(0, 200);

/** Only the image placed beside this passage is evidence. A warehouse prompt describes an attempt. */
export function selectBookExamples(
  scope: Scope,
  chapters: readonly BookShotChapter[],
  assets: readonly Asset[],
  urls: ReadonlyMap<string, string>,
  focus: string
) {
  const byUrl = new Map(
    assets
      .filter(
        a =>
          a.storyId === scope.storyId &&
          a.userId === scope.userId &&
          a.status !== "rejected" &&
          a.availability !== "missing"
      )
      .map(a => [a.imageUrl, a])
  );
  const examples: Example[] = [];
  function add(
    url: string,
    caption: string,
    chapterId: number,
    moduleId: string,
    title: string,
    shotNo?: number
  ) {
    const image = byUrl.get(urls.get(url) ?? url);
    if (image && caption.trim())
      examples.push({
        imageId: image.id,
        manuallySelected: image.status === "selected",
        url: image.imageUrl,
        caption: compact(caption),
        title: compact(title),
        chapterId,
        moduleId,
        shotNo,
      });
  }
  let number = 0;
  let targetShot = scope.shotNo;
  let located = !scope.moduleId;
  loop: for (const chapter of chapters) {
    const document = readBookShotChapter(chapter);
    const rows = document.texts.map((text, i) => ({
      ...chapter.blocks.writingStyle?.[i],
      id: chapter.blocks.writingStyle?.[i]?.id ?? String(i),
      format: chapter.blocks.writingStyle?.[i]?.format ?? ("text" as const),
      parentId: chapter.blocks.writingStyle?.[i]?.parentId ?? null,
      text,
    }));
    const current = chapter.id === scope.chapterId;
    const target =
      current && scope.moduleId
        ? document.nodes.get(scope.moduleId)?.shot
        : undefined;
    if (!document.shots.length) {
      for (const [i, row] of rows.entries()) {
        const picture = readBookImage(row.text);
        if (picture && !picture.videoUrl) {
          const near = [rows[i - 1], rows[i + 1]].find(
            r =>
              r &&
              r.format === "text" &&
              r.text.trim() &&
              !readBookImage(r.text) &&
              !readBookAudio(r.text)
          );
          if (near) add(picture.url, near.text, chapter.id, row.id, "同页正文");
        }
        if (current && row.id === scope.moduleId) {
          located = true;
          break loop;
        }
      }
    }
    for (const [index, shot] of document.shots.entries()) {
      number++;
      const firstNo = chapter.blocks.shotTextOrigin?.shotNo;
      const shotNo = firstNo ? firstNo + index : number;
      if (scope.shotNo && shotNo > scope.shotNo) break loop;
      const atShot = target === shot.moduleId;
      if (atShot) targetShot = shotNo;
      const slots = bookPictureSlots(rows, shot.moduleId);
      for (const slot of slots) {
        const image = slot.placed && readBookImage(slot.placed.text);
        if (image && !image.videoUrl) {
          const caption =
            suggestBookPictureSequence(slot.authored || slot.prompt)
              ?.descriptions[0] || slot.prompt;
          add(
            image.url,
            caption,
            chapter.id,
            slot.moduleId,
            shot.title,
            shotNo
          );
        }
        if (
          atShot &&
          scope.moduleId &&
          (slot.partIds.has(scope.moduleId) ||
            slot.placed?.id === scope.moduleId)
        ) {
          located = true;
          break loop;
        }
      }
      if (atShot) {
        located = true;
        break loop;
      }
    }
    if (current && scope.chapterId && !scope.shotNo) break;
  }
  if (!located) return [];
  const query = terms(focus);
  const ranked = examples.map((item, index) => {
    const overlap = [...terms(item.title + " " + item.caption)].filter(word =>
      query.has(word)
    ).length;
    const distance =
      targetShot && item.shotNo ? targetShot - item.shotNo : undefined;
    const nearby = distance === 0 ? 6 : distance === 1 ? 2 : 0;
    const related = scope.referenceImageIds?.includes(item.imageId) ? 3 : 0;
    return {
      item,
      index,
      score:
        overlap + nearby + related + (scope.imageId === item.imageId ? 20 : 0),
    };
  });
  ranked.sort((a, b) => b.score - a.score || b.index - a.index);
  // Keep the latest adopted frame of this shot ahead of other scenes that share a prop.
  if (scope.preferShotPalette && targetShot !== undefined) {
    const latest = examples.findLast(item => item.chapterId === scope.chapterId && item.shotNo === targetShot);
    const index = latest ? ranked.findIndex(row => row.item === latest) : -1;
    if (index > 0) ranked.unshift(...ranked.splice(index, 1));
  }
  const seen = new Set<number>();
  return ranked
    .filter(({ item }) => {
      if (seen.has(item.imageId)) return false;
      seen.add(item.imageId);
      return true;
    })
    .slice(0, 3)
    .map(({ item }) => item);
}

// Managed files are shared by all three creation paths. Replacing the file invalidates its sample.
type SampledPalette = { palette: string; accent?: string };
const palettes = new Map<string, Promise<SampledPalette>>();
const hex = (rgb: readonly number[]) => "#" + rgb.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
async function samplePalette(url: string, userId: number) {
  try {
    const file = localImagePathForUrl(url);
    const owned = file ? undefined : await readOwnedImageBytes(url, userId);
    if (!file && !owned) return { palette: "" };
    const info = file ? await stat(file) : undefined;
    const key =
      file && info
        ? [file, info.size, info.mtimeMs].join(":")
        : createHash("sha256").update(owned!.bytes).digest("hex");
    let pending = palettes.get(key);
    if (!pending) {
      pending = (async () => {
        const bytes = await sharp(file ?? owned!.bytes, {
          limitInputPixels: 64_000_000,
        })
          .resize(80, 80, { fit: "inside", withoutEnlargement: true })
          .png()
          .toBuffer();
        const { tones, accent } = await readBookPalette(bytes);
        return { palette: tones.map(hex).join(" / "), ...(accent && { accent: hex(accent) }) };
      })().catch(() => {
        palettes.delete(key);
        return { palette: "" };
      });
      if (palettes.size >= 96) palettes.delete(palettes.keys().next().value!);
      palettes.set(key, pending);
    }
    return await pending;
  } catch {
    return { palette: "" };
  }
}

export async function readBookAdoptedExamples(
  scope: Scope,
  focus: string,
  prepared?: {
    chapters?: BookShotChapter[];
    assets?: readonly Asset[];
    urls?: ReadonlyMap<string, string>;
  }
) {
  let chapters = prepared?.chapters;
  if (!chapters) {
    const rows = await listChapters(scope.storyId, scope.userId, "all");
    const selected = rows.find(c => c.id === scope.chapterId);
    if (scope.chapterId && (!selected || selected.blocks.manuscriptArchived))
      return [];
    const kind =
      selected?.blocks.manuscriptKind ??
      (rows.some(
        c =>
          !c.blocks.manuscriptArchived &&
          c.blocks.writingStyle?.some(r => r.format === "shot")
      )
        ? "storyboard"
        : "text");
    chapters = bookProductionChapters(
      manuscriptRows(rows, kind),
      scope.chapterId
    );
  }
  if (!chapters.some(c => c.blocks.body.includes("!["))) return [];
  const [assets, urls] = await Promise.all([
    prepared?.assets ?? getStoryImageAssets(scope.storyId, scope.userId),
    prepared?.urls ??
      bookPictureLookup(scope.userId, scope.storyId).then(p => p.urls),
  ]);
  const numbered = [
    ...focus.split("\n", 1)[0].matchAll(/(?:第\s*)?(\d{1,3})\s*镜(?:头)?/gu),
  ];
  const shotNo =
    scope.shotNo ??
    (!scope.moduleId && numbered.length === 1
      ? Number(numbered[0][1])
      : undefined);
  const examples = selectBookExamples(
    { ...scope, shotNo },
    chapters,
    assets,
    urls,
    focus
  );
  return Promise.all(
    examples.map(async ({ url, ...entry }) => ({
      ...entry,
      ...await samplePalette(url, scope.userId),
    }))
  );
}

type Samples = Awaited<ReturnType<typeof readBookAdoptedExamples>>;
function repeatedPalette(samples: Samples) {
  const choices = new Map<number, number>();
  for (const sample of samples) {
    if (!sample.manuallySelected) continue;
    const mid = sample.palette.split(" / ")[1];
    if (!mid || !/^#[\da-f]{6}$/i.test(mid)) continue;
    const [red, green, blue] = [1, 3, 5].map(i => parseInt(mid.slice(i, i + 2), 16));
    choices.set(sample.imageId, green > Math.max(red, blue) ? 0 : red - blue);
  }
  const values = [...choices.values()];
  if (values.length < 2) return "";
  const tint = values.every(n => n >= 20) ? "暖" : values.every(n => n <= -20) ? "冷" : "";
  return tint ? "本作品相关手选插图中，" + values.length + "张中间调均偏" + tint +
    "。仅供配色参考，不推断人物情绪或长期偏好。" : "";
}
export function adoptedWritingContext(samples: Samples) {
  if (!samples.length) return "";
  return [
    "本故事已采用插图配对的书稿原文。可据此衔接人物、地点和叙述口吻。每段动作属于标注的原镜头，本轮更正优先。图中配色是美术参考，不能据此补写情节。",
    repeatedPalette(samples),
    ...samples.map(s =>
      JSON.stringify({
        图: s.imageId,
        镜: s.shotNo,
        篇目: s.title,
        原文: s.caption,
        ...(s.palette && { 暗中亮色样: s.palette }),
      })
    ),
  ].filter(Boolean).join("\n");
}
export function adoptedVisualContext(samples: Samples) {
  const sample = samples.find(s => s.palette);
  return sample
    ? "本故事已采用插图的暗部、中间调、亮部色样依次为 " +
        sample.palette + (sample.accent ? "，保留原画的重点色 " + sample.accent : "") +
        "。作为配色参考，已确认的影调、本镜首图和作者本轮指定的光色优先。" + repeatedPalette(samples)
    : "";
}
export function adoptedVideoContext(samples: Samples, imageId: number) {
  const source = samples.find(s => s.imageId === imageId);
  return [
    source &&
      "当前首图配对的书稿原文（用来识别画内主体，表演和运镜以本轮要求为准）：" +
        source.caption,
    adoptedVisualContext(samples),
  ]
    .filter(Boolean)
    .join("\n");
}
