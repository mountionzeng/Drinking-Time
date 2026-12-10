import { expect, it } from "vitest";
import { inlineImageToken } from "@shared/inlineChatImages";
import {
  bookPhotoIntent,
  crossShotPhotoQuote,
  destinationPicture,
  keepQuotedPhotoStyle,
  localPhotoRequest,
  paletteFrame,
  photoReferences,
} from "./bookPhotoConversation";

const assets = [
  { id: 11, imageUrl: "/original" },
  { id: 22, imageUrl: "/ink", parentImageId: 11 },
  { id: 33, imageUrl: "/tone", parentImageId: 22 },
];
const refs = assets.map(a => ({
  imageId: a.id,
  imageUrl: a.imageUrl,
  label: "#" + a.id,
}));
const slot = (number: number) => ({
  moduleId: "p" + number,
  number,
  url: null,
  adopted: false,
  hasCandidates: true,
});
const shots = [
  {
    chapterId: 7,
    moduleId: "a",
    title: "窗边",
    picture: "窗前看雨",
    sourceShotNo: 2,
    plan: [slot(1), slot(2)],
    choices: [],
  },
  {
    chapterId: 7,
    moduleId: "b",
    title: "出门",
    picture: "走向街口",
    sourceShotNo: 3,
    plan: [{ ...slot(1), url: "/base", adopted: true }],
    choices: [
      { id: 44, url: "/base", status: "page", sourceModuleIds: ["p1"] },
    ],
  },
] as unknown as Parameters<typeof destinationPicture>[1];
it("uses the destination's adopted composition, only the chosen palette, and the earlier accepted drawing style", () => {
  const intent = bookPhotoIntent("用第2镜的色调重做第3镜，画风和之前一样");
  if (intent?.kind !== "quote") throw Error("missing quote");
  expect(intent.toneShot).toBe("2");
  const dest = destinationPicture(intent, shots);
  const basis = {
    adoptedExamples: [{ shotNo: 1, imageId: 22 }],
    continuityPictures: [refs[1]],
    editStyle: { brief: "线条：铅笔\n色彩：全灰" },
  };
  const quote = crossShotPhotoQuote(intent, dest, [refs[2]], basis);
  expect(quote.bookPicture).toEqual({ chapterId: 7, moduleId: "p1" });
  expect(quote.refs.map(r => r.imageId)).toEqual([44, 22, 33]);
  expect(quote.instruction).toMatch(/#33）仅提供色调/);
  expect(quote.instruction).toContain("走向街口");
  expect(quote.instruction).not.toContain("全灰");
  expect(() => paletteFrame(shots, "previous", 3)).toThrow("点选");
  expect(() => destinationPicture({ ...intent, shot: "2" }, shots)).toThrow(
    "第几张"
  );
  expect(keepQuotedPhotoStyle("画风和之前的一模一样")).toBe(true);
});
it("uses explicit image IDs in place of a previous quote's selections and resolves the original through its owned parent chain", () => {
  expect(photoReferences("用 #33 的色调", refs.slice(0, 2), assets)).toEqual([
    refs[2],
  ]);
  expect(() => photoReferences("用 #123 的色调", [], assets)).toThrow(
    "当前故事"
  );
  const raw = inlineImageToken(33) + "我觉得它没有保留人脸的特征";
  const intent = bookPhotoIntent(raw);
  if (intent?.kind !== "local") throw Error("missing repair");
  expect(localPhotoRequest(intent, raw, [refs[2]], assets)).toMatchObject({
    source: { imageId: 11 },
    targets: [{ imageId: 33 }],
    photoRetouch: { faces: true },
  });
});
it("uses each image's own selected region and requires an explicit source for unrelated pictures", () => {
  const raw =
    "按 " +
    inlineImageToken(11) +
    "〔选区 x 10%–20%, y 15%–30%〕 恢复 " +
    inlineImageToken(22) +
    "〔选区 x 20%–30%, y 25%–40%〕 的五官";
  const intent = bookPhotoIntent(raw);
  if (intent?.kind !== "local") throw Error("missing repair");
  const plan = localPhotoRequest(
    intent,
    raw,
    [refs[1], refs[0]],
    assets
  ).photoRetouch;
  expect(plan.sourceRegion?.left).toBe(0.1);
  expect(plan.targetRegion?.left).toBe(0.2);
  expect(() =>
    localPhotoRequest(
      { ...intent, words: "恢复这两张的五官" },
      "",
      refs.slice(0, 2),
      []
    )
  ).toThrow("哪张是原照");
  expect(bookPhotoIntent("不要改五官")).toBeUndefined();
  expect(bookPhotoIntent("图中人物手部动作要改")).toBeUndefined();
});
