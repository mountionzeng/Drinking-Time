import { describe, expect, it } from "vitest";
import {
  applyInheritedDecisionsToPrompt,
  extractCreativeDecisions,
  filmInheritedDecisions,
  inheritedDecisionsForShot,
  isNonCreativeUserTurn,
} from "./storyCreativeMemory";

const turns = (
  messages: Array<{ role: "user" | "assistant"; content: string }>
) => messages;

describe("isNonCreativeUserTurn", () => {
  it("ignores compute confirmation and filler chat", () => {
    expect(isNonCreativeUserTurn("第 06 镜 · 确认生成图片 · 1.36 算力")).toBe(
      true
    );
    expect(isNonCreativeUserTurn("第 03 镜 · 确认生成图片 · 1.36 算力")).toBe(
      true
    );
    expect(isNonCreativeUserTurn("阿巴巴")).toBe(true);
    expect(isNonCreativeUserTurn("好的")).toBe(true);
    expect(
      isNonCreativeUserTurn("这张图改成正方形，我希望时间是“清晨”")
    ).toBe(false);
  });
});

describe("extractCreativeDecisions and inheritance", () => {
  it("orders the confirmed roster between earlier and later author corrections", () => {
    const body = {characters:[{name:"舟舟",role:"船工",confirmedAt:20}]};
    const decide = (timestamp: number) => filmInheritedDecisions(extractCreativeDecisions({body,
      turns:[{role:"user",content:"请把人物改成：一名司灯员。",timestamp}]})).find(d=>d.kind==="character")?.value;
    expect(decide(10)).toBe("舟舟，船工");
    expect(decide(30)).toContain("司灯员");
  });
  it("updates as new dialogue arrives and lets the next shot inherit earlier ideas", () => {
    const opening = {
      role: "user" as const,
      content:
        "我想拍一部竖屏短片《纸船工坊》，第 01 镜拍十秒。",
    };
    const first = extractCreativeDecisions({
      turns: turns([opening]),
    });
    expect(filmInheritedDecisions(first).map(item => item.kind)).toContain(
      "format"
    );
    expect(filmInheritedDecisions(first).some(item => item.value === "竖屏短片")).toBe(
      true
    );

    const continued = extractCreativeDecisions({
      turns: turns([
        opening,
        {
          role: "user",
          content:
            "请把人物改成：一名船匠，站在码头把纸船递给学徒",
        },
        {
          role: "user",
          content:
            "这张图改成正方形。我希望时间是“清晨”，色温跟着调整",
        },
        { role: "user", content: "视频改成竖屏" },
      ]),
    });
    const inherited = inheritedDecisionsForShot(continued, { shotNo: 2 });
    expect(inherited.map(item => `${item.kind}:${item.value}`).sort()).toEqual(
      [
        "aspectRatio:1:1",
        "character:一名船匠，站在码头把纸船递给学徒",
        "format:竖屏短片",
        "timeOfDay:清晨",
      ].sort()
    );
    expect(
      inheritedDecisionsForShot(continued, { shotNo: 1 }).some(
        item => item.kind === "timeOfDay" && item.value === "清晨"
      )
    ).toBe(true);
  });

  it("lets the current shot override an inherited idea without dropping the rest", () => {
    const decisions = extractCreativeDecisions({
      turns: turns([
        {
          role: "user",
          content: "第 02 镜把人物改成：一名船匠。这张图改成正方形，要清晨。",
        },
        { role: "user", content: "第 03 镜改成黄昏，不要再是清晨。" },
      ]),
    });
    const shot3 = inheritedDecisionsForShot(decisions, { shotNo: 3 });
    expect(shot3.find(item => item.kind === "timeOfDay")?.value).toBe("黄昏");
    expect(shot3.find(item => item.kind === "character")?.value).toContain(
      "船匠"
    );
    expect(shot3.find(item => item.kind === "aspectRatio")?.value).toBe("1:1");
  });

  it("does not let filler chat or compute quotes wipe confirmed settings", () => {
    const decisions = extractCreativeDecisions({
      turns: turns([
        {
          role: "user",
          content:
            "第 04 镜把人物改成：一名船匠。改成正方形，时间是清晨。视频改成竖屏。",
        },
        { role: "user", content: "阿巴巴" },
        { role: "user", content: "第 06 镜 · 确认生成图片 · 1.36 算力" },
        { role: "assistant", content: "本轮已受理，候选会保存在本镜。" },
      ]),
    });
    const inherited = inheritedDecisionsForShot(decisions, { shotNo: 7 });
    expect(inherited.find(item => item.kind === "character")?.value).toContain(
      "船匠"
    );
    expect(inherited.find(item => item.kind === "timeOfDay")?.value).toBe("清晨");
    expect(inherited.find(item => item.kind === "aspectRatio")?.value).toBe(
      "1:1"
    );
    expect(inherited.find(item => item.kind === "format")?.value).toBe(
      "竖屏短片"
    );
    expect(decisions.some(item => item.sourceText.includes("算力"))).toBe(false);
    expect(decisions.some(item => item.sourceText === "阿巴巴")).toBe(false);
  });

  it("appends inherited defaults to a later shot prompt unless already stated", () => {
    const inherited = inheritedDecisionsForShot(
      extractCreativeDecisions({
        turns: turns([
          {
            role: "user",
            content: "第 01 镜把人物改成：一名船匠。要清晨，改成正方形。",
          },
        ]),
      }),
      { shotNo: 2 }
    );
    const merged = applyInheritedDecisionsToPrompt(
      "船棚内侧，一个人提起竹篮。",
      inherited
    );
    expect(merged).toContain("船棚内侧，一个人提起竹篮。");
    expect(merged).toContain("清晨");
    expect(merged).toContain("正方形");
    expect(merged).toContain("船匠");
    expect(
      applyInheritedDecisionsToPrompt("清晨的码头，正方形构图。", inherited)
    ).not.toMatch(/继承自此前镜头.*清晨/);
  });

  it("does not bind 这张图 to a shot only mentioned in the assistant's comparison", () => {
    const decisions = extractCreativeDecisions({
      turns: [
        { role: "user", content: "第04镜先看见几次，其余镜头沿用这版。" },
        {
          role: "assistant",
          content: "比较两个结尾。第 10 镜 · 风把纸船推远了。",
        },
        {
          role: "user",
          content: "这张图改成正方形，我希望时间是“清晨”，所以颜色改一下",
        },
        {
          role: "user",
          content: "沿用已采用图的暖金色光线，只看本轮报价。",
        },
        { role: "user", content: "只看本轮报价" },
        { role: "user", content: "保留独立的全片画风参考，也在对话里说明。" },
      ],
      body: {
        artDirection: {
          phase: "locked",
          recipe: { system: { name: "蓝调水彩插画" } },
        },
      },
    });
    const inherited = inheritedDecisionsForShot(decisions, { shotNo: 7 });
    expect(inherited.find(item => item.kind === "timeOfDay")?.value).toBe("清晨");
    expect(inherited.find(item => item.kind === "aspectRatio")?.value).toBe("1:1");
    expect(inherited.find(item => item.kind === "lighting")?.value).toContain(
      "暖金色光线"
    );
    expect(inherited.find(item => item.kind === "artStyle")?.value).toBe(
      "蓝调水彩插画"
    );
    expect(decisions.some(item => /报价|也在对话里说明/.test(item.value))).toBe(
      false
    );
    expect(
      decisions.find(item => item.kind === "timeOfDay")?.shotNo
    ).not.toBe(10);
  });
});
