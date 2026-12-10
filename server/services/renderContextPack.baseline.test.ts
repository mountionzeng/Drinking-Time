/**
 * 基线抓取（只读，不调用供应商）：
 * 抓出图片、视频、音乐、文字四个入口当前真正会发出的请求文本，
 * 用于「渲染前信息包」的缺口表。旁白在第四节单独说明（TTS 只有文本，没有提示词）。
 *
 * 运行：pnpm vitest run server/services/renderContextPack.baseline.test.ts --reporter=verbose
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const spies = {
  runInference: vi.fn(),
};

vi.mock("../_core/inferenceOrchestrator", async importOriginal => ({
  ...(await importOriginal<typeof import("../_core/inferenceOrchestrator")>()),
  runInference: spies.runInference,
}));

vi.mock("../_core/env", async importOriginal => {
  const actual = await importOriginal<typeof import("../_core/env")>();
  return {
    ...actual,
    ENV: {
      ...actual.ENV,
      api302Key: "test-302",
      api302BaseUrl: "https://302.example.test",
      imagePrompt302Model: "vision-test",
      videoPrompt302Model: "vision-test",
    },
  };
});

const captured: Record<string, string> = {};

function inferenceText(messages: unknown): string {
  return JSON.stringify(messages);
}

describe("渲染前请求文本基线（《满城》第 3 镜城墙，前镜情绪=平静，后镜情绪=恐惧）", () => {
  beforeEach(() => {
    spies.runInference.mockReset();
  });

  it("图片入口：directImagePrompt 实际发出的上下文", async () => {
    const { directImagePrompt } = await import("./imagePromptDirector");
    spies.runInference.mockImplementation(async (input: { messages: unknown }) => {
      captured.image = inferenceText(input.messages);
      return {
        provider: "302",
        providerLabel: "302",
        model: "vision-test",
        result: {
          model: "vision-test",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  referenceRead: "城墙与人物",
                  narrativeIntent: "把左边城墙改暗",
                  referenceUse: "current-frame",
                  mustPreserve: ["人物"],
                  allowedChanges: ["城墙明度"],
                  compositionPlan: "保持构图",
                  lightingPlan: "压暗左侧",
                  finalPrompt: "A cinematic frame of a city wall with soldiers, darker left side, film grain, natural light.",
                  negativePrompt: "no text",
                  confidence: 0.8,
                }),
              },
            },
          ],
        },
      };
    });
    const result = await directImagePrompt({
      imageInput: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      fallbackPrompt: "existing prompt",
      referencePurpose: "current-frame",
      narrativePrompt: "第 03 镜：从城下仰拍，伪军在垛口摆手拒绝。",
      shotNo: 3,
      storyTitle: "满城",
    });
    expect(result.prompt).toContain("cinematic");
    console.log("[IMAGE REQUEST]", captured.image.slice(0, 2000));
  });

  it("视频入口：directVideoPrompt 实际发出的上下文", async () => {
    const { directVideoPrompt } = await import("./videoPromptDirector");
    const { storyVideoContext } = await import("./videoShotContext");
    const body = {
      shots: [
        { stableShotId: "s1", shotNo: 1, emotion: "平静", mood: "平静", subject: "部队集结", action: "待命", transitionOut: "缓入" },
        { stableShotId: "s2", shotNo: 2, emotion: "紧张", mood: "压抑", subject: "城墙下", action: "通讯员抬头", shotType: "仰拍", cameraMove: "缓推", location: "城墙下", timeLight: "黄昏", dialogue: "守军一直拒降。", sound: "风声", beat: "转折", transitionOut: "硬切" },
        { stableShotId: "s3", shotNo: 3, emotion: "恐惧", mood: "恐惧", subject: "垛口", action: "摆手拒绝", transitionIn: "硬切" },
      ],
      creationEmotion: { version: 1, history: [] },
    };
    const ctx = storyVideoContext(body, "s2", 2);
    spies.runInference.mockImplementation(async (input: { messages: unknown }) => {
      captured.video = inferenceText(input.messages);
      return {
        provider: "302",
        providerLabel: "302",
        model: "vision-test",
        result: {
          model: "vision-test",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  observed: "城墙夜景",
                  motion: "镜头缓慢推近",
                  finalPrompt: "Slow push-in on the city wall at dusk.",
                  negativePrompt: "no text",
                  confidence: 0.7,
                }),
              },
            },
          ],
        },
      };
    });
    const result = await directVideoPrompt({
      imageInput: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      endImageInput: undefined,
      previousImageInput: undefined,
      nextImageInput: undefined,
      shotContext: ctx.currentShot,
      previousShotContext: ctx.previousShot,
      nextShotContext: ctx.nextShot,
      cueCode: ctx.cueCode,
    } as never);
    expect(result).toBeTruthy();
    console.log("[VIDEO META]", JSON.stringify({ source: (result as { source?: string }).source, fallbackReason: (result as { fallbackReason?: string }).fallbackReason }));
    console.log("[VIDEO ENGINEERING]", (result as { prompt?: string }).prompt?.slice(0, 2500));
    console.log("[VIDEO REQUEST]", (captured.video ?? "").slice(0, 2000));
  });

  it("音乐入口：composeStorySceneAudioPrompt 的最终文本", async () => {
    const { composeStorySceneAudioPrompt } = await import("./storyAudioGeneration");
    const prompt = composeStorySceneAudioPrompt({
      kind: "music",
      intent: "城墙下的压抑",
      context: {
        stableShotId: "publishing-v1-6783991df16e",
        shotNo: 3,
        startFrame: 600,
        durationFrames: 240,
        emotionSummary: "紧张",
        sceneSummary: "城墙下，通讯员抬头，伪军摆手拒绝",
        actionSummary: "镜头缓推",
        soundSummary: "Instrumental music, no speech",
        creationEmotion: undefined,
      },
    } as never);
    captured.music = prompt;
    expect(prompt).toContain("Instrumental");
    console.log("[MUSIC REQUEST]", prompt.slice(0, 2000));
  });

  it("文字入口：compileTextDraftPrompt 的最终文本", async () => {
    const { compileTextDraftPrompt } = await import("./textDraftPrompt");
    const compiled = compileTextDraftPrompt(
      {
        storyId: 1226,
        operationToken: "baseline-token-1",
        expectedRevision: 1,
        platform: "xiaohongshu",
        parentId: null,
        basis: null,
        messages: [{ id: "m1", role: "user", content: "写第 3 镜的旁白" }],
        instruction: "写第 3 镜的旁白",
        source: "own",
      } as never,
      [],
      [],
      [],
      "",
      undefined,
      [{ id: "m1", role: "user", content: "写第 3 镜的旁白" }] as never,
      undefined,
      undefined
    );
    captured.text = `${compiled.systemPrompt}\n---USER---\n${JSON.stringify(compiled.modelMessage)}`;
    expect(compiled.systemPrompt.length).toBeGreaterThan(100);
    console.log("[TEXT REQUEST]", captured.text.slice(0, 2500));
  });

  it("旁白入口：TTS 只接收文本，没有提示词通道", async () => {
    const source = await import("node:fs").then(fs =>
      fs.readFileSync("server/services/storyNarration.ts", "utf8")
    );
    const voiceCall = source.slice(source.indexOf("text: cue.text") - 200, source.indexOf("text: cue.text") + 120);
    captured.narration = voiceCall.replace(/\s+/g, " ");
    console.log("[NARRATION CALL]", captured.narration);
    expect(source).toContain("text: cue.text");
  });
});
