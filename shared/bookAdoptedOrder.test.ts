import { expect, it } from "vitest";
import { adoptedPictureOrder, type BookGradeStep } from "./bookAdoptedOrder";

const asset = (
  id: number,
  parentImageId: number | null = null,
  prompt = ""
) => ({
  id,
  parentImageId,
  prompt,
  generationType: parentImageId ? ("inpaint" as const) : ("initial" as const),
});
const palette: BookGradeStep = {
  algorithm: "book-palette-continuity-v1",
  refs: [5, 3],
};
const task = (id: number) => ({
  chapterId: 1,
  moduleId: "first",
  status: "succeeded" as const,
  provider: "midjourney" as const,
  candidates: [{ imageId: id, imageUrl: "/candidate" }],
  mjRecipe: { prompt: "ink drawing", estimatedCny: 1 },
});
it("reconstructs the adopted branch and applies later grades in order", () => {
  const pictures = [
    asset(10),
    asset(11),
    asset(
      14,
      10,
      "本地调色：按图片 #5、#3 的颜色，匹配整体色调（book-palette-continuity-v1，0 算力）· book-palette:5-3:10"
    ),
    asset(
      15,
      14,
      "本地只调亮度（中档）：按图片 #9 的亮度，色相和饱和度不变（luminance-hsl-v1，0 算力）· book-luma:round:14"
    ),
  ];
  const receipts = [task(11), task(10)];
  const result = adoptedPictureOrder(15, pictures, receipts);
  expect(result.task).toBe(receipts[1]);
  expect(result.grades).toEqual([
    palette,
    {
      algorithm: "luminance-hsl-v1",
      refs: [9],
      strength: "mid",
      wholeFrame: true,
    },
  ]);
  expect(
    adoptedPictureOrder(15, [asset(15, 10, "local edit")], receipts).task
  ).toBeUndefined();
  expect(
    adoptedPictureOrder(
      15,
      [asset(15, 10, pictures[2].prompt.replace(/:10$/, ":11")), asset(10)],
      receipts
    ).task
  ).toBeUndefined();
});
it("restores a previously replayed grade exactly once from either model's receipt", () => {
  const creation = {
    description: "a new frame",
    rendering: { grades: [palette], aspectRatio: "1:1" },
  };
  for (const provider of ["gpt-image", "midjourney"] as const) {
    const receipt = {
      ...task(16),
      provider,
      creation,
      mjRecipe:
        provider === "midjourney"
          ? { ...task(16).mjRecipe, grades: [palette] }
          : undefined,
    };
    expect(adoptedPictureOrder(16, [asset(16)], [receipt]).grades).toEqual([
      palette,
    ]);
  }
});
