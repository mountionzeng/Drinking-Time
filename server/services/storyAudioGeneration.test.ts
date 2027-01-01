import { insertChapter, deleteChapter, saveChapterContent } from "../repositories/chapters";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { fromYuan } from "../../shared/computeMoney";
import {
  createStory,
  createStoryAudioAssetRow,
  findBillingOperation,
  getStoryTimeline,
  resetMemoryStateForTesting,
  updateStoryTimeline,
  upsertUser,
} from "../db";
import { ENV } from "../_core/env";
import { grantCredit } from "./computeLedger";
import {
  composeStorySceneAudioPrompt,
  generateStorySceneAudio,
  quoteStorySceneAudio,
  resolveStorySceneAudioContext,
} from "./storyAudioGeneration";
import { clearVisualEditUndoForTesting } from "./visualEditUndoJournal";
import {
  activateVisualEditSession,
  clearVisualEditSessionsForTesting,
} from "./visualEditSessionRegistry";

const NOW = Date.parse("2026-09-05T12:00:00Z");

async function seed(userId: number) {
  await upsertUser({
    id: userId,
    openId: `scene-audio-${userId}`,
    email: `scene-audio-${userId}@example.com`,
    loginMethod: "email",
  });
  await grantCredit({
    userId,
    amountMinor: fromYuan(10),
    idempotencyKey: `scene-audio-credit-${userId}`,
  });
  const story = await createStory({
    userId,
    title: "scene audio",
    body: {
      _revision: 1,
      shots: [
        { stableShotId: "shot-a", shotNo: 1, emotion: "平静" },
        {
          stableShotId: "shot-b",
          shotNo: 2,
          emotion: "想念里带一点克制的难过",
          mood: "温柔、留白",
          location: "傍晚的空房间",
          action: "主人公看向猫曾经睡过的角落",
          sound: "很轻的窗外风声",
        },
      ],
    },
  });
  await updateStoryTimeline({
    storyId: story.id,
    userId,
    expectedVersion: 0,
    items: [
      {
        stableShotId: "shot-a",
        included: true,
        position: 0,
        durationFrames: 60,
        plannedDurationMs: 2_000,
      },
      {
        stableShotId: "shot-b",
        included: true,
        position: 1,
        durationFrames: 90,
        plannedDurationMs: 3_000,
      },
    ],
  });
  return story.id;
}

function generatedUrl() {
  return {
    provider: "302-elevenlabs" as const,
    model: "music_v1",
    source: {
      kind: "url" as const,
      url: "https://file.302.ai/audio/scene.mp3",
    },
  };
}

function fakeRemoteImport(storageKeyCharacter: string) {
  return vi.fn(async (input: any) => ({
    status: "ready" as const,
    reused: false,
    asset: await createStoryAudioAssetRow({
      storyId: input.scope.storyId,
      userId: input.scope.userId,
      storageKey: storageKeyCharacter.repeat(32),
      displayName: input.displayName,
      mediaKind: input.mediaKind,
      sourceKind: "tts",
      sourceKey: input.sourceKey,
      status: "ready",
      durationFrames: 150,
      provenance: input.provenance,
    }),
  }));
}

beforeEach(() => {
  const apiKey = ENV.api302Key;
  ENV.api302Key = "mock-audio-service";
  ENV.databaseUrl = "";
  ENV.audio302MusicModel = "music_v1";
  ENV.audio302SoundModel = "eleven_text_to_sound_v2";
  resetMemoryStateForTesting();
  clearVisualEditUndoForTesting();
  clearVisualEditSessionsForTesting();
  return () => { ENV.api302Key = apiKey; };
});

