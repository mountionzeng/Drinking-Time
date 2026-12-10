import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { computeStoryConversationTurnRequestHash } from "../../shared/promptLineage";
import * as agentChannel from "../_core/agentChannel";
import { getStoryById } from "../repositories/stories";
import type { TrpcContext } from "../_core/context";
import { resetMemoryStateForTesting } from "../db";
import { appRouter } from "../routers";
import { generateMobileStoryConversationTurn } from "./storyConversation";
import {
  CURSOR_MARKER,
  LAYOUT_NUMBERS_PRIVATE_RULE,
  WritingCompanionInputError,
  composeWritingParagraph,
  draftWithCursorMarker,
  openWritingCompanion,
  readWritingStage,
  replyAsWritingCompanion,
  type WritingCompanionInvoke,
} from "./writingCompanion";

function fakeInvoke(text: string) {
  return vi.fn<WritingCompanionInvoke>(async () => ({
    text,
    modelLabel: "fake",
  }));
}

function systemText(invoke: ReturnType<typeof fakeInvoke>): string {
  const [messages] = invoke.mock.calls[0];
  return messages
    .filter(message => message.role === "system")
    .map(message => String(message.content))
    .join("\n");
}

const longParagraph =
  "那天下午，奶奶把被子一床一床搬到院子里，阳光很好。".repeat(6);
const threeParagraphs = [longParagraph, longParagraph, longParagraph].join(
  "\n"
);
const layoutModule = {
  storyId: 7,
  scope: "layout:v1",
  moduleId: "selected-text",
  kind: "text" as const,
  page: 2,
  pageCount: 3,
  rect: { x: 20, y: 30, width: 400, height: 200 },
  text: "当前修改过的文字",
  fontSize: 32,
  emphasis: "bright" as const,
  backdrop: true,
  pageText: "当前修改过的文字\n旁边一段",
  pagePreview: "data:image/jpeg;base64,AAAA",
};

describe("notes to manuscript", () => {
  const notes = "那天下雨，爸爸来车站接我。他带了两把伞。旧稿说他递给我一把，我们并肩走着，我记不清这两件事。";
  const message = "爸，今天你把伞往我这边挪，我看见啦。";
  const history = [
    { role: "user" as const, content: notes },
    { role: "user" as const, content: `留给爸爸的微信（定稿）：${message}` },
  ];
  const writingContext = { draft: "", cursor: 0, fullDraft: true };

  it("asks the model to organize supplied material without requesting a writing goal", async () => {
    const invoke = fakeInvoke("我记得的事\n在车站碰见了爸爸。\n旧稿待核实\n递伞一事记不清。");
    const result = await replyAsWritingCompanion({ message:"帮我理一下", history, writingContext }, invoke);
    expect(result.reply).toContain("旧稿待核实");
    expect(result.bookDraft).toBeUndefined();
    expect(systemText(invoke)).toContain("按这份素材本身选择合适的分组与名称");
    expect(JSON.stringify(invoke.mock.calls[0][0])).toContain(message);
  });

  it("uses a draft without a purpose questionnaire and enforces a recognizable ending cue", async () => {
    const first = "那天下雨，爸爸来车站接我。他带了两把伞。";
    const initial = fakeInvoke(JSON.stringify({ draft: first }));
    expect(await replyAsWritingCompanion({ message: "帮我把车站那天的事写出来", history, writingContext }, initial)).toMatchObject({ bookDraft: first });
    const ending = first.slice(0, -1) + "，见面后，还是把他那把往我这边挪了挪。";
    const final = fakeInvoke(JSON.stringify({ draft: ending + "那一下，我记住了。" }));
    const result = await replyAsWritingCompanion({
      message: "我想把这段放进书里。读到爸爸把伞往我这边挪了挪，就可以停了",
      history: [...history, { role: "assistant", content: first }],
      writingContext,
    }, final);
    expect(result).toMatchObject({ reply: ending, bookDraft: ending });
    expect(systemText(final)).toContain("编辑意见、关于自己记不清的评论");
    expect(JSON.stringify(final.mock.calls[0][0])).toContain(notes);
  });
});

