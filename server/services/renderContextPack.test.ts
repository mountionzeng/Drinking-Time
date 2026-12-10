/**
 * 渲染前信息包（问题二-B）的验收测试。
 * 现状（2026-12-09 基线）：图片入口上下文只有 storyTitle/shotNo/referencePurpose/narrativePrompt/existingPrompt；
 * 音乐有情绪+场景+动作+声音但没有台词、前后镜、全片位置；视频工程提示词没有台词/声音/前后镜/强度；
 * 文字没有画面/声音/前后镜；旁白 TTS 只有文本。
 * 因此这些断言现在应当失败——它们是修复的红灯。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const spies = { runInference: vi.fn() };
vi.mock("../_core/inferenceOrchestrator", async importOriginal => ({
  ...(await importOriginal<typeof import("../_core/inferenceOrchestrator")>()),
  runInference: spies.runInference,
}));
vi.mock("../_core/env", async importOriginal => {
  const actual = await importOriginal<typeof import("../_core/env")>();
  return {
    ...actual,
    ENV: { ...actual.ENV, api302Key: "test-302", api302BaseUrl: "https://302.example.test", imagePrompt302Model: "vision-test", videoPrompt302Model: "vision-test" },
  };
});

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const SHOT = {
  shotNo: 3,
  subject: "城墙下的通讯员",
  action: "抬头看向垛口",
  shotType: "仰拍",
  cameraMove: "缓推",
  location: "满城城墙下",
  timeLight: "黄昏",
  mood: "压抑",
  dialogue: "守军一直拒降。",
  sound: "风声压低",
  emotion: "紧张",
  beat: "转折",
  emotionCharge: "高",
  emotionDelta: "从平静转向恐惧",
  transitionOut: "硬切",
  transitionIn: "缓入",
};
const PREV = { shotNo: 2, subject: "部队集结", emotion: "平静", mood: "平静", transitionOut: "缓入" };
const NEXT = { shotNo: 4, subject: "垛口后的伪军", emotion: "恐惧", mood: "恐惧", transitionIn: "硬切" };

function inferenceReply(payload: Record<string, unknown>) {
  return {
    provider: "302",
    providerLabel: "302",
    model: "vision-test",
    result: { model: "vision-test", choices: [{ message: { content: JSON.stringify(payload) } }] },
  };
}
const capture = (bag: Record<string, string>) => async (input: { messages?: unknown } | undefined) => {
  bag.last = JSON.stringify(input?.messages ?? null);
  return inferenceReply({
    referenceRead: "城墙", narrativeIntent: "改暗左边", referenceUse: "current-frame",
    mustPreserve: [], allowedChanges: [], compositionPlan: "保持", lightingPlan: "压暗",
    finalPrompt: "A cinematic frame of a city wall with soldiers, darker left side, film grain.", negativePrompt: "no text", confidence: 0.8,
    observed: "城墙", motion: "缓推", confidence2: 0.7,
  });
};

describe("渲染前信息包（问题二-B）", () => {
  beforeEach(() => spies.runInference.mockReset());

  it("图片请求里必须出现台词、声音、前一镜、后一镜、情绪强度与全片位置", async () => {
    const bag: Record<string, string> = {};
    spies.runInference.mockImplementation(capture(bag));
    const { directImagePrompt } = await import("./imagePromptDirector");
    await directImagePrompt({
      imageInput: PNG, fallbackPrompt: "existing", referencePurpose: "current-frame",
      narrativePrompt: "第 03 镜：从城下仰拍，伪军在垛口摆手拒绝。", shotNo: 3, storyTitle: "满城",
      shotContext: SHOT, previousShotContext: PREV, nextShotContext: NEXT,
      position: { stage: "转折", index: 3, total: 22 },
    } as never);
    const request = bag.last ?? "";
    expect(request).toContain("【渲染前信息包】");
    expect(request).toContain("守军一直拒降。");
    expect(request).toContain("风声压低");
    expect(request).toContain("部队集结");
    expect(request).toContain("垛口后的伪军");
    expect(request).toMatch(/强度|emotionCharge|高/);
    expect(request).toMatch(/转折|全片位置|position/);
  });

  it("信息包不把素材地址带进提示词", async () => {
    const { buildRenderContextPack } = await import("../../shared/renderContextPack");
    const pack = buildRenderContextPack({
      shot: { shotNo: 3, dialogue: "墙下的人抬起头。", sound: "音乐：钢琴余音退尽 模块配乐 /api/story-audio-asset/1226/41 有声书 https://x.test/a.mp3" },
      previousShot: { shotNo: 2, subject: "清晨的城门", music: "音乐：单音 /api/story-audio-asset/1226/41" },
      medium: "image",
    });
    expect(pack.text).not.toMatch(/\/api\//);
    expect(pack.text).not.toMatch(/https?:\/\//);
    expect(pack.text).toContain("钢琴余音退尽");
  });

  it("只改前一镜情绪，图片最终请求必须随之变化", async () => {
    const { directImagePrompt } = await import("./imagePromptDirector");
    const run = async (prevEmotion: string) => {
      const bag: Record<string, string> = {};
      spies.runInference.mockImplementation(capture(bag));
      await directImagePrompt({
        imageInput: PNG, fallbackPrompt: "existing", referencePurpose: "current-frame",
        narrativePrompt: "第 03 镜", shotNo: 3, storyTitle: "满城",
        shotContext: SHOT, previousShotContext: { ...PREV, emotion: prevEmotion }, nextShotContext: NEXT,
      } as never);
      return bag.last ?? "";
    };
    const calm = await run("平静");
    const fear = await run("恐惧");
    expect(calm).not.toBe(fear);
  });

  it("音乐请求里必须出现本镜台词、前后镜音乐衔接与全片位置", async () => {
    const { composeStorySceneAudioPrompt } = await import("./storyAudioGeneration");
    const prompt = composeStorySceneAudioPrompt({
      kind: "music", intent: "城墙下的压抑",
      context: {
        stableShotId: "s2", shotNo: 3, startFrame: 600, durationFrames: 240,
        emotionSummary: "紧张", sceneSummary: "城墙下", actionSummary: "缓推", soundSummary: "Instrumental music, no speech",
        dialogue: "守军一直拒降。", previousShotMusic: "前一镜：低音弦乐渐弱", nextShotMusic: "后一镜：鼓点进入",
        filmPosition: "第 3/22 镜 · 转折",
      },
    } as never);
    expect(prompt).toContain("守军一直拒降。");
    expect(prompt).toContain("前一镜");
    expect(prompt).toContain("后一镜");
    expect(prompt).toContain("转折");
  });

  it("文字请求里必须出现画面、声音与前后镜摘要", async () => {
    const { compileTextDraftPrompt } = await import("./textDraftPrompt");
    const compiled = compileTextDraftPrompt(
      { storyId: 1226, operationToken: "red-token-1", expectedRevision: 1, platform: "xiaohongshu", parentId: null, basis: null,
        messages: [{ id: "m1", role: "user", content: "写第 3 镜旁白" }], instruction: "写第 3 镜旁白", source: "own" } as never,
      [], [], [], "", undefined, [{ id: "m1", role: "user", content: "写第 3 镜旁白" }] as never, undefined, undefined,
      { shot: SHOT, previousShot: PREV, nextShot: NEXT } as never
    );
    const request = `${compiled.systemPrompt}\n${compiled.modelMessage}`;
    expect(request).toContain("【渲染前信息包】");
    expect(request).toContain("城墙下的通讯员");
    expect(request).toContain("风声压低");
    expect(request).toContain("部队集结");
  });

  it("视频请求里必须出现台词、声音、前后镜与情绪位置", async () => {
    const bag: Record<string, string> = {};
    spies.runInference.mockImplementation(capture(bag));
    const { directVideoPrompt } = await import("./videoPromptDirector");
    await directVideoPrompt({
      imageInput: PNG,
      fallbackPrompt: "existing",
      draftPrompt: "保持锁定画面与已确认的主体状态",
      shotNo: 3,
      cueCode: "SH03",
      currentShot: SHOT,
      previousShot: PREV,
      nextShot: NEXT,
      position: { stage: "转折", index: 3, total: 22 },
    } as never);
    const request = `${bag.last ?? ""}`;
    expect(request).toContain("【渲染前信息包】");
    expect(request).toContain("守军一直拒降。");
    expect(request).toContain("风声压低");
    expect(request).toContain("部队集结");
    expect(request).toMatch(/转折/);
  });
});
