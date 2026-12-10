import { it, expect } from "vitest";
import {
  readFilmFrames,
  restoreFilmThumbnails,
  writeFilmFrames,
} from "./bookFilmFrames";
const first = {
  imageId: 8,
  seconds: 8,
  cropPercent: 100,
  description: "回头。",
};
const last = { imageId: 8, seconds: 8, cropPercent: 70, description: "伸手。" };
it("round-trips a repeated source with different action and crop", () => {
  expect(readFilmFrames(writeFilmFrames([first, last]), 16)).toEqual({
    frames: [first, last],
  });
});
it("shares the existing time with an inserted image and preserves its note", () => {
  expect(
    readFilmFrames("#8 8秒 回头。 #9 看钟。 #8 8秒 取景70% 伸手。", 16)
  ).toEqual({
    frames: [
      { ...first, seconds: 4 },
      { ...first, imageId: 9, seconds: 4, description: "看钟。" },
      last,
    ],
  });
});
it("blocks missing descriptions or unsupported durations before quote", () => {
  for (const text of [
    "#8 4秒",
    "#8 0秒 静止",
    "#8 1秒 静止",
    "#8 4秒 取景9% 静止",
    "回头。",
  ])
    expect(readFilmFrames(text, 16)).toHaveProperty("error");
});
it("keeps a warehouse number mentioned in the action and rejects an invalid explicit duration before splitting", () => {
  expect(
    restoreFilmThumbnails("#8 5秒 参照 #25 的光线。\n  #9 6秒 转身。")
  ).toBe(
    "[[ref:image%3A8]] 5秒 参照 #25 的光线。\n  [[ref:image%3A9]] 6秒 转身。"
  );
  expect(readFilmFrames("#8 5秒 参照 #25 的光线。\n#9 6秒 转身。", 11)).toEqual(
    {
      frames: [
        { ...first, seconds: 5, description: "参照 #25 的光线。" },
        { ...first, imageId: 9, seconds: 6, description: "转身。" },
      ],
    }
  );
  for (const duration of ["-1秒", "12秒"])
    expect(
      readFilmFrames("#8 " + duration + " 转身。\n#9 回头。", 12)
    ).toHaveProperty("error");
});