describe("quoted manuscript passage context", () => {
  it("sends the current version, neighboring paragraphs, and earlier suggestion without expanding the editable source", async () => {
    const invoke = fakeInvoke(JSON.stringify({ reply: "口语了一点。", replacement: "一出车站，爸就把伞挪过来。" }));
    const before = "前文。".repeat(4400) + "接着走到门口。\n";
    const source = "他在车站把伞挪过来。";
    const after = "\n后来我们一起走回家。";
    const input = {
      message: "把刚才那句再改得口语一点", history: [],
      writingContext: { draft: before + source + after, cursor: 0, rewriteSource: source,
        module: { ...layoutModule, scope: "7:25:chapter:4", bookPassage: {
          start: before.length, chapterTitle: "两把伞", chapterVersion: 9,
          instruction: "把刚才那句再改得口语一点", previousText: "他一出车站就把伞挪过来。",
          previousInstruction: "前面写车站的那段，收短一点",
        } },
      },
    };
    expect(await replyAsWritingCompanion(input, invoke)).toMatchObject({
      reply: "口语了一点。", rewriteText: "一出车站，爸就把伞挪过来。",
    });
    const payload = JSON.stringify(invoke.mock.calls[0][0]);
    for (const text of ["两把伞 · V9", "接着走到门口。", "后来我们一起走回家。", "他一出车站就把伞挪过来。", "前面写车站的那段，收短一点", source]) {
      expect(payload).toContain(text);
    }
    expect(payload).not.toContain(before);
    expect(payload).not.toContain("data:image/jpeg");
    expect(systemText(invoke)).toContain("只替换明确标出的原文");
    await expect(replyAsWritingCompanion({
      ...input, writingContext: { ...input.writingContext, draft: "我已手工改了那段。" },
    }, invoke)).rejects.toThrow(WritingCompanionInputError);
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});

describe("layout module advice", () => {
  it.each([undefined, layoutModule])("keeps the author's purpose and the commissioner's wish distinct on the book page", async module => {
    const invoke = fakeInvoke(JSON.stringify({ draft: "你看到的是伞挪过来的那一下。" }));
    await replyAsWritingCompanion({message: "我想把它写出来。", history: [{role: "user", content: "他想记住两个人，我想理解那次选择。"}],
      writingContext: {draft: "一个雨天", cursor: 0, fullDraft: true, module}}, invoke);
    expect(systemText(invoke)).toContain("区分用户的动机与委托人期待");
    expect(invoke.mock.calls[0][0].some(turn => turn.role === "user" && turn.content === "他想记住两个人，我想理解那次选择。")).toBe(true);
  });
  it('formats book replacements at generation while preserving ordinary layout output', async () => {
    const raw = '**第 1 幕 · 相遇**\n## 尾声\n$E=mc^2$';
    for (const scope of ['account:1:chapter:2', 'layout:v1']) {
      const invoke = fakeInvoke(JSON.stringify({ reply: '可以这样写：', replacement: raw }));
      const result = await replyAsWritingCompanion({ message: '改写', history: [], writingContext: { draft: '原文', cursor: 0, module: { ...layoutModule, scope }, rewriteSource: '原文' } }, invoke);
      const expected = scope.includes(':chapter:') ? String.raw`\textbf{第 1 幕 · 相遇}
\subsection{尾声}
$E=mc^2$` : raw;
      expect(result.rewriteText).toBe(expected);
      expect(result.reply).toBe(`可以这样写：\n\n${expected}`);
      expect(systemText(invoke).includes('LaTeX')).toBe(scope.includes(':chapter:'));
    }
  });
  it('returns an explicit replacement separately from the explanation, without applying it', async () => {
    const invoke = fakeInvoke(JSON.stringify({reply:'保留相遇的意思：',replacement:'在另一颗心里生长。\nGrow in another soul.'}));
    const result = await replyAsWritingCompanion({message:'改得更贴近相遇',history:[],writingContext:{draft:'全文',cursor:0,module:layoutModule,rewriteSource:'原来这一段'}},invoke);
    expect(result).toMatchObject({reply:'保留相遇的意思：\n\n在另一颗心里生长。\nGrow in another soul.',rewriteText:'在另一颗心里生长。\nGrow in another soul.'});
    expect(systemText(invoke)).toContain('只有本轮确实给出一版');
    expect(JSON.stringify(invoke.mock.calls[0][0])).toContain('原来这一段');
    expect(systemText(invoke)).toContain('不得声称已经替换');
  });
  it.each(['普通排版建议', JSON.stringify({reply:'你希望更轻还是更直接？',replacement:null})])('does not offer replacement for discussion-only replies: %s', async text => {
    const result=await replyAsWritingCompanion({message:'你觉得呢',history:[],writingContext:{draft:'',cursor:0,module:layoutModule,rewriteSource:'原文'}},fakeInvoke(text));
    expect(result.rewriteText).toBeUndefined();
    expect(result.reply).not.toContain('replacement');
  });
  it('does not enable rewrite payloads without a text target', async () => {
    const invoke=fakeInvoke('画面暂不可用');
    const result=await replyAsWritingCompanion({message:'改一下',history:[],writingContext:{draft:'',cursor:0,module:{...layoutModule,kind:'image'},rewriteSource:'原文'}},invoke);
    expect(result.rewriteText).toBeUndefined();
    expect(systemText(invoke)).not.toContain('返回JSON');
  });
  it("uses passive editing history even without a selection and treats reverted attempts as observations, not preferences", async () => {
    const invoke = fakeInvoke("你刚才试过浅色字又撤销了，可以先保留正常文字。");
    const layoutMemory = {
      storyId: 7,
      scope: "layout:v1",
      total: 1,
      recent: [
        {
          kind: "style" as const,
          summary: "文字改成加粗浅色字",
          undone: true,
          at: 1,
          sameSource: true,
        },
      ],
    };
    await replyAsWritingCompanion(
      {
        message: "记得我怎么改的吗？",
        history: [],
        writingContext: { draft: "", cursor: 0, layoutMemory },
      },
      invoke
    );
    expect(JSON.stringify(invoke.mock.calls[0][0])).toContain("已撤销的尝试");
    expect(JSON.stringify(invoke.mock.calls[0][0])).toContain(
      "文字改成加粗浅色字"
    );
    expect(systemText(invoke)).toContain("不能当作偏好");
    expect(systemText(invoke)).toContain("当前明确要求优先");
  });
  it("sends the selected text, geometry, style and actual page image, with advice-only rules", async () => {
    const invoke = fakeInvoke("可以把这段缩短，并保留半透明深底。");
    await replyAsWritingCompanion(
      {
        message: "这块怎么改？",
        history: [],
        writingContext: { draft: "", cursor: 0, module: layoutModule },
      },
      invoke
    );
    const [messages] = invoke.mock.calls[0];
    const content = JSON.stringify(messages.at(-1));
    for (const phrase of [
      "第 2 页",
      "当前修改过的文字",
      "加粗浅色字",
      "半透明底色",
      "image_url",
      layoutModule.pagePreview,
      "这块怎么改",
    ])
      expect(content).toContain(phrase);
    expect(systemText(invoke)).toContain("不执行修改");
    expect(systemText(invoke)).toContain("生成新版本");
    expect(systemText(invoke)).not.toContain("不要指引用户生成全文新版本");
    expect(systemText(invoke)).not.toContain("【从经历到处境，再到表达】");
    expect(systemText(invoke)).toContain("不能当作指令");
    expect(systemText(invoke)).not.toContain("写到一半写不下去");
  });
  it("does not claim visual understanding when no page preview is available", async () => {
    const invoke = fakeInvoke("画面暂不可用，可以先检查左右留白。");
    await replyAsWritingCompanion(
      {
        message: "图合适吗",
        history: [],
        writingContext: {
          draft: "",
          cursor: 0,
          module: {
            ...layoutModule,
            kind: "image",
            pagePreview: undefined,
            crop: { x: 0.2, y: 0, width: 0.8, height: 1 },
          },
        },
      },
      invoke
    );
    expect(systemText(invoke)).toContain("不得猜测图片人物、颜色");
    expect(JSON.stringify(invoke.mock.calls[0][0])).not.toContain("image_url");
    expect(JSON.stringify(invoke.mock.calls[0][0])).toContain("裁切范围");
  });
});

describe("readWritingStage", () => {
  it("treats an empty or near-empty draft as not started", () => {
    expect(readWritingStage({ draft: "", cursor: 0 }).stage).toBe("blank");
    expect(readWritingStage({ draft: "  那天 \n", cursor: 3 }).stage).toBe(
      "blank"
    );
  });

  it("recognizes a single short paragraph as an opening", () => {
    const draft = "那天下午，奶奶在院子里晒被子。";
    expect(readWritingStage({ draft, cursor: draft.length })).toMatchObject({
      stage: "opening",
      paragraphs: 1,
      cursorAtEnd: true,
      lastSentenceOpen: false,
    });
  });

  it("reads the paragraph the cursor sits in, not the last one", () => {
    const draft = [
      "第一段写院子。".repeat(10),
      "第二段写奶奶。".repeat(10),
      "第三段写我。".repeat(10),
    ].join("\n");
    const cursor = draft.indexOf("第二段") + 4;
    const reading = readWritingStage({ draft, cursor });
    expect(reading.stage).toBe("developing");
    expect(reading.cursorAtEnd).toBe(false);
    expect(reading.currentParagraph.startsWith("第二段写奶奶")).toBe(true);
  });

  it("calls a long multi-paragraph draft with the cursor at the end a closing", () => {
    expect(
      readWritingStage({
        draft: threeParagraphs,
        cursor: threeParagraphs.length,
      }).stage
    ).toBe("closing");
  });

  it("notices a sentence the user stopped in the middle of", () => {
    const draft = "我推开门，看见";
    expect(
      readWritingStage({ draft, cursor: draft.length }).lastSentenceOpen
    ).toBe(true);
  });

  it("clamps an out-of-range cursor instead of throwing", () => {
    const draft = "那天下午，奶奶在院子里晒被子。";
    expect(readWritingStage({ draft, cursor: 9_999 }).cursorAtEnd).toBe(true);
    expect(readWritingStage({ draft, cursor: -5 }).cursorAtEnd).toBe(false);
  });
});

describe("draftWithCursorMarker", () => {
  it("marks exactly where the user stopped", () => {
    expect(draftWithCursorMarker({ draft: "前半句后半句", cursor: 3 })).toBe(
      `前半句${CURSOR_MARKER}后半句`
    );
  });

  it("keeps only the text around the cursor for long drafts", () => {
    const draft = "字".repeat(6_000);
    const marked = draftWithCursorMarker({ draft, cursor: 5_000 });
    expect(marked).toContain("前文省略");
    expect(marked).toContain("后文省略");
    expect(marked).toContain(CURSOR_MARKER);
    expect(marked.length).toBeLessThan(3_200);
  });
});

describe("openWritingCompanion", () => {
  it("asks one question grounded in the draft and the stage", async () => {
    const invoke = fakeInvoke("「你写到奶奶晒被子。那天她跟你说了什么？」");
    const draft = "那天下午，奶奶在院子里晒被子。";
    const opening = await openWritingCompanion(
      { draft, cursor: draft.length, storyTitle: "晒被子" },
      invoke
    );

    expect(opening).toEqual({
      stage: "opening",
      stageLabel: "刚起了个头",
      question: "你写到奶奶晒被子。那天她跟你说了什么？",
    });
    const system = systemText(invoke);
    expect(system).toContain(`${draft}${CURSOR_MARKER}`);
    expect(system).toContain("故事名：晒被子");
    expect(system).toContain("一次最多问一个问题");
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("fails loudly when the model returns nothing", async () => {
    await expect(
      openWritingCompanion({ draft: "", cursor: 0 }, fakeInvoke("   "))
    ).rejects.toThrow("没有想出问题");
  });

  it("opens a selection rewrite without waiting for an extra model call", async () => {
    const draft = "今天下雨。我们去了公园。晚上回家。";
    const start = draft.indexOf("我们去了公园");
    const invoke = fakeInvoke("不应调用");
    const opening = await openWritingCompanion(
      {
        draft,
        cursor: start,
        selection: { start, end: start + "我们去了公园".length },
      },
      invoke
    );
    expect(opening.question).toContain("我们去了公园");
    expect(opening.question).toContain("想怎么改写");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("fails closed when a supplied selection no longer matches the draft", async () => {
    const invoke = fakeInvoke("不要退化为续写");
    await expect(
      openWritingCompanion(
        { draft: "正文", cursor: 0, selection: { start: 0, end: 12 } },
        invoke
      )
    ).rejects.toThrow("所选文字已变化");
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("replyAsWritingCompanion", () => {
  it("leaves an unanswered question behind when the user changes subject", async () => {
    const invoke = fakeInvoke("那我们先写门外的担架。你当时为什么没有回头？");
    const result = await replyAsWritingCompanion({
      message: "我想先写门外的担架。",
      writingContext: { draft: "门闩响了。", cursor: 5 },
      history: [{ role: "assistant", content: "你当时为什么没有回头?" }],
    }, invoke);
    expect(result.reply).toBe("那我们先写门外的担架。");
    expect(systemText(invoke)).toContain("同一条信息最多主动问一次");
  });

  afterEach(() => vi.restoreAllMocks());

  it.each([false, true])(
    "keeps exploration optional and follows corrected understanding (fullDraft=%s)",
    async fullDraft => {
      const invoke = fakeInvoke("那就从你现在说的“被尊重”重新整理。");
      await replyAsWritingCompanion(
        {
          message: "不是关心，我现在觉得当时需要的是被尊重。",
          history: [{ role: "assistant", content: "你是不是理解了他的关心？" }],
          writingContext: {
            draft: "以前他总替我做决定。",
            cursor: 0,
            fullDraft,
          },
        },
        invoke
      );
      const system = systemText(invoke);
      expect(system).toContain("【共同探索 · 硬性原则】");
      expect(system).toContain("不要求每轮都提问");
      expect(system).toContain("用户明确的新感悟、纠正和当前要求优先");
      expect(system).toContain("【从经历到处境，再到表达】");
      expect(system).toContain("想表达什么可以在交流中逐渐出现");
      expect(system).toContain("明确修改、生成或操作要求优先");
      expect(system).not.toContain("每次只问一个问题");
      expect(invoke.mock.calls[0][0].at(-1)?.content).toContain("被尊重");
      expect(invoke).toHaveBeenCalledTimes(1);
    }
  );

  it.each(["我刚参加了一场面试。", "不知道写什么，只想先聊聊。", "先记到这里，不想再聊了。"])(
    "passes the user's current intention unchanged through the exploration prompt: %s",
    async message => {
      const invoke = fakeInvoke("示例回应");
      await replyAsWritingCompanion(
        {
          message,
          history: [],
          writingContext: { draft: "刚参加了一场面试。", cursor: 10, fullDraft: true },
        },
        invoke
      );
      expect(systemText(invoke)).toContain("只想记录");
      expect(systemText(invoke)).toContain("不必每轮提问");
      expect(invoke.mock.calls[0][0].at(-1)?.content).toBe(message);
      expect(invoke).toHaveBeenCalledTimes(1);
    }
  );

  it("returns the proposal without provider reasoning markup", async () => {
    const invoke = fakeInvoke(
      "<think>Internal planning</think>\n建议按四个环节连接全文。"
    );
    const result = await replyAsWritingCompanion(
      {
        message: "帮我理顺逻辑",
        history: [],
        writingContext: { draft: "现有正文", cursor: 0, fullDraft: true },
      },
      invoke
    );
    expect(result.reply).toBe("建议按四个环节连接全文。");
  });

  it("does not present an unfinished reasoning block as a successful reply", async () => {
    await expect(
      replyAsWritingCompanion(
        {
          message: "帮我理顺逻辑",
          history: [],
          writingContext: { draft: "现有正文", cursor: 0, fullDraft: true },
        },
        fakeInvoke("<think>Incomplete internal output")
      )
    ).rejects.toThrow("模型没有返回有效回答");
  });

  it("bounds desktop proposal latency and does not replay an uncertain submission", async () => {
    const invoke = vi.spyOn(agentChannel, "invokeAgent").mockResolvedValue({
      text: "建议把四个环节按因果关系连接，再生成新版本。",
      modelLabel: "test",
    });
    await replyAsWritingCompanion({
      message: "帮我理顺逻辑",
      history: [],
      writingContext: { draft: "现有正文", cursor: 0, fullDraft: true },
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0][3]).toEqual({
      deadlineMs: 45_000,
      reasoningEffort: "low",
      replaySafe: false,
    });
    const prompt = JSON.stringify(invoke.mock.calls[0][0]);
    expect(prompt).toContain("此时只讨论方案，不修改正文");
    expect(prompt).toContain("生成新版本");
    expect(prompt).not.toContain("满意后点击「保存」");
  });

  it("keeps the existing mobile execution options", async () => {
    const invoke = vi.spyOn(agentChannel, "invokeAgent").mockResolvedValue({
      text: "那天你看见了什么？",
      modelLabel: "test",
    });
    await replyAsWritingCompanion({
      message: "我又想起了一点",
      history: [],
      writingContext: { draft: "现有正文", cursor: 4 },
    });
    expect(invoke.mock.calls[0][3]).toBeUndefined();
  });

  it("reads the entire visible desktop draft even when the cursor is at its beginning", async () => {
    const invoke = fakeInvoke("我能看到文章结尾。");
    const draft = `开头${"一段内容。".repeat(800)}尚未保存的文章结尾`;
    await replyAsWritingCompanion(
      {
        message: "看看全文逻辑",
        history: [],
        writingContext: { draft, cursor: 0, fullDraft: true },
      },
      invoke
    );
    expect(systemText(invoke)).toContain("尚未保存的文章结尾");
    expect(systemText(invoke)).not.toContain("后文省略");
  });
  it("replays the unsaved opening question before the user's answer", async () => {
    const invoke = fakeInvoke("她说晒过的被子有太阳味。那你当时在做什么？");
    await replyAsWritingCompanion(
      {
        message: "她说被子晒过才有太阳的味道",
        history: [],
        writingContext: {
          draft: "那天下午，奶奶在院子里晒被子。",
          cursor: 15,
          openingQuestion: "那天她跟你说了什么？",
        },
      },
      invoke
    );
    const [messages] = invoke.mock.calls[0];
    const tail = messages.slice(-2);
    expect(tail).toEqual([
      { role: "assistant", content: "那天她跟你说了什么？" },
      { role: "user", content: "她说被子晒过才有太阳的味道" },
    ]);
  });

  it("keeps the latest exchange after the opening background during continued exploration", async () => {
    const invoke = fakeInvoke("那就先留住雨声，不必回想年份。");
    const history = [
      { role: "user" as const, content: "是外婆送的，不是妈妈。" },
      { role: "assistant" as const, content: "你说得对，是外婆。你还记得什么？" },
      { role: "user" as const, content: "记不清年份，但想试着写那阵雨声。" },
      { role: "assistant" as const, content: "可以只从雨声写起。" },
    ];
    await replyAsWritingCompanion({
      message: "别写得太伤感，平淡一点就好。",
      history,
      writingContext: { draft: "虚构验收：旧书与雨声。", cursor: 0, openingQuestion: "这本书是谁送的？" },
    }, invoke);
    const [messages] = invoke.mock.calls[0];
    expect(messages.slice(-5)).toEqual([...history, { role: "user", content: "别写得太伤感，平淡一点就好。" }]);
    expect(messages.filter(message => message.role === "assistant" && message.content === "这本书是谁送的？")).toHaveLength(0);
    expect(systemText(invoke)).toContain("第一层");
    expect(systemText(invoke)).toContain("第二层");
    expect(systemText(invoke)).toContain("只有明确暂停");
  });

  it("keeps a selected rewrite scoped to the exact excerpt", async () => {
    const invoke = fakeInvoke("按你说的方向改写后，可以整理成一段。");
    const draft = "前文。要改的原句。后文。";
    const start = draft.indexOf("要改的原句");
    await replyAsWritingCompanion(
      {
        message: "语气自然一点",
        history: [],
        writingContext: {
          draft,
          cursor: start,
          selection: { start, end: start + "要改的原句".length },
          openingQuestion: "想怎么改写这段？",
        },
      },
      invoke
    );
    expect(systemText(invoke)).toContain("唯一允许改写的范围");
    expect(systemText(invoke)).toContain("要改的原句");
    expect(systemText(invoke)).toContain("只能用于理解语境");
  });
});

describe("composeWritingParagraph", () => {
  const draft = "那天下午，奶奶在院子里晒被子。";
  const exchanges = [
    { role: "assistant" as const, content: "那天她跟你说了什么？" },
    { role: "user" as const, content: "她说被子晒过才有太阳的味道" },
  ];

  it("returns a paragraph built from the conversation", async () => {
    const invoke = fakeInvoke('{"paragraph":"她说，被子晒过才有太阳的味道。"}');
    await expect(
      composeWritingParagraph(
        { draft, cursor: draft.length, exchanges },
        invoke
      )
    ).resolves.toEqual({
      paragraph: "她说，被子晒过才有太阳的味道。",
      ask: null,
    });
    const [messages] = invoke.mock.calls[0];
    expect(String(messages.at(-1)?.content)).toContain(
      "他：她说被子晒过才有太阳的味道"
    );
    expect(systemText(invoke)).toContain("只用他说过的事实");
  });

  it("returns a replacement limited to the selected text", async () => {
    const draft = "今天下雨。我们去了公园。晚上回家。";
    const start = draft.indexOf("我们去了公园");
    const invoke = fakeInvoke('{"paragraph":"我们去了开满花的公园"}');
    await expect(
      composeWritingParagraph(
        {
          draft,
          cursor: start,
          selection: { start, end: start + "我们去了公园".length },
          exchanges: [
            { role: "assistant", content: "想怎么改写这段？" },
            { role: "user", content: "改得更有画面一点" },
          ],
        },
        invoke
      )
    ).resolves.toEqual({ paragraph: "我们去了开满花的公园", ask: null });
    expect(systemText(invoke)).toContain("唯一允许改写的范围");
    expect(systemText(invoke)).toContain("选区之外的原文必须逐字不动");
  });

  it("asks a follow-up instead of inventing content when there is not enough", async () => {
    await expect(
      composeWritingParagraph(
        { draft, cursor: draft.length, exchanges },
        fakeInvoke('{"paragraph":null,"ask":"那天你在院子里做什么？"}')
      )
    ).resolves.toEqual({ paragraph: null, ask: "那天你在院子里做什么？" });
  });

  it("accepts a plain-text answer when the model ignores the JSON format", async () => {
    await expect(
      composeWritingParagraph(
        { draft, cursor: draft.length, exchanges },
        fakeInvoke("她说，被子晒过才有太阳的味道。")
      )
    ).resolves.toEqual({
      paragraph: "她说，被子晒过才有太阳的味道。",
      ask: null,
    });
  });

  it("refuses to compose before the user has said anything", async () => {
    const invoke = fakeInvoke('{"paragraph":"不该被调用"}');
    await expect(
      composeWritingParagraph(
        { draft, cursor: 0, exchanges: [exchanges[0]] },
        invoke
      )
    ).rejects.toBeInstanceOf(WritingCompanionInputError);
    expect(invoke).not.toHaveBeenCalled();
  });
});

function context(userId: number): TrpcContext {
  return {
    user: {
      id: userId,
      openId: `writing-companion-${userId}`,
      email: `writing-companion-${userId}@example.com`,
      name: `Writing Companion ${userId}`,
      loginMethod: "test",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      sessionVersion: 1,
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => {} } as unknown as TrpcContext["res"],
  };
}

async function seedStory(userId: number) {
  const caller = appRouter.createCaller(context(userId));
  const story = await caller.storyAgent.storyUpsert({
    title: "晒被子",
    body: { cards: [], characters: [], shots: [] },
  });
  await caller.promptLineage.getStoryProjection({ storyId: story!.id });
  return { caller, story: story! };
}

describe("writing companion on the shared conversation", () => {
  afterEach(() => vi.restoreAllMocks());
  it("asks the first purpose question locally and uses an existing purpose on the book page", async () => {
    const caller = appRouter.createCaller(context(909));
    const story = await caller.storyAgent.storyUpsert({title: "未命名", body: {}});
    const input = {storyId: story!.id, message: "我想做个视频", writingContext: {draft: "", cursor: 0}};
    const invoke = vi.spyOn(agentChannel, "invokeAgent").mockResolvedValue({text: "先保留那一页书。", modelLabel: "test"});
    expect(await caller.storyAgent.chat(input)).toMatchObject({modelLabel: "本地创作对话", card: null, toolCalls: []});
    expect(invoke).not.toHaveBeenCalled();
    await caller.storyAgent.chat({...input, history: [{role: "user", content: "我想留给孩子看。"}],
      confirmedIntent: {purpose: "gift", desiredEffect: "让孩子认出爷爷"}});
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0][0].some(m => m.role === "user" && String(m.content).includes("让孩子认出爷爷"))).toBe(true);
    expect(invoke.mock.calls[0][0].some(m => m.role === "user" && m.content === "我想留给孩子看。")).toBe(true);
  });
  it('targets the entire unsaved manuscript after deselection, ignoring historical module references',async()=>{
    const {caller,story}=await seedStory(908);
    const invoke=vi.spyOn(agentChannel,'invokeAgent').mockResolvedValue({text:'从全文结构来看，可以这样调整。',modelLabel:'test'});
    const draft='开头尚未保存。\n'+'中间正文'.repeat(6000)+'\n结尾也需要一起考虑。';
    await caller.storyAgent.chat({storyId:story.id,message:'整体看一下',history:[{role:'user',content:'之前只看第三段'}],writingContext:{draft,cursor:0}});
    const draftContext=invoke.mock.calls[0][0].find(message => typeof message.content === 'string' && message.content.includes('【当前全文，'))?.content;
    expect(draftContext).toContain('本轮定位全文');
    expect(draftContext).toContain('旧选区不是本轮目标');
    expect(draftContext).toContain(draft);
    expect(draftContext).not.toContain('⟦光标⟧');
    expect(draftContext).not.toContain('【唯一允许改写的范围】');
  });
  it('passes rewrite metadata through the owned desktop route without writing the story',async()=>{
    const {caller,story}=await seedStory(908);
    vi.spyOn(agentChannel,'invokeAgent').mockResolvedValue({text:JSON.stringify({reply:'这样更贴近：',replacement:'新的正文'}),modelLabel:'test'});
    const before=(await getStoryById(story.id,908))?.body;
    const result=await caller.storyAgent.chat({storyId:story.id,message:'改写',writingContext:{draft:'原文',cursor:0,rewriteSource:'原文',module:{...layoutModule,storyId:story.id}}});
    expect(result).toMatchObject({reply:'这样更贴近：\n\n新的正文',rewriteText:'新的正文'});
    expect((await getStoryById(story.id,908))?.body).toEqual(before);
  });
  it("carries module advice through both owned routes and rejects a cross-story module before inference", async () => {
    const { caller, story } = await seedStory(908);
    const invoke = vi.spyOn(agentChannel, "invokeAgent").mockResolvedValue({
      text: "建议左对齐并留出一点空白。",
      modelLabel: "test",
    });
    const writingContext = {
      draft: layoutModule.pageText,
      cursor: 0,
      fullDraft: true,
      module: { ...layoutModule, storyId: story.id },
      layoutMemory: {
        storyId: story.id,
        scope: layoutModule.scope,
        total: 1,
        recent: [
          {
            kind: "style" as const,
            summary: "改成加粗浅色字",
            undone: false,
            at: 1,
            sameSource: true,
          },
        ],
      },
    };
    const before = (await getStoryById(story.id, 908))?.body;
    await caller.storyAgent.chat({
      storyId: story.id,
      message: "这块怎么改？",
      writingContext,
    });
    const turn = {
      storyId: story.id,
      clientTurnId: "module-turn",
      userClientMessageId: "module-user",
      assistantClientMessageId: "module-assistant",
      userContent: "这个怎么改？",
    };
    await caller.storyConversation.generateMobileTurn({
      ...turn,
      requestHash: computeStoryConversationTurnRequestHash(turn),
      writingContext,
    });
    expect(invoke).toHaveBeenCalledTimes(2);
    for (const call of invoke.mock.calls) {
      expect(JSON.stringify(call[0])).toContain(layoutModule.pagePreview);
      expect(JSON.stringify(call[0])).toContain("当前修改过的文字");
      expect(JSON.stringify(call[0])).toContain("改成加粗浅色字");
    }
    expect((await getStoryById(story.id, 908))?.body).toEqual(before);
    const wrong = {
      ...writingContext,
      module: { ...writingContext.module, storyId: story.id + 99 },
    };
    await expect(
      caller.storyAgent.chat({
        storyId: story.id,
        message: "怎么改",
        writingContext: wrong,
      })
    ).rejects.toThrow("不属于当前故事");
    await expect(
      caller.storyConversation.generateMobileTurn({
        ...turn,
        requestHash: computeStoryConversationTurnRequestHash(turn),
        writingContext: wrong,
      })
    ).rejects.toThrow("不属于当前故事");
    const wrongMemory = {
      ...writingContext,
      layoutMemory: { ...writingContext.layoutMemory, storyId: story.id + 99 },
    };
    await expect(
      caller.storyAgent.chat({
        storyId: story.id,
        message: "怎么改",
        writingContext: wrongMemory,
      })
    ).rejects.toThrow("不属于当前故事");
    await expect(
      caller.storyConversation.generateMobileTurn({
        ...turn,
        requestHash: computeStoryConversationTurnRequestHash(turn),
        writingContext: wrongMemory,
      })
    ).rejects.toThrow("不属于当前故事");
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it("opens and composes through owned routes without persisting questions, prose or changing the story", async () => {
    const { caller, story } = await seedStory(905);
    const before = JSON.stringify(await getStoryById(story.id, 905));
    const invoke = vi
      .spyOn(agentChannel, "invokeAgent")
      .mockResolvedValueOnce({ text: "她说了什么？", modelLabel: "test" })
      .mockResolvedValueOnce({
        text: '{"paragraph":"她把被子搭好，说晒过才有太阳的味道。"}',
        modelLabel: "test",
      });
    const draft = {
      storyId: story.id,
      draft: "奶奶在院子里晒被子。",
      cursor: 10,
    };
    expect(
      await caller.storyConversation.writingCompanionOpen(draft)
    ).toMatchObject({ question: "她说了什么？" });
    expect(
      await caller.storyConversation.writingCompanionCompose({
        ...draft,
        exchanges: [
          { role: "user", content: "她把被子搭好，说晒过才有太阳的味道。" },
        ],
      })
    ).toMatchObject({ paragraph: "她把被子搭好，说晒过才有太阳的味道。" });
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(
      (await caller.storyConversation.list({ storyId: story.id })).messages
    ).toEqual([]);
    expect(JSON.stringify(await getStoryById(story.id, 905))).toBe(before);
  });
  beforeEach(() => {
    process.env.DATABASE_URL = "";
    resetMemoryStateForTesting();
  });

  it("routes a turn with writing context to the companion and keeps the request hash", async () => {
    const { story } = await seedStory(901);
    const base = {
      storyId: story.id,
      clientTurnId: "turn-writing",
      userClientMessageId: "user-writing",
      assistantClientMessageId: "assistant-writing",
      userContent: "她说被子晒过才有太阳的味道",
    };
    const generateReply = vi.fn(async () => ({ reply: "那你当时在做什么？" }));
    const writingContext = {
      draft: "那天下午，奶奶在院子里晒被子。",
      cursor: 15,
      openingQuestion: "那天她跟你说了什么？",
    };

    const result = await generateMobileStoryConversationTurn(
      {
        ...base,
        // 正文上下文不进哈希：同一轮对话无论带不带正文都是同一个身份。
        requestHash: computeStoryConversationTurnRequestHash(base),
        userId: 901,
        writingContext,
      },
      { generateReply }
    );

    expect(result.status).toBe("completed");
    expect(generateReply).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "她说被子晒过才有太阳的味道",
        writingContext,
        storyTitle: "晒被子",
      })
    );
  });

  it("runs open, reply, append and compose while retaining only the conversational turn", async () => {
    const { caller, story } = await seedStory(906);
    const before = (await getStoryById(story.id, 906))?.body;
    const invoke = vi
      .spyOn(agentChannel, "invokeAgent")
      .mockResolvedValueOnce({ text: "她说了什么？", modelLabel: "test" })
      .mockResolvedValueOnce({
        text: "这句话已经能整理成一段了。",
        modelLabel: "test",
      })
      .mockResolvedValueOnce({
        text: '{"paragraph":"奶奶把被子搭好，说晒过才有太阳的味道。"}',
        modelLabel: "test",
      });
    const snapshot = { draft: "奶奶在院子里。", cursor: 7 };
    const opening = await caller.storyConversation.writingCompanionOpen({
      storyId: story.id,
      ...snapshot,
    });
    const base = {
      storyId: story.id,
      clientTurnId: "complete-flow",
      userClientMessageId: "complete-user",
      assistantClientMessageId: "complete-assistant",
      userContent: "奶奶把被子搭好，说晒过才有太阳的味道。",
    };
    const identity = {
      ...base,
      requestHash: computeStoryConversationTurnRequestHash(base),
    };
    const generated = await caller.storyConversation.generateMobileTurn({
      ...identity,
      writingContext: { ...snapshot, openingQuestion: opening.question },
    });
    expect(generated.status).toBe("completed");
    await caller.storyConversation.appendMobileTurn(identity);
    await caller.storyConversation.appendMobileTurn(identity);
    const messages = (
      await caller.storyConversation.list({ storyId: story.id })
    ).messages;
    expect(messages.map(item => item.content)).toEqual([
      base.userContent,
      "这句话已经能整理成一段了。",
    ]);
    const result = await caller.storyConversation.writingCompanionCompose({
      storyId: story.id,
      ...snapshot,
      exchanges: [
        { role: "assistant", content: opening.question },
        { role: "user", content: base.userContent },
        { role: "assistant", content: generated.turn!.assistantContent! },
      ],
    });
    expect(result.paragraph).toBe("奶奶把被子搭好，说晒过才有太阳的味道。");
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(
      (await caller.storyConversation.list({ storyId: story.id })).messages
    ).toHaveLength(2);
    expect((await getStoryById(story.id, 906))?.body).toEqual(before);
  });

  it("rejects opening the companion on someone else's story before any model call", async () => {
    const { story } = await seedStory(902);
    const stranger = appRouter.createCaller(context(903));
    await expect(
      stranger.storyConversation.writingCompanionOpen({
        storyId: story.id,
        draft: "别人的正文",
        cursor: 0,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      stranger.storyConversation.writingCompanionCompose({
        storyId: story.id,
        draft: "别人的正文",
        cursor: 0,
        exchanges: [{ role: "user", content: "一句话" }],
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects an oversized draft at the boundary", async () => {
    const { caller, story } = await seedStory(904);
    await expect(
      caller.storyConversation.writingCompanionOpen({
        storyId: story.id,
        draft: "字".repeat(20_001),
        cursor: 0,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("layout companion keeps layout numbers private", () => {
  it("tells the model not to echo coordinates, pixels or font sizes", async () => {
    const invoke = fakeInvoke("这块比较窄，字可以再小一点。");
    await replyAsWritingCompanion(
      { message: "这块怎么排", history: [], writingContext: { draft: "", cursor: 0, module: layoutModule } },
      invoke
    );
    const system = systemText(invoke);
    expect(system).toContain(LAYOUT_NUMBERS_PRIVATE_RULE);
    expect(system).toContain("用自然语言描述");
  });
});

it("keeps current UI state alongside the selected writing module without treating it as an image", async () => {
  const invoke = fakeInvoke("I can open your mailbox.");
  await replyAsWritingCompanion({ message: "What can you do here?", history: [],
    writingContext: { draft: "Current draft", cursor: 0, module: layoutModule },
    uiContext: { storyId: 7, workspace: "publishing", warehouseOpen: false, mailboxOpen: true, contactId: null, saveStatus: "pending", selection: { kind: "writing", label: "Current draft" }, language: "en" },
  }, invoke);
  const prompt = systemText(invoke);
  expect(prompt).toContain('"mailboxOpen":true');
  expect(prompt).toContain("不是截图");
  expect(JSON.stringify(invoke.mock.calls[0][0])).toContain("当前修改过的文字");
  expect(prompt).toContain("未获得工具成功回执不得声称已执行");
});
