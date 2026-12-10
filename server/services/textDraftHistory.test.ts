import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TextDraftRequest } from "../../shared/textDraftHistory";
import { normalizePublishingDraftState } from "../../shared/publishingDraft";
import { prepareStoryBody } from "./storySync";
import { InferenceError } from "../_core/inferenceOrchestrator";

const model = vi.hoisted(() => vi.fn());
vi.mock("./agentRuntime", () => ({ runJsonAgent: model }));
process.env.DATABASE_URL = "";
const db = await import("../db");
const service = await import("./textDraftHistory");
const { compileTextDraftPrompt } = await import("./textDraftPrompt");
const { textConversationDelta } = await import("../../shared/textDraftHistory");

function modelResult(body = "回家时，外婆还坐在门边。") {
  return {
    parsed: {
      draft: { title: "回家", body, tags: [] },
      observation: {
        originalExpression: "来源未确认，不推断稳定偏好",
        adoptionLearning: "暂无采用证据",
        confidence: "tentative",
        choices: [
          {
            id: "concrete-memory",
            reason: "原文有外婆坐在门口的动作",
            strength: "light",
          },
        ],
      },
    },
    modelLabel: "test",
    rawText: "{}",
  };
}
async function setup(userId = 21) {
  const story = await db.createStory({
    userId,
    title: "文字测试",
    body: { _revision: 0, shots: [], messages: [] },
  });
  const request: TextDraftRequest & { userId: number } = {
    userId,
    storyId: story.id,
    operationToken: `operation-${story.id}`,
    expectedRevision: 0,
    platform: "xiaohongshu",
    parentId: null,
    basis: null,
    messages: [{ id: "m1", role: "user", content: "回家时，外婆坐在门口。" }],
    instruction: "",
    source: "unknown",
  };
  return request;
}
beforeEach(() => {
  db.resetMemoryStateForTesting();
  model.mockReset();
  model.mockResolvedValue(modelResult());
});

