import { describe, expect, it } from "vitest";
import { bindBookFrame, compareFrameLevels, frameSetting, frameSpaceGuidance } from "./bookFrameBlocking";
import { bookFrameSource, stagedStillDescription } from "./bookFrameBlocking";

it("keeps the camera's side of the door and assigns a collective pose only to the seated figures", () => {
  const words = frameSpaceGuidance("屋里的人坐得很近。小李站在桌边，小王在他身侧。");
  expect(words).toMatch(/Interior view.*people seated close together.*小李 stands at the table, 小王 at their side/);
  expect(frameSpaceGuidance("从门外向屋里看，两个人站着。")).toBe("View from outside the doorway.");
  expect(frameSetting("门外传来雨声。两个人坐在室内。")).toBe("interior");
  expect(frameSetting("不是室外，而是在室内。")).toBe("interior");
  expect(frameSetting("镜头在车厢内，乘客望向站台。")).toBe("cabin");
  expect(frameSpaceGuidance("她想起屋里的人。")).toBe("");
  expect(frameSpaceGuidance("屋里，大家并没有挨着坐。")).not.toContain("seated");
});

it("keeps the authored blocking for a change of color alone", () => {
  const frame = "左侧女孩递出纸船。右侧男孩接住纸船。";
  expect(bookFrameSource(frame, undefined, "只把色调调暖")).toBe(frame);
});

const shot =
  "半截衣袖露在城垛上方，一只手朝城下举起。墙脚只有一人一马。骑马的人仰起脸，目光落在挥手的人身上。";
