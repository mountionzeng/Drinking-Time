import { expect, it } from "vitest";
import { requestedShotFilms, coverageDirections } from "./bookShotFilm";
import { inlineImageToken } from "./inlineChatImages";

it("把同一条视频消息里的两个镜头分别交给显色和同景特写", () => {
  const turns = requestedShotFilms(
    "09，10镜头我都想渲染成视频，09的镜头是一张黑白照片变成彩色。10的镜头是同样的场景下，我希望有不同的镜头的特写"
  );
  expect(turns.map(t => [t.shotNo, t.mode])).toEqual([
    [9, "color"],
    [10, "coverage"],
  ]);
});
it("从原消息取图标及其顺序，不执行提问或取消", () => {
  const source = inlineImageToken(14),
    color = inlineImageToken(121);
  expect(
    requestedShotFilms(
      "第3镜渲染视频，用" + source + "黑白原照逐渐变成" + color + "彩色"
    )[0].imageIds
  ).toEqual([14, 121]);
  expect(requestedShotFilms("第3镜不要渲染黑白转彩色视频")).toEqual([]);
  expect(requestedShotFilms("第3镜为什么不能渲染特写视频？")).toEqual([]);
});
it("切点两侧各有自己的表演，也可从本镜文字拆分", () => {
  const beats = coverageDirections(
    "第1镜渲染视频，孩子回头的特写，再切递手的特写，最后并肩离开",
    "沿小路走"
  );
  expect(beats[0].performance).toContain("回头");
  expect(beats[0].performance).not.toContain("递手");
  expect(beats[1].performance).toContain("递手");
  const generic = coverageDirections(
    "第1镜做视频，需要不同特写",
    "男孩举起信。老人接过信。"
  );
  expect(generic.map(b => b.performance)).toEqual(["男孩举起信", "老人接过信"]);
});