describe("independent text versions with real Story CAS persistence", () => {
  it("passes shared emotional intent into the real text model request and keeps old drafts", async () => {
    const { saveCreationEmotion, getCreationEmotionUsage } = await import("./creationEmotion");
    const request = await setup();
    request.messages = [{id:"cup-scene",role:"user",content:"白瓷小茶杯放在桌面，细腻彩色像素。"}];
    for (const [index, raw] of ["温暖怀念", "压抑不安", "释然平静"].entries()) {
      await saveCreationEmotion({ ...request, expectedRevision: index, scope: { kind: "story" }, intent: { raw } });
      await service.generateTextDraft({ ...request, expectedRevision: (await service.getTextDraftHistory(request)).revision, operationToken: `emotion-${index}-version` });
      const call = JSON.stringify(model.mock.calls.at(-1));
      expect(call).toContain(raw); expect(call).toContain("白瓷小茶杯放在桌面");
      expect(call).toContain("事实、立场");
    }
    const history = await service.getTextDraftHistory(request);
    expect(history.versions).toHaveLength(3);
    expect(history.versions.map(v => v.creationEmotion?.layers[0].intent?.raw)).toEqual(["温暖怀念", "压抑不安", "释然平静"]);
    expect((await getCreationEmotionUsage(request)).map(x => x.status)).toEqual(["older-setting", "older-setting", "current"]);
  });

  it("故事级文字草稿的请求里出现统一信息包标记（和图片/视频/音乐同一份）", async () => {
    const { saveCreationEmotion } = await import("./creationEmotion");
    const request = await setup();
    await saveCreationEmotion({ ...request, expectedRevision: 0, scope: { kind: "story" }, intent: { raw: "温暖怀念" } });
    await service.generateTextDraft({ ...request, expectedRevision: (await service.getTextDraftHistory(request)).revision, operationToken: "render-context-pack" });
    const call = JSON.stringify(model.mock.calls.at(-1));
    expect(call).toContain("【渲染前信息包】");
    expect(call).toContain("情绪与强度");
  });

  it('normalizes model Markdown into LaTeX before persistence without changing selection-external text', async () => {
    const input = await setup();
    const basis = { title: '人工标题', body: '**旧前文**。原句。$x^2$后文', tags: [] };
    const start = basis.body.indexOf('原句');
    model.mockResolvedValueOnce(modelResult('**新表达** $E=mc^2$'));
    const history = await service.generateTextDraft({ ...input, outputFormat: 'book-latex', basis, selection: { start, end: start + 3 } });
    expect(history.versions[0].generated).toEqual({ ...basis, body: String.raw`**旧前文**。\textbf{新表达} $E=mc^2$$x^2$后文` });
    expect(history.versions[0].systemPrompt).toContain('LaTeX');
    expect((await service.getTextDraftHistory(input)).versions[0].generated).toEqual(history.versions[0].generated);
  });
  it('does not add LaTeX commands to legacy platform or mobile requests', async () => {
    const input = await setup();
    model.mockResolvedValueOnce(modelResult('**保留平台输出**'));
    const history = await service.generateTextDraft(input);
    expect(history.versions[0].generated?.body).toBe('**保留平台输出**');
    expect(history.versions[0].systemPrompt).not.toContain('LaTeX');
  });
  it("generates a selected rewrite as a complete unsaved version, preserving everything outside the selection", async () => {
    const input = await setup();
    const basis = { title: "我的标题", body: "前文不能动。原句。后文不能动。", tags: ["原标签"] };
    const start = basis.body.indexOf("原句");
    model.mockResolvedValueOnce(modelResult("新的表达。"));
    const history = await service.generateTextDraft({ ...input, basis, selection: { start, end: start + 3 } });
    expect(history.versions[0].generated).toEqual({ ...basis, body: "前文不能动。新的表达。后文不能动。" });
    expect(history.versions[0].adoption).toBeUndefined();
    expect(model.mock.calls[0][0].systemPrompt).toContain("draft.body 只返回选区的新文字");
    const prompt = JSON.parse(model.mock.calls[0][0].message);
    expect(prompt.selectedText).toBe("原句。");
    const savedStory = await db.getStoryById(input.storyId, input.userId);
    expect(normalizePublishingDraftState((savedStory!.body as Record<string, unknown>).publishing).drafts.xiaohongshu).toBeUndefined();
  });
  it("rejects an invalid selection before creating a receipt or calling a model", async () => {
    const input = await setup();
    await expect(service.generateTextDraft({ ...input, basis: { title: "", body: "原文", tags: [] }, selection: { start: 0, end: 20 } })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(model).not.toHaveBeenCalled();
    expect((await service.getTextDraftHistory(input)).versions).toHaveLength(0);
  });
  it("saves manual revisions to shared history without generation, adoption or changing the source", async () => {
    const input = await setup();
    const initial = await service.generateTextDraft(input);
    const original = structuredClone(initial.versions[0]);
    model.mockClear();
    const edit = {
      userId: input.userId,
      storyId: input.storyId,
      versionId: original.id,
      operationToken: crypto.randomUUID(),
      expectedRevision: initial.revision,
      content: {
        title: "手动修订标题",
        body: "手机上手动补充的文字",
        tags: [],
      },
    };
    const result = await service.reviseTextDraft(edit);
    expect(result.history.versions[0]).toEqual(original);
    expect(result.history.versions[1]).toMatchObject({
      generated: edit.content,
      request: { parentId: original.id },
      originalLearningEnabled: false,
    });
    expect(result.history.versions[1].adoption).toBeUndefined();
    expect(
      (await service.getTextDraftHistory(input)).versions[1].generated
    ).toEqual(edit.content);
    expect((await service.reviseTextDraft(edit)).history.versions).toHaveLength(
      2
    );
    expect(model).not.toHaveBeenCalled();
    await expect(
      service.reviseTextDraft({ ...edit, userId: 999 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      service.reviseTextDraft({ ...edit, operationToken: crypto.randomUUID() })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      service.reviseTextDraft({
        ...edit,
        content: { ...edit.content, body: "不同内容" },
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("reads writing evidence with bounded concurrency without changing owner filtering", async () => {
    const input = await setup();
    for (let i = 0; i < 8; i++) await setup(input.userId);
    await setup(999);
    const stories = await import("../repositories/stories");
    const read = stories.getStoryById;
    let active = 0;
    let peak = 0;
    const spy = vi
      .spyOn(stories, "getStoryById")
      .mockImplementation(async (id, userId) => {
        expect(userId).toBe(input.userId);
        active++;
        peak = Math.max(peak, active);
        await new Promise(resolve => setTimeout(resolve, 5));
        try {
          return await read(id, userId);
        } finally {
          active--;
        }
      });
    try {
      const history = await service.generateTextDraft(input);
      expect(history.versions[0].status).toBe("ready");
      expect(peak).toBe(4);
      expect(model.mock.calls[0][0].responseFormat).toEqual({
        type: "json_object",
      });
      expect(JSON.parse(model.mock.calls[0][0].message).evidence).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });
  it("uses the imported background as source material without recording it as recipient conversation", async () => {
    const input = await setup();
    const { createStoryContextSnapshot, buildInheritedStoryInput } =
      await import("./storyContextSnapshot");
    const source = createStoryContextSnapshot(
      {
        title: "来源故事",
        logline: "",
        theme: "",
        arc: "",
        summary: "",
        body: { messages: [{ role: "user", content: "原作者在海边长大。" }] },
      },
      { includeConversation: true }
    );
    await db.updateStory(input.storyId, input.userId, {
      body: {
        ...(buildInheritedStoryInput(source, input.userId).body as object),
        _revision: 0,
      },
    });
    const history = await service.generateTextDraft(input);
    const prompt = JSON.parse(model.mock.calls[0][0].message);
    expect(prompt.sourceStoryReference).toContain("原作者在海边长大");
    expect(
      JSON.stringify(history.versions[0].conversationSnapshot)
    ).not.toContain("原作者在海边长大");
    expect(prompt.originalSamples).toEqual([]);
  });
  it("rejects oversized persisted messages before creating an unreadable history", async () => {
    const input = await setup();
    await db.updateStory(input.storyId, input.userId, {
      body: {
        _revision: 0,
        shots: [],
        messages: [{ id: "long", role: "user", content: "字".repeat(20_001) }],
      },
    });
    await expect(service.generateTextDraft(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(model).not.toHaveBeenCalled();
    expect((await service.getTextDraftHistory(input)).versions).toEqual([]);
  });
  it("persists a first candidate without adopting or touching finished products; replay calls model once", async () => {
    const input = await setup();
    const history = await service.generateTextDraft(input);
    expect(history.versions[0]).toMatchObject({
      status: "ready",
      generated: { body: "回家时，外婆还坐在门边。" },
    });
    expect(history.versions[0].adoption).toBeUndefined();
    const body = (await db.getStoryById(input.storyId, input.userId))!
      .body as Record<string, unknown>;
    expect(body.finishedProduct).toBeUndefined();
    expect(body.publishing).toBeUndefined();
    expect((await service.getTextDraftHistory(input)).versions).toEqual(
      history.versions
    );
    await service.generateTextDraft(input);
    expect(model).toHaveBeenCalledTimes(1);
    await expect(
      service.generateTextDraft({ ...input, instruction: "改了" })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("retains earlier audience and excluded topics when the next version only changes the ending", async () => {
    const input = await setup();
    const boundary = { id: "boundary", role: "user" as const, content: "写给朋友，只说自己的选择，不写家人的病情。" };
    input.messages.push(boundary);
    const first = await service.generateTextDraft(input);
    const change = { id: "ending", role: "user" as const, content: "结尾再短一些。" };
    // A later client can have only the new turn; durable same-story history
    // must still supply the earlier boundary, not infer it from the draft.
    const story = await db.getStoryById(input.storyId, input.userId);
    await db.updateStory(input.storyId, input.userId, {
      body: { ...(story!.body as Record<string, unknown>), messages: input.messages },
    });
    const next = await service.generateTextDraft({
      ...input,
      operationToken: "ending-revision",
      expectedRevision: first.revision,
      parentId: first.versions[0].id,
      basis: { title: "选择", body: "那天，我做了自己的选择。", tags: [] },
      messages: [change],
    });
    const sent = JSON.parse(model.mock.calls.at(-1)![0].message);
    expect(sent.conversationContext).toContainEqual(boundary);
    expect(sent.conversationDelta).toEqual([change]);
    expect(sent.evidence).toEqual([]);
    expect(next.versions[0]).toEqual(first.versions[0]);
    expect(next.versions[1].adoption).toBeUndefined();
  });

  it("combines exact previous text and new/edited conversation, preserving old versions", async () => {
    const input = await setup();
    const first = await service.generateTextDraft(input);
    model.mockResolvedValue(modelResult("新稿"));
    const next = await service.generateTextDraft({
      ...input,
      operationToken: "second-operation",
      expectedRevision: first.revision,
      parentId: first.versions[0].id,
      basis: { title: "我的标题", body: "用户修改的旧稿", tags: ["保留"] },
      messages: [
        ...input.messages,
        {
          id: "m2",
          role: "assistant",
          content: "已梳理出外婆等候与回家人重逢的关系，结尾应收在一句原话。",
        },
        { id: "m3", role: "user", content: "结尾短一点，保留原话" },
      ],
      instruction: "输入框未发送的补充",
    });
    const sent = JSON.parse(model.mock.calls[1][0].message);
    expect(sent.basis.body).toBe("用户修改的旧稿");
    expect(sent.conversationDelta).toEqual([
      {
        id: "m2",
        role: "assistant",
        content: "已梳理出外婆等候与回家人重逢的关系，结尾应收在一句原话。",
      },
      { id: "m3", role: "user", content: "结尾短一点，保留原话" },
    ]);
    expect(sent.instruction).toBe("输入框未发送的补充");
    expect(next.versions[0]).toEqual(first.versions[0]);
    expect(next.versions[1].generated).toMatchObject({
      title: "我的标题",
      tags: ["保留"],
      body: "新稿",
    });
  });

  it("blocks duplicate/concurrent claims before model invocation", async () => {
    const input = await setup();
    let finish!: (value: ReturnType<typeof modelResult>) => void;
    model.mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const running = service.generateTextDraft(input);
    await vi.waitFor(() => expect(model).toHaveBeenCalledTimes(1));
    const duplicate = await service.generateTextDraft(input);
    expect(duplicate.versions[0].status).toBe("generating");
    await expect(
      service.generateTextDraft({
        ...input,
        operationToken: "different-operation",
        expectedRevision: duplicate.revision,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    finish(modelResult());
    await running;
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("records ambiguous failure and never re-submits that operation", async () => {
    const input = await setup();
    model.mockRejectedValue(new Error("socket terminated"));
    const result = await service.generateTextDraft(input);
    expect(result.versions[0]).toMatchObject({
      status: "unknown",
      request: { messages: input.messages },
    });
    await service.generateTextDraft(input);
    expect(model).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["auth", 401, false, "failed", "认证失败"],
    ["network", undefined, true, "unknown", "连接中断"],
    ["timeout", undefined, false, "unknown", "超时"],
  ] as const)(
    "records a safe %s diagnostic and preserves uncertain billing",
    async (category, status, acceptanceUnknown, expectedStatus, message) => {
      const input = await setup();
      model.mockRejectedValue(
        new InferenceError("raw-secret-not-for-users", [
          {
            provider: "openai-next",
            model: "test",
            category,
            status,
            acceptanceUnknown,
            aborted: category === "timeout",
          },
        ])
      );
      const result = await service.generateTextDraft(input);
      expect(result.versions[0].status).toBe(expectedStatus);
      expect(result.versions[0].error).toContain(message);
      expect(result.versions[0].error).not.toContain("raw-secret");
      expect(result.versions[0].completedAt).toBeGreaterThanOrEqual(
        result.versions[0].createdAt
      );
      await service.generateTextDraft(input);
      expect(model).toHaveBeenCalledTimes(1);
    }
  );

  it("adopts final edits atomically and uses only adopted, enabled, same-owner evidence", async () => {
    const input = await setup();
    const first = await service.generateTextDraft(input);
    const content = { title: "回家", body: "外婆说，回来就好。", tags: [] };
    const adoption = {
      ...input,
      versionId: first.versions[0].id,
      expectedRevision: first.revision,
      expectedPublishingRevision: 0,
      content,
      feedback: "保留原话，少一点比喻",
    };
    const saved = await service.adoptTextDraft(adoption);
    expect(saved.history.versions[0].generated?.body).not.toBe(content.body);
    expect(saved.history.versions[0].adoption?.content).toEqual(content);
    const stored = (await db.getStoryById(input.storyId, input.userId))!
      .body as Record<string, unknown>;
    expect(
      normalizePublishingDraftState(stored.publishing).drafts.xiaohongshu
        ?.content
    ).toEqual(content);
    expect(stored.finishedProduct).toBeUndefined();
    await service.adoptTextDraft(adoption); // idempotent adoption despite stale revision
    const sameUser = await setup(input.userId);
    await service.generateTextDraft(sameUser);
    expect(
      JSON.parse(model.mock.calls.at(-1)![0].message).evidence
    ).toHaveLength(1);
    const other = await setup(22);
    await service.generateTextDraft(other);
    expect(
      JSON.parse(model.mock.calls.at(-1)![0].message).evidence
    ).toHaveLength(0);
    const current = await service.getTextDraftHistory(input);
    await service.setTextDraftLearning({
      ...input,
      versionId: first.versions[0].id,
      enabled: false,
      expectedRevision: current.revision,
    });
    const later = await setup(input.userId);
    await service.generateTextDraft(later);
    expect(
      JSON.parse(model.mock.calls.at(-1)![0].message).evidence
    ).toHaveLength(0);
  });

  it("rejects cross-owner reads, generation and adoption without model calls", async () => {
    const input = await setup();
    await expect(
      service.getTextDraftHistory({ ...input, userId: 99 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      service.generateTextDraft({ ...input, userId: 99 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      service.adoptTextDraft({
        ...input,
        userId: 99,
        versionId: input.operationToken,
        expectedPublishingRevision: 0,
        content: { title: "", body: "越权稿", tags: [] },
        feedback: "",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      service.setTextDraftLearning({
        ...input,
        userId: 99,
        versionId: input.operationToken,
        enabled: false,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(model).not.toHaveBeenCalled();
  });

  it("learns original self-authored samples separately from adopted results and can disable them", async () => {
    const input = { ...(await setup()), source: "own" as const };
    const first = await service.generateTextDraft(input);
    await service.generateTextDraft(await setup());
    const prompt = JSON.parse(model.mock.calls.at(-1)![0].message);
    expect(prompt.originalSamples).toHaveLength(1);
    expect(prompt.originalSamples[0].source).toBe("own");
    expect(prompt.evidence).toEqual([]);
    await service.setTextDraftLearning({
      ...input,
      versionId: input.operationToken,
      enabled: false,
      expectedRevision: first.revision,
    });
    await service.generateTextDraft(await setup());
    expect(
      JSON.parse(model.mock.calls.at(-1)![0].message).originalSamples
    ).toEqual([]);
  });

  it("cannot fabricate adopted evidence through a generic story save", () => {
    const body = prepareStoryBody(
      {
        shots: [],
        textDraftHistory: { versions: [{ adoption: { content: "forged" } }] },
      },
      1,
      { shots: [] }
    );
    expect(body.textDraftHistory).toBeUndefined();
  });

  it("keeps server-owned history on stale generic saves", async () => {
    const input = await setup();
    await service.generateTextDraft(input);
    const body = (await db.getStoryById(input.storyId, input.userId))!
      .body as Record<string, unknown>;
    const prepared = prepareStoryBody(
      { shots: [], textDraftHistory: { revision: 0, versions: [] } },
      20,
      body
    );
    expect(prepared.textDraftHistory).toEqual(body.textDraftHistory);
  });

  it("preserves manual title and detects publishing conflicts before adopting", async () => {
    const input = await setup();
    const first = await service.generateTextDraft(input);
    await expect(
      service.adoptTextDraft({
        ...input,
        versionId: input.operationToken,
        expectedRevision: first.revision,
        expectedPublishingRevision: 42,
        content: first.versions[0].generated!,
        feedback: "",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await service.getTextDraftHistory(input)).versions[0].adoption
    ).toBeUndefined();
  });

  it("does not mutate text snapshots already referenced by a finished combination", async () => {
    const input = await setup();
    const first = await service.generateTextDraft(input);
    const saved = await service.adoptTextDraft({
      ...input,
      versionId: input.operationToken,
      expectedRevision: first.revision,
      expectedPublishingRevision: 0,
      content: first.versions[0].generated!,
      feedback: "",
    });
    const story = (await db.getStoryById(input.storyId, input.userId))!;
    const finishedProduct = {
      schemaVersion: 1,
      revision: 1,
      receipts: {},
      versions: [
        {
          id: "finished-1",
          sequence: 1,
          status: "completed",
          purpose: "保存",
          textVersionId: saved.publishing.activeVersionId,
          images: [],
          videos: [],
          imageVersion: null,
          videoVersion: null,
          createdAt: 1,
          updatedAt: 1,
          completedAt: 1,
        },
      ],
    };
    await db.updateStory(input.storyId, input.userId, {
      body: { ...(story.body as object), finishedProduct },
    });
    const next = await service.generateTextDraft({
      ...input,
      operationToken: "next-operation",
      expectedRevision: saved.history.revision,
      parentId: input.operationToken,
      basis: first.versions[0].generated!,
      instruction: "再简短一点",
    });
    const adopted = await service.adoptTextDraft({
      ...input,
      versionId: "next-operation",
      expectedRevision: next.revision,
      expectedPublishingRevision: saved.publishing.revision,
      content: { ...next.versions[1].generated!, body: "新的采用稿" },
      feedback: "",
    });
    expect(
      adopted.publishing.versions?.find(
        v => v.versionId === saved.publishing.activeVersionId
      )?.drafts.xiaohongshu?.content.body
    ).toBe(first.versions[0].generated!.body);
    expect(adopted.publishing.activeVersionId).not.toBe(
      saved.publishing.activeVersionId
    );
    expect(
      (
        (await db.getStoryById(input.storyId, input.userId))!.body as Record<
          string,
          unknown
        >
      ).finishedProduct
    ).toEqual(finishedProduct);
  });
});

describe("writing prompt contracts", () => {
  it("keeps two learning processes and source constraints explicit, with neutral fallback", async () => {
    const request = await setup();
    const prompt = compileTextDraftPrompt(request, request.messages, []);
    expect(prompt.systemPrompt).toContain("再学习采用结果");
    expect(prompt.systemPrompt).toContain("unknown 来源不明");
    expect(prompt.systemPrompt).toContain("当前用户明确要求优先");
    expect(prompt.systemPrompt).toContain("当作本次创作的工作成果");
    expect(prompt.systemPrompt).toContain("助手自行猜测、未获确认的推断");
    expect(JSON.parse(prompt.modelMessage).evidence).toEqual([]);
  });
  it("detects edited earlier messages rather than relying on timestamps", () => {
    expect(
      textConversationDelta(
        [{ id: "a", role: "user", content: "旧" }],
        [{ id: "a", role: "user", content: "新" }]
      )
    ).toEqual([{ id: "a", role: "user", content: "新" }]);
  });
});

describe("memory-card article generation", () => {
  it("uses selected cards in order, saves snapshots and excludes unrelated chat and old drafts", async () => {
    const { randomUUID } = await import("node:crypto");
    const { insertMemoryCard, archiveMemoryCard } = await import(
      "../repositories/memoryCards"
    );
    const request = await setup();
    const first = await insertMemoryCard(request.userId, {
      id: randomUUID(),
      title: "童年的雨",
      content: "我在屋檐下听雨。",
      kind: "event",
      origin: "user",
      sourceStoryId: null,
    });
    const second = await insertMemoryCard(request.userId, {
      id: randomUUID(),
      title: "想到的事",
      content: "想再回去看看。",
      kind: "thought",
      origin: "assistant",
      sourceStoryId: null,
    });
    await db.updateStory(request.storyId, request.userId, {
      body: {
        _revision: 0,
        shots: [],
        messages: [
          { id: "unselected", role: "user", content: "不应混入的出差记忆" },
        ],
      },
    });
    const selectedRequest = {
      ...request,
      messages: [],
      memoryCardIds: [second.id, first.id],
    };
    const history = await service.generateTextDraft(selectedRequest);
    const version = history.versions[0];
    const prompt = JSON.parse(model.mock.calls[0][0].message);
    expect(
      prompt.selectedMemoryCards.map((card: { id: string }) => card.id)
    ).toEqual([second.id, first.id]);
    expect(prompt.conversationDelta).toEqual([]);
    expect(prompt.basis).toBeNull();
    expect(prompt.originalSamples).toEqual([]);
    expect(JSON.stringify(prompt)).not.toContain("不应混入的出差记忆");
    expect(version.memoryCards?.[0].origin).toBe("assistant");
    expect(version.memoryCards?.[0].kind).toBe("thought");
    expect(version.adoption).toBeUndefined();
    await archiveMemoryCard(request.userId, second.id, true);
    const reloaded = await service.getTextDraftHistory(request);
    expect(reloaded.versions[0].memoryCards).toEqual(version.memoryCards);
    await service.generateTextDraft(selectedRequest);
    expect(model).toHaveBeenCalledTimes(1);
    expect(
      normalizePublishingDraftState(
        (await db.getStoryById(request.storyId, request.userId))!.body
      ).drafts
    ).toEqual({});
  });
  it("rejects foreign, missing, archived cards and mixed chat before invoking the model", async () => {
    const { randomUUID } = await import("node:crypto");
    const { insertMemoryCard, archiveMemoryCard } = await import(
      "../repositories/memoryCards"
    );
    const request = { ...(await setup()), messages: [] };
    const other = await insertMemoryCard(999, {
      id: randomUUID(),
      title: "私有记忆",
      content: "其他账号的内容",
      kind: "event",
      origin: "note",
      sourceStoryId: null,
    });
    for (const id of [other.id, randomUUID()]) {
      await expect(
        service.generateTextDraft({ ...request, memoryCardIds: [id] })
      ).rejects.toThrow("所选记忆");
    }
    const own = await insertMemoryCard(request.userId, {
      id: randomUUID(),
      title: "思绪",
      content: "自己的内容",
      kind: "thought",
      origin: "note",
      sourceStoryId: null,
    });
    await expect(
      service.generateTextDraft({
        ...request,
        messages: [{ id: "m1", role: "user", content: "混入聊天" }],
        memoryCardIds: [own.id],
      })
    ).rejects.toThrow("不能混入");
    await archiveMemoryCard(request.userId, own.id, true);
    await expect(
      service.generateTextDraft({ ...request, memoryCardIds: [own.id] })
    ).rejects.toThrow("所选记忆");
    expect(model).not.toHaveBeenCalled();
    expect((await service.getTextDraftHistory(request)).versions).toEqual([]);
  });
});

it("reuses automatic chat memories across independent stories without consuming or adopting them", async () => {
  const { syncStoryChatMemories } = await import("./chatMemoryWarehouse");
  const { listMemoryCards } = await import("../repositories/memoryCards");
  const source = await setup();
  await db.updateStory(source.storyId, source.userId, {
    body: {
      _revision: 0,
      shots: [],
      messages: [
        {
          id: "memory-one",
          role: "user",
          content: "放学回家的小路上有一棵桂花树。",
        },
      ],
    },
  });
  await syncStoryChatMemories(source);
  const cards = await listMemoryCards(source.userId, 0, 100, false);
  expect(cards).toHaveLength(1);
  const first = await setup();
  const second = await setup();
  const firstResult = await service.generateTextDraft({
    ...first,
    messages: [],
    memoryCardIds: [cards[0].id],
    instruction: "写放学路上的故事",
  });
  const secondResult = await service.generateTextDraft({
    ...second,
    messages: [],
    memoryCardIds: [cards[0].id],
    instruction: "写一篇关于秋天的文章",
  });
  expect(firstResult.versions[0].memoryCards).toEqual(
    secondResult.versions[0].memoryCards
  );
  expect(firstResult.versions[0].memoryCards![0].kind).toBe("conversation");
  expect(firstResult.versions[0].adoption).toBeUndefined();
  expect(secondResult.versions[0].adoption).toBeUndefined();
  expect((await service.getTextDraftHistory(source)).versions).toEqual([]);
  expect(await listMemoryCards(source.userId, 0, 100, false)).toHaveLength(1);
});

it("uses only the owned chapter override and preserves it across replay and reload", async () => {
  const { insertChapter } = await import("../repositories/chapters");
  const { saveCreationEmotion } = await import("./creationEmotion");
  const request = await setup();
  const content = { title: "回家", layout: null, blocks: { body: "白瓷茶杯在桌面", blockIds: [], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] } };
  const chapter = await insertChapter({ ...request, content });
  await saveCreationEmotion({ ...request, expectedRevision: 0, scope: { kind: "story" }, intent: { raw: "温暖怀念" } });
  await saveCreationEmotion({ ...request, expectedRevision: 1, scope: { kind: "chapter", id: String(chapter.id) }, intent: { raw: "有一点失落，但并不绝望，最后慢慢释怀" } });
  const input = { ...request, emotionChapterId: String(chapter.id), instruction: "措辞保持克制", basis: { title: "回家", body: content.blocks.body, tags: [] } };
  const first = await service.generateTextDraft(input);
  const sent = JSON.stringify(model.mock.calls.at(-1));
  expect(sent).toContain("温暖怀念"); expect(sent).toContain("并不绝望"); expect(sent).toContain("措辞保持克制"); expect(sent).toContain(content.blocks.body);
  expect(first.versions[0].creationEmotion?.layers.map(x => x.scope.kind)).toEqual(["story", "chapter"]);
  await saveCreationEmotion({ ...request, expectedRevision: 2, scope: { kind: "chapter", id: String(chapter.id) }, intent: { raw: "压抑不安" } });
  expect((await service.generateTextDraft(input)).versions[0].creationEmotion).toEqual(first.versions[0].creationEmotion);
  expect(model).toHaveBeenCalledTimes(1);
  const global = await service.generateTextDraft({ ...request, operationToken: "global-after-chapter", expectedRevision: first.revision });
  expect(global.versions.at(-1)?.creationEmotion?.layers).toHaveLength(1);
  const other = await setup(request.userId);
  const foreign = await insertChapter({ ...other, content });
  const anotherOwner = await setup(request.userId + 1);
  const privateChapter = await insertChapter({ ...anotherOwner, content });
  model.mockClear();
  for (const id of [String(foreign.id), String(privateChapter.id), "99999999", "not-a-chapter"]) {
    await expect(service.generateTextDraft({ ...request, operationToken: `invalid-${id}`, expectedRevision: global.revision, emotionChapterId: id })).rejects.toThrow("章节不存在");
  }
  expect(model).not.toHaveBeenCalled();
  expect((await service.getTextDraftHistory(request)).versions).toHaveLength(2);
});
