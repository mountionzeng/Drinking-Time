import { describe, expect, it } from "vitest";
import {
  applyInheritedDecisionsToPrompt,
  extractCreativeDecisions,
  filmInheritedDecisions,
  inheritedDecisionsForShot,
  imageCreativeDecisions,
  isNonCreativeUserTurn,
  isReusableLightingDecision,
  isSingleTakeExecutionTurn,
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

  it("blocks single-take video execution turns and scene-bound lighting phrases across all stories", () => {
    const dirtyVideoTurn =
      "用第 10 镜已采用的 #2708 渲染视频。平视固定，保持林间步道的光线、人物和画风。孩子先跑进日光，老人在树荫下。";
    expect(isSingleTakeExecutionTurn(dirtyVideoTurn)).toBe(true);
    expect(isSingleTakeExecutionTurn("全片后续镜头都改成暖金色光线。")).toBe(false);
    expect(isReusableLightingDecision("保持林间步道的光线")).toBe(false);
    expect(isReusableLightingDecision("沿用原图的光线")).toBe(false);
    expect(isReusableLightingDecision("沿用已采用图的暖金色光线")).toBe(true);
    expect(isReusableLightingDecision("调亮一点")).toBe(true);

    const extracted = extractCreativeDecisions({
      turns: [{ role: "user", content: dirtyVideoTurn }],
    });
    expect(extracted).toEqual([]);

    const persistedDirty = [
      {
        kind: "lighting" as const,
        value: "沿用已采用图的暖金色光线",
        label: "光线 · 沿用已采用图的暖金色光线",
        shotNo: 2,
        sourceText: "沿用已采用图的暖金色光线",
      },
      {
        kind: "lighting" as const,
        value: "保持林间步道的光线",
        label: "光线 · 保持林间步道的光线",
        shotNo: 10,
        sourceText: "保持林间步道的光线、人物和画风",
      },
    ];
    expect(
      inheritedDecisionsForShot(persistedDirty, { shotNo: 10 }).map(d => d.value)
    ).toEqual(["沿用已采用图的暖金色光线"]);
    expect(filmInheritedDecisions(persistedDirty).map(d => d.value)).toEqual([
      "沿用已采用图的暖金色光线",
    ]);
  });
});

describe("extractCreativeDecisions and inheritance", () => {
  const recipe = { version: 1, system: { name: "木刻", confirmedAt: 20, aspectRatio: "1:1" } };
  const afterConfirmation = (content: string, timestamp = 30) =>
    extractCreativeDecisions({ body: { artDirection: { recipe } }, turns: [{ role: "user", content, timestamp }] });
  it.each(["如果改成 9:16 会怎么样？", "不要把画风换成水彩，也别改成 9:16。",
    "比如画风是水彩，画幅用 9:16。", "这一次只试一下冷色光线。", "参考海报的尺寸是 9:16。",
    "画风是水彩吗？", "画幅改成 9:16，可以吗？", "先试一下。画风改成水彩。",
    "视频改成16:9。", "画面里有一盏灯，光线很暗。"])(
    "讨论或试画不改确认的画幅和画风：%s", content => {
      const decisions = filmInheritedDecisions(afterConfirmation(content));
      expect(decisions.find(d=>d.kind==="aspectRatio")?.value).toBe("1:1");
      expect(decisions.find(d=>d.kind==="artStyle")?.value).toBe("木刻");
      expect(decisions.find(d=>d.kind==="lighting")).toBeUndefined();
    });
  it("明确改动按项生效，试画仅供本轮使用", () => {
    const unchanged = afterConfirmation("画幅不动，只把光线调亮。");
    expect(filmInheritedDecisions(unchanged).find(d=>d.kind==="lighting")?.value).toContain("亮");
    expect(filmInheritedDecisions(unchanged).find(d=>d.kind==="aspectRatio")?.value).toBe("1:1");
    const trial = "这次只试一下，画风换成水彩，画幅改成 3:2。";
    expect(filmInheritedDecisions(afterConfirmation(trial)).find(d=>d.kind==="artStyle")?.value).toBe("木刻");
    const round = imageCreativeDecisions(unchanged, {}, trial);
    expect(round.find(d=>d.kind==="artStyle")?.value).toBe("水彩");
    expect(round.find(d=>d.kind==="aspectRatio")?.value).toBe("3:2");
    const explicit = filmInheritedDecisions(afterConfirmation("后续画风改成水彩，画幅改成 3:2。"));
    expect(explicit.find(d=>d.kind==="artStyle")?.value).toBe("水彩");
    expect(explicit.find(d=>d.kind==="aspectRatio")?.value).toBe("3:2");
  });
  it("配方确认覆盖早先画幅，草案不能成为已确认设定", () => {
    expect(filmInheritedDecisions(afterConfirmation("画幅改成 9:16。", 10)).find(d=>d.kind==="aspectRatio")?.value).toBe("1:1");
    expect(extractCreativeDecisions({body:{artDirection:{phase:"recipe-review",recipe:{style:["水彩"],aspectRatio:"2:3"}}}})).toEqual([]);
  });
  it("后面镜头的改动不能倒灌到前一镜", () => {
    const decisions = afterConfirmation("第 08 镜画风改成水彩。");
    const style = (shotNo: number) => imageCreativeDecisions(decisions, {shotNo}).find(d=>d.kind==="artStyle")?.value;
    expect(style(7)).toBe("木刻");
    expect(style(8)).toBe("水彩");
    expect(style(9)).toBe("水彩");
  });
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
