import { describe, expect, it } from "vitest";
import {
  bookStoryboardSequence,
  frameStatus,
  storyboardSequenceRequest,
  storyboardSequenceShotNumber,
  storyboardSequenceText,
} from "./bookStoryboardSequence";
import type { BookWritingStyle } from "./bookWritingStyle";

function chapter(id: number, items: [string, string | null, string][]) {
  const writingStyle: BookWritingStyle = items.map(([id, parentId]) => ({
    id,
    parentId,
    format: parentId ? "text" : "shot",
    collapsed: false,
  }));
  return {
    id,
    blocks: { body: items.map(([, , text]) => text).join("\n"), writingStyle },
  };
}
const bakery = chapter(1, [
  ["s", null, "面包出炉"],
  ["first", "s", "画面描述｜第 1 张：烤箱的灯亮了。"],
  ["placed", "s", "![图片](/api/images/oven.png)"],
  ["second", "s", "画面描述｜第 2 张：师傅把面包放到桌上。"],
  ["why", "s", "时长与节奏：第1张交代等候，第2张揭示第一炉面包。"],
  ["move", "s", "视频：听到铃声，切到第二张。雨声接下一镜。"],
]);
const ferry = chapter(2, [
  ["s", null, "渡口"],
  ["first", "s", "画面描述：船头靠上木桩。"],
  [
    "poster",
    "s",
    '![图片](/api/images/poster.png "video:/api/videos/ferry.mp4")',
  ],
  ["later", null, "等候的人"],
  ["still", "later", "![图片](/api/images/pier.png)"],
]);
const catalog = [
  {
    chapterId: 1,
    moduleId: "s",
    choices: [
      { id: 10, url: "/api/images/trial.png", sourceModuleIds: ["second"] },
    ],
  },
];
describe("分镜脉络", () => {
  it("读取每张的叙事分工、图位归属及稿中切点，包括章节间的声音衔接", () => {
    const seq = bookStoryboardSequence([bakery, ferry], catalog);
    expect(seq.shots.map(s => [s.number, s.title, s.frames.length])).toEqual([
      [1, "面包出炉", 2],
      [2, "渡口", 1],
      [3, "等候的人", 1],
    ]);
    expect(seq).toMatchObject({ frameCount: 4, placedCount: 2 });
    const [a, b] = seq.shots[0].frames;
    expect(a.purpose).toBe("等候");
    expect(b).toMatchObject({
      purpose: "第一炉面包",
      incoming: expect.stringContaining("听到铃声"),
      candidates: 1,
    });
    expect(frameStatus(b)).toBe("有候选，待采用");
    expect(seq.shots[1].incoming).toContain("雨声接下一镜");
    expect(seq.shots[2].frames[0].caption).toBe("");
  });
  it("另一故事重复使用相同模块编号时仍只分析自己的稿件和候选", () => {
    const seq = bookStoryboardSequence([ferry], catalog);
    const text = storyboardSequenceText(seq);
    expect(text).toContain("2 镜、2 个画面");
    expect(text).not.toMatch(/面包|烤箱|雨声|有候选/);
    expect(storyboardSequenceText(seq, 2)).not.toContain("第 01 镜《");
  });
  it("局部稿按来源镜号展示；编辑或移除同一图位后按新文本复算", () => {
    const shot = (text: string) =>
      chapter(3, [
        ["s", null, "回家"],
        ["a", "s", "画面描述｜第1张：窗边的人伸手推开窗。"],
        ["b", "s", "画面描述｜第2张：" + text],
      ]);
    const base = shot("窗边的人伸手推开窗。");
    expect(
      bookStoryboardSequence([
        { ...base, blocks: { ...base.blocks, shotTextOrigin: { shotNo: 7 } } },
      ]).shots[0]
    ).toMatchObject({ number: 7, frames: [{}, { overlap: true }] });
    expect(
      bookStoryboardSequence([shot("窗外，一只鸟飞走。")]).shots[0].frames[1]
        .overlap
    ).toBe(false);
    expect(base.blocks.body).toContain("第2张：窗边的人伸手推开窗。");
  });
  it("只读查询和实际修改走各自的入口", () => {
    for (const text of [
      "一共有几个镜头？",
      "梳理第07镜的画面顺序",
      "每张图分别交代了什么？",
      "图像和图像之间的切换",
      "已经生成的图片之间怎么切换？",
      "梳理第十二镜",
    ])
      expect(storyboardSequenceRequest(text)).toBe(true);
    expect(storyboardSequenceRequest("帮我把镜头的切换改成叠化")).toBe(false);
    expect(storyboardSequenceRequest("确认生成每张图分别交代的动作")).toBe(false);
    expect(storyboardSequenceRequest("玻璃樽与旧信分别表达什么？")).toBe(false);
    expect(storyboardSequenceShotNumber("梳理第十二镜")).toBe(12);
  });

  it("按图号归属切换到和接到的说明，即使稿件倒序提及切点", () => {
    const page = chapter(5, [
      ["s", null, "集市"],
      ["a", "s", "画面描述｜第1张：窗外天亮了。"],
      ["b", "s", "画面描述｜第2张：摊主站起身。"],
      ["c", "s", "画面描述｜第3张：街口挂起一块招牌。"],
      ["v", "s", "视频：铃停，接到第03张。晨光出现，切换到第二张。"],
    ]);
    const frames = bookStoryboardSequence([page]).shots[0].frames;
    expect(frames[1].incoming).toBe("稿中切点 · 晨光出现，切换到第二张。");
    expect(frames[2].incoming).toBe("稿中切点 · 铃停，接到第03张。");
  });

  it("整段导入的旧分镜能分开读首尾画面，未对应的随镜插图单列", () => {
    const page = chapter(4, [
      ["s", null, "开窗"],
      ["packed", "s", "旧版生产稿"],
      ["p", "s", "![图片](/api/images/window.jpg)"],
    ]);
    page.blocks.body = page.blocks.body.replace(
      "旧版生产稿",
      "旧版生产稿\n开场画面：窗扇合着。\n视频：全程一镜到底。\n结束画面：窗外飘起雪。\n音效：风声。"
    );
    page.blocks.writingStyle[1].lineCount = 5;
    const seq = bookStoryboardSequence([page]);
    expect(seq).toMatchObject({ frameCount: 2, placedCount: 0 });
    expect(seq.shots[0].frames[1]).toMatchObject({
      caption: "窗外飘起雪。",
      incoming: expect.stringContaining("一镜到底"),
    });
    expect(seq.shots[0].unlinked).toEqual(["/api/images/window.jpg"]);
  });
});
