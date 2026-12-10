import { expect, it } from "vitest";
import { bookFrameComposition } from "./bookFrameComposition";
import {
  adoptedBookFrameParameters,
  bookFrameParameters,
  recordedBookFrameParameters,
  withBookFrameParameters,
} from "./bookFrameParameters";
import { bookMjFramePrompt } from "../server/services/bookPicturePrompt";

const precise = bookFrameComposition({
  frame: "吊带贴着外墙慢慢往下走。",
  dialogue: "护理员用吊带，从楼上送下来两只药箱。",
})!;
const wide = bookFrameComposition({ frame: "两人把担架抬进屋内。" })!;

it("preserves every recorded switch including zero or absent values across different coverage", () => {
  const values = recordedBookFrameParameters(
    "画面 --s 180 --c 9 --seed 5 --ar 3:4"
  )!;
  expect(bookFrameParameters(precise, { id: 20, values })).toEqual({
    sourceImageId: 20,
    stylize: 180,
    chaos: 9,
    seed: 5,
  });
  expect(bookFrameParameters(wide, { id: 20, values })).toMatchObject({
    stylize: 180,
    chaos: 9,
  });
  expect(bookFrameParameters(precise)).toEqual({
    stylize: 35,
    chaos: 0,
    raw: true,
  });
  expect(
    recordedBookFrameParameters("画面 --v 7 --ar 2:3 --s 1500 --c 101")
  ).toBeUndefined();
  const parameters = bookFrameParameters(precise);
  expect(
    withBookFrameParameters("插画 --s 400 --raw --c 3 --style raw", parameters)
  ).toBe("插画 --raw --stylize 35 --chaos 0");
  expect(bookMjFramePrompt("原图", true, false, [], [], parameters)).toBe(
    "原图"
  );
});

it("follows only the adopted local grade back to its source within this manuscript", () => {
  const grade = {
    id: 20,
    parentImageId: 14,
    prompt: "本地调色：参考邻图",
    generationType: "inpaint" as const,
  };
  const source = {
    id: 14,
    parentImageId: null,
    prompt: null,
    generationType: "initial" as const,
  };
  const receipt = (id: number, chapterId: number, prompt: string) => ({
    chapterId,
    status: "succeeded" as const,
    candidates: [{ imageId: id, imageUrl: "/image" }],
    mjRecipe: { prompt, estimatedCny: 1 },
  });
  const history = [
    receipt(14, 3, "--s 17"),
    receipt(21, 2, "--s 90"),
    receipt(14, 2, "--stylize 42"),
  ];
  const result = (prompt: string) =>
    adoptedBookFrameParameters(
      [{ imageId: 20, chapterId: 2 }],
      [{ ...grade, prompt }, source],
      history
    );
  expect(result(grade.prompt)).toMatchObject({
    id: 20,
    values: { stylize: 42 },
  });
  expect(result("改绘了一张不同构图的画")).toBeUndefined();
});