it("keeps a handover with its actor and binds left/right independently of sentence order", () => {
  const source = "右侧的女孩把车票递给父亲。左侧的父亲伸手接票。";
  const result = bindBookFrame(source)!;
  expect(result.axis).toBe("horizontal");
  expect(result.first).toBe("左侧的父亲伸手接票。");
  expect(result.second).toBe("右侧的女孩把车票递给父亲。");
  expect(result.pair).toBeUndefined(); // a generic person box cannot distinguish these two people
  expect(result.prompt).toContain("Left");
  expect(result.prompt).toContain("Right");
});
it("checks screen left/right on x, never infers depth from y, and never localizes the recipient as the actor", () => {
  expect(
    bindBookFrame("左边的女孩把小狗递给哥哥。右边的猫蜷在窗台。")?.pair
  ).toEqual(["standing person", "cat"]);
  expect(
    bindBookFrame("背景的孩子被门框遮住半张脸。前景的女孩侧身看着孩子。")
  ).toMatchObject({ axis: "depth", first: "前景的女孩侧身看着孩子。" });
  expect(bindBookFrame("背景的猫抬头。前景的小狗卧着。")?.pair).toBeUndefined();
  expect(
    compareFrameLevels(
      [[0.7, 0.1, 0.95, 0.3]],
      [[0.1, 0.7, 0.3, 0.95]],
      "horizontal"
    )
  ).toBe("reversed");
  expect(bindBookFrame("左手拿起杯子，右手放在桌面。")).toBeUndefined();
});
it("retains multi-person actions with no explicit coordinates and respects author corrections", () => {
  const text = "阿宁把围巾递给阿禾，阿禾伸手接过。小雨站在窗边看着他们。";
  expect(stagedStillDescription(text)).toContain(text);
  expect(stagedStillDescription(text)).toContain("giver");
  expect(stagedStillDescription("清晨的空站台。")).toBe("清晨的空站台。");
  expect(
    stagedStillDescription("左侧的女孩挥手。右侧的父亲抬头。", "这次让父亲在左")
  ).not.toContain("Left side");
});
it("uses explicitly worn colors to tell two people apart, leaving held props with their owners", () => {
  expect(
    bindBookFrame(
      "右侧穿蓝外套的女孩把车票递给男孩。左侧穿红外套的男孩伸手接过。"
    )?.pair
  ).toEqual(["person wearing a red coat", "person wearing a blue coat"]);
  expect(
    bindBookFrame("左侧的女孩拿着红外套。右侧的男孩拿着蓝外套。")?.pair
  ).toBeUndefined();
  expect(
    bindBookFrame("左侧的女孩挥手，另一人走来。右侧的男孩看着她。")
  ).toBeUndefined();
});
it("derives future checks from the current shot's confirmation, including explicit restaging", () => {
  const old = "左侧的小狗趴着。右侧的猫卧在窗台。";
  const change = "右侧的小狗趴着。左侧的猫卧在窗台。";
  expect(
    bindBookFrame(
      bookFrameSource(old, "画面要求：" + change, "沿用全片画风", old)
    )?.pair
  ).toEqual(["cat", "dog"]);
  expect(
    bindBookFrame(bookFrameSource(old, undefined, "沿用全片画风，画幅改成16:9"))
      ?.pair
  ).toEqual(["dog", "cat"]);
  expect(
    bindBookFrame(bookFrameSource(old, undefined, "把他们的位置换一下", old))
  ).toBeUndefined();
});
describe("binding a single still to two spatial levels", () => {
  it("retains staging for a ratio change but yields to a new staging instruction", () => {
    expect(bindBookFrame(shot, "画幅改成 16:9")?.pair).toEqual([
      "standing person",
      "horse",
    ]);
    expect(bindBookFrame(shot, "画幅改成 16:9，骑手改到桥上")).toBeUndefined();
  });
  it("keeps the visible sleeve and gesture above the rider, with gaze assigned to the rider", () => {
    const layout = bindBookFrame(shot)!;
    expect(layout.first).toBe("半截衣袖露在城垛上方，一只手朝城下举起。");
    expect(layout.second).toBe(
      "墙脚只有一人一马。骑马的人仰起脸，目光落在挥手的人身上。"
    );
    expect(layout.prompt).toContain("Upper level (visible hand and sleeve)");
    expect(layout.prompt).toContain("Lower level (horse and rider together)");
    expect(layout.prompt).toContain("(at the foot of the wall): exactly one person and one horse");
    expect(layout.prompt).toContain(
      "mounted rider on the lower level looks up at the person raising a hand on the upper level"
    );
    expect(layout.prompt).toContain(
      "raised hand belongs to the person on the upper level"
    );
    expect(layout.pair).toEqual(["standing person", "horse"]);
  });
  it("follows the author when the mount is above and works for other subjects", () => {
    expect(bindBookFrame("桥下的女孩挥手。桥上只有一人一马。")?.prompt).toContain("(on the bridge): exactly one person and one horse");
    expect(bindBookFrame("桥下的女孩挥手。桥上有一人一马。")?.prompt).not.toContain("bystanders");
    expect(bindBookFrame("桥下的女孩挥手。桥上有一人一马。")?.pair).toEqual([
      "horse",
      "standing person",
    ]);
    expect(
      bindBookFrame("高处的猫卧在毛毯上。低处的小狗看向猫。")?.pair
    ).toEqual(["cat", "dog"]);
    expect(
      bindBookFrame("楼下的女孩招手，楼上的父亲低头看她。")?.first
    ).toContain("父亲低头看她");
  });
  it.each([
    "他看向墙上。她指向墙下。",
    "楼上的人看向楼下的人。",
    "桥上没有马。桥下有人。",
    "墙头有人。有人挥手。墙脚有一匹马。",
    "楼下的人挥手。少年看见猫坐在楼上。",
    "女孩把钥匙递给站在左侧的父亲。右侧的猫卧在窗台。",
    "关于上方和下方，暂时没决定。",
  ])("does not assign unplaced or negated actions: %s", text => {
    expect(bindBookFrame(text)).toBeUndefined();
  });
  it("reports only clearly reversed, distinct subjects; missing, repeated or overlapping detections remain unresolved", () => {
    const high = [0.3, 0.03, 0.65, 0.45],
      low = [0.1, 0.6, 0.3, 0.95];
    expect(compareFrameLevels([low], [high])).toBe("reversed");
    expect(compareFrameLevels([high], [low])).toBe("ordered");
    expect(compareFrameLevels([high, low], [high])).toBe("reversed"); // ignore a duplicate detection on the mount itself
    expect(compareFrameLevels([], [high])).toBe("uncertain");
    expect(compareFrameLevels([high], [high])).toBe("uncertain");
    expect(compareFrameLevels([low, [0.7, 0.1, 0.9, 0.4]], [high])).toBe(
      "uncertain"
    );
  });
});