describe("scene audio context", () => {
  it("resolves the authoritative shot at the playhead and composes its emotion", () => {
    const context = resolveStorySceneAudioContext({
      targetFrame: 70,
      timelineItems: [
        { stableShotId: "a", included: true, position: 0, durationFrames: 60 },
        { stableShotId: "b", included: true, position: 1, durationFrames: 90 },
      ],
      storyBody: {
        shots: [
          { stableShotId: "a", shotNo: 1 },
          { stableShotId: "b", shotNo: 2, emotion: "想念", mood: "克制" },
        ],
      },
    });
    expect(context).toMatchObject({
      stableShotId: "b",
      shotNo: 2,
      startFrame: 60,
      durationFrames: 90,
      emotionSummary: "想念 · 克制",
    });
    expect(
      composeStorySceneAudioPrompt({
        kind: "music",
        context,
        intent: "不要煽情",
      })
    ).toContain("不要煽情");
  });

  it("keeps sfx prompts concise, omits music-bridge/dialogue tails, deduplicates sound text, and caps at 420 chars", () => {
    const prompt = composeStorySceneAudioPrompt({
      kind: "sfx",
      intent: "蹄声由急到停。最后一蹄之后，听见马喘了一口气。",
      context: {
        stableShotId: "s1",
        shotNo: 1,
        endShotNo: 1,
        startFrame: 0,
        durationFrames: 300,
        emotionSummary: "未标 · 起势",
        sceneSummary: "沿用当前镜头空间",
        actionSummary: "跟随当前镜头动作",
        soundSummary: "蹄声由急到停。最后一蹄之后，听见马喘了一口气。",
        dialogue: "日本宣布投降已经一个月了。满城城门前，一封通牒送上去，被城头挥手挡了回来。",
        previousShotMusic: "钢琴低音单音",
        nextShotMusic: "音效：衣袖擦过砖沿。台词｜第 1 秒开口 有声书：城头的手",
        filmPosition: "第 1/13 镜 · 阶段：起势",
      },
    });
    expect(prompt.length).toBeLessThanOrEqual(420);
    expect(prompt).toContain("蹄声由急到停");
    expect(prompt.split("蹄声由急到停").length - 1).toBe(1);
    expect(prompt).not.toContain("Dialogue");
    expect(prompt).not.toContain("前一镜音乐衔接");
    expect(prompt).not.toContain("后一镜音乐衔接");
    expect(prompt).not.toContain("全片位置");
    expect(prompt).not.toContain("沿用当前镜头空间");

    const huge = composeStorySceneAudioPrompt({
      kind: "sfx",
      intent: "马蹄声。".repeat(120),
      context: {
        stableShotId: "s1",
        shotNo: 1,
        endShotNo: 1,
        startFrame: 0,
        durationFrames: 300,
        emotionSummary: "紧张",
        sceneSummary: "城门外土路".repeat(30),
        actionSummary: "快马停住".repeat(30),
        soundSummary: "喘息声".repeat(30),
      },
    });
    expect(huge.length).toBeLessThanOrEqual(420);
  });

  it("falls back to promptDraft and videoPrompt on book-imported shots with empty structured fields", () => {
    const context = resolveStorySceneAudioContext({
      kind: "sfx",
      targetFrame: 0,
      timelineItems: [{ stableShotId: "book-1", included: true, position: 0, durationFrames: 300 }],
      storyBody: {
        shots: [
          {
            stableShotId: "book-1",
            shotNo: 1,
            subject: "",
            action: "",
            location: "",
            promptDraft: "清晨，通讯员骑马赶向右上方的城门。",
            videoPrompt: "前四秒贴着马肩向前，蹄声突然停下。",
            sound: "音效：蹄声由急到停。",
          },
        ],
      },
    });
    expect(context.sceneSummary).toContain("通讯员骑马赶向右上方的城门");
    expect(context.actionSummary).toContain("前四秒贴着马肩向前");
  });

  it("derives consecutive and whole-story ranges from authoritative layout", () => {
    const input = {
      targetFrame: 70,
      timelineItems: [
        { stableShotId: "a", included: true, position: 0, durationFrames: 60 },
        { stableShotId: "b", included: true, position: 1, durationFrames: 90 },
        { stableShotId: "c", included: true, position: 2, durationFrames: 30 },
      ],
      storyBody: {
        shots: [
          { stableShotId: "a", shotNo: 1, emotion: "平静" },
          { stableShotId: "b", shotNo: 2, emotion: "紧张" },
          { stableShotId: "c", shotNo: 3, emotion: "释然" },
        ],
      },
    };
    expect(
      resolveStorySceneAudioContext({ ...input, scope: "from-shot" })
    ).toMatchObject({
      stableShotId: "b",
      shotNo: 2,
      endShotNo: 3,
      startFrame: 60,
      durationFrames: 120,
      emotionSummary: "紧张 · 释然",
    });
    expect(
      resolveStorySceneAudioContext({ ...input, scope: "story" })
    ).toMatchObject({
      stableShotId: "a",
      shotNo: 1,
      endShotNo: 3,
      startFrame: 0,
      durationFrames: 180,
    });
  });
});

