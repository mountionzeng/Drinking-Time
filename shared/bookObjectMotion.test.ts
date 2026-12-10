import { expect, it } from "vitest";
import { bookObjectMotion } from "./bookObjectMotion";

it("keeps an opening reveal attached to the visible object and its place",()=>{
  const shot="窗沿，一角窗帘先露出来。风吹开布边。";
  expect(bookObjectMotion(shot,shot,"布边展开。","")).toMatchObject({moving:["窗帘"],reference:"窗沿"});
});

it("tracks a load and its carrier against the set until the receiver takes its weight", () => {
  const dialogue = "楼上的工人用吊带，从楼顶慢慢放下一箱药品。";
  const contact =
    "楼下接应的人伸出双手，托住一箱药品，吊带贴着楼面慢慢往下走。";
  const track = bookObjectMotion(
    "吊带往下滑。",
    contact,
    "跟着吊带下移。",
    dialogue
  );
  expect(track).toMatchObject({
    moving: ["吊带", "药品"],
    descendingObject: "药品",
    reference: "楼面",
  });
  expect(track?.arrival).toContain("重量从吊带转到手中");
  expect(track?.connections.join("")).toContain("保持连接");
  expect(
    bookObjectMotion(
      contact,
      "吊带松了，工人抬头望向楼顶，等着下一批。",
      "",
      dialogue
    )
  ).toMatchObject({ moving: ["人物的视线"] });
});

it("does not convert a following camera or a stationary prop into a descending object", () => {
  expect(
    bookObjectMotion("纸箱静止。", "纸箱仍在原处。", "镜头跟着向下移。", "")
  ).toBeUndefined();
  expect(
    bookObjectMotion("箱子停在台上。", "箱子没有往下落。", "", "")
  ).toBeUndefined();
  expect(
    bookObjectMotion("红球在高处。", "红球沿墙面缓缓向下落。", "", "")
  ).toMatchObject({
    moving: ["红球"],
    reference: "墙面",
    descendingObject: "红球",
  });
  expect(
    bookObjectMotion("两件物体在上方。", "绳子和包裹一起往下落。", "", "")
  ).toMatchObject({ moving: ["绳子", "包裹"] });
});

it("takes actor, cargo and destination from the same authored movement", () => {
  const track = bookObjectMotion(
    "木箱还在门外。",
    "两名工人把木箱搬进仓库。",
    "",
    ""
  );
  expect(track).toMatchObject({
    moving: ["木箱"],
    reference: "仓库",
    objects: ["两名工人", "木箱", "仓库"],
  });
});
