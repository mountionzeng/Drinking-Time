import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { bookImageText } from "../../shared/bookImageBlock";
import type { BookShotChapter } from "../../shared/bookShotDocument";
import type { ImageAsset } from "../../shared/imageAsset";
import {
  adoptedVideoContext,
  adoptedVisualContext,
  adoptedWritingContext,
  readBookAdoptedExamples,
  selectBookExamples,
} from "./bookAdoptedExamples";

const paths = vi.hoisted(() => new Map<string, string>());
vi.mock("./imageAssets", async orig => ({
  ...(await orig<typeof import("./imageAssets")>()),
  localImagePathForUrl: (url: string) => paths.get(url),
}));
const scope = { storyId: 4, userId: 6, chapterId: 11, moduleId: "b1" };
it("only summarizes consistent tones across distinct manually selected illustrations", () => {
  const a = { imageId: 1, chapterId: 11, moduleId: "a", title: "", caption: "屋檐",
    manuallySelected: true, palette: "#101010 / #c08352 / #ffffff" };
  const b = { ...a, imageId: 2, moduleId: "b" };
  expect(adoptedVisualContext([a,b])).toContain("2张中间调均偏暖");
  expect(adoptedWritingContext([a,b])).toContain("2张中间调均偏暖");
  for (const other of [a, { ...b, manuallySelected: false }, { ...b, palette: "#101010 / #527acc / #ffffff" }])
    expect(adoptedVisualContext([a,other])).not.toContain("均偏");
});
const url = (id: number) => "/api/images/" + id + ".png";
const asset = (
  id: number
): Pick<
  ImageAsset,
  "id" | "storyId" | "userId" | "imageUrl" | "status" | "availability"
> => ({
  id,
  storyId: 4,
  userId: 6,
  imageUrl: url(id),
  availability: "available",
  status: "selected",
});
function pages(caption: string): BookShotChapter[] {
  const blocks = [
    ["s", "shot", "", "门口"],
    ["a", "text", "s", "画面｜第1张：" + caption],
    ["aimg", "text", "s", bookImageText(url(1))],
    ["t", "shot", "", "看书"],
    ["b1", "text", "t", "画面｜第1张：女孩把画册递给妈妈。"],
    ["b2", "text", "t", "画面｜第2张：窗外飞过一只鸽子。"],
    ["bimg", "text", "t", bookImageText(url(2))],
  ];
  return [
    {
      id: 11,
      blocks: {
        body: blocks.map(b => b[3]).join("\n"),
        writingStyle: blocks.map(([id, format, parentId]) => ({
          id,
          format: format as "shot" | "text",
          parentId: parentId || null,
          collapsed: false,
        })),
      },
    },
  ];
}
it("reads the accepted revision's pixels and caption, excluding an unplaced candidate and later pictures; edits replace the evidence", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "adopted-book-"));
  try {
    const file = path.join(dir, "adopted.png");
    await sharp({
      create: { width: 12, height: 12, channels: 3, background: "#936e48" },
    })
      .png()
      .toFile(file);
    paths.set(url(3), file);
    const read = (caption: string, assets = [1, 2, 3, 4].map(asset)) =>
      readBookAdoptedExamples(scope, "女孩把画册递给妈妈。", {
        chapters: pages(caption),
        assets,
        urls: new Map([[url(1), url(3)]]),
      });
    const samples = await read("桌上放着画册。");
    expect(samples.map(s => s.imageId)).toEqual([3]);
    expect(samples[0].palette).toBe("#936e48 / #936e48 / #936e48");
    expect(adoptedVisualContext(samples)).not.toContain("重点色");
    const accented = path.join(dir, "accent.png");
    await sharp({create:{width:20,height:20,channels:3,background:"#303030"}})
      .composite([{input:await sharp({create:{width:10,height:20,channels:3,background:"#61241d"}}).png().toBuffer(),left:0,top:0}])
      .png().toFile(accented);
    paths.set(url(3),accented);
    expect(adoptedVisualContext(await read("桌上放着画册。"))).toContain("重点色 #61241d");
    expect(adoptedWritingContext(samples)).toContain("桌上放着画册。");
    expect(adoptedVisualContext(samples)).not.toContain("桌上");
    expect(adoptedVideoContext(samples, 3)).toContain("桌上放着画册。");
    expect(adoptedVideoContext(samples, 4)).not.toContain("桌上");
    expect((await read("桌上放着另一本图册。"))[0].caption).toBe(
      "桌上放着另一本图册。"
    );
    expect(
      await read("桌上放着画册。", [{ ...asset(3), storyId: 42 }])
    ).toEqual([]);
    expect(
      await read("桌上放着画册。", [{ ...asset(3), status: "rejected" }])
    ).toEqual([]);
    const removed = pages("桌上放着画册。");
    removed[0].blocks.body = removed[0].blocks.body.replace(
      bookImageText(url(1)),
      ""
    );
    expect(
      await readBookAdoptedExamples(scope, "女孩", {
        chapters: removed,
        assets: [1, 2, 3].map(asset),
        urls: new Map(),
      })
    ).toEqual([]);
  } finally {
    paths.clear();
    await rm(dir, { recursive: true, force: true });
  }
});

it("keeps the same shot's adopted palette when a new object matches another scene", () => {
  const focus = "画面中有花瓶、铃铛、陶瓷茶杯、树枝和木箱。";
  const chapters = pages(focus);
  chapters[0].blocks.body += "\n画面｜第3张：" + focus;
  chapters[0].blocks.writingStyle!.push({id:"b3",format:"text",parentId:"t",collapsed:false});
  const target = {...scope,moduleId:"b3",referenceImageIds:[1]};
  const read = (preferShotPalette: boolean) => selectBookExamples({...target,preferShotPalette},chapters,[1,2].map(asset),new Map(),focus);
  expect(read(false)[0].imageId).toBe(1);
  expect(read(true)[0].imageId).toBe(2);
});