describe("story scene audio paid workflow", () => {
  it("报价带上渲染前信息包：台词、前后镜音乐与全片位置", async () => {
    const storyId = await seed(973);
    const { getStoryById } = await import("../db");
    const { persistPreparedStoryBody } = await import("./storyBodyPersistence");
    const { getStoryRevision, prepareStoryBody } = await import("./storySync");
    const story = (await getStoryById(storyId, 973))!;
    const body = story.body as any;
    const next = {
      ...body,
      shots: body.shots.map((shot: any) =>
        shot.stableShotId === "shot-b"
          ? { ...shot, dialogue: "守军一直拒降。", sound: "风声压低" }
          : { ...shot, sound: "低音单音" }
      ),
    };
    await persistPreparedStoryBody({
      storyId, userId: 973,
      expectedRevision: getStoryRevision(body),
      body: prepareStoryBody(next, getStoryRevision(body) + 1, body),
    });
    const quote = await quoteStorySceneAudio({ storyId, userId: 973, kind: "music", targetFrame: 80, now: () => NOW });
    expect(quote.context.dialogue).toContain("守军一直拒降。");
    expect(quote.context.filmPosition).toContain("第 2/2 镜");
    expect(quote.context.previousShotMusic).toContain("低音单音");
  });

  it("declines unavailable quotes and rejects an old quote before reserving or submitting", async () => {
    const oldSigningKey = ENV.cookieSecret;
    ENV.cookieSecret = "stable-signature-for-test";
    onTestFinished(() => { ENV.cookieSecret = oldSigningKey; });
    const storyId = await seed(975);
    const request = { storyId, userId: 975, kind: "music" as const, targetFrame: 0, now: () => NOW };
    const quote = await quoteStorySceneAudio(request);
    ENV.api302Key = "  ";
    await expect(quoteStorySceneAudio(request)).rejects.toThrow("可以先导入本地音频");
    const reserve = vi.fn();
    const generate = vi.fn();
    const result = await generateStorySceneAudio({
      storyId, userId: 975, operation: { operationId: "unconfigured-music", editorSessionEpoch: "owner-tab" },
      quoteToken: quote.quoteToken, dependencies: { now: () => NOW, reserve, generate },
    });
    expect(result).toMatchObject({ status: "error", message: expect.stringContaining("尚未配置") });
    expect(reserve).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });
  it("binds actual music provider requests to shared emotion and rejects changed quotes before charging", async () => {
    const { saveCreationEmotion } = await import("./creationEmotion");
    const storyId = await seed(971);
    const { getStoryById } = await import("../db");
    const { persistPreparedStoryBody } = await import("./storyBodyPersistence");
    const { getStoryRevision, prepareStoryBody } = await import("./storySync");
    const story = (await getStoryById(storyId, 971))!;
    const body = story.body as any;
    const next = { ...body, shots: body.shots.map((s: any) => s.stableShotId === "shot-b" ? { ...s, subject: "白瓷小茶杯", action: "放在桌面", location: "细腻彩色像素世界" } : s) };
    await persistPreparedStoryBody({ storyId, userId: 971, expectedRevision: getStoryRevision(body), body: prepareStoryBody(next, getStoryRevision(body) + 1, body) });
    for (const [index, raw] of ["温暖怀念", "压抑不安", "释然平静"].entries()) {
      await saveCreationEmotion({ storyId, userId: 971, expectedRevision: index, scope: { kind: "story" }, intent: { raw } });
      const quote = await quoteStorySceneAudio({ storyId, userId: 971, kind: "music", targetFrame: 80, now: () => NOW });
      const generate = vi.fn(async () => generatedUrl());
      const result = await generateStorySceneAudio({ storyId, userId: 971,
        quoteToken: quote.quoteToken, operation: { editorSessionEpoch: "emotion", operationId: `emotion-audio-${index}` },
        dependencies: { now: () => NOW + 1000, generate, importRemote: fakeRemoteImport(`emotion-${index}`) } });
      expect(result.status).toBe("ready");
      expect(JSON.stringify(generate.mock.calls)).toContain(raw);
      expect(JSON.stringify(generate.mock.calls)).toContain("3.0 seconds");
      expect(JSON.stringify(generate.mock.calls)).toContain("白瓷小茶杯");
      expect(JSON.stringify(generate.mock.calls)).toContain("放在桌面");
    }
    const oldQuote = await quoteStorySceneAudio({ storyId, userId: 971, kind: "music", targetFrame: 80, now: () => NOW });
    await saveCreationEmotion({ storyId, userId: 971, expectedRevision: 3, scope: { kind: "story" }, intent: { raw: "改为开阔的希望" } });
    const generate = vi.fn();
    const result = await generateStorySceneAudio({ storyId, userId: 971, quoteToken: oldQuote.quoteToken,
      operation: { editorSessionEpoch: "emotion", operationId: "emotion-obsolete" }, dependencies: { now: () => NOW + 1000, generate } });
    expect(result.status).toBe("error"); expect(generate).not.toHaveBeenCalled();
    expect(await findBillingOperation("emotion-obsolete")).toBeNull();
  });

  it("uses time-bound shot variations for a whole-film music quote", async () => {
    const { saveCreationEmotion } = await import("./creationEmotion");
    const storyId = await seed(972);
    await saveCreationEmotion({storyId,userId:972,expectedRevision:0,scope:{kind:"story"},intent:{raw:"温暖怀念"}});
    await saveCreationEmotion({storyId,userId:972,expectedRevision:1,scope:{kind:"shot",id:"shot-b"},intent:{raw:"压抑不安",mediumDirections:{music:"轻快反衬"}}});
    const quote = await quoteStorySceneAudio({storyId,userId:972,kind:"music",targetFrame:0,scope:"story",now:()=>NOW});
    expect(quote.prompt).toContain("2.0–5.0 秒");
    expect(quote.prompt).toContain("轻快反衬");
    expect(quote.context.emotionTargets).toContain("shot-b");
  });
  it("quotes from the shot, generates once, and inserts the asset at the shot range", async () => {
    const storyId = await seed(901);
    const quote = await quoteStorySceneAudio({
      storyId,
      userId: 901,
      kind: "music",
      targetFrame: 80,
      intent: "钢琴和很薄的弦乐，不要煽情",
      now: () => NOW,
    });
    expect(quote).toMatchObject({
      kind: "music",
      model: "music_v1",
      context: { stableShotId: "shot-b", startFrame: 60, durationFrames: 90 },
    });
    expect(quote.prompt).toContain("想念里带一点克制的难过");

    const generate = vi.fn(async () => generatedUrl());
    const importRemote = fakeRemoteImport("m");
    const request = {
      storyId,
      userId: 901,
      operation: { editorSessionEpoch: "tab-a", operationId: "scene-music-1" },
      quoteToken: quote.quoteToken,
      dependencies: { now: () => NOW + 1_000, generate, importRemote },
    };
    const first = await generateStorySceneAudio(request);
    expect(first).toMatchObject({
      status: "ready",
      replayed: false,
      timeline: { status: "ok", changed: true },
    });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(await findBillingOperation("scene-music-1")).toMatchObject({
      status: "settled",
      storyId,
    });
    const timeline = (await getStoryTimeline(storyId, 901)) as any;
    expect(
      timeline.extensions.audioTracks.tracks.find(
        (track: any) => track.kind === "music"
      ).clips
    ).toMatchObject([
      {
        timelineStartFrame: 60,
        durationFrames: 90,
        sourceInFrame: 0,
        sourceOutFrame: 90,
      },
    ]);

    const replay = await generateStorySceneAudio(request);
    expect(replay).toMatchObject({ status: "ready", replayed: true });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(importRemote).toHaveBeenCalledTimes(1);
  });

  it("rejects a changed shot plan before a second provider submission", async () => {
    const storyId = await seed(902);
    const quote = await quoteStorySceneAudio({
      storyId,
      userId: 902,
      kind: "ambience",
      targetFrame: 80,
      now: () => NOW,
    });
    const timeline = await getStoryTimeline(storyId, 902);
    await updateStoryTimeline({
      storyId,
      userId: 902,
      expectedVersion: timeline!.version,
      items: (timeline!.items as any[]).map(item =>
        item.stableShotId === "shot-b" ? { ...item, durationFrames: 120 } : item
      ),
    });
    const generate = vi.fn();
    await expect(
      generateStorySceneAudio({
        storyId,
        userId: 902,
        operation: { editorSessionEpoch: "tab-a", operationId: "scene-stale" },
        quoteToken: quote.quoteToken,
        dependencies: { now: () => NOW + 1_000, generate },
      })
    ).resolves.toMatchObject({
      status: "error",
      message: expect.stringContaining("已经更新"),
    });
    expect(generate).not.toHaveBeenCalled();
  });

  it("uses the shot's latest range when the layout changes during generation", async () => {
    const storyId = await seed(903);
    const quote = await quoteStorySceneAudio({
      storyId,
      userId: 903,
      kind: "music",
      targetFrame: 80,
      now: () => NOW,
    });
    const generate = vi.fn(async () => {
      const timeline = await getStoryTimeline(storyId, 903);
      await updateStoryTimeline({
        storyId,
        userId: 903,
        expectedVersion: timeline!.version,
        items: (timeline!.items as any[]).map(item =>
          item.stableShotId === "shot-a"
            ? { ...item, durationFrames: 120 }
            : item
        ),
      });
      return generatedUrl();
    });

    await expect(
      generateStorySceneAudio({
        storyId,
        userId: 903,
        operation: { editorSessionEpoch: "tab-a", operationId: "scene-moved" },
        quoteToken: quote.quoteToken,
        dependencies: {
          now: () => NOW + 1_000,
          generate,
          importRemote: fakeRemoteImport("n"),
        },
      })
    ).resolves.toMatchObject({ status: "ready" });

    const timeline = (await getStoryTimeline(storyId, 903)) as any;
    expect(
      timeline.extensions.audioTracks.tracks.find(
        (track: any) => track.kind === "music"
      ).clips[0]
    ).toMatchObject({ timelineStartFrame: 120, durationFrames: 90 });
  });

  it("completes an authorized provider job after its editor epoch retires", async () => {
    const storyId = await seed(904);
    activateVisualEditSession({
      storyId,
      userId: 904,
      editorClientId: "editor-a",
      editorSessionEpoch: "tab-a",
      activationSequence: 1,
    });
    const quote = await quoteStorySceneAudio({
      storyId,
      userId: 904,
      kind: "music",
      targetFrame: 80,
      now: () => NOW,
    });
    const generate = vi.fn(async () => {
      activateVisualEditSession({
        storyId,
        userId: 904,
        editorClientId: "editor-a",
        editorSessionEpoch: "tab-b",
        activationSequence: 2,
      });
      return generatedUrl();
    });

    await expect(
      generateStorySceneAudio({
        storyId,
        userId: 904,
        operation: {
          editorSessionEpoch: "tab-a",
          operationId: "scene-retired",
        },
        quoteToken: quote.quoteToken,
        dependencies: {
          now: () => NOW + 1_000,
          generate,
          importRemote: fakeRemoteImport("o"),
        },
      })
    ).resolves.toMatchObject({
      status: "ready",
      timeline: { status: "ok", changed: true },
    });
    expect(await findBillingOperation("scene-retired")).toMatchObject({
      status: "settled",
    });
  });

  it("recovers a ready asset after a crash before Timeline insertion without regenerating", async () => {
    const storyId = await seed(905);
    const quote = await quoteStorySceneAudio({
      storyId,
      userId: 905,
      kind: "music",
      targetFrame: 80,
      now: () => NOW,
    });
    const generate = vi.fn(async () => generatedUrl());
    const firstRequest = {
      storyId,
      userId: 905,
      operation: { editorSessionEpoch: "tab-a", operationId: "scene-crash" },
      quoteToken: quote.quoteToken,
    };
    await expect(
      generateStorySceneAudio({
        ...firstRequest,
        dependencies: {
          now: () => NOW + 1_000,
          generate,
          importRemote: fakeRemoteImport("p"),
          insert: vi.fn(async () => {
            throw new Error("simulated process crash");
          }),
        },
      })
    ).rejects.toThrow("simulated process crash");

    const changed = await getStoryTimeline(storyId, 905);
    await updateStoryTimeline({
      storyId,
      userId: 905,
      expectedVersion: changed!.version,
      items: (changed!.items as any[]).map(item =>
        item.stableShotId === "shot-a" ? { ...item, durationFrames: 120 } : item
      ),
    });

    await expect(
      generateStorySceneAudio({
        ...firstRequest,
        dependencies: { now: () => NOW + 2_000, generate },
      })
    ).resolves.toMatchObject({ status: "ready", replayed: true });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(await findBillingOperation("scene-crash")).toMatchObject({
      status: "settled",
    });
    const recoveredTimeline = (await getStoryTimeline(storyId, 905)) as any;
    expect(
      recoveredTimeline.extensions.audioTracks.tracks.find(
        (track: any) => track.kind === "music"
      ).clips[0]
    ).toMatchObject({ timelineStartFrame: 120 });
  });
});


