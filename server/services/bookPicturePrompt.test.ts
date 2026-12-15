import { expect, it } from "vitest";
import { bookFrameComposition } from "../../shared/bookFrameComposition";
import { bookFrameParameters } from "../../shared/bookFrameParameters";
import { bookMjFramePrompt } from "./bookPicturePrompt";

// 原在 shared/bookFrameParameters.test.ts：shared 层不得依赖 server，故移到 server 侧。
it("leaves the original image prompt untouched when frame parameters are supplied", () => {
  const precise = bookFrameComposition({
    frame: "吊带贴着外墙慢慢往下走。",
    dialogue: "护理员用吊带，从楼上送下来两只药箱。",
  })!;
  const parameters = bookFrameParameters(precise);
  expect(bookMjFramePrompt("原图", true, false, [], [], parameters)).toBe(
    "原图"
  );
});
