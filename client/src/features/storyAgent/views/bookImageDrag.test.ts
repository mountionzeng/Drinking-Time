import { expect, it } from "vitest";
import { inlineImageToken } from "@shared/inlineChatImages";
import { moveInlinePicture } from "./bookImageDrag";

const image = inlineImageToken(27);
it("moves the dragged occurrence before or after text without rewriting any words", () => {
  const from = "上段\n".length;
  const text = "上段\n" + image + "参考\n下一句";
  expect(moveInlinePicture(text, image, from, text.indexOf("一句"))).toEqual({
    text: "上段\n参考\n下" + image + "一句",
    offset: 7,
  });
  const older = image + "参考｜" + image + "底图";
  expect(
    moveInlinePicture(older, image, older.lastIndexOf(image), 0)?.text
  ).toBe(image + image + "参考｜底图");
});
it("keeps regions atomic, and ignores drops onto the source or an obsolete position", () => {
  const token = image + " 〔选区 x 1%–9%, y 2%–5%〕";
  expect(moveInlinePicture("甲乙", token, undefined, 1)).toEqual({
    text: "甲" + token + "乙",
    offset: 1,
  });
  expect(moveInlinePicture("甲" + token + "乙", token, 1, 2)).toBeUndefined();
  expect(moveInlinePicture("甲" + token + "乙", token, 2, 0)).toBeUndefined();
});