describe("book music", () => {
  it("uses saved manuscript and generates an owned asset without changing the video timeline, including replay", async () => {
    const storyId=await seed(920);
    await insertChapter({storyId,userId:920,content:{title:"书",layout:null,blocks:{body:"雨天的小镇，修伞铺里的祖孙安静地修补旧木架。",blockIds:["a"],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
    const before=await getStoryTimeline(storyId,920);
    const quote=await quoteStorySceneAudio({storyId,userId:920,kind:"music",targetFrame:0,scope:"book",now:()=>NOW});
    expect(quote.prompt).toContain("修补旧木架");expect(quote.context.durationFrames).toBe(900);
    const generate=vi.fn(async()=>generatedUrl()), insert=vi.fn();
    const request={storyId,userId:920,operation:{editorSessionEpoch:"book",operationId:"book-music-one"},quoteToken:quote.quoteToken,dependencies:{now:()=>NOW+1000,generate,importRemote:fakeRemoteImport("b"),insert}};
    expect(await generateStorySceneAudio(request)).toMatchObject({status:"ready",timeline:null,replayed:false});
    expect(await generateStorySceneAudio(request)).toMatchObject({status:"ready",timeline:null,replayed:true});
    expect(generate).toHaveBeenCalledTimes(1);expect(insert).not.toHaveBeenCalled();
    expect(await getStoryTimeline(storyId,920)).toEqual(before);
    await expect(quoteStorySceneAudio({storyId,userId:921,kind:"music",targetFrame:0,scope:"book"})).rejects.toThrow();
  });
});

it("quotes and generates a timed manuscript effect without placing it on the timeline", async () => {
  const userId = 931, storyId = await seed(userId);
  const chapter = await insertChapter({ storyId, userId, content: { title: "书稿", layout: null, blocks: {
    body: "通牒送进城里\n7 秒。轻微风声，尾音渐弱。", blockIds: ["a","b"], containsAiText: true, settings: null,
    coverKey: null, bodyTextureKey: null, images: {}, illustrations: [],
    writingStyle: ["a","b"].map(id => ({id, format: "text", parentId: null, collapsed: false})),
  } } });
  const request = { storyId, userId, bookTarget: { chapterId: chapter.id, moduleId: "b" }, targetFrame: 0,
    scope: "book" as const, kind: "sfx" as const, soundEffectSeconds: 7, now: () => NOW };
  const quote = await quoteStorySceneAudio(request);
  expect(quote.context.durationFrames).toBe(210);
  expect(quote.prompt).toContain("轻微风声");
  expect(quote.prompt).not.toMatch(/Background music inspired|通牒/);
  await expect(quoteStorySceneAudio({...request, soundEffectSeconds: 31})).rejects.toThrow("时长");
  const generate = vi.fn(async () => generatedUrl()), insert = vi.fn();
  const result = await generateStorySceneAudio({ storyId, userId, quoteToken: quote.quoteToken,
    operation: { editorSessionEpoch: "book", operationId: "book-sfx-7s" },
    dependencies: { now: () => NOW + 1000, generate, importRemote: fakeRemoteImport("s"), insert } });
  expect(result).toMatchObject({ status: "ready", timeline: null });
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({ kind: "sfx", durationSeconds: 7 }));
  expect(insert).not.toHaveBeenCalled();
});

it("quotes music and effects from the same mixed manuscript without passing the other track", async () => {
  const userId=944, storyId=await seed(userId);
  const {saveCreationEmotion}=await import("./creationEmotion");
  await saveCreationEmotion({storyId,userId,expectedRevision:0,scope:{kind:"story"},intent:{raw:"开头紧张，最后释怀。"}});
  const body="画面描述：橱窗里的纸船\n音效：风掠过纸边\n音乐：大提琴渐弱";
  const chapter=await insertChapter({storyId,userId,content:{title:"纸船",layout:null,blocks:{body,blockIds:["a","b","c"],writingStyle:[{id:"notes",format:"text",lineCount:3,parentId:null,collapsed:false}],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
  const target={storyId,userId,bookTarget:{chapterId:chapter.id,moduleId:"notes"},targetFrame:0,scope:"book" as const};
  const effect=await quoteStorySceneAudio({...target,kind:"sfx"});
  const music=await quoteStorySceneAudio({...target,kind:"music"});
  expect(effect.prompt).toContain("风掠过纸边");
  expect(effect.prompt).toContain("声尾收短");
  expect(effect.prompt).not.toMatch(/大提琴|橱窗/);
  expect(music.prompt).toContain("大提琴渐弱");
  expect(music.prompt).not.toMatch(/风掠过纸边|橱窗/);
});

it('quotes only the selected text module and rejects a removed source before charging',async()=>{
 const storyId=await seed(922);
 const chapter=await insertChapter({storyId,userId:922,content:{title:'模块',layout:null,blocks:{body:'不应使用的摇滚演出\n雨天的钢琴',blockIds:['a','b'],writingStyle:[{id:'a',format:'text',parentId:null,collapsed:false},{id:'b',format:'text',parentId:null,collapsed:false}],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
 const bookTarget={chapterId:chapter.id,moduleId:'b'};
 const quote=await quoteStorySceneAudio({storyId,userId:922,kind:'music',scope:'book',targetFrame:0,bookTarget,now:()=>NOW});
 expect(quote.prompt).toContain('雨天的钢琴');expect(quote.prompt).not.toContain('摇滚演出');
 const generate=vi.fn(async()=>generatedUrl());
 const result=await generateStorySceneAudio({storyId,userId:922,quoteToken:quote.quoteToken,operation:{editorSessionEpoch:'module',operationId:'module-one'},dependencies:{now:()=>NOW+1000,generate,importRemote:fakeRemoteImport('z')}});
 expect(result).toMatchObject({status:'ready',timeline:null});expect(generate).toHaveBeenCalledTimes(1);
 const staleQuote=await quoteStorySceneAudio({storyId,userId:922,kind:'music',scope:'book',targetFrame:0,bookTarget,now:()=>NOW});
 await deleteChapter(chapter.id,922);
 const rejected=await generateStorySceneAudio({storyId,userId:922,quoteToken:staleQuote.quoteToken,operation:{editorSessionEpoch:'module',operationId:'module-deleted'},dependencies:{now:()=>NOW+1000,generate}});
 expect(rejected.status).toBe('error');expect(generate).toHaveBeenCalledTimes(1);
 expect(await findBillingOperation('module-deleted')).toBeFalsy();
 await expect(quoteStorySceneAudio({storyId,userId:923,kind:'music',scope:'book',targetFrame:0,bookTarget})).rejects.toThrow();
 await expect(quoteStorySceneAudio({storyId,userId:922,kind:'music',scope:'book',targetFrame:0,bookTarget:{...bookTarget,moduleId:'missing'}})).rejects.toThrow();
});

it('signs every group member and rejects a changed later module before billing',async()=>{
 const storyId=await seed(924);
 const chapter=await insertChapter({storyId,userId:924,content:{title:'整组',layout:null,blocks:{body:`${'雨'.repeat(1900)}\n钢琴结尾\n无关摇滚`,blockIds:['a','b','c'],writingStyle:['a','b','c'].map(id=>({id,format:'text',parentId:null,collapsed:false})),containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
 const bookTarget={chapterId:chapter.id,moduleId:'a',moduleIds:['a','b']};
 const quote=await quoteStorySceneAudio({storyId,userId:924,kind:'music',scope:'book',targetFrame:0,bookTarget,now:()=>NOW});
 expect(quote.prompt).toContain('钢琴结尾');expect(quote.prompt).not.toContain('无关摇滚');
 await saveChapterContent({id:chapter.id,userId:924,expectedVersion:chapter.version,content:{blocks:{...chapter.blocks,body:`${'雨'.repeat(1900)}\n新结尾\n无关摇滚`}},reason:'test'});
 const generate=vi.fn();
 const result=await generateStorySceneAudio({storyId,userId:924,quoteToken:quote.quoteToken,operation:{editorSessionEpoch:'group',operationId:'group-changed'},dependencies:{now:()=>NOW+1000,generate}});
 expect(result.status).toBe('error');expect(generate).not.toHaveBeenCalled();expect(await findBillingOperation('group-changed')).toBeFalsy();
});

describe("story scene audio download recovery", () => {
  async function setup(userId: number, operationId: string) {
    const storyId = await seed(userId);
    const quote = await quoteStorySceneAudio({
      storyId,
      userId,
      kind: "music",
      targetFrame: 80,
      intent: "钢琴",
      now: () => NOW,
    });
    const generate = vi.fn(async () => generatedUrl());
    return {
      storyId,
      generate,
      request: (importRemote: any) => ({
        storyId,
        userId,
        operation: { editorSessionEpoch: "tab-r", operationId },
        quoteToken: quote.quoteToken,
        dependencies: { now: () => NOW + 1_000, generate, importRemote },
      }),
    };
  }
  const downloadFails = () =>
    vi.fn(async () => ({
      status: "failed" as const,
      reason: "远程音频下载失败",
      failureCode: "download-failed",
    }));

  it("keeps the provider URL and re-downloads without a second submit or charge", async () => {
    const { generate, request } = await setup(930, "scene-music-redownload");
    const failing = downloadFails();
    const first = await generateStorySceneAudio(request(failing));
    expect(first).toMatchObject({ status: "error" });
    expect(first.status === "error" && first.message).toContain("不会重复扣费");
    expect(await findBillingOperation("scene-music-redownload")).toMatchObject({
      status: "reserved",
    });

    const ok = fakeRemoteImport("r");
    const second = await generateStorySceneAudio(request(ok));
    expect(second).toMatchObject({ status: "ready", replayed: true });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(ok).toHaveBeenCalledTimes(1);
    expect((ok.mock.calls[0] as any)[0].url).toBe(
      "https://file.302.ai/audio/scene.mp3"
    );
    expect(await findBillingOperation("scene-music-redownload")).toMatchObject({
      status: "settled",
    });
  });

  it("refunds after repeated download failures", async () => {
    const { generate, request } = await setup(931, "scene-music-refund");
    const failing = downloadFails();
    for (let i = 0; i < 2; i += 1) {
      await generateStorySceneAudio(request(failing));
    }
    const last = await generateStorySceneAudio(request(failing));
    expect(last.status === "error" && last.message).toContain("已退回");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(failing).toHaveBeenCalledTimes(3);
    const op = (await findBillingOperation("scene-music-refund")) as any;
    expect(op.status).not.toBe("reserved");
    expect(op.actualCostMinor ?? 0).toBe(0);
  });
});

it("ignores manual placeholder subject '新增镜头' when resolving audio context and falls back to videoPrompt", () => {
  const ctx = resolveStorySceneAudioContext({
    kind: "sfx",
    targetFrame: 0,
    stableShotId: "manual-sh06",
    timelineItems: [
      {
        stableShotId: "manual-sh06",
        position: 0,
        included: true,
        timelineStartFrame: 0,
        durationFrames: 300,
        plannedDurationMs: 10000,
        transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 },
      },
    ],
    storyBody: {
      shots: [
        {
          stableShotId: "manual-sh06",
          shotNo: 7,
          subject: "新增镜头",
          action: "",
          videoPrompt: "快速抖动推镜，城门炮火连天",
          promptDraft: "城门外硝烟弥漫",
        },
      ],
    },
  });
  expect(ctx.sceneSummary).toBe("城门外硝烟弥漫");
  expect(ctx.actionSummary).toBe("快速抖动推镜，城门炮火连天");
});

it("resolves story and from-shot context even when targetFrame falls past the last shot or inside a gap", () => {
  const items = [
    {
      stableShotId: "s1",
      position: 0,
      included: true,
      timelineStartFrame: 0,
      durationFrames: 90,
      plannedDurationMs: 3000,
      transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 },
    },
    {
      stableShotId: "s2",
      position: 1,
      included: true,
      timelineStartFrame: 150,
      durationFrames: 90,
      plannedDurationMs: 3000,
      transform: { cropX: 0, cropY: 0, cropWidth: 1, cropHeight: 1, zoom: 1, panX: 0, panY: 0 },
    },
  ];
  const body = {
    shots: [
      { stableShotId: "s1", shotNo: 1, subject: "开场" },
      { stableShotId: "s2", shotNo: 2, subject: "结尾" },
    ],
  };
  const storyCtx = resolveStorySceneAudioContext({
    kind: "music",
    targetFrame: 3100,
    timelineItems: items,
    storyBody: body,
    scope: "story",
  });
  expect(storyCtx.shotNo).toBe(1);
  expect(storyCtx.endShotNo).toBe(2);
  expect(storyCtx.durationFrames).toBe(240);

  const fromGap = resolveStorySceneAudioContext({
    kind: "music",
    targetFrame: 120,
    timelineItems: items,
    storyBody: body,
    scope: "from-shot",
  });
  expect(fromGap.shotNo).toBe(2);
  expect(fromGap.durationFrames).toBe(90);
});

it("caps music prompts to 3600 chars while preserving the creator request verbatim", () => {
  const userIntent = "中国近代纪实室乐，独奏低音大提琴搭配稀疏钢琴";
  const prompt = composeStorySceneAudioPrompt({
    kind: "music",
    intent: userIntent,
    context: {
      stableShotId: "s1",
      shotNo: 1,
      endShotNo: 20,
      startFrame: 0,
      durationFrames: 2970,
      emotionSummary: "克制蓄势".repeat(80),
      sceneSummary: "夕阳下的城门与碎石旷野。".repeat(200),
      actionSummary: "战士骑马缓缓靠近城门。".repeat(200),
      soundSummary: "风声低吹。".repeat(120),
      dialogue: "日本宣布投降已经一个月了。".repeat(120),
      timelineWindowSummary: "同期画面与旁白信息。".repeat(200),
    },
  });
  expect(prompt.length).toBeLessThanOrEqual(3600);
  expect(prompt).toContain(`Creator request: ${userIntent}.`);
});

it("quotes and writes back a clip-scoped SFX replacement at the exact target window", async () => {
  const userId = 909;
  const storyId = await seed(userId);
  const { insertAudioClipForStory } = await import("./timelineAudioEditing");
  const { createPendingStoryAudioAsset, markStoryAudioAssetReady } = await import("./storyAudioAssets");
  const seedAsset = async (key: string, durationFrames: number) => {
    const pending = await createPendingStoryAudioAsset({
      scope: { storyId, userId },
      storageKey: `local/${key}.mp3`,
      displayName: key,
      sourceKind: "local-upload",
      mediaKind: "sfx",
      sourceKey: key,
    });
    const ready = await markStoryAudioAssetReady({
      scope: { storyId, userId },
      assetId: pending.id,
      checksum: `sum-${key}`,
      probe: {
        durationFrames,
        durationSeconds: durationFrames / 30,
        sampleRate: 44100,
        channels: 1,
        codecName: "mp3",
        formatName: "mp3",
      },
    });
    return ready!;
  };
  const keep = await seedAsset("keep-sfx", 60);
  const oldTarget = await seedAsset("old-sfx", 45);
  await insertAudioClipForStory({
    storyId,
    userId,
    operation: { editorSessionEpoch: "tab-a", operationId: "seed-keep-sfx" },
    kind: "sfx",
    assetId: keep.id,
    timelineStartFrame: 0,
  });
  await insertAudioClipForStory({
    storyId,
    userId,
    operation: { editorSessionEpoch: "tab-a", operationId: "seed-old-sfx" },
    kind: "sfx",
    assetId: oldTarget.id,
    timelineStartFrame: 75,
  });
  const before = (await getStoryTimeline(storyId, userId)) as any;
  const oldClip = before.extensions.audioTracks.tracks
    .find((t: any) => t.kind === "sfx")
    .clips.find((c: any) => c.assetId === oldTarget.id);
  expect(oldClip).toBeTruthy();

  const quote = await quoteStorySceneAudio({
    storyId,
    userId,
    kind: "sfx",
    scope: "clip",
    targetFrame: 75,
    windowDurationFrames: 45,
    replaceClipId: oldClip.id,
    intent: "低沉的马蹄声",
    now: () => NOW,
  });
  expect(quote.context.startFrame).toBe(75);
  expect(quote.context.durationFrames).toBe(45);

  const generated = await generateStorySceneAudio({
    storyId,
    userId,
    operation: { editorSessionEpoch: "tab-a", operationId: "clip-sfx-replace-1" },
    quoteToken: quote.quoteToken,
    dependencies: {
      now: () => NOW + 1_000,
      generate: vi.fn(async () => ({
        provider: "302-elevenlabs" as const,
        model: "eleven_text_to_sound_v2",
        source: { kind: "url" as const, url: "https://file.302.ai/audio/sfx.mp3" },
      })),
      importRemote: fakeRemoteImport("s"),
    },
  });
  expect(generated).toMatchObject({ status: "ready", timeline: { status: "ok", changed: true } });
  const after = (await getStoryTimeline(storyId, userId)) as any;
  const sfxClips = after.extensions.audioTracks.tracks.find((t: any) => t.kind === "sfx").clips;
  expect(sfxClips).toHaveLength(2);
  expect(sfxClips.find((c: any) => c.assetId === keep.id)).toBeTruthy();
  expect(sfxClips.find((c: any) => c.assetId === oldTarget.id)).toBeUndefined();
  expect(sfxClips.find((c: any) => c.id !== oldClip.id && c.assetId !== keep.id)).toMatchObject({
    timelineStartFrame: 75,
    durationFrames: 45,
  });
});
