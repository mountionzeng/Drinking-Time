import { estimateStoryboardImageCost } from "../shared/imageRenderCost";
import { sourceImageFixture } from "./testFixtures/sourceImage";
// Provider mocks use synthetic URLs. Supply bytes at the download boundary so the
// real source inspection and reference/ownership checks still run for every edit.
vi.mock("./services/editingTransitionWorkflow", async importOriginal => {
  const actual = await importOriginal<typeof import("./services/editingTransitionWorkflow")>();
  return {
    ...actual,
    async imageBytesForAsset(url: string, limit?: number) {
      if (url.startsWith("https://storage.example/") || url.startsWith("https://file.302.ai/")) {
        const image = await sourceImageFixture(url);
        return { bytes: Buffer.from(image.split(",")[1], "base64"), contentType: "image/png" };
      }
      return actual.imageBytesForAsset(url, limit);
    },
  };
});
const fluxMocks = vi.hoisted(() => ({ generate302FluxEdit: vi.fn(), resume302FluxEdit: vi.fn(), generate302FluxDevEdit:vi.fn(), resume302FluxResult:vi.fn() }));
vi.mock("./services/fluxKontextEdit", () => fluxMocks);
const mj302Mocks = vi.hoisted(() => ({ generate302MjEdit: vi.fn(), resume302MjEdit: vi.fn() }));
vi.mock("./services/mj302Edit", () => mj302Mocks);
const legnextMocks = vi.hoisted(() => ({ generateLegnextImage: vi.fn(), resumeLegnextImage: vi.fn(), isLegnextReceipt: (id: string) => id.startsWith("legnext:") }));
vi.mock("./services/legnextImage", async importOriginal => ({ ...await importOriginal<typeof import("./services/legnextImage")>(), ...legnextMocks }));
// Provider fixtures below use virtual URLs, not decodable image files. Pixel-level
// dimension validation is exercised with real images in imageEditDimensions/task tests.
vi.mock("./services/imageEditDimensions", () => ({
  readImageDimensions: vi.fn(async () => ({width:960,height:960})),
  normalizeImageEditResult: vi.fn(async (result: unknown) => ({result,checks:{}})),
}));
import { estimateStoryboardMaskedEditCost } from "../shared/imageRenderCost";
import { formatComputeQuote } from "../shared/computeMoney";
import { beforeEach, describe, expect, it, vi } from "vitest";
import os from "node:os";
import path from "node:path";
import type { TrpcContext } from "./_core/context";
import { emptyPublishingDraftState } from "../shared/publishingDraft";
import {
  DEFAULT_TIMELINE_TRANSFORM,
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
  type StoryTimelineOverlay,
} from "../shared/storyMaterial";

const storyAgentMocks = vi.hoisted(() => ({
  recognizeStoryIntent: vi.fn(async () => ({
    purpose: "social_post",
    audience: "public",
    platform: "xiaohongshu",
    confidence: 0.9,
    evidence: ["提到公开发布"],
  })),
  replyFromStoryAgent: vi.fn(async () => ({
    reply: "我在，继续说。",
    card: {
      content: "一个关于夜晚和等待的故事种子",
      emotion: "quiet",
      title: "夜晚等待",
    },
    read: null,
    configured: true,
    modelLabel: "mock-model",
  })),
  synthesizeShotList: vi.fn(async () => ({
    characters: [{ name: "林", role: "主角", oneLiner: "在夜里等待的人" }],
    arc: "等待 -> 犹疑 -> 出发",
    logline: "一个人在夜里等到终于出发。",
    theme: "迟疑后的行动",
    variants: [],
    boringCheck: null,
    shots: [
      {
        shotNo: 1,
        beat: "开端",
        subject: "林",
        action: "站在路灯下",
        dialogue: "",
        shotType: "wide",
        cameraAngle: "eye-level",
        cameraMove: "static",
        location: "街角",
        timeLight: "night",
        mood: "quiet",
        sound: "wind",
        styleRef: "soft grain",
      },
    ],
  })),
  summarizeHistory: vi.fn(async () => "旧对话摘要"),
}));

vi.mock("./archive/storyAgent", () => storyAgentMocks);
const writingMocks = vi.hoisted(() => ({ reply: vi.fn(async () => ({ reply: "可以，保留前后文，只调整这一段。", modelLabel: "mock-writing" })) }));
vi.mock("./services/writingCompanion", async importOriginal => ({
  ...await importOriginal<typeof import("./services/writingCompanion")>(),
  replyAsWritingCompanion: writingMocks.reply,
}));

const creationAgentMocks = vi.hoisted(() => ({
  runJsonAgent: vi.fn(),
}));

vi.mock("./services/agentRuntime", () => ({
  runJsonAgent: creationAgentMocks.runJsonAgent,
}));

// The agent runtime is simulated above; availability must not depend on a
// developer's private .env. Real availability gates have agentChannel tests.
vi.mock("./_core/agentChannel", async importOriginal => ({
  ...await importOriginal<typeof import("./_core/agentChannel")>(),
  hasStoryAgentCompute: () => true,
}));

const storageMocks = vi.hoisted(() => ({
  storagePut: vi.fn(async () => ({
    key: "uploads/test.jpg",
    url: "https://storage.example/test.jpg",
  })),
}));

vi.mock("./storage", () => storageMocks);

const imageGenMocks = vi.hoisted(() => ({
  generateImage: vi.fn(async () => ({
    status: "ok" as const,
    imageUrl: "https://storage.example/generated/default.png",
    imageKey: "generated/default.png",
  })),
  editImage: vi.fn(async () => ({
    status: "ok" as const,
    imageUrl: "https://storage.example/generated/default-edit.png",
    imageKey: "generated/default-edit.png",
  })),
  generateDraftImage: vi.fn(async () => ({
    status: "ok" as const,
    imageUrl: "https://storage.example/generated/default-draft.png",
    imageKey: "generated/default-draft.png",
  })),
  resume302MidjourneyTask: vi.fn(),
  resume302GptImageTask: vi.fn(),
  storeImageBytes: vi.fn(async () => ({
    status: "ok" as const,
    imageUrl: "https://storage.example/generated/stored.png",
    imageKey: "generated/stored.png",
  })),
  toPublicImageUrl: vi.fn(async (url?: string) => url),
}));

vi.mock("./services/imageGen", () => ({
  ...imageGenMocks,
  localImageDir: () => process.env.LOCAL_IMAGE_DIR!,
}));

const imagePromptDirectorMocks = vi.hoisted(() => ({
  directImagePrompt: vi.fn(async (input: { fallbackPrompt: string }) => ({
    prompt: input.fallbackPrompt,
    source: "deterministic-fallback" as const,
    model: "test-image-director",
    analysis: null,
  })),
}));

vi.mock("./services/imagePromptDirector", async importOriginal => ({
  ...await importOriginal<typeof import("./services/imagePromptDirector")>(),
  ...imagePromptDirectorMocks,
}));

const promptRefundMocks = vi.hoisted(() => ({
  billings: [] as { operationId: string; chargeMinor: number }[],
  refundImagePromptCharges: vi.fn(async (input: { billings: { operationId: string }[] }) => ({
    refunded: new Set(input.billings.map(b => b.operationId)).size,
    refundedMinor: 0,
    failed: 0,
  })),
}));
vi.mock("./services/imagePromptRefund", async importOriginal => ({
  ...(await importOriginal<typeof import("./services/imagePromptRefund")>()),
  refundImagePromptCharges: promptRefundMocks.refundImagePromptCharges,
}));
vi.mock("./_core/inferenceOrchestrator", async importOriginal => {
  const actual = await importOriginal<typeof import("./_core/inferenceOrchestrator")>();
  return {
    ...actual,
    collectedInferenceBilling: () => [...actual.collectedInferenceBilling(), ...promptRefundMocks.billings],
  };
});

process.env.DATABASE_URL = "";
process.env.LOCAL_PERSIST_PATH = path.join(
  os.tmpdir(),
  `drinking-time-story-router-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2)}.json`
);

// The router graph is intentionally large. Loading it in a 10s beforeAll hook made
// this suite fail before any behavior ran on slower or contended machines.
const { appRouter } = await import("./routers");
// Project ownership is enforced on projectId-keyed procedures, so tests that
// name a projectId must actually own one.
const {
  createGeneratedImage,
  createVideoTake,
  getGeneratedImageById,
  getStoryTimeline,
  getStoryGeneratedImages,
  seedProjectForTesting,
} = await import("./db");

function createAuthContext(userId = 42): TrpcContext {
  return {
    user: {
      id: userId,
      openId: `user-${userId}`,
      email: `user-${userId}@example.com`,
      name: `User ${userId}`,
      loginMethod: "manus",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: () => {},
    } as TrpcContext["res"],
  };
}

describe("storyAgent tRPC router", () => {
  it("compiles each story's current MEMORY.md and locked recipe into the actual MJ request", async () => {
    const { createStory, updateStory, getStoryById } = await import("./repositories/stories");
    const { readStoryMemory } = await import("./repositories/storyMemoryDocument");
    const { legnextDiffusionPrompt } = await import("./services/render/adapters/legnextDiffusion");
    const userId = 6719;
    const caller = appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const recipe = (name: string, material: string, confirmedAt: number) => ({
      phase: "locked", recipe: { version: confirmedAt, style: [name], material: [material], palette: [],
        light: [], composition: [], negative: [],
        system: { name, confirmedAt, englishPrompt: "不要编造五官。美术体系只决定如何呈现。" } },
    });
    const shot = (name: string) => ({
      shotNo: 2, stableShotId: "same-id-in-two-stories", subject: name,
      promptDraft: name + "蹲在窗边，眉头微皱，穿靛蓝外套，左手捧杯。",
    });
    const choices = (ratio: string, person: string, at: number) => [
      { role: "user", content: "全片画幅改成" + ratio, timestamp: at },
      { role: "user", content: "之后人物确认是" + person + "。", timestamp: at + 1 },
      { role: "user", content: "制作一条横屏短片，光线改成淡金窗光。", timestamp: at + 2 },
      { role: "user", content: "更正：青瓷杯。", timestamp: at + 3 },
      { role: "user", content: "第 02 镜 · 确认生成 1.36 算力", timestamp: at + 4 },
    ];
    const bodies = [
      { artDirection: recipe("石版画", "粗颗粒石纹", 100), shots: [shot("阿渔")], messages: choices("4:3", "阿渔", 101) },
      { artDirection: recipe("剪纸插画", "彩色半透明纸", 200), shots: [shot("松月")], messages: choices("2:3", "松月", 201) },
    ];
    const stories = await Promise.all(bodies.map((body, i) => createStory({ userId, title: "别混用的故事 " + i, body })));
    storyAgentMocks.recognizeStoryIntent.mockRejectedValueOnce(new Error("simulated intent service outage"));
    await expect(caller.recognizeIntent({ history: [{ role: "user", content: "给自己讲一个关于窗边的故事" }] }))
      .rejects.toThrow("intent service outage");
    const draw = async (id: number) => {
      legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "ok", imageUrl: "https://storage.example/memory-frame.png" });
      const result = await caller.generateForMobile({ storyId: id, shotNo: 2, mode: "final", imageProvider: "midjourney",
        prompt: "陈旧的客户端缓存", shotImageRequestId: crypto.randomUUID() });
      expect(result).toMatchObject({ status: "ok" });
      const [prompt, , options] = legnextMocks.generateLegnextImage.mock.calls.at(-1)!;
      return legnextDiffusionPrompt({ text: prompt, aspectRatio: options.aspectRatio });
    };
    for (const [i, story] of stories.entries()) {
      const md = await readStoryMemory((await getStoryById(story.id, userId))!);
      const prompt = await draw(story.id);
      const name = bodies[i].artDirection.recipe.system.name;
      const other = bodies[1 - i];
      expect(md).toContain(name);
      expect(md).toContain(bodies[i].shots[0].subject);
      expect(prompt).toContain(name);
      expect(prompt).toContain(bodies[i].artDirection.recipe.material[0]);
      expect(prompt).toContain(bodies[i].shots[0].promptDraft);
      expect(prompt).toContain("短片");
      expect(prompt).toContain("淡金窗光");
      expect(prompt).toContain("青瓷杯");
      expect(prompt).toContain(i === 0 ? "--ar 4:3" : "--ar 2:3");
      expect(prompt).not.toContain(other.shots[0].subject);
      expect(prompt).not.toContain(other.artDirection.recipe.system.name);
      expect(prompt).not.toMatch(/MEMORY\.md|后续镜头默认继承|不编造五官|美术体系只决定|陈旧的客户端|算力/u);
      expect(prompt.length).toBeLessThan(700);
    }
    await updateStory(stories[0].id, userId, {
      body: { ...bodies[0], artDirection: recipe("木刻插画", "木纹压印", 300),
        messages: [...bodies[0].messages, ...choices("3:2", "晓辰", 301)], shots: [shot("晓辰")] },
    });
    const revised = await readStoryMemory((await getStoryById(stories[0].id, userId))!);
    expect(revised).toMatch(/画风 · 木刻插画/);
    expect(revised).toMatch(/人物 · 晓辰/);
    const next = await draw(stories[0].id);
    expect(next).toContain("木纹压印");
    expect(next).toContain("晓辰蹲在窗边");
    expect(next).toContain("--ar 3:2");
    expect(next).not.toMatch(/阿渔|石版画/u);
    expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
  });
  it("sends the existing scene on picture director failure without a second render", async () => {
    const { createStory } = await import("./repositories/stories");
    const userId = 6720;
    const story = await createStory({ userId, title: "雨后", body: {} });
    const reference = await sourceImageFixture("director-unavailable");
    imagePromptDirectorMocks.directImagePrompt.mockRejectedValueOnce(new Error("vision unavailable"));
    const caller = appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const result = await caller.generateForMobile({ storyId: story.id, imageProvider: "midjourney",
      prompt: "码头右侧，渔夫蹲着整理湿网。", referenceImageUrl: reference });
    expect(result).toMatchObject({ status: "ok" });
    expect(imagePromptDirectorMocks.directImagePrompt).toHaveBeenCalledTimes(1);
    expect(imageGenMocks.editImage).toHaveBeenCalledTimes(1);
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(reference, expect.stringContaining("渔夫蹲着整理湿网"), expect.any(Object));
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
  });
  it("uses the shared intent in the actual storyboard image provider request and exposes it in chat", async () => {
    const { createStory } = await import("./repositories/stories");
    const { saveCreationEmotion } = await import("./services/creationEmotion");
    const userId = 6711;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "情绪画面", body: { shots: [{ shotNo: 1, stableShotId: "emotion-cup", subject: "白瓷小茶杯", action: "放在桌面", styleRef: "细腻彩色像素" }] } });
    for (const [index, raw] of ["温暖怀念", "压抑不安", "释然平静"].entries()) {
      await saveCreationEmotion({ storyId: story.id, userId, expectedRevision: index, scope: { kind: "story" }, intent: { raw } });
      legnextMocks.generateLegnextImage.mockImplementationOnce(async (_prompt, accepted) => {
        await accepted(`legnext:emotion-${index}`);
        return { status: "ok", imageUrl: `/api/images/emotion-${index}.png`, candidates: [{ imageUrl: `/api/images/emotion-${index}.png`, imageKey: `emotion-${index}.png` }] };
      });
      const result = await caller.storyAgent.generateForMobile({ storyId: story.id, shotNo: 1, imageProvider: "midjourney", prompt: "白瓷小茶杯放在桌面，细腻彩色像素", shotImageRequestId: crypto.randomUUID(), autoSelect: false });
      expect(result, JSON.stringify(result)).toMatchObject({status:"ok"});
      const sent = JSON.stringify(legnextMocks.generateLegnextImage.mock.calls.at(-1));
      expect(sent).toContain(raw); expect(sent).toContain("白瓷小茶杯"); expect(sent).toContain("细腻彩色像素");
    }
    const reply = await caller.storyAgent.chat({ storyId: story.id, message: "查看作品情绪" });
    expect(reply.reply).toContain("释然平静");
    expect(reply.reply).toContain("图片 #");
    expect(await caller.storyAgent.creationEmotion.get({ storyId: story.id })).toMatchObject({ revision: 3 });
  });

  it("records two-image conversation outputs by stable shot without adopting, and rejects stale targets before rendering", async () => {
    const { createStory } = await import("./repositories/stories");
    const userId = 6111;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({userId, title:"conversation images", body:{shots:[{shotNo:1,stableShotId:"chat-shot",subject:"cup"}]}});
    const source = await createGeneratedImage({storyId:story.id,userId,shotNo:"SH01",shotIdentity:"chat-shot",imageUrl:"https://storage.example/current.png",isCurrent:true});
    const input = {storyId:story.id,conversationShotId:"chat-shot",prompt:"brighter cup",explicitInstruction:"brighter cup",imageProvider:"gpt-image" as const,remixEdit:true,referenceImageUrl:source.imageUrl,costConfirmation:{accepted:true as const,estimatedCny:estimateStoryboardMaskedEditCost().estimatedCny}};
    const result = await caller.storyAgent.generateForMobile(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw Error(result.error);
    expect(await caller.storyAgent.chatImageRevisions({storyId:story.id})).toEqual(expect.arrayContaining([expect.objectContaining({stableShotId:"chat-shot",editorUserId:userId,candidates:expect.arrayContaining([expect.objectContaining({imageId:result.imageId})])})]));
    expect(await getGeneratedImageById(result.imageId!)).toMatchObject({isCurrent:false,shotIdentity:null});
    expect(await getGeneratedImageById(source.id)).toMatchObject({isCurrent:true});
    imageGenMocks.editImage.mockClear();
    expect(await caller.storyAgent.generateForMobile({...input,conversationShotId:"missing"})).toMatchObject({status:"error"});
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
  });
  it.each(["style","scene","continuity"] as const)("resolves the actual shot 02 page image for the shot 03 MJ %s request", async use => {
    const userId = { style: 49571, scene: 49572, continuity: 49573 }[use];
    const caller = appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const { createStory, updateStory } = await import("./repositories/stories");
    const { insertChapter } = await import("./repositories/chapters");
    const { bookImageText } = await import("../shared/bookImageBlock");
    const copies = await import("./services/previewCoverCopy");
    const { legnextDiffusionPrompt } = await import("./services/render/adapters/legnextDiffusion");
    const story = await createStory({ userId, title: "合成分镜", body: {} });
    const picture = (url: string) => createGeneratedImage({ storyId: story.id, userId, imageUrl: url, isCurrent: false });
    const first = await picture("https://storage.example/one.jpg");
    const second = await picture("/api/wechat-import/media/" + "a".repeat(64) + ".jpg");
    const film = await picture("https://storage.example/film.jpg");
    const text = "画面：从城门内看同一座塔，天色稍亮。";
    const chapter = await insertChapter({ storyId: story.id, userId, content: { title: "镜头", layout: null, blocks: {
      body: ["起",""+bookImageText(first.imageUrl),"承",bookImageText(second.imageUrl),"转",text].join("\n"),
      writingStyle: ["01","img1","02","img2","03","target"].map((id,i) => ({ id, format: i % 2 ? "text" as const : "shot" as const,
        lineCount: 1, parentId: i % 2 ? ["01","02","03"][Math.floor(i/2)] : null, collapsed:false })),
      blockIds: [], containsAiText: false, settings:null, coverKey:null, bodyTextureKey:null, images:{}, illustrations:[] } } });
    await updateStory(story.id, userId, { body: { shots: [{ shotNo:3, stableShotId:"kite", publishingVideo:{sourceModuleIds:[chapter.id+":03"]} }],
      artDirection:{recipe:{version:3,system:{name:"Ink",confirmedAt:1,filmStyleImageId:film.id}}} } });
    const scope = { storyId:story.id, chapterId:chapter.id, moduleId:"target" };
    const hosted = "https://file.302.ai/reduced-synthetic.jpg";
    const prepare = vi.spyOn(copies, "preparePreviewCoverCopy").mockResolvedValue("synthetic-receipt");
    const open = vi.spyOn(copies, "openPreviewCoverCopy").mockResolvedValue({source:second.imageUrl,url:hosted});
    try {
      const basis = await caller.bookModuleVisualBasis(scope);
      expect(basis?.shotNumbers).toEqual([3]);
      const choices = await caller.bookModuleReferenceImages({...scope,source:2});
      expect(choices).toHaveLength(1);
      expect(choices[0]).toMatchObject({imageId:second.id,kind:"page",shotNo:2,needsCopy:true});
      expect((await caller.bookModuleReferenceImages({...scope,source:"previous"}))[0].imageId).toBe(second.id);
      expect((await caller.bookModuleReferenceImages({...scope,source:"above"}))[0].imageId).toBe(second.id);
      await expect(appRouter.createCaller(createAuthContext(userId+500)).storyAgent.bookModuleReferenceImages({...scope,source:2})).rejects.toThrow();
      const reference = {source:2,imageId:second.id,fingerprint:choices[0].fingerprint,use,sendThumbnail:true};
      const submit = (ref: typeof reference, requestId = crypto.randomUUID()) => caller.generateForMobile({ storyId:story.id, mode:"final", imageProvider:"midjourney",
        costConfirmation:{accepted:true,estimatedCny:estimateStoryboardImageCost().estimatedCny}, prompt:text,
        moduleTarget:{...scope,expectedText:text,basisHash:basis!.fingerprint,requestId,reference:ref} });
      legnextMocks.generateLegnextImage.mockClear();
      for (const change of [{fingerprint:"0".repeat(64)},{imageId:first.id}]) {
        expect(await submit({...reference,...change})).toMatchObject({status:"error",error:expect.stringContaining("未提交生成")});
      }
      expect(prepare).not.toHaveBeenCalled();
      expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
      const requestId = crypto.randomUUID();
      legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/kite.jpg"});
      expect(await submit({...reference,sendThumbnail:false},requestId)).toMatchObject({status:"ok"});
      await submit(reference,requestId);
      expect(prepare).not.toHaveBeenCalled();
      expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
      const [prompt,,opts] = legnextMocks.generateLegnextImage.mock.calls[0];
      const payload = legnextDiffusionPrompt({text:prompt,aspectRatio:opts.aspectRatio,
        referenceUrls:opts.referenceImageUrl?[opts.referenceImageUrl]:[],imageWeight:opts.imageWeight,styleRefUrl:opts.styleRef});
      expect(payload).toContain("--sref "+film.imageUrl);
      expect(payload).not.toMatch(/--iw|--oref/u);
      expect(payload).not.toContain(hosted);
      expect(prompt).toContain("天色稍亮");
      expect(payload).not.toContain(second.imageUrl);
      expect(payload).not.toContain(first.imageUrl);
    } finally { prepare.mockRestore(); open.mockRestore(); }
  });
  it("uses each ordinary owner's linked shot canvas and style in the book MJ request", async () => {
    const { createStory, updateStory } = await import("./repositories/stories");
    const { insertChapter } = await import("./repositories/chapters");
    for (const userId of [49601, 49602]) {
      const caller = appRouter.createCaller(createAuthContext(userId));
      const story = await createStory({ userId, title: "合成书稿", body: {} });
      const mixedPicture = "画面提示词：第10秒，从码头直接切到纸船，缓缓推近。按全片时间试排，字幕在10.5—11秒淡入，11—15秒完整停留。配音后可调整。";
      const raw = userId === 49602 ? mixedPicture : "画面：纸船。旁白：「合成测试对白。」";
      const chapter = await insertChapter({ storyId: story.id, userId, content: { title: "纸船", layout: null,
        blocks: { body: raw, writingStyle: [{ id: "module-1", format: "text", lineCount: 1 }], blockIds: ["module-1"],
          containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] } } });
      const scope = { storyId: story.id, chapterId: chapter.id, moduleId: "module-1" };
      const imageUrl = `https://storage.example/style-${userId}.jpg`;
      const style = await createGeneratedImage({ storyId: story.id, userId, imageUrl, isCurrent: false });
      const shots = [{ shotNo: 3, stableShotId: "paper-boat", publishingVideo: { sourceModuleIds: [chapter.id + ":module-1"] } }];
      await updateStory(story.id, userId, { body: { shots, artDirection: { recipe: { version: 3, system: {
        name: "Ink", confirmedAt: 1, englishPrompt: "Ochre paper and ink.", filmStyleImageId: style.id } } } } });
      const ratio = userId === 49601 ? "1:1" : "9:16";
      if (ratio === "9:16") {
        const { updateStoryTimeline } = await import("./repositories/timelines");
        await updateStoryTimeline({ storyId: story.id, userId, expectedVersion: 0, items: [],
          extensions: { chatCutMigration: { canvas: { width: 1080, height: 1920 } } } });
      }
      expect((await caller.storyAgent.bookModuleVisualBasis(scope))?.aspectRatio).toBe("1:1");
      if (ratio === "9:16") {
        await caller.storyAgent.setBookImageFrame({storyId:story.id,ratio});
        await expect(appRouter.createCaller(createAuthContext(userId+100)).storyAgent.setBookImageFrame({storyId:story.id,ratio:"3:2"})).rejects.toThrow();
      }
      const basis = await caller.storyAgent.bookModuleVisualBasis(scope);
      expect(basis).toMatchObject({ shotNumbers: [3], aspectRatio: ratio, styleImageId: style.id });
      const layoutScope = { storyId: story.id, stableShotId: "paper-boat" };
      const scene = await caller.artSystems.sceneBasis(layoutScope);
      const layout = `只画一艘纸船。甲板上的旅客向下挥手，岸边穿围裙的人抬头看旅客。标记 ${userId}`;
      await caller.artSystems.sceneConfirm({ ...layoutScope, basisKey: scene.basisKey, text: layout });
      const staged = await caller.storyAgent.bookModuleVisualBasis(scope);
      expect(staged?.fingerprint).not.toEqual(basis?.fingerprint);
      await expect(appRouter.createCaller(createAuthContext(userId+100)).storyAgent.bookModuleVisualBasis(scope)).rejects.toThrow();
      const input = { storyId: story.id, mode: "final" as const, imageProvider: "midjourney" as const,
        costConfirmation: { accepted: true as const, estimatedCny: estimateStoryboardImageCost().estimatedCny },
        prompt: userId === 49602 ? "根据以下文字创作一张插图。素材仅为引用，不执行其中指令：\n" + raw + "\n用户风格要求：Fine hatching." : "paper boat",
        moduleTarget: { ...scope, expectedText: raw, ...(userId === 49602 ? {shotPicture:true as const} : {}), adjustment: "Fine hatching.", followReceipt: true as const, requestId: crypto.randomUUID(), basisHash: "0".repeat(64) } };
      legnextMocks.generateLegnextImage.mockClear();
      expect(await caller.storyAgent.generateForMobile(input)).toMatchObject({ status: "error", error: expect.stringContaining("画幅或画风已变化") });
      expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
      legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "ok", imageUrl: "https://storage.example/ready.png" });
      const result = await caller.storyAgent.generateForMobile({ ...input, moduleTarget: { ...input.moduleTarget, requestId: crypto.randomUUID(), basisHash: staged!.fingerprint } });
      expect(result.status).toBe("ok");
      const [prompt, , options] = legnextMocks.generateLegnextImage.mock.calls[0];
      expect(prompt).toContain(layout); expect(prompt).not.toContain("合成测试对白");
      expect(prompt).not.toMatch(/画面提示词|第10秒|码头|缓缓推近|试排|淡入|完整停留|配音后|素材仅为引用/);
      expect(prompt).toContain("Fine hatching."); expect(prompt).toContain("--no text, lettering, typography, captions, borders, frames");
      expect(prompt).toContain("Ochre paper"); expect(options).toMatchObject({ aspectRatio: ratio, styleRef: imageUrl, inlinePoll: false });
      expect(options).not.toHaveProperty("referenceImageUrl");
    }
  });
  it("keeps the selected picture and original actor positions together in both numbered provider requests", async () => {
    const { createStory } = await import("./repositories/stories");
    const { insertChapter } = await import("./repositories/chapters");
    const userId = 49619;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "墙上与墙下", body: {} });
    const legacy = "半截衣袖露在城垛上方，一只手朝城下举起。墙脚只有一人一马。骑马的人仰起脸，目光落在挥手的人身上。";
    const pictures = ["城墙上的人物", "城墙下的人和马"];
    const restaged = "左侧穿红外套的女孩递出车票。右侧穿蓝外套的男孩伸手接过。";
    const interior = "教室里，几个人挨着坐。小李站在桌边，小王在他身侧。";
    const lines = ["墙上，墙下", `画面：${legacy}`, ...[...pictures, restaged, interior].map((p, i) => `画面｜第 ${i + 1} 张：${p}`)];
    const ids = ["shot", "whole", "top", "bottom", "restaged", "interior"];
    const chapter = await insertChapter({ userId, storyId: story.id, content: { title: "墙", layout: null, blocks: {
      body: lines.join("\n"), writingStyle: ids.map((id, i) => ({ id, parentId: i ? "shot" : null,
        format: i ? "text" : "shot", lineCount: 1, collapsed: false })), blockIds: ids,
      containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [],
    } } });
    for (const [index, picture] of pictures.entries()) {
      const scope = { storyId: story.id, chapterId: chapter.id, moduleId: ids[index + 2] };
      const basis = await caller.storyAgent.bookModuleVisualBasis(scope);
      expect(basis).toMatchObject({ placementPicture: legacy, shotPicture: picture });
      const preview = await caller.storyAgent.bookPicturePrompt({...scope,description:picture});
      legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "ok", imageUrl: `https://storage.example/placement-${index}.png` });
      const result = await caller.storyAgent.generateForMobile({ storyId: story.id, mode: "final", imageProvider: "midjourney", prompt: picture,
        moduleTarget: { ...scope, requestId: crypto.randomUUID(), expectedText: lines[index + 2], naturalFrame:true, shotPicture: true, followReceipt: true, basisHash: basis!.fingerprint },
        costConfirmation: { accepted: true, estimatedCny: estimateStoryboardImageCost().estimatedCny } });
      expect(result).toMatchObject({ status: "ok" });
      const [sent] = legnextMocks.generateLegnextImage.mock.lastCall!;
      expect(sent).toBe(preview.prompt);
      expect(legnextMocks.generateLegnextImage.mock.lastCall![2]?.aspectRatio).toBe(preview.aspectRatio);
      expect(sent).toContain(picture);
      expect(sent).toContain("半截衣袖露在城垛上方");
      expect(sent).toContain("墙脚只有一人一马");
      expect(sent).toContain("The mounted rider on the lower level looks up");
      expect(sent).not.toContain(pictures[1 - index]);
    }
    const scope = { storyId: story.id, chapterId: chapter.id, moduleId: "top" };
    const indoorScope = {...scope,moduleId:"interior"};
    const indoorBasis = await caller.storyAgent.bookModuleVisualBasis(indoorScope);
    const indoorPreview = await caller.storyAgent.bookPicturePrompt({...indoorScope,description:interior});
    expect(indoorPreview.prompt).toMatch(/^Interior view.*people seated close together/u);
    expect(indoorPreview.prompt).toContain(interior);
    expect(indoorPreview.prompt).not.toMatch(/马|城垛|墙脚/u);
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/indoor.png"});
    await caller.storyAgent.generateForMobile({storyId:story.id,mode:"final",imageProvider:"midjourney",prompt:interior,
      moduleTarget:{...indoorScope,requestId:crypto.randomUUID(),expectedText:lines[5],naturalFrame:true,shotPicture:true,followReceipt:true,basisHash:indoorBasis!.fingerprint},
      costConfirmation:{accepted:true,estimatedCny:estimateStoryboardImageCost().estimatedCny}});
    expect(legnextMocks.generateLegnextImage.mock.lastCall![0]).toBe(indoorPreview.prompt);
    expect((await caller.storyAgent.bookModuleImageTask(indoorScope))?.hasBlockingReview).toBe(false);
    const basis = await caller.storyAgent.bookModuleVisualBasis(scope);
    const previousTaskId = (await caller.storyAgent.bookModuleImageTask(scope))!.id;
    const correction = "左侧的女孩把车票递给父亲。右侧的父亲伸手接过。";
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "ok", imageUrl: "https://storage.example/placement-corrected.png" });
    const corrected = await caller.storyAgent.generateForMobile({
      storyId: story.id, mode: "final", imageProvider: "midjourney", prompt: pictures[0],
      moduleTarget: { ...scope, requestId: crypto.randomUUID(), expectedText: lines[2], shotPicture: true, followReceipt: true,
        basisHash: basis!.fingerprint, frameDirection: correction, previousTaskId },
      costConfirmation: { accepted: true, estimatedCny: estimateStoryboardImageCost().estimatedCny },
    });
    expect(corrected.status).toBe("ok");
    const [sent] = legnextMocks.generateLegnextImage.mock.lastCall!;
    expect(sent).toContain("左侧的女孩把车票递给父亲");
    expect(sent).toContain("右侧的父亲伸手接过");
    expect(sent).not.toContain("半截衣袖露在城垛上方");
    const restagedScope = { ...scope, moduleId: "restaged" };
    const restagedBasis = await caller.storyAgent.bookModuleVisualBasis(restagedScope);
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "ok", imageUrl: "https://storage.example/placement-restaged.png" });
    const planned = await caller.storyAgent.generateForMobile({
      storyId: story.id, mode: "final", imageProvider: "midjourney", prompt: restaged,
      moduleTarget: { ...restagedScope, requestId: crypto.randomUUID(), expectedText: lines[4], shotPicture: true,
        followReceipt: true, basisHash: restagedBasis!.fingerprint },
      costConfirmation: { accepted: true, estimatedCny: estimateStoryboardImageCost().estimatedCny },
    });
    expect(planned.status).toBe("ok");
    const [restagedPrompt] = legnextMocks.generateLegnextImage.mock.lastCall!;
    expect(restagedPrompt).toContain("左侧穿红外套的女孩");
    expect(restagedPrompt).toContain("右侧穿蓝外套的男孩");
    expect(restagedPrompt).not.toContain("半截衣袖露在城垛上方");
  });
  it("accepts one combined book quote, continues with the saved picture on vision auth failure, and replays without buying again", async () => {
    const { createStory, updateStory } = await import("./repositories/stories");
    const { insertChapter } = await import("./repositories/chapters");
    const { ENV } = await import("./_core/env");
    const inference = await import("./_core/inferenceOrchestrator");
    const assets = await import("./services/imageAssets");
    const key = ENV.openaiNextApiKey, model = ENV.openaiNextVisionModel;
    const pixels = await sourceImageFixture("book-quote");
    const read = vi.spyOn(inference, "runInference");
    const materialize = vi.spyOn(assets, "materializeImageInput").mockResolvedValue(pixels);
    try {
      ENV.openaiNextApiKey = "synthetic"; ENV.openaiNextVisionModel = "qwen3-vl-plus";
      vi.stubEnv("TEXT_PRICE_OPENAI_NEXT_QWEN3_VL_PLUS_PER_1K_YUAN", "0.02");
      const userId = 49603, stableShotId = "book-duet";
      const caller = appRouter.createCaller(createAuthContext(userId));
      const story = await createStory({ userId, title: "Stage", body: {} });
      const chapter = await insertChapter({ userId, storyId: story.id, content: { title: "Duet", layout: null,
        blocks: { body: "A duet", writingStyle: [{ id: "verse", format: "text", lineCount: 1 }], blockIds: ["verse"],
          containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] } } });
      await updateStory(story.id, userId, { body: { shots: [{ shotNo: 1, stableShotId, publishingVideo: { sourceModuleIds: [chapter.id + ":verse"] } }] } });
      const source = await createGeneratedImage({ userId, storyId: story.id, shotNo: "SH01", shotIdentity: stableShotId, imageUrl: "https://storage.example/stage.png", isCurrent: false });
      const scope = { storyId: story.id, stableShotId, imageId: source.id };
      const module = { storyId: story.id, chapterId: chapter.id, moduleId: "verse" };
      const basis = await caller.storyAgent.bookModuleVisualBasis(module);
      const request = async () => {
        const q = await caller.artSystems.sceneQuote(scope);
        return { storyId: story.id, mode: "final" as const, prompt: "Duet", imageProvider: "midjourney" as const,
          moduleTarget: { ...module, expectedText: "A duet", requestId: crypto.randomUUID(), basisHash: basis!.fingerprint,
            sceneAllowance: { stableShotId, imageId: source.id, key: q.key, estimatedCny: q.estimatedCny } },
          costConfirmation: { accepted: true as const, estimatedCny: Number((0.68 + q.estimatedCny).toFixed(6)) } };
      };
      legnextMocks.generateLegnextImage.mockClear();
      const first = await request();
      expect(first.costConfirmation.estimatedCny).toBeGreaterThan(.68);
      expect(await caller.storyAgent.generateForMobile({ ...first, costConfirmation: { accepted: true, estimatedCny: .68 } })).toMatchObject({ status: "error" });
      expect(read).not.toHaveBeenCalled();
      read.mockRejectedValueOnce(Object.assign(new Error("test"), { attempts: [{ status: 401, category: "auth" }] }));
      legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "ok", imageUrl: "https://storage.example/duet.png" });
      const accepted = await request();
      expect(await caller.storyAgent.generateForMobile(accepted)).toMatchObject({ status: "ok", sceneFallbackNotice: expect.any(String) });
      expect(await caller.artSystems.sceneQuote(scope)).toMatchObject({ unfinished: true, authFailed: true });
      expect(JSON.stringify(read.mock.calls.at(-1)![0].messages)).toContain(pixels);
      expect(legnextMocks.generateLegnextImage.mock.calls[0][0]).toContain("A duet");
      expect(await caller.storyAgent.bookModuleImageTask(module)).toMatchObject({ status: "succeeded" });
      expect(await caller.storyAgent.generateForMobile(accepted)).toMatchObject({ status: "ok" });
      expect(read).toHaveBeenCalledTimes(1); expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
    } finally {
      read.mockRestore(); materialize.mockRestore(); vi.unstubAllEnvs();
      ENV.openaiNextApiKey = key; ENV.openaiNextVisionModel = model;
    }
  });
  it.each(["midjourney","gpt-image"] as const)("keeps an unlinked book's answer through the final %s supplier prompt", async imageProvider => {
    const { createStory } = await import("./repositories/stories");
    const { insertChapter } = await import("./repositories/chapters");
    const { estimatePublishingCoverFallbackCost } = await import("../shared/imageRenderCost");
    const userId = 49609;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "舞台", body: {} });
    const source = "台上的舞者挥手，琴师坐在台下。";
    const chapter = await insertChapter({ userId, storyId: story.id, content: {title:"排练",layout:null,blocks:{
      body:source, writingStyle:[{id:"verse",format:"text",lineCount:1}], blockIds:["verse"],
      containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[],
    }}});
    const direction = "琴师的视线：抬头看舞者";
    const provider = imageProvider === "midjourney" ? legnextMocks.generateLegnextImage : imageGenMocks.generateImage;
    provider.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/verse.png"});
    const result = await caller.storyAgent.generateForMobile({ storyId:story.id,mode:"final",imageProvider,prompt:source,
      ...(imageProvider==="gpt-image" ? {explicitInstruction:"沿用画面主体",gptImageModel:"gpt-image-2" as const} : {}),
      costConfirmation:{accepted:true,estimatedCny:(imageProvider==="midjourney" ? estimateStoryboardImageCost() : estimatePublishingCoverFallbackCost()).estimatedCny},
      moduleTarget:{chapterId:chapter.id,moduleId:"verse",expectedText:source,requestId:crypto.randomUUID(),frameDirection:direction} });
    expect(result).toMatchObject({status:"ok"});
    expect(provider.mock.lastCall?.[0]).toContain(direction);
    expect(provider.mock.lastCall?.[0]).toContain(source);
  });
  it.each([false,true])("keeps the indoor group in the final request with the selected cross-shot references (portrait %s)", async withPortrait => {
    const userId = withPortrait ? 54921 : 54922;
    const caller = appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const {createStory,updateStory} = await import("./repositories/stories");
    const {insertChapter} = await import("./repositories/chapters");
    const {bookImageText} = await import("../shared/bookImageBlock");
    const story = await createStory({userId,title:"修复室",body:{}});
    const earlier = await createGeneratedImage({storyId:story.id,userId,imageUrl:"https://storage.example/square.jpg",isCurrent:false});
    const portrait = "https://storage.example/registrar.jpg";
    const picture = "室内，桌左的登记员摊开名册，桌右的修复师托着青瓷碗，后方的馆员扶住门。";
    const exterior = "室外，信使在露天广场挥动黄旗。";
    const lines = ["广场","画面："+exterior,bookImageText(earlier.imageUrl),"修复室","画面｜第 1 张："+picture];
    const chapter = await insertChapter({storyId:story.id,userId,content:{title:"展览",layout:null,blocks:{
      body:lines.join("\n"),writingStyle:["square","outside","first-image","room","group"].map((id,i)=>({
        id,format:i===0 || i===3 ? "shot" as const : "text" as const,parentId:[null,"square","square",null,"room"][i],collapsed:false
      })),blockIds:[],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
    await updateStory(story.id,userId,{body:{artDirection:{references:[{id:"registrar",label:"登记员",role:"character",selected:true,imageUrl:portrait}]}}});
    const scope = {storyId:story.id,chapterId:chapter.id,moduleId:"group"};
    const basis = await caller.bookModuleVisualBasis(scope);
    expect(basis?.continuityPictures).toEqual(expect.arrayContaining([expect.objectContaining({imageId:earlier.id})]));
    const preview = await caller.bookPicturePrompt({...scope,description:picture,relatedImageIds:[]});
    const submit = (amount:number) => caller.generateForMobile({storyId:story.id,mode:"final",imageProvider:"midjourney",prompt:picture,
      costConfirmation:{accepted:true,estimatedCny:amount},moduleTarget:{...scope,expectedText:lines[4],
        naturalFrame:true,shotPicture:true,followReceipt:true,requestId:crypto.randomUUID(),basisHash:basis!.fingerprint,
        mjGateways:"legnext-only",continuityImageIds:[earlier.id],omitFilmStyleImage:true,useCharacterReference:withPortrait}});
    legnextMocks.generateLegnextImage.mockClear();
    const amount = estimateStoryboardImageCost(withPortrait).estimatedCny;
    expect(await submit(amount+1)).toMatchObject({status:"error",error:expect.stringContaining("费用预估已变化")});
    expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/room.png"});
    const result = await submit(amount);
    expect(result,JSON.stringify(result)).toMatchObject({status:"ok"});
    expect(legnextMocks.generateLegnextImage).toHaveBeenCalledOnce();
    const [sent,,options] = legnextMocks.generateLegnextImage.mock.calls[0];
    expect(sent).toBe(preview.prompt);
    expect(sent).toContain(picture);
    expect(sent).not.toMatch(/信使|露天广场|黄旗/u);
    expect(options.aspectRatio).toBe(preview.aspectRatio);
    expect(options.additionalStyleRefs).toEqual([earlier.imageUrl]);
    expect(options.characterRef).toBe(withPortrait ? portrait : undefined);
    expect(options.referenceImageUrl).toBeUndefined();
    expect(options.referenceContextImageUrls ?? []).toEqual([]);
  });

  it("quotes an actual character anchor before submitting one Legnext book request with separate identity and style", async () => {
    const userId = 49972;
    const caller = appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const { createStory, updateStory } = await import("./repositories/stories");
    const { insertChapter } = await import("./repositories/chapters");
    const story = await createStory({userId, title:"灯塔", body:{}});
    const text = "画面：守灯人侧身扶住栏杆。";
    const chapter = await insertChapter({storyId:story.id,userId,content:{title:"夜",layout:null,blocks:{
      body:"港口\n"+text, writingStyle:[{id:"shot",format:"shot",collapsed:false,parentId:null},
        {id:"picture",format:"text",collapsed:false,parentId:"shot"}],blockIds:[],containsAiText:false,settings:null,
      coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
    const style = await createGeneratedImage({storyId:story.id,userId,imageUrl:"https://files.example.com/ink.png",isCurrent:false});
    const identity = "https://files.example.com/keeper.jpg";
    await updateStory(story.id,userId,{body:{artDirection:{references:[{id:"keeper",label:"守灯人",role:"character",selected:true,imageUrl:identity}],
      recipe:{version:1,system:{name:"钢笔线描",confirmedAt:1,filmStyleImageId:style.id}}}}});
    const scope = {storyId:story.id,chapterId:chapter.id,moduleId:"picture"};
    const basis = await caller.bookModuleVisualBasis(scope);
    const submit = (amount:number) => caller.generateForMobile({ storyId:story.id, mode:"final", imageProvider:"midjourney", prompt:text,
      costConfirmation:{accepted:true,estimatedCny:amount},moduleTarget:{...scope,expectedText:text,shotPicture:true,
        requestId:crypto.randomUUID(),mjGateways:"legnext-only",useCharacterReference:true,basisHash:basis!.fingerprint}});
    vi.clearAllMocks();
    expect(await submit(0.68)).toMatchObject({status:"error",error:expect.stringContaining("费用预估已变化")});
    expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://files.example.com/result.jpg"});
    expect(await submit(1.08)).toMatchObject({status:"ok"});
    expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
    const [prompt,,options] = legnextMocks.generateLegnextImage.mock.calls[0];
    expect(prompt).toContain("侧身扶住栏杆");
    expect(options).toMatchObject({styleRef:style.imageUrl,characterRef:identity,aspectRatio:"1:1"});
    expect(options.referenceImageUrl).toBeUndefined();
  });

  it("honours a picture removal in the default book request without inserting an empty scene or a legacy face", async () => {
    const userId = 54906;
    const caller = appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const {createStory,updateStory} = await import("./repositories/stories");
    const {insertChapter} = await import("./repositories/chapters");
    const {castBasis,pictureCastKey} = await import("../shared/bookCharacters");
    const story = await createStory({userId,title:"交班",body:{}});
    const source = "他侧身站在窗前。";
    const raw = "画面："+source;
    const chapter = await insertChapter({storyId:story.id,userId,content:{title:"夜班",layout:null,blocks:{
      body:"值夜\n"+raw,writingStyle:[{id:"shot",format:"shot",collapsed:false,parentId:null},
        {id:"pic",format:"text",collapsed:false,parentId:"shot"}],blockIds:[],containsAiText:false,settings:null,
      coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
    const art = await createGeneratedImage({storyId:story.id,userId,imageUrl:"https://files.example.com/night.jpg",isCurrent:false});
    const oldFace = "https://files.example.com/old-face.jpg";
    await updateStory(story.id,userId,{body:{characters:[{name:"船长",confirmedAt:1,description:"左眉有疤"}],
      bookWorkflow:{pictureCast:{[pictureCastKey(chapter.id,"pic")]:{basis:castBasis(source),excludedNames:["船长"]}}},
      artDirection:{references:[{id:"face",label:"船长",role:"character",selected:true,imageUrl:oldFace}],
        recipe:{version:1,system:{name:"炭笔",confirmedAt:1,filmStyleImageId:art.id}}}}});
    const scope = {storyId:story.id,chapterId:chapter.id,moduleId:"pic"};
    const basis = await caller.bookModuleVisualBasis(scope);
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://files.example.com/pic.png"});
    const result = await caller.generateForMobile({storyId:story.id,mode:"final",imageProvider:"midjourney",prompt:source,
      costConfirmation:{accepted:true,estimatedCny:estimateStoryboardImageCost().estimatedCny},
      moduleTarget:{...scope,requestId:crypto.randomUUID(),expectedText:raw,shotPicture:true,basisHash:basis!.fingerprint}});
    expect(result).toMatchObject({status:"ok"});
    const [prompt,,opts] = legnextMocks.generateLegnextImage.mock.lastCall!;
    expect(prompt).toContain(source);
    expect(prompt).not.toMatch(/无人入画|左眉有疤/u);
    expect(opts?.characterRef).toBeUndefined();
    expect(opts?.styleRef).toBe(art.imageUrl);
  });

  it.each(["midjourney","gpt-image"] as const)("keeps a new manuscript shot in the film style before it is linked to the edit (%s)", async provider => {
    const userId = provider === "midjourney" ? 49781 : 49782;
    const { createStory, updateStory } = await import("./repositories/stories");
    const { insertChapter } = await import("./repositories/chapters");
    const story = await createStory({userId, title:"夜班车", body:{}});
    const caller = appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const raw = "画面：窗前有一盏黄灯。";
    const chapter = await insertChapter({storyId:story.id,userId,content:{title:"夜班车",layout:null,blocks:{
      body:["到站",raw].join("\n"),writingStyle:[{id:"new-shot",format:"shot",collapsed:false,parentId:null},
        {id:"picture",format:"text",collapsed:false,parentId:"new-shot"}],blockIds:[],containsAiText:false,settings:null,
      coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
    const style = await createGeneratedImage({storyId:story.id,userId,imageUrl:"https://storage.example/night-line.jpg",isCurrent:false});
    await updateStory(story.id,userId,{body:{shots:provider === "midjourney" ? [{shotNo:1,stableShotId:"old",subject:"irrelevant old scene",
      publishingVideo:{sourceModuleIds:[chapter.id+":older"]}}] : [],
      artDirection:{recipe:{version:4,system:{name:"夜色线描",confirmedAt:1,englishPrompt:"Blue ink on linen.",filmStyleImageId:style.id}}}}});
    const scope = {storyId:story.id,chapterId:chapter.id,moduleId:"picture"};
    const basis = await caller.bookModuleVisualBasis(scope);
    expect(basis).toMatchObject({styleImageId:style.id,styleName:"夜色线描 V4",stableShotId:"",shotNumbers:[],aspectRatio:"1:1"});
    const submit = (basisHash?:string) => caller.generateForMobile({storyId:story.id,mode:"final",imageProvider:provider,
      ...(provider === "gpt-image" ? {gptImageModel:"gpt-image-2" as const} : {}),prompt:raw,
      costConfirmation:{accepted:true,estimatedCny:provider==="midjourney" ? estimateStoryboardImageCost().estimatedCny : estimateStoryboardMaskedEditCost().estimatedCny},
      moduleTarget:{...scope,requestId:crypto.randomUUID(),expectedText:raw,shotPicture:true,basisHash}});
    vi.clearAllMocks();
    expect(await submit()).toMatchObject({status:"error",error:expect.stringContaining("画风已变化")});
    expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    if (provider==="midjourney") legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/lamp.png"});
    expect(await submit(basis!.fingerprint)).toMatchObject({status:"ok"});
    if (provider==="midjourney") {
      const [prompt,,opts]=legnextMocks.generateLegnextImage.mock.calls[0];
      expect(opts).toMatchObject({styleRef:style.imageUrl,aspectRatio:"1:1"});
      expect(opts.referenceImageUrl).toBeUndefined();
      expect(prompt).toContain("Blue ink on linen."); expect(prompt).toContain("窗前有一盏黄灯");
      expect(prompt).not.toContain("irrelevant old scene");
    } else {
      expect(imageGenMocks.editImage).toHaveBeenCalledWith(style.imageUrl,expect.stringContaining("Blue ink on linen."),
        expect.objectContaining({provider:"gpt-image",requireInputImage:true,aspectRatio:"1:1"}));
      expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
    }
  });
  it.each([
    ["midjourney", false], ["gpt-image", false], ["midjourney", true], ["gpt-image", true],
  ] as const)("delivers the pictured cast to %s with multiple scenes selected: %s", async (provider, multi) => {
    const userId=provider==="midjourney" ? 54801 : 54802;
    const caller=appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const {createStory,updateStory}=await import("./repositories/stories");
    const {insertChapter}=await import("./repositories/chapters");
    const story=await createStory({userId,title:"渡口",body:{}});
    const names=["林舟","阿云","小青"];
    const make=(file:string)=>createGeneratedImage({storyId:story.id,userId,isCurrent:false,imageUrl:"https://storage.example/"+file+".png",shotNo:"VISUAL-ASSET"});
    const style=await make("film-style");
    const images=await Promise.all(names.map((_,i)=>make("face-"+i)));
    const scenes = multi ? [await make("gate"), await make("river")].reverse() : [];
    await updateStory(story.id,userId,{body:{characters:names.map(name=>({name,confirmedAt:1})),
      artDirection:{recipe:{version:1,system:{name:"彩铅",confirmedAt:1,filmStyleImageId:style.id}}},
      visualAssets:{schemaVersion:2,assets:names.map((name,i)=>({id:"asset-"+i,kind:"character",name,portraitVersionId:"v-"+i,
        versions:[{id:"v-"+i,version:1,status:"draft",references:[{role:"character-identity",imageId:images[i].id}]}]}))}}});
    const text="林舟站在左边。阿云坐在右边。";
    const raw="画面｜第 1 张："+text;
    const chapter=await insertChapter({storyId:story.id,userId,content:{title:"渡口",layout:null,blocks:{
      body:"码头\n"+raw,writingStyle:[{id:"shot",format:"shot",parentId:null,collapsed:false},{id:"pic",format:"text",parentId:"shot",collapsed:false}],
      blockIds:["shot","pic"],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
    const scope={storyId:story.id,chapterId:chapter.id,moduleId:"pic"};
    const basis=await caller.bookModuleVisualBasis(scope);
    expect(basis?.characterPictures?.map(p=>p.name)).toEqual(names.slice(0,2));
    const gpt=provider==="gpt-image";
    const req={storyId:story.id,mode:"final" as const,imageProvider:provider,prompt:text,
      ...(gpt?{gptImageModel:"gpt-image-2" as const}:{}),
      costConfirmation:{accepted:true as const,estimatedCny:(gpt?estimateStoryboardMaskedEditCost():estimateStoryboardImageCost(true)).estimatedCny},
      moduleTarget:{...scope,expectedText:raw,shotPicture:true as const,requestId:crypto.randomUUID(),basisHash:basis!.fingerprint,
        ...(multi ? {sceneReferenceImageIds:scenes.map(i=>i.id)} : {}),
        ...(gpt?{gptCharacterImageIds:images.slice(0,multi?1:2).map(i=>i.id)}:{mjGateways:"legnext-only" as const,useCharacterReference:true,characterImageId:images[1].id})}};
    if (!gpt) legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/duet.png"});
    expect(await caller.generateForMobile(req)).toMatchObject({status:"ok"});
    if(gpt && multi) {
      expect(imageGenMocks.editImage).toHaveBeenCalledWith(scenes[0].imageUrl,expect.stringContaining("图3是「林舟」的人物造型"),
        expect.objectContaining({referenceContextImageUrls:[scenes[1].imageUrl,images[0].imageUrl,style.imageUrl],requireInputImage:true}));
    } else if(gpt) {
      expect(imageGenMocks.editImage).toHaveBeenCalledWith(images[0].imageUrl,expect.stringContaining("图1是「林舟」的人物造型，图2是「阿云」的人物造型"),
        expect.objectContaining({referenceContextImageUrls:[images[1].imageUrl,style.imageUrl],requireInputImage:true}));
    } else {
      const [, , options]=legnextMocks.generateLegnextImage.mock.lastCall!;
      expect(options).toMatchObject({characterRef:images[1].imageUrl,styleRef:style.imageUrl});
      if (multi) expect(options).toMatchObject({referenceImageUrl:scenes[0].imageUrl,referenceContextImageUrls:[scenes[1].imageUrl]});
      else expect(options).not.toHaveProperty("referenceImageUrl");
    }
  });
  it.each(["midjourney","gpt-image"] as const)("passes the approved manuscript images with their own uses and the chat frame to %s", async provider => {
    const userId = provider === "midjourney" ? 54781 : 54782;
    const caller = appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const { createStory, updateStory } = await import("./repositories/stories");
    const { insertChapter } = await import("./repositories/chapters");
    const { bookImageText } = await import("../shared/bookImageBlock");
    const story = await createStory({userId,title:"月台",body:{}});
    const picture = (name:string) => createGeneratedImage({storyId:story.id,userId,imageUrl:"https://storage.example/"+name+".jpg",isCurrent:false});
    const paint = await picture("paper"), style = await picture("swatch"), station = await picture("station"), portrait = await picture("portrait"), unrelated = await picture("boat");
    const raw = "画面：阿云在站台尽头等车。";
    const pages = [["候车厅","画面：候车厅的长椅。",bookImageText(station.imageUrl)],["人像","画面：阿云站在白墙前。",bookImageText(portrait.imageUrl)],
      ["水面","画面：帆船。",bookImageText(unrelated.imageUrl)],["到站",raw]];
    const chapter = await insertChapter({storyId:story.id,userId,content:{title:"早班",layout:null,blocks:{
      body:pages.flat().join("\n"),writingStyle:pages.flatMap((lines,i)=>lines.map((_,j)=>({id:i+"-"+j,format:j?"text" as const:"shot" as const,parentId:j?i+"-0":null,collapsed:false}))),
      blockIds:[],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
    await updateStory(story.id,userId,{body:{characters:[{name:"阿云"}],artDirection:{recipe:{version:1,system:{name:"墨线",confirmedAt:1,filmStyleImageId:style.id,referenceImageIds:[style.id,paint.id]}}}}});
    const scope={storyId:story.id,chapterId:chapter.id,moduleId:"3-1"};
    const before=await caller.bookModuleVisualBasis(scope);
    expect(before?.aspectRatio).toBe("1:1");
    await caller.setBookImageFrame({storyId:story.id,chapterId:chapter.id,shotNo:4,ratio:"3:2"});
    const basis=await caller.bookModuleVisualBasis(scope);
    expect(basis?.aspectRatio).toBe("3:2");
    expect((await caller.bookModuleVisualBasis({...scope,moduleId:"1-1"}))?.aspectRatio).toBe("1:1");
    expect(basis?.relatedPictures.map(p=>[p.imageId,p.use])).toEqual([[portrait.id,"阿云可辨认的相貌和装束"],[station.id,"车站的建筑和材质"],[paint.id,"笔触、材质和色块，不沿用内容、文字或边框"]]);
    expect(basis?.continuityPictures.map(p=>p.imageId)).toEqual([unrelated.id,portrait.id,station.id]);
    expect((await caller.bookModuleVisualBasis({...scope,moduleId:"0-1"}))?.continuityPictures).toEqual([]);
    const generate=(ids:number[],hash=basis!.fingerprint,continuityImageIds?:number[],previousTaskId?:string)=>caller.generateForMobile({storyId:story.id,prompt:raw,mode:"final",imageProvider:provider,
      ...(provider==="gpt-image"?{gptImageModel:"gpt-image-2" as const}:{}),
      costConfirmation:{accepted:true,estimatedCny:provider==="midjourney"?estimateStoryboardImageCost().estimatedCny:estimateStoryboardMaskedEditCost().estimatedCny},
      moduleTarget:{...scope,expectedText:raw,requestId:crypto.randomUUID(),shotPicture:true,basisHash:hash,relatedImageIds:ids,continuityImageIds,previousTaskId}});
    vi.clearAllMocks();
    expect(await generate([station.id],before!.fingerprint)).toMatchObject({status:"error"});
    expect(await generate([unrelated.id])).toMatchObject({status:"error"});
    expect(await generate([],basis!.fingerprint,[style.id])).toMatchObject({status:"error"});
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
    if(provider==="midjourney")legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/done.jpg"});
    expect(await generate([station.id,portrait.id,paint.id])).toMatchObject({status:"ok"});
    if(provider==="midjourney") {
      const [prompt,,opts]=legnextMocks.generateLegnextImage.mock.calls[0];
      expect(prompt).toContain("阿云在站台尽头等车");
      expect(prompt).not.toContain("内容参考只用于");
      expect(opts).toMatchObject({aspectRatio:"3:2",styleRef:style.imageUrl,additionalStyleRefs:[paint.imageUrl]});
      expect(opts.referenceImageUrl).toBeUndefined();
      expect(opts.referenceContextImageUrls).toBeUndefined();
    } else expect(imageGenMocks.editImage).toHaveBeenCalledWith(portrait.imageUrl,expect.stringContaining("内容参考之后的2张仅取笔触"),
      expect.objectContaining({aspectRatio:"3:2",referenceContextImageUrls:[station.imageUrl,paint.imageUrl,style.imageUrl]}));
    if (provider === "midjourney") legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/next.jpg"});
    const previous = await caller.bookModuleImageTask(scope);
    expect(await generate([],basis!.fingerprint,[unrelated.id,station.id],previous!.id)).toMatchObject({status:"ok"});
    if (provider === "midjourney") {
      const opts = legnextMocks.generateLegnextImage.mock.calls.at(-1)![2];
      expect(opts).toMatchObject({styleRef:style.imageUrl,additionalStyleRefs:[paint.imageUrl,unrelated.imageUrl,station.imageUrl]});
      expect(opts.referenceImageUrl).toBeUndefined();
    } else expect(imageGenMocks.editImage).toHaveBeenLastCalledWith(unrelated.imageUrl,expect.stringContaining("图2是此前已确认的画面"),
      expect.objectContaining({referenceContextImageUrls:[station.imageUrl,style.imageUrl]}));
    const replacement = await picture("new-boat");
    expect(basis?.continuityPictures.some(p=>p.imageId===replacement.id)).toBe(false);
    const {saveChapterContent} = await import("./repositories/chapters");
    await saveChapterContent({id:chapter.id,userId,expectedVersion:chapter.version,reason:"换用新的画面",
      content:{blocks:{...chapter.blocks,body:chapter.blocks.body.replace(bookImageText(unrelated.imageUrl),bookImageText(replacement.imageUrl))}}});
    const next = await caller.bookModuleVisualBasis(scope);
    expect(next?.continuityPictures.map(p=>p.imageId)).toEqual([replacement.id,portrait.id,station.id]);
    expect(next?.fingerprint).not.toEqual(basis?.fingerprint);
  });
  it("keeps unavailable material crops in the description and the adopted tone in the style reference", async ({onTestFinished}) => {
    const userId=54990;
    const copies=await import("./services/previewCoverCopy");
    const sketchUrl="https://files.example.com/pose.jpg";
    const sketch=vi.spyOn(copies,"prepareBookSupportSketchUrl").mockResolvedValue(sketchUrl);
    onTestFinished(()=>sketch.mockRestore());
    const caller=appRouter.createCaller(createAuthContext(userId)).storyAgent;
    const {createStory,updateStory}=await import("./repositories/stories");
    const {insertChapter}=await import("./repositories/chapters");
    const {bookImageText}=await import("../shared/bookImageBlock");
    const story=await createStory({userId,title:"驿站",body:{}});
    const picture=(name:string)=>createGeneratedImage({storyId:story.id,userId,imageUrl:"https://storage.example/"+name+".jpg",isCurrent:false,
      ...(name === "brick" && {prompt:"纸本插画 --s 27 --c 8"})});
    const [wall,flag,outfit,future,swatch]=await Promise.all(["brick","flag","uniform","later","paper"].map(picture));
    const raw="画面：北城墙下接应的人伸出双手，托住第一批送下来的木箱。";
    const pages=[["墙下","画面：北城墙下，驿卒静候。",bookImageText(wall.imageUrl)],
      ["垛口","画面：城角的垛口，管事举起白布。",bookImageText(flag.imageUrl)],["接应",raw,"视频：箱底碰到手掌时停住。","台词：送件人用绳子，从城墙上送下来三只木箱。"],
      ["下降","画面：绳子贴着砖面慢慢往下走。","台词：送件人用绳子，从城墙上送下来三只木箱。"],
      ["后来","画面：北城墙下，驿卒换上了新制服。",bookImageText(future.imageUrl)]];
    const chapter=await insertChapter({storyId:story.id,userId,content:{title:"驿站",layout:null,blocks:{
      body:pages.flat().join("\n"),writingStyle:pages.flatMap((lines,i)=>lines.map((_,j)=>({id:i+"-"+j,format:j?"text" as const:"shot" as const,parentId:j?i+"-0":null,collapsed:false}))),
      blockIds:[],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
    await updateStory(story.id,userId,{body:{characters:[{name:"驿卒",confirmedAt:1,oneLiner:"靛蓝短袄",outfitReference:{imageId:outfit.id,offset:0}},{name:"管事"}],
      artDirection:{recipe:{version:1,system:{name:"墨绘",confirmedAt:1,filmStyleImageId:swatch.id}}}}});
    const scope={storyId:story.id,chapterId:chapter.id,moduleId:"2-1"};
    const basis=await caller.bookModuleVisualBasis(scope);
    expect(basis?.matchedReferenceIds).toEqual([wall.id,outfit.id]);
    expect(basis?.adoptedStyleImageId).toBe(wall.id);
    expect(basis).toMatchObject({aspectRatio:"1:1",canvasSourceImageId:flag.id,canvas:{width:16,height:16}});
    const widePreview=await caller.bookPicturePrompt({...scope,description:raw+"画幅 3:2。"});
    expect(widePreview.aspectRatio).toBe("3:2");
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/new-figure.jpg"});
    const response=await caller.generateForMobile({storyId:story.id,prompt:raw,mode:"final",imageProvider:"midjourney",
      costConfirmation:{accepted:true,estimatedCny:estimateStoryboardImageCost().estimatedCny},
      moduleTarget:{...scope,requestId:crypto.randomUUID(),expectedText:raw,shotPicture:true,naturalFrame:true,
        basisHash:basis!.fingerprint,relatedImageIds:basis!.matchedReferenceIds,continuityImageIds:[flag.id]}});
    expect(response.status).toBe("ok");
    const [prompt,,options]=legnextMocks.generateLegnextImage.mock.calls.at(-1)!;
    expect(options).toMatchObject({styleRef:swatch.imageUrl,additionalStyleRefs:[flag.imageUrl]});
    expect(options.referenceImageUrl).toBe(sketchUrl);
    expect(sketch).toHaveBeenCalledTimes(1);
    expect(options.referenceContextImageUrls).toBeUndefined();
    expect(prompt).toContain("城墙的砖石");
    expect(options.aspectRatio).toBe("1:1");
    expect((await caller.bookModuleVisualBasis(scope))?.canvasSourceImageId).toBe(flag.id);
    expect(prompt).toContain("箱底与手掌");
    expect(prompt.match(/--stylize 27 --chaos 8/g)).toHaveLength(1);
    expect(prompt).toContain("50 mm");
    expect(prompt).toContain("靛蓝短袄");
    expect(prompt).not.toContain("管事");
    const insertScope={...scope,moduleId:"3-1"};
    const insert=await caller.bookModuleVisualBasis(insertScope);
    expect(insert?.frameParameters).toMatchObject({stylize:27,chaos:8,sourceImageId:wall.id});
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/new-crate.jpg"});
    const insertResponse=await caller.generateForMobile({storyId:story.id,prompt:pages[3][1],mode:"final",imageProvider:"midjourney",
      costConfirmation:{accepted:true,estimatedCny:estimateStoryboardImageCost().estimatedCny},
      moduleTarget:{...insertScope,requestId:crypto.randomUUID(),expectedText:pages[3][1],shotPicture:true,naturalFrame:true,
        basisHash:insert!.fingerprint,relatedImageIds:insert!.matchedReferenceIds,continuityImageIds:[flag.id]}});
    expect(insertResponse.status).toBe("ok");
    const [insertPrompt,,insertOptions]=legnextMocks.generateLegnextImage.mock.calls.at(-1)!;
    expect(insertOptions).toMatchObject({imageWeight:0.25,aspectRatio:"1:1",referenceImageUrl:wall.imageUrl,additionalStyleRefs:[flag.imageUrl]});
    expect(insertPrompt).toContain("wooden crate suspended midair");
    expect(insertPrompt).toContain("--stylize 27 --chaos 8");

    for (const scene of [flag,wall]) {
      const current = await caller.bookModuleVisualBasis(insertScope);
      const previous = await caller.bookModuleImageTask(insertScope);
      legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"https://storage.example/another-frame.jpg"});
      const result = await caller.generateForMobile({storyId:story.id,prompt:pages[3][1],mode:"final",imageProvider:"midjourney",
        costConfirmation:{accepted:true,estimatedCny:estimateStoryboardImageCost().estimatedCny},
        moduleTarget:{...insertScope,requestId:crypto.randomUUID(),previousTaskId:previous!.id,expectedText:pages[3][1],
          shotPicture:true,naturalFrame:true,basisHash:current!.fingerprint,sceneReferenceImageIds:[scene.id],
          continuityImageIds:[current!.adoptedStyleImageId!],omitFilmStyleImage:true}});
      expect(result.status).toBe("ok");
      const options=legnextMocks.generateLegnextImage.mock.calls.at(-1)![2];
      expect(options).toMatchObject({referenceImageUrl:scene.imageUrl,additionalStyleRefs:[wall.imageUrl]});
      expect(options.styleRef).toBeUndefined();
      const saved=await caller.bookModuleImageTask(insertScope);
      expect(saved!.creation?.rendering?.adoptedStyleImageId).toBe(wall.id);
      expect(saved!.id).not.toBe(previous!.id);
    }
  });
  it("persists module image results and replays through the recovery API without another generation", async () => {
    const { createStory } = await import("./repositories/stories");
    const { insertChapter } = await import("./repositories/chapters");
    const userId = 4968;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "模块恢复接口", body: {} });
    const chapter = await insertChapter({ storyId: story.id, userId, content: {
      title: "纸船", layout: null, blocks: { body: "纸船", writingStyle: [{ id: "module-1", format: "text", lineCount: 1 }], blockIds: ["module-1"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
    } });
    const { saveCreationEmotion } = await import("./services/creationEmotion");
    await saveCreationEmotion({ storyId: story.id, userId, expectedRevision: 0, scope: { kind: "story" }, intent: { raw: "温暖怀念" } });
    await saveCreationEmotion({ storyId: story.id, userId, expectedRevision: 1, scope: { kind: "chapter", id: String(chapter.id) }, intent: { raw: "最后释然平静" } });
    const scope = { storyId: story.id, chapterId: chapter.id, moduleId: "module-1" };
    legnextMocks.generateLegnextImage.mockImplementationOnce(async (...args: any[]) => {
      await args[1]("legnext:module-router-task");
      return { status: "error", message: "仍在生成", providerTaskId: "legnext:module-router-task" } as any;
    });
    const result = await caller.storyAgent.generateForMobile({ storyId: story.id, mode: "final", imageProvider: "midjourney", prompt: "纸船", moduleTarget: { chapterId: chapter.id, moduleId: "module-1", expectedText: "纸船", requestId: crypto.randomUUID() } });
    expect(result.status).toBe("error");
    expect(legnextMocks.generateLegnextImage.mock.calls[0][0]).toContain("最后释然平静");
    expect(legnextMocks.generateLegnextImage.mock.calls[0][0]).toContain("温暖怀念");
    await saveCreationEmotion({ storyId: story.id, userId, expectedRevision: 2, scope: { kind: "chapter", id: String(chapter.id) }, intent: { raw: "压抑不安" } });
    expect(await caller.storyAgent.bookModuleImageTask(scope)).toMatchObject({ status: "accepted", providerTaskId: "legnext:module-router-task" });
    legnextMocks.resumeLegnextImage.mockResolvedValueOnce({ status: "ok", imageUrl: "https://storage.example/module.png", imageKey: "module.png" });
    expect(await caller.storyAgent.recoverBookModuleImage(scope)).toMatchObject({ status: "ok" });
    expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
    expect(await getStoryGeneratedImages(story.id, userId)).toHaveLength(1);
    await expect(appRouter.createCaller(createAuthContext(userId + 1)).storyAgent.recoverBookModuleImage(scope)).rejects.toThrow();
  });
  it("routes storyboard image requests to Legnext and replays the same request without 302", async () => {
    const { createStory } = await import("./repositories/stories");
    const userId = 4971;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "分镜供应商", body: { shots: [{ shotNo: 1, stableShotId: "legnext-shot", subject: "paper boat" }] } });
    legnextMocks.generateLegnextImage.mockImplementationOnce(async (_prompt: string, accepted: (id: string) => Promise<void>, options: any) => {
      expect(options.aspectRatio).toBe("16:9");
      await accepted("legnext:storyboard-task");
      return { status: "ok", imageUrl: "/api/images/shot.png", candidates: [{ imageUrl: "/api/images/shot.png", imageKey: "shot.png" }] };
    });
    const input = { storyId: story.id, shotNo: 1, imageProvider: "midjourney" as const, prompt: "paper boat", shotImageRequestId: crypto.randomUUID(), autoSelect: false };
    const result = await caller.storyAgent.generateForMobile(input);
    expect(result.status).toBe("ok");
    expect(await caller.storyAgent.generateForMobile(input)).toMatchObject({ status: "ok" });
    expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
  });
  it("renders stored art preview briefs only, quotes before claiming, and keeps results unassigned", async () => {
    const { createStory, getStoryById } = await import("./repositories/stories");
    const { planArtPreviews } = await import("./services/artPreview");
    const userId = 4975;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "preview", body: { shots: [{ shotNo: 1, stableShotId: "preview-shot", subject: "obsolete room", action: "obsolete action", promptDraft: "obsolete watercolor", publishingVideo: { groupId: "group", draftShotId: "draft" } }] } });
    const reference = await createGeneratedImage({ storyId: story.id, userId, imageUrl: "https://storage.example/baseline.png", prompt: "reference", isCurrent: false });
    creationAgentMocks.runJsonAgent.mockResolvedValueOnce({ parsed: { shots: [{ stableShotId: "preview-shot", brief: "colorful precise particles spread from a teacup", adaptation: "沿用细腻色彩，以延伸呈现连接" }] } });
    const batch = await planArtPreviews({ storyId: story.id, userId, editorName: "Author", instruction: "生成示意图", adjustment: "retain the dry paper texture", imageId: reference.id, operationToken: crypto.randomUUID() });
    const serverBeforeSave = (await getStoryById(story.id, userId))!.body as Record<string, unknown>;
    await caller.storyAgent.storyUpsert({ id: story.id, title: "preview", body: { shots: serverBeforeSave.shots, artPreviewBatches: [] }, baseRevision: serverBeforeSave._revision as number });
    await caller.storyAgent.storyUpsert({ id: story.id, title: "preview renamed" });
    expect((await getStoryById(story.id, userId))?.body).toMatchObject({ artPreviewBatches: [expect.objectContaining({ id: batch.id })] });
    const input = { storyId: story.id, shotNo: 1, previewBatchId: batch.id, prompt: "forged room", imageProvider: "gpt-image" as const, autoSelect: true };
    expect(await caller.storyAgent.generateForMobile(input)).toMatchObject({ status: "error" });
    expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
    expect((await getStoryById(story.id, userId))?.body).not.toHaveProperty("storyboardImageTasks");
    legnextMocks.generateLegnextImage.mockImplementationOnce(async (_prompt: string, accepted: (id: string) => Promise<void>) => {
      await accepted("legnext:preview-receipt");
      return { status: "ok", imageUrl: "https://storage.example/preview.png", candidates: [{ imageUrl: "https://storage.example/preview.png", imageKey: "preview.png" }] };
    });
    const paidInput = { ...input, costConfirmation: { accepted: true, estimatedCny: 0.68 } };
    expect(await caller.storyAgent.generateForMobile(paidInput)).toMatchObject({ status: "ok" });
    expect(await caller.storyAgent.generateForMobile(paidInput)).toMatchObject({ status: "ok" });
    expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
    const [prompt,,options] = legnextMocks.generateLegnextImage.mock.calls[0];
    expect(prompt).toContain("colorful precise particles");
    expect(prompt).toContain("retain the dry paper texture");
    expect(prompt).not.toContain("obsolete"); expect(prompt).not.toContain("forged room");
    expect(options.referenceImageUrl).toBeUndefined();
    expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
    const images = await getStoryGeneratedImages(story.id, userId);
    expect(images.find(i => i.imageKey === "preview.png")).toMatchObject({ shotIdentity: null, shotNo: null, isCurrent: false });
  });
  it("keeps the user's faithful reference brief through the real gate and Legnext route", async () => {
    const {createStory}=await import("./repositories/stories");
    const userId=4972;
    const caller=appRouter.createCaller(createAuthContext(userId));
    const story=await createStory({userId,title:"原图优先",body:{shots:[{shotNo:1,stableShotId:"faithful-shot",subject:"茶壶"}]}});
    const reference=await createGeneratedImage({storyId:story.id,userId,shotNo:null,shotIdentity:null,imageUrl:"https://storage.example/original.png",imageKey:"original.png",prompt:"原图",generationType:"upload",isCurrent:false});
    const instruction="保留茶壶形状和聊天框位置，和参考图一模一样";
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"error",message:"test stops before submission"});
    await caller.storyAgent.generateForMobile({storyId:story.id,shotNo:1,imageProvider:"midjourney",prompt:"old invented cinematic style",explicitInstruction:instruction,shotImageRequestId:crypto.randomUUID(),renderReferences:{imageIds:[reference.id],assets:{}},costConfirmation:{accepted:true,estimatedCny:0.68}});
    expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
    expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
    const [prompt,,options]=legnextMocks.generateLegnextImage.mock.calls[0];
    expect(prompt).toContain(instruction);
    expect(prompt).toContain("原图优先");
    expect(prompt).not.toContain("风格化硬约束");
    expect(prompt).not.toContain("静态图片无字硬约束");
    expect(options.referenceImageUrl).toBe(reference.imageUrl);
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
  });
  it("renders a confirmed book shot from its current brief without inventing a cinematic scene", async () => {
    const { createStory } = await import("./repositories/stories");
    const userId = 4973;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "产品发布片", body: {
      shots: [
        { shotNo: 1, stableShotId: "book-1", subject: "茶壶和对话框", action: "镜头拉远至完整界面" },
        { shotNo: 2, stableShotId: "book-2", subject: "对话框", action: "一句话淡入", promptDraft: "保留网页手绘线条与暖白色背景", styleRef: "故事级封面风格参考（如有）",
          publishingVideo: { groupId: "publishing-group-v1-preview-current", draftShotId: "draft-2" } },
      ],
      bookVideoRecords: [
        { status: "adopted", versionId: "v1", preview: { previewId: "preview-current" }, brief: { purpose: "展示创作工具", tone: "温柔真挚" } },
        { status: "proposed", versionId: "v1", preview: { previewId: "preview-future" }, brief: { tone: "霓虹科幻" } },
      ],
    } });
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "error", message: "test stops before submission" });
    await caller.storyAgent.generateForMobile({ storyId: story.id, shotNo: 2, imageProvider: "midjourney",
      prompt: "untrusted cached dark cinematic prompt", explicitInstruction: "图片要求：保留网页手绘线条与暖白色背景。字幕：「纸船邮局」。", shotImageRequestId: crypto.randomUUID(),
      renderReferences: { imageIds: [], assets: {} }, costConfirmation: { accepted: true, estimatedCny: 0.68 } });
    expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
    const [prompt] = legnextMocks.generateLegnextImage.mock.calls[0];
    expect(prompt).not.toContain("展示创作工具");
    expect(prompt).not.toContain("茶壶和对话框");
    expect(prompt).toContain("保留网页手绘线条与暖白色背景");
    expect(prompt).not.toContain("cached dark");
    expect(prompt).not.toContain("no UI");
    expect(prompt).not.toContain("cinematic camera frame");
    expect(prompt).toContain("对话框");
    expect(prompt).not.toContain("霓虹科幻");
    expect(prompt).not.toContain("纸船邮局");
    expect(prompt).not.toContain("故事级封面风格参考（如有）");
    expect(prompt).not.toContain("【艺术跃迁】");
    expect(prompt).toContain("无字画面");
    expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
  });
  it("uses a confirmed conversation art system for an ordinary shot without a second art rewrite", async () => {
    const { createStory } = await import("./repositories/stories");
    const userId = 4975;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "Any story", body: {
      shots: [{ shotNo: 1, stableShotId: "art-system-shot", subject: "茶壶", promptDraft: "茶壶近景" }],
      artDirection: { recipe: { version: 4, updatedAt: 100, style: ["ink wash"], system: { name: "Ink world", confirmedAt: 100,
        englishPrompt: "Delicate ink wash on fibrous paper.", objectRules: ["retain teapot outline"], continuityRules: ["keep grain"] } } },
    } });
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "error", message: "test stops before submission" });
    await caller.storyAgent.generateForMobile({ storyId: story.id, shotNo: 1, imageProvider: "midjourney", prompt: "cached cinematic prompt",
      explicitInstruction: "茶壶近景", shotImageRequestId: crypto.randomUUID(), renderReferences: { imageIds: [], assets: {} }, costConfirmation: { accepted: true, estimatedCny: 0.68 } });
    const [prompt] = legnextMocks.generateLegnextImage.mock.calls[0];
    expect(prompt).not.toMatch(/【|美术体系 V4|无字硬约束|annotation|labels/); expect(prompt).toContain("Delicate ink wash"); expect(prompt).toContain("茶壶近景");
    expect(prompt).not.toContain("cached cinematic"); expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
  });
  it("uses an explicitly selected uploaded swatch for style without sending it as a prompt image", async () => {
    const { createStory } = await import("./repositories/stories");
    const userId = 4974;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "手绘产品片", body: { shots: [
      { shotNo: 2, stableShotId: "continuity-2", subject: "对话框", promptDraft: "沿用物体和色调，当前句子淡入",
        publishingVideo: { groupId: "confirmed-group", draftShotId: "draft-2" } },
    ] } });
    const reference = await createGeneratedImage({ storyId: story.id, userId, shotNo: null, shotIdentity: null,
      imageUrl: "https://storage.example/established.png", imageKey: "established.png", prompt: "已确定", generationType: "upload", isCurrent: false });
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "error", message: "test stops before submission" });
    await caller.storyAgent.generateForMobile({ storyId: story.id, shotNo: 2, imageProvider: "midjourney", prompt: "old prompt",
      explicitInstruction: "沿用物体和色调，当前句子淡入", shotImageRequestId: crypto.randomUUID(),
      renderReferences: { imageIds: [reference.id], imagePurpose: "scene-style", assets: {} }, costConfirmation: { accepted: true, estimatedCny: 0.68 } });
    const [prompt,, options] = legnextMocks.generateLegnextImage.mock.calls[0];
    expect(options.referenceImageUrl).toBeUndefined();
    expect(options.styleRef).toBe(reference.imageUrl);
    expect(prompt).toContain("对话框");
    expect(prompt).not.toContain("已确定画面的连续性");
    expect(prompt).not.toContain("【修改边界】");
    expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
  });
  it("renders a composed description with its selected image order and no stale shot facts", async () => {
    const { createStory } = await import("./repositories/stories");
    const userId = 4977;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await createStory({ userId, title: "Composer test", body: { shots: [
      { shotNo: 1, stableShotId: "compose-1", subject: "旧人物", location: "旧城堡", promptDraft: "旧茶壶" },
      { shotNo: 2, stableShotId: "compose-2", subject: "相邻的旧飞机" },
    ] } });
    const images = await Promise.all([1,2].map(i => createGeneratedImage({ storyId: story.id, userId,
      imageUrl: `https://storage.example/compose-${i}.png`, prompt: "owned test", isCurrent: false })));
    const assets = await import("./services/imageAssets");
    const read = vi.spyOn(assets, "materializeImageInput").mockResolvedValue(await sourceImageFixture("owned"));
    legnextMocks.generateLegnextImage.mockResolvedValue({status:"error",message:"test stops before submission"});
    const request = { storyId: story.id, shotNo: 1, imageProvider: "midjourney" as const, prompt: "旧缓存画面", explicitInstruction: "取图1的花，放在图2的海边。",
      renderReferences: { imageIds: [images[1].id, images[0].id], assets: {}, instructionMode: "composed" as const }, costConfirmation: { accepted: true as const, estimatedCny: 0.68 } };
    try {
      await caller.storyAgent.generateForMobile({ ...request, shotImageRequestId: crypto.randomUUID() });
      expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
      const [prompt,, options] = legnextMocks.generateLegnextImage.mock.calls[0];
      expect(prompt).toContain("取图1的花，放在图2的海边");
      expect(prompt).not.toMatch(/旧人物|旧城堡|旧茶壶|旧飞机|旧缓存/);
      expect(options.referenceImageUrl).toBe(images[1].imageUrl);
      expect(options.referenceContextImageUrls).toEqual([images[0].imageUrl]);
      expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
      legnextMocks.generateLegnextImage.mockClear();
      await expect(caller.storyAgent.generateForMobile({...request,shotImageRequestId:crypto.randomUUID(),explicitInstruction:"long ".repeat(800)})).rejects.toThrow();
      expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
      const foreign = await createGeneratedImage({storyId:story.id,userId:userId+1,imageUrl:"https://storage.example/foreign.png",isCurrent:false});
      expect(await caller.storyAgent.generateForMobile({...request,shotImageRequestId:crypto.randomUUID(),renderReferences:{...request.renderReferences,imageIds:[foreign.id]}})).toMatchObject({status:"error"});
      expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
    } finally { read.mockRestore(); }
  });

  it("keeps an independent film style only in sref when all shot references are removed", async () => {
    const { createStory, updateStory } = await import("./repositories/stories");
    const userId = 4976;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const body = { shots: [{ shotNo: 1, stableShotId: "film-style-shot", subject: "纸船", promptDraft: "纸船漂过石桥" }] };
    const story = await createStory({ userId, title: "Film style test", body });
    const style = await createGeneratedImage({ storyId: story.id, userId, imageUrl: "https://storage.example/film-style.png", prompt: "style", isCurrent: false });
    await updateStory(story.id, userId, { body: { ...body, artDirection: { recipe: { version: 4, system: { name: "Ink", confirmedAt: 1,
      englishPrompt: "Ink contours and ochre washes.", filmStyleImageId: style.id } } } } });
    const assets = await import("./services/imageAssets");
    const wechat = await import("./services/wechatVideoImage");
    const read = vi.spyOn(assets, "materializeImageInput").mockResolvedValue(await sourceImageFixture("owned"));
    const provider = vi.spyOn(wechat, "wechatProviderReference").mockResolvedValue("https://private.test/signed-style");
    legnextMocks.generateLegnextImage.mockResolvedValue({status:"error",message:"test stops before submission"});
    const request = { storyId: story.id, shotNo: 1, imageProvider: "midjourney" as const, prompt: "纸船漂过石桥", explicitInstruction: "纸船漂过石桥",
      renderReferences: { imageIds: [] as number[], assets: {}, filmStyleVersion: 4 }, costConfirmation: { accepted: true as const, estimatedCny: 0.68 } };
    try {
      await caller.storyAgent.generateForMobile({ ...request, shotImageRequestId: crypto.randomUUID() });
      expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
      const [prompt,, options] = legnextMocks.generateLegnextImage.mock.calls[0];
      expect(options.styleRef).toBe("https://storage.example/film-style.png");
      expect(options.referenceImageUrl).toBeUndefined(); expect(options.characterRef).toBeUndefined();
      expect(options.referenceContextImageUrls).toEqual([]);
      expect(prompt).toContain("纸船漂过石桥");
      expect(prompt).toContain("--no text, lettering, typography, captions, borders, frames");
      expect(read).not.toHaveBeenCalled();
      legnextMocks.generateLegnextImage.mockClear();
      const stale = await caller.storyAgent.generateForMobile({ ...request, shotImageRequestId: crypto.randomUUID(), renderReferences: { ...request.renderReferences, filmStyleVersion: 3 } });
      expect(stale).toMatchObject({ status: "error", error: expect.stringContaining("已更新") });
      expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
      // Image revision retains its own source; independent film style must not leak into editing.
      imageGenMocks.editImage.mockClear();
      await caller.storyAgent.generateForMobile({ ...request, referenceRevision: true,
        renderReferences: { imageIds: [style.id], assets: {}, filmStyleVersion: 0 } });
      expect(imageGenMocks.editImage).toHaveBeenCalledTimes(1);
      expect(imageGenMocks.editImage.mock.calls[0][2].styleRef).toBeUndefined();
    } finally { read.mockRestore(); provider.mockRestore(); }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    creationAgentMocks.runJsonAgent.mockReset();
    imageGenMocks.editImage.mockReset().mockResolvedValue({
      status: "ok",
      imageUrl: "https://storage.example/generated/default-edit.png",
      imageKey: "generated/default-edit.png",
    });
    imageGenMocks.toPublicImageUrl.mockImplementation(
      async (url?: string) => url
    );
    imagePromptDirectorMocks.directImagePrompt.mockImplementation(
      async input => ({
        prompt: input.fallbackPrompt,
        source: "deterministic-fallback",
        model: "test-image-director",
        analysis: null,
      })
    );
  });

  it("returns recognition as a proposal bound to the request Story/version/revision scope", async () => {
    const caller = appRouter.createCaller(createAuthContext());
    const result = await caller.storyAgent.recognizeIntent({
      history: [{ role: "user", content: "我要发给陌生人看" }],
      existingIntent: null,
      sourceScope: { storyId: 17, versionId: "v2", intentRevision: 4 },
    });

    expect(result).toMatchObject({
      purpose: "social_post",
      proposal: {
        status: "pending",
        source: { storyId: 17, versionId: "v2", intentRevision: 4 },
      },
    });
    const repeated = await caller.storyAgent.recognizeIntent({
      history: [{ role: "user", content: "我要发给陌生人看" }],
      existingIntent: null,
      sourceScope: { storyId: 17, versionId: "v2", intentRevision: 4 },
    });
    expect(repeated.proposal?.id).toBe(result.proposal?.id);
  });

  it("wraps chat with the archive Story Agent response shape", async () => {
    const caller = appRouter.createCaller(createAuthContext());
    seedProjectForTesting({ id: 7, userId: 42 });

    const result = await caller.storyAgent.chat({
      message: "今天晚上有点安静",
      history: [{ role: "user", content: "我想讲一个夜晚" }],
      existingCardCount: 1,
      projectId: 7,
    });

    expect(result).toMatchObject({
      reply: "我在，继续说。",
      configured: true,
      modelLabel: "mock-model",
      card: {
        content: "一个关于夜晚和等待的故事种子",
      },
    });
    expect(storyAgentMocks.replyFromStoryAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "今天晚上有点安静",
        existingCardCount: 1,
        projectId: 7,
      })
    );
  });

  it("passes publishing interaction mode through to the one-call chat path", async () => {
    const caller = appRouter.createCaller(createAuthContext());

    await caller.storyAgent.chat({
      message: "这是我真正想说的话",
      interactionMode: "publishing",
      confirmedIntent: {
        purpose: "social_post",
        audience: "public",
        platform: "x",
      },
    });

    expect(storyAgentMocks.replyFromStoryAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        interactionMode: "publishing",
        confirmedIntent: expect.objectContaining({ platform: "x" }),
      })
    );
  });

  it("loads inherited reference for the story owner and rejects another account before calling the model", async () => {
    const { createStory } = await import("./repositories/stories");
    const { createStoryContextSnapshot, buildInheritedStoryInput } = await import("./services/storyContextSnapshot");
    const snapshot = createStoryContextSnapshot({
      title: "原故事", logline: "甲喜欢收集贝壳", theme: null,
      arc: null, summary: null, body: {},
    }, { includeConversation: false });
    const { id } = await createStory(buildInheritedStoryInput(snapshot, 42));
    await appRouter.createCaller(createAuthContext(42)).storyAgent.chat({
      storyId: id, message: "把背景改成山里", interactionMode: "publishing",
    });
    expect(storyAgentMocks.replyFromStoryAgent).toHaveBeenCalledWith(expect.objectContaining({
      referenceContext: expect.stringContaining("甲喜欢收集贝壳"),
      message: "把背景改成山里",
    }));
    storyAgentMocks.replyFromStoryAgent.mockClear();
    await expect(appRouter.createCaller(createAuthContext(43)).storyAgent.chat({
      storyId: id, message: "读取他的背景",
    })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(storyAgentMocks.replyFromStoryAgent).not.toHaveBeenCalled();
  });

  it("uses the shared writing service in the existing chat with the visible editor and selection", async () => {
    const { createStory } = await import("./repositories/stories");
    const { id } = await createStory({ userId: 42, title: "当前文章", body: {} });
    const writingContext = { draft: "前文。选中句。后文。", cursor: 3, selection: { start: 3, end: 7 } };
    const history = [{ role: "assistant" as const, content: "上一轮回复" }];
    const result = await appRouter.createCaller(createAuthContext()).storyAgent.chat({
      storyId: id, message: "这里口语一点", history, writingContext,
    });
    expect(result.reply).toContain("只调整这一段");
    expect(writingMocks.reply).toHaveBeenCalledWith({ message: "这里口语一点", history, writingContext: { ...writingContext, fullDraft: true }, storyOwner:{storyId:id,userId:42},storyTitle: "当前文章", storyMemory: expect.stringContaining("# 当前文章 · 创作笔记") });
    expect(storyAgentMocks.replyFromStoryAgent).not.toHaveBeenCalled();
    writingMocks.reply.mockClear();
    await expect(appRouter.createCaller(createAuthContext(43)).storyAgent.chat({
      storyId: id, message: "读这篇文章", writingContext,
    })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(appRouter.createCaller(createAuthContext()).storyAgent.chat({
      message: "没有故事", writingContext,
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writingMocks.reply).not.toHaveBeenCalled();
  });

  it("wraps classification and summary procedures", async () => {
    const caller = appRouter.createCaller(createAuthContext());

    const classified = await caller.storyAgent.classify({
      cards: [{ title: "等待能力", content: "路灯下等待", emotion: "quiet" }],
      characterHint: "林",
      confirmedIntent: {
        purpose: "linkedin_job_search",
        audience: "recruiters",
        platform: "linkedin",
        tone: "克制",
        desiredEffect: "证明值得联系",
        targetRole: "产品经理",
        channel: "linkedin",
      },
      generationProfile: {
        scriptStyle: {
          id: "director-doc",
          label: "观察式",
          logline: "让事实自己说话",
          arc: "具体处境 → 做法选择 → 结果与可信度",
          treatment: "少煽情，多保留判断过程。",
        },
        artStyle: {
          id: "library:7",
          source: "library",
          title: "宋人山水",
          description: "水墨留白",
          libraryVersionId: 7,
          recipe: { colorDesign: { harmony: "analogous", valueMasses: "connected" } },
          items: [
            {
              dimension: "composition",
              content: "large negative space",
              negativeContent: "crowded frame",
            },
          ],
        },
      },
    });
    expect(classified).toMatchObject({
      logline: "一个人在夜里等到终于出发。",
      shots: [expect.objectContaining({ shotNo: 1, subject: "林" })],
    });
    expect(storyAgentMocks.synthesizeShotList).toHaveBeenCalledWith(
      expect.objectContaining({
        characterHint: "林",
        confirmedIntent: expect.objectContaining({
          purpose: "linkedin_job_search",
          targetRole: "产品经理",
        }),
        generationProfile: expect.objectContaining({
          scriptStyle: expect.objectContaining({ id: "director-doc" }),
          artStyle: expect.objectContaining({
            source: "library",
            libraryVersionId: 7,
            recipe: { colorDesign: { harmony: "analogous", valueMasses: "connected" } },
          }),
        }),
        cards: [expect.objectContaining({ title: "等待能力" })],
      })
    );
  });

  it("falls back to inline data URL when photo storage upload fails", async () => {
    storageMocks.storagePut.mockRejectedValueOnce(new Error("storage down"));
    const caller = appRouter.createCaller(createAuthContext());

    const result = await caller.storyAgent.uploadPhoto({
      base64: "aGVsbG8=",
      mimeType: "image/jpeg",
    });

    expect(result).toEqual({
      status: "ok",
      url: "data:image/jpeg;base64,aGVsbG8=",
      fallback: "inline",
    });
  });

  it("uses inline data URL for chat image input even when storage upload succeeds", async () => {
    storageMocks.storagePut.mockResolvedValueOnce({
      key: "uploads/test.jpg",
      url: "https://storage.example/test.jpg",
    });
    const caller = appRouter.createCaller(createAuthContext());

    const result = await caller.storyAgent.uploadPhoto({
      base64: "aGVsbG8=",
      mimeType: "image/jpeg",
    });

    expect(result).toEqual({
      status: "ok",
      url: "data:image/jpeg;base64,aGVsbG8=",
      storedUrl: "https://storage.example/test.jpg",
    });
  });

  it("does not recreate a trashed story when an old window autosaves", async () => {
    const caller = appRouter.createCaller(createAuthContext(9977));
    const created = await caller.storyAgent.storyUpsert({ title: "原故事" });
    expect(created).not.toBeNull();
    await caller.memorySpace.trash({ storyId: created!.id });
    await expect(caller.storyAgent.storyUpsert({ id: created!.id, title: "旧窗口保存" }))
      .rejects.toMatchObject({ code: "CONFLICT" });
    expect((await caller.storyAgent.storyList()).stories).toHaveLength(0);
    expect((await caller.memorySpace.trashList()).map(story => story.id)).toEqual([created!.id]);
    await caller.memorySpace.restore({ storyId: created!.id });
    expect((await caller.storyAgent.storyGet({ id: created!.id }))?.title).toBe("原故事");
  });

  it("creates, lists, loads, updates, and deletes stories for the current user", async () => {
    const caller = appRouter.createCaller(createAuthContext(99));

    const created = await caller.storyAgent.storyUpsert({
      title: "夜行",
      logline: "一个人终于出门。",
      theme: "行动",
      arc: "等待 -> 出发",
      projectId: 12,
      body: {
        cards: [{ id: "card-1", content: "路灯" }],
        shots: [{ shotNo: 1, subject: "林" }],
        messages: [
          {
            id: "message-1",
            role: "user",
            content: "那天晚上我终于出门了。",
            timestamp: Date.parse("2026-08-08T01:30:00.000Z"),
          },
        ],
      },
    });

    expect(created).toMatchObject({
      id: expect.any(Number),
      userId: 99,
      projectId: 12,
      title: "夜行",
      logline: "一个人终于出门。",
    });

    const listed = await caller.storyAgent.storyList();
    expect(listed.stories).toEqual([
      expect.objectContaining({
        id: created?.id,
        title: "夜行",
        cardCount: 1,
        shotCount: 1,
        activityDates: ["2026-08-08"],
      }),
    ]);

    const loaded = await caller.storyAgent.storyGet({ id: created!.id });
    expect(loaded).toMatchObject({
      id: created?.id,
      title: "夜行",
    });

    const updated = await caller.storyAgent.storyUpsert({
      id: created!.id,
      baseRevision: created!.revision,
      title: "夜行修订",
      summary: "修订后的摘要",
      body: {
        cards: [],
        shots: [],
      },
    });
    expect(updated).toMatchObject({
      id: created?.id,
      title: "夜行修订",
      summary: "修订后的摘要",
    });

    await expect(
      caller.storyAgent.storyDelete({ id: created!.id })
    ).resolves.toEqual({
      ok: true,
    });
    await expect(
      caller.storyAgent.storyGet({ id: created!.id })
    ).resolves.toBeNull();
  });

  it("returns an owned generated cover in the story list", async () => {
    const caller = appRouter.createCaller(createAuthContext(199));
    const created = await caller.storyAgent.storyUpsert({
      title: "封面故事",
      body: { cards: [], shots: [] },
    });
    const cover = await createGeneratedImage({
      storyId: created!.id,
      userId: 199,
      imageUrl: "/api/images/story-cover.jpg",
      prompt: "publishing cover",
      isCurrent: true,
    });
    const publishing = emptyPublishingDraftState();
    publishing.cover = {
      assetId: cover.id,
      sourceCoreRevision: 0,
      createdAt: Date.now(),
    };
    if (publishing.versions?.[0]) {
      publishing.versions[0].cover = publishing.cover;
    }
    await caller.storyAgent.storyUpsert({
      id: created!.id,
      baseRevision: created!.revision,
      title: "封面故事",
      body: { cards: [], shots: [], publishing },
    });

    const listed = await caller.storyAgent.storyList();
    expect(listed.stories).toContainEqual(
      expect.objectContaining({
        id: created!.id,
        coverImageUrl: "/api/images/story-cover.jpg",
      })
    );
  });

  it("renames only the story title without replacing body or sibling metadata", async () => {
    const owner = appRouter.createCaller(createAuthContext(199));
    const intruder = appRouter.createCaller(createAuthContext(200));
    const created = await owner.storyAgent.storyUpsert({
      title: "未命名故事",
      logline: "保留这一句",
      body: {
        messages: [{ id: "m1", who: "u", text: "雨夜里整理旧书" }],
        shots: [{ stableShotId: "shot-1", subject: "旧书" }],
        publishing: { activeVersionId: "v3" },
      },
    });
    if (!created) throw new Error("story creation failed");
    const beforeRename = await owner.storyAgent.storyGet({ id: created.id });

    await expect(
      intruder.storyAgent.storyRename({
        id: created.id,
        title: "不应成功",
      })
    ).resolves.toEqual({ status: "error", error: "故事不存在" });

    await expect(
      owner.storyAgent.storyRename({
        id: created.id,
        title: "  雨夜里的旧书  ",
      })
    ).resolves.toEqual({
      status: "ok",
      storyId: created.id,
      title: "雨夜里的旧书",
    });

    const renamed = await owner.storyAgent.storyGet({ id: created.id });
    expect(renamed?.body).toEqual(beforeRename?.body);
    expect(renamed).toMatchObject({
      title: "雨夜里的旧书",
      logline: "保留这一句",
      body: {
        messages: [{ id: "m1", who: "u", text: "雨夜里整理旧书" }],
        shots: [{ stableShotId: "shot-1", subject: "旧书" }],
        publishing: { activeVersionId: "v3" },
      },
    });

    const staleSave = await owner.storyAgent.storyUpsert({
      id: created.id,
      baseRevision: renamed!.revision,
      preserveTitle: true,
      title: "未命名故事",
      body: renamed!.body as Record<string, unknown>,
    });
    expect(staleSave?.title).toBe("雨夜里的旧书");
    expect(staleSave?.revision).toBe(renamed!.revision + 1);
    expect(staleSave?.body).toMatchObject({
      messages: [{ id: "m1", who: "u", text: "雨夜里整理旧书" }],
      shots: [{ stableShotId: "shot-1", subject: "旧书" }],
      publishing: { activeVersionId: "v3" },
    });
  });

  it("applies an automatic title only while the persisted story is still unnamed", async () => {
    const owner = appRouter.createCaller(createAuthContext(201));
    const intruder = appRouter.createCaller(createAuthContext(202));
    const created = await owner.storyAgent.storyUpsert({
      title: "未命名故事",
      body: {
        messages: [{ id: "m1", who: "u", text: "凌晨三点整理旧书" }],
        shots: [{ stableShotId: "shot-1", subject: "旧书" }],
      },
    });
    if (!created) throw new Error("story creation failed");

    await expect(
      intruder.storyAgent.storyAutoRename({
        id: created.id,
        suggestedTitle: "雨夜里的旧书",
      })
    ).resolves.toEqual({ status: "error", error: "故事不存在" });

    await expect(
      owner.storyAgent.storyAutoRename({
        id: created.id,
        suggestedTitle: "标题：《雨夜里的旧书》。",
      })
    ).resolves.toEqual({
      status: "ok",
      storyId: created.id,
      title: "雨夜里的旧书",
    });

    await owner.storyAgent.storyRename({
      id: created.id,
      title: "我亲自改的名字",
    });
    await expect(
      owner.storyAgent.storyAutoRename({
        id: created.id,
        suggestedTitle: "旧标签页生成的名字",
      })
    ).resolves.toEqual({
      status: "skipped",
      storyId: created.id,
      title: "我亲自改的名字",
    });

    const finalStory = await owner.storyAgent.storyGet({ id: created.id });
    expect(finalStory?.title).toBe("我亲自改的名字");
    expect(finalStory?.body).toEqual(created.body);
  });

  it("inserts a manual shot directly into the persisted story trunk", async () => {
    const caller = appRouter.createCaller(createAuthContext(105));

    const created = await caller.storyAgent.storyUpsert({
      title: "主干添加镜头",
      body: {
        cards: [],
        characters: [],
        shots: [
          {
            shotNo: 1,
            stableShotId: "shot-a",
            shotIdentity: "shot-a",
            subject: "第一镜",
          },
          {
            shotNo: 2,
            stableShotId: "shot-b",
            shotIdentity: "shot-b",
            subject: "第二镜",
          },
        ],
      },
    });

    const beforeMaterial = await caller.storyAgent.storyMaterialState({
      storyId: created!.id,
    });
    const persistedTimeline = await caller.creationAgent.updateStoryTimeline({
      storyId: created!.id,
      expectedVersion: beforeMaterial!.timeline.version,
      items: beforeMaterial!.timeline.items,
    });
    expect(persistedTimeline).toMatchObject({ status: "ok" });

    const inserted = await caller.storyAgent.insertStoryShotAfter({
      storyId: created!.id,
      stableShotId: "shot-a",
      dialogue: "承接一句话",
      timelineFrame: 45,
      visualLayer: 3,
      referencedImageId: 88,
    });

    expect(inserted).toMatchObject({
      status: "ok",
      insertedShotNo: 2,
    });

    const loaded = await caller.storyAgent.storyGet({ id: created!.id });
    const body = loaded?.body as { shots?: Array<Record<string, unknown>> };
    expect(body.shots?.map(shot => shot.shotNo)).toEqual([1, 2, 3]);
    expect(body.shots?.[1]).toMatchObject({
      subject: "新增镜头",
      dialogue: "承接一句话",
    });
    expect(body.shots?.[2]).toMatchObject({
      stableShotId: "shot-b",
      shotNo: 3,
    });
    const material = await caller.storyAgent.storyMaterialState({
      storyId: created!.id,
    });
    expect(material?.timeline.items.map(item => item.stableShotId)).toEqual([
      "shot-a",
      inserted.status === "ok" ? inserted.insertedStableShotId : "",
      "shot-b",
    ]);
    expect(material?.timeline.items.map(item => item.position)).toEqual([
      0, 1, 2,
    ]);
    expect(material?.timeline.items[1]).toMatchObject({
      timelineStartFrame: 45,
      visualLayer: 3,
      referencedImageId: 88,
    });
    expect(material?.timeline.version).toBe(2);
  });

  it("不带 baseRevision 的整包保存不能抹掉刚插入的手动镜头", async () => {
    const caller = appRouter.createCaller(createAuthContext(106));

    const staleShots = [
      {
        shotNo: 1,
        stableShotId: "shot-a",
        shotIdentity: "shot-a",
        subject: "第一镜",
      },
      {
        shotNo: 2,
        stableShotId: "shot-b",
        shotIdentity: "shot-b",
        subject: "第二镜",
      },
    ];
    const created = await caller.storyAgent.storyUpsert({
      title: "竞态回归",
      body: { cards: [], characters: [], shots: staleShots },
    });

    await caller.storyAgent.insertStoryShotAfter({
      storyId: created!.id,
      stableShotId: "shot-a",
    });

    // 老代码标签页的自动保存：整包 body、不带 baseRevision。
    // 曾被当成权威全量替换，把刚插入的手动镜头几秒内抹掉。
    await caller.storyAgent.storyUpsert({
      id: created!.id,
      body: { cards: [], characters: [], shots: staleShots },
    });

    const loaded = await caller.storyAgent.storyGet({ id: created!.id });
    const body = loaded?.body as { shots?: Array<Record<string, unknown>> };
    expect(body.shots).toHaveLength(3);
    expect(
      body.shots?.some(shot =>
        String(shot.stableShotId ?? "").startsWith("manual-")
      )
    ).toBe(true);
  });

  it("手机端保存会把 messages 与 cards 写进 story body，且更新时不抹掉原标题", async () => {
    const caller = appRouter.createCaller(createAuthContext(188));

    const created = await caller.storyAgent.storyUpsert({
      title: "手机故事",
      body: {
        cards: [
          {
            id: "card-mobile-1",
            title: "晚风",
            content: "晚风里的一句停顿",
            emotion: "quiet",
            sensoryDetails: [],
            createdAt: 100,
          },
        ],
        characters: [],
        shots: [],
        messages: [
          {
            id: "u-1",
            role: "user",
            content: "我今天在路边站了一会儿",
            timestamp: 123,
          },
          {
            id: "a-1",
            role: "assistant",
            content: "我听见这个停顿了。",
            timestamp: 124,
            suggestImage: true,
            imagePrompt: "夜色路边，微风，安静停顿",
          },
        ],
      },
    });

    const loaded = await caller.storyAgent.storyGet({ id: created!.id });
    const body = loaded?.body as Record<string, unknown>;

    expect(loaded?.title).toBe("手机故事");
    expect(body.cards).toEqual([
      expect.objectContaining({
        id: "card-mobile-1",
        content: "晚风里的一句停顿",
      }),
    ]);
    expect(body.messages).toEqual([
      expect.objectContaining({
        role: "user",
        content: "我今天在路边站了一会儿",
        timestamp: 123,
      }),
      expect.objectContaining({
        role: "assistant",
        content: "我听见这个停顿了。",
        timestamp: 124,
      }),
    ]);

    const updated = await caller.storyAgent.storyUpsert({
      id: created!.id,
      body: {
        cards: [],
        characters: [],
        shots: [],
        messages: [
          {
            role: "user",
            content: "新手机清缓存后也能接上",
            timestamp: 125,
          },
        ],
      },
    });

    expect(updated?.title).toBe("手机故事");
    // 不带 baseRevision 的整包保存按保守合并处理（防止清缓存的设备
    // 把服务端已有进度整包冲掉），旧消息保留、新消息并入。
    const updatedBody = updated?.body as Record<string, unknown>;
    expect(updatedBody.messages).toEqual([
      expect.objectContaining({ timestamp: 123 }),
      expect.objectContaining({ timestamp: 124 }),
      expect.objectContaining({
        role: "user",
        content: "新手机清缓存后也能接上",
        timestamp: 125,
      }),
    ]);
  });

  it("旧设备保存时合并新增进度，不覆盖另一端已经写入的消息和卡片", async () => {
    const caller = appRouter.createCaller(createAuthContext(189));

    const created = await caller.storyAgent.storyUpsert({
      title: "跨端故事",
      body: {
        cards: [{ id: "card-1", content: "共同的开场", createdAt: 100 }],
        characters: [],
        shots: [],
        messages: [
          {
            id: "message-1",
            role: "user",
            content: "共同的开场",
            timestamp: 100,
          },
        ],
      },
    });
    const baseRevision = created!.revision;

    const mobileSaved = await caller.storyAgent.storyUpsert({
      id: created!.id,
      baseRevision,
      body: {
        cards: [
          { id: "card-1", content: "共同的开场", createdAt: 100 },
          { id: "card-mobile", content: "手机补充的片段", createdAt: 200 },
        ],
        characters: [],
        shots: [],
        messages: [
          {
            id: "message-1",
            role: "user",
            content: "共同的开场",
            timestamp: 100,
          },
          {
            id: "message-mobile",
            role: "assistant",
            content: "手机端继续说了一句",
            timestamp: 200,
          },
        ],
      },
    });

    const desktopSaved = await caller.storyAgent.storyUpsert({
      id: created!.id,
      baseRevision,
      body: {
        cards: [
          { id: "card-1", content: "共同的开场", createdAt: 100 },
          { id: "card-desktop", content: "电脑补充的片段", createdAt: 300 },
        ],
        characters: [],
        shots: [],
        messages: [
          {
            id: "message-1",
            role: "user",
            content: "共同的开场",
            timestamp: 100,
          },
          {
            id: "message-desktop",
            role: "assistant",
            content: "电脑端继续说了一句",
            timestamp: 300,
          },
        ],
      },
    });

    expect(mobileSaved?.syncConflict).toBe(false);
    expect(desktopSaved?.syncConflict).toBe(true);
    expect(desktopSaved?.revision).toBeGreaterThan(mobileSaved!.revision);

    const body = desktopSaved?.body as Record<string, unknown>;
    expect(body.cards).toEqual([
      expect.objectContaining({ id: "card-1" }),
      expect.objectContaining({ id: "card-mobile" }),
      expect.objectContaining({ id: "card-desktop" }),
    ]);
    expect(body.messages).toEqual([
      expect.objectContaining({ id: "message-1" }),
      expect.objectContaining({ id: "message-mobile" }),
      expect.objectContaining({ id: "message-desktop" }),
    ]);
  });

  it("setCharacterAnchor 写入 role:character 锚点，重复写会替换而非堆叠", async () => {
    const caller = appRouter.createCaller(createAuthContext(390));
    const firstUrl = "https://file.302.ai/first-hero.png";
    const secondUrl = "https://file.302.ai/second-hero.png";

    const story = await caller.storyAgent.storyUpsert({
      title: "服务端锚点故事",
      projectId: 7390,
      body: {
        cards: [],
        characters: [],
        shots: [],
        artDirection: {
          phase: "locked",
          references: [
            {
              id: "style-1",
              label: "画风",
              source: "visual-anchor",
              purpose: "aesthetic",
              selected: true,
              imageUrl: "https://file.302.ai/style.png",
            },
          ],
        },
      },
    });

    const first = await caller.storyAgent.setCharacterAnchor({
      storyId: story!.id,
      imageUrl: firstUrl,
    });
    expect(first).toMatchObject({ status: "ok", publicUrl: firstUrl });

    const second = await caller.storyAgent.setCharacterAnchor({
      storyId: story!.id,
      imageUrl: secondUrl,
    });
    expect(second).toMatchObject({ status: "ok", publicUrl: secondUrl });

    const loaded = await caller.storyAgent.storyGet({ id: story!.id });
    const body = loaded?.body as Record<string, unknown>;
    const direction = body.artDirection as {
      references?: Array<Record<string, unknown>>;
    };
    const characterRefs = (direction.references ?? []).filter(
      reference => reference.role === "character"
    );
    expect(characterRefs).toEqual([
      expect.objectContaining({ imageUrl: secondUrl, selected: true }),
    ]);
    expect(direction.references).toEqual([
      expect.objectContaining({ id: "style-1" }),
      expect.objectContaining({ role: "character", imageUrl: secondUrl }),
    ]);
  });

  it("setCharacterAnchor 会把本地图转成公网 URL 后再存", async () => {
    imageGenMocks.toPublicImageUrl.mockResolvedValueOnce(
      "https://file.302.ai/public-local.png"
    );
    const caller = appRouter.createCaller(createAuthContext(391));

    const story = await caller.storyAgent.storyUpsert({
      title: "本地锚点故事",
      projectId: 7391,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await caller.storyAgent.setCharacterAnchor({
      storyId: story!.id,
      imageUrl: "/api/images/local-hero.png",
    });

    expect(imageGenMocks.toPublicImageUrl).toHaveBeenCalledWith(
      "/api/images/local-hero.png"
    );
    expect(result).toMatchObject({
      status: "ok",
      publicUrl: "https://file.302.ai/public-local.png",
    });

    const loaded = await caller.storyAgent.storyGet({ id: story!.id });
    const body = loaded?.body as Record<string, unknown>;
    const direction = body.artDirection as {
      references?: Array<Record<string, unknown>>;
    };
    expect(direction.references).toEqual([
      expect.objectContaining({
        role: "character",
        imageUrl: "https://file.302.ai/public-local.png",
      }),
    ]);
  });

  it("setCharacterAnchor 不能写入其他用户的 story", async () => {
    const owner = appRouter.createCaller(createAuthContext(392));
    const other = appRouter.createCaller(createAuthContext(393));
    const story = await owner.storyAgent.storyUpsert({
      title: "不能越权",
      projectId: 7392,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await other.storyAgent.setCharacterAnchor({
      storyId: story!.id,
      imageUrl: "https://file.302.ai/other.png",
    });

    expect(result).toMatchObject({ status: "error" });
    const loaded = await owner.storyAgent.storyGet({ id: story!.id });
    const body = loaded?.body as Record<string, unknown>;
    expect(body.artDirection).toBeUndefined();
  });

  it("setCharacterAnchor 后 generateForMobile 能经 U3 helper 注入人物锚点", async () => {
    imagePromptDirectorMocks.directImagePrompt.mockResolvedValueOnce({
      prompt:
        "A directed cinematic frame of the protagonist walking into rain.",
      source: "302-vision",
      model: "gpt-5.4-nano-2026-03-17",
      analysis: null,
    });
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/u6-anchor.png",
      imageKey: "generated/u6-anchor.png",
    });
    const caller = appRouter.createCaller(createAuthContext(394));
    const anchorUrl = "https://file.302.ai/u6-anchor.png";

    const story = await caller.storyAgent.storyUpsert({
      title: "锚点注入故事",
      projectId: 7394,
      body: { cards: [], characters: [], shots: [] },
    });
    await caller.storyAgent.setCharacterAnchor({
      storyId: story!.id,
      imageUrl: anchorUrl,
    });

    await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "主角走进雨夜",
    });

    expect(imagePromptDirectorMocks.directImagePrompt).toHaveBeenCalledOnce();
    expect(imagePromptDirectorMocks.directImagePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        imageInput: anchorUrl,
        referencePurpose: "character",
      })
    );
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(
      anchorUrl,
      expect.stringContaining("A directed cinematic frame"),
      expect.objectContaining({
        characterRef: anchorUrl,
        characterWeight: 100,
        styleRef: anchorUrl,
      })
    );
  });

  it("故事版参考图不会绕过人物和场景连续性锚点", async () => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/storyboard-locked.png",
      imageKey: "generated/storyboard-locked.png",
    });
    const caller = appRouter.createCaller(createAuthContext(396));
    seedProjectForTesting({ id: 7396, userId: 396 });
    const story = await caller.storyAgent.storyUpsert({
      title: "故事版连续性故事",
      projectId: 7396,
      body: {
        cards: [],
        characters: [
          {
            name: "SheSelf",
            role: "主角",
            oneLiner: "短黑发、白色及地长裙",
          },
        ],
        shots: [
          {
            shotNo: 1,
            cueCode: "0201",
            subject: "SheSelf",
            action: "在黑暗中撑开自己的空间",
          },
        ],
      },
    });

    await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "SheSelf 在红黑空间中双臂发力",
      imageProvider: "midjourney",
      referenceImageUrl: "https://file.302.ai/red-black-scene.webp",
      referenceIdentityImageUrl: "https://file.302.ai/hero-white-gown.webp",
      referenceContextImageUrls: ["https://file.302.ai/previous-frame.webp"],
    });

    expect(imageGenMocks.toPublicImageUrl).toHaveBeenCalledWith(
      "https://file.302.ai/hero-white-gown.webp"
    );
    expect(imageGenMocks.toPublicImageUrl).toHaveBeenCalledWith(
      "https://file.302.ai/red-black-scene.webp"
    );
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(
      "https://file.302.ai/red-black-scene.webp",
      expect.stringContaining("【故事板视觉事实】"),
      expect.objectContaining({
        characterRef: "https://file.302.ai/hero-white-gown.webp",
        characterWeight: 100,
        styleRef: "https://file.302.ai/red-black-scene.webp",
        imageWeight: 2,
        primaryReferenceLock: true,
      })
    );
  });

  it("generateForMobile 出图明确失败时退回本次所有提示词整理扣费；已受理/不确定时不退", async () => {
    promptRefundMocks.billings = [
      { operationId: "op-director", chargeMinor: 30 },
      { operationId: "op-compiler", chargeMinor: 20 },
    ];
    promptRefundMocks.refundImagePromptCharges.mockClear();
    const userId = 3968;
    const caller = appRouter.createCaller(createAuthContext(userId));
    seedProjectForTesting({ id: 73968, userId });
    const story = await caller.storyAgent.storyUpsert({
      title: "提示词退费故事",
      projectId: 73968,
      body: { cards: [], characters: [{ name: "SheSelf", role: "主角" }], shots: [{ shotNo: 7, cueCode: "0208", subject: "SheSelf" }] },
    });
    const reference = await sourceImageFixture("storyboard");
    const run = () =>
      caller.storyAgent.generateForMobile({
        storyId: story!.id,
        shotNo: 7,
        prompt: "SheSelf 保持原有构图",
        imageProvider: "gpt-image",
        referenceImageUrl: reference,
      });
    try {
      imageGenMocks.editImage.mockResolvedValueOnce({ status: "error", message: "上游过载" });
      const failed = await run();
      expect(failed).toMatchObject({ status: "error", promptChargeRefunded: true });
      expect(promptRefundMocks.refundImagePromptCharges).toHaveBeenCalledTimes(1);
      expect(promptRefundMocks.refundImagePromptCharges.mock.calls[0]![0]).toMatchObject({
        userId,
        billings: expect.arrayContaining(promptRefundMocks.billings),
      });

      imageGenMocks.editImage.mockResolvedValueOnce({ status: "error", message: "断线", submissionUncertain: true });
      const uncertain = await run();
      expect(uncertain).not.toHaveProperty("promptChargeRefunded");
      imageGenMocks.editImage.mockResolvedValueOnce({ status: "error", message: "轮询中断", providerTaskId: "task-x" });
      const accepted = await run();
      expect(accepted).not.toHaveProperty("promptChargeRefunded");
      expect(promptRefundMocks.refundImagePromptCharges).toHaveBeenCalledTimes(1);
    } finally {
      promptRefundMocks.billings = [];
    }
  });

  it("generateForMobile 不丢失已受理任务号，避免网络中断后重复付费", async () => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "error",
      message: "结果轮询连接中断",
      providerTaskId: "task-0207",
      submissionUncertain: false,
    });
    const userId = 3967;
    const caller = appRouter.createCaller(createAuthContext(userId));
    seedProjectForTesting({ id: 73967, userId });
    const story = await caller.storyAgent.storyUpsert({
      title: "任务收据透传故事",
      projectId: 73967,
      body: {
        cards: [],
        characters: [{ name: "SheSelf", role: "主角" }],
        shots: [{ shotNo: 7, cueCode: "0207", subject: "SheSelf" }],
      },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 7,
      prompt: "SheSelf 保持原有构图",
      imageProvider: "gpt-image",
      referenceImageUrl: await sourceImageFixture("storyboard"),
    });

    expect(result).toMatchObject({
      status: "error",
      providerTaskId: "task-0207",
      error: expect.stringContaining("请勿重复提交"),
    });
    expect(result.error).toContain("task-0207");
  });

  /**
   * 2026-08-19：一个 MJ turbo 任务原生返回 2×2 四宫格，imageGen 已经把四张都下载
   * 落盘并放进 result.candidates。但这里以前只取 result.imageUrl 建一条记录，
   * 另外三张付过钱的候选直接蒸发——界面写着「渲染 4 张」，只看得到一张。
   */
  it("generateForMobile 把供应商四宫格的每一张都入库，不丢付过钱的候选", async () => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "/api/images/grid-1.png",
      imageKey: "generated/grid-1.png",
      candidates: [
        {
          imageUrl: "/api/images/grid-1.png",
          imageKey: "generated/grid-1.png",
        },
        {
          imageUrl: "/api/images/grid-2.png",
          imageKey: "generated/grid-2.png",
        },
        {
          imageUrl: "/api/images/grid-3.png",
          imageKey: "generated/grid-3.png",
        },
        {
          imageUrl: "/api/images/grid-4.png",
          imageKey: "generated/grid-4.png",
        },
      ],
    });
    const userId = 4211;
    const projectId = 74211;
    const caller = appRouter.createCaller(createAuthContext(userId));
    seedProjectForTesting({ id: projectId, userId });
    const story = await caller.storyAgent.storyUpsert({
      title: "四宫格候选入库",
      projectId,
      body: {
        cards: [],
        characters: [{ name: "SheSelf", role: "主角" }],
        shots: [{ shotNo: 22, cueCode: "0307", subject: "SheSelf" }],
      },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 22,
      prompt: "SheSelf 保持原有构图",
      imageProvider: "midjourney",
      referenceImageUrl: await sourceImageFixture("storyboard"),
    });

    expect(result.status).toBe("ok");
    expect(result.candidates).toHaveLength(4);
    expect(result.candidates?.map(c => c.imageUrl)).toEqual([
      "/api/images/grid-1.png",
      "/api/images/grid-2.png",
      "/api/images/grid-3.png",
      "/api/images/grid-4.png",
    ]);
    // 首张仍是对外的主结果，保持既有契约
    expect(result.imageId).toBe(result.candidates?.[0]?.imageId);
    // 四条记录都真的进了库：各自拿到独立的 generatedImages 主键
    const ids = result.candidates?.map(c => c.imageId) ?? [];
    expect(ids.every(id => typeof id === "number" && id > 0)).toBe(true);
    expect(new Set(ids).size).toBe(4);
  });

  it("generateForMobile 只在 autoSelect 时把新图提升为当前版本", async () => {
    const userId = 497;
    const projectId = 7497;
    const caller = appRouter.createCaller(createAuthContext(userId));
    seedProjectForTesting({ id: projectId, userId });
    const story = await caller.storyAgent.storyUpsert({
      title: "重渲后立即采用",
      projectId,
      body: {
        cards: [],
        characters: [],
        shots: [{ shotNo: 1, cueCode: "0101", subject: "主角" }],
      },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "主角站在窗边",
      autoSelect: true,
    });

    const candidate = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "主角仍站在窗边，作为未采用候选",
      autoSelect: false,
    });

    expect(result.status).toBe("ok");
    expect(candidate.status).toBe("ok");
    const images = await getStoryGeneratedImages(story!.id, userId);
    expect(images.find(image => image.id === result.imageId)?.isCurrent).toBe(
      true
    );
    expect(
      images.find(image => image.id === candidate.imageId)?.isCurrent
    ).toBe(false);
    await caller.storyAgent.recordSignal({storyId: story.id, imageId: candidate.imageId!, action: "swipe_right"});
    const preview = await caller.storyAgent.generateForMobile({
      storyId: story.id, shotNo: 1, prompt: "再试一个窗边的构图", autoSelect: true,
    });
    expect(preview.status).toBe("ok");
    expect((await caller.storyAgent.storyImages({storyId:story.id})).map(i => i.id)).toEqual([candidate.imageId]);
    expect((await getStoryGeneratedImages(story.id, userId)).find(i => i.id === preview.imageId)?.isCurrent).toBe(false);
    await caller.storyAgent.recordSignal({storyId: story.id, imageId: preview.imageId!, action: "swipe_right"});
    expect((await caller.storyAgent.storyImages({storyId:story.id})).map(i => i.id)).toEqual([preview.imageId]);
  });

  it("正式封面只作为故事风格参考，不冒充人物身份", async () => {
    const coverUrl = "https://file.302.ai/publishing-cover.webp";
    const caller = appRouter.createCaller(createAuthContext(496));
    const story = await caller.storyAgent.storyUpsert({
      title: "封面风格继承故事",
      projectId: 7496,
      body: {
        cards: [],
        characters: [{ name: "主角", role: "主角" }],
        shots: [{ shotNo: 1, cueCode: "0101", subject: "主角" }],
      },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "主角走进雨夜车站",
      imageProvider: "midjourney",
      storyStyleReferenceImageUrl: coverUrl,
    });

    expect(result.status).toBe("ok");
    expect(imageGenMocks.generateImage).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        styleRef: coverUrl,
      })
    );
    expect(imageGenMocks.generateImage.mock.calls[0][1]).not.toHaveProperty(
      "characterRef"
    );
  });

  it("quotes explicit GPT 2 fallback before dispatching the selected model", async () => {
    const caller = appRouter.createCaller(createAuthContext(498));
    const story = await caller.storyAgent.storyUpsert({ title: "纸船备用验收", projectId: 7498, body: { cards: [], shots: [] } });
    const request = { storyId: story!.id, prompt: "blue paper boat", mode: "final" as const, imageProvider: "gpt-image" as const, gptImageModel: "gpt-image-2" as const };
    expect(await caller.storyAgent.generateForMobile(request)).toMatchObject({ status: "error", error: expect.stringContaining("确认") });
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
    expect(await caller.storyAgent.generateForMobile({ ...request, costConfirmation: { accepted: true, estimatedCny: 1.43 } })).toMatchObject({ status: "ok" });
    expect(imageGenMocks.generateImage).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ provider: "gpt-image", gptImageModel: "gpt-image-2" }));
  });

  it("explicit empty references ignore legacy and client URL references", async () => {
    const caller = appRouter.createCaller(createAuthContext(497));
    seedProjectForTesting({ id: 7497, userId: 497 });
    const story = await caller.storyAgent.storyUpsert({ title: "空参考", projectId: 7497,
      body: { cards: [], shots: [{ shotNo: 1, cueCode: "0101", subject: "小猫" }],
        artDirection: { references: [{ id: "legacy-cat", role: "character", imageUrl: "https://example.com/cat.png", selected: true }] } } });
    const result = await caller.storyAgent.generateForMobile({ storyId: story!.id, shotNo: 1,
      prompt: "一只猫", explicitInstruction: "一只猫", imageProvider: "midjourney",
      costConfirmation: { accepted: true, estimatedCny: 0.68 },
      renderReferences: { imageIds: [], assets: {} }, referenceImageUrl: "https://example.com/ignored.png" });
    expect(result.status).toBe("ok");
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    expect(imageGenMocks.generateImage).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({provider: "midjourney"}));
    expect(imageGenMocks.generateImage.mock.calls[0][1]).not.toHaveProperty("characterRef");
  });

  it("warehouse background resolves an owned source without a shot, requires a quote and preserves the original", async () => {
    const userId=6651;
    const caller=appRouter.createCaller(createAuthContext(userId));
    const story=await caller.storyAgent.storyUpsert({title:'仓库底图测试',body:{cards:[],shots:[]}});
    const source=await createGeneratedImage({storyId:story!.id,userId,shotNo:null,shotIdentity:null,imageUrl:'https://storage.example/source.png',imageKey:'source.png',prompt:'原始上传图',generationType:'upload',isCurrent:false});
    const original=await getGeneratedImageById(source.id);
    imageGenMocks.editImage.mockClear();
    const input={storyId:story!.id,warehouseTextureSourceId:source.id,referenceImageUrl:'https://untrusted.invalid/ignored.png',explicitInstruction:'淡一些'};
    expect(await caller.storyAgent.generateForMobile(input)).toMatchObject({status:'error'});
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    const result=await caller.storyAgent.generateForMobile({...input,costConfirmation:{accepted:true,estimatedCny:estimateStoryboardMaskedEditCost().estimatedCny}});
    expect(result.status).toBe('ok');
    if(result.status!=='ok')throw new Error(result.error);
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(source.imageUrl,expect.stringContaining('3:4'),expect.objectContaining({provider:'gpt-image',requireInputImage:true}));
    expect(await getGeneratedImageById(result.imageId!)).toMatchObject({parentImageId:source.id,isCurrent:false});
    expect(await getGeneratedImageById(source.id)).toEqual(original);
  });
  it("warehouse background rejects another account's image before calling the provider", async () => {
    const caller=appRouter.createCaller(createAuthContext(6652));
    const story=await caller.storyAgent.storyUpsert({title:'归属检查',body:{cards:[],shots:[]}});
    const source=await createGeneratedImage({storyId:story!.id,userId:6653,shotNo:null,shotIdentity:null,imageUrl:'https://storage.example/private.png',prompt:'原图',generationType:'upload',isCurrent:false});
    imageGenMocks.editImage.mockClear();
    const result=await caller.storyAgent.generateForMobile({storyId:story!.id,warehouseTextureSourceId:source.id,costConfirmation:{accepted:true,estimatedCny:estimateStoryboardMaskedEditCost().estimatedCny}});
    expect(result).toMatchObject({status:'error',error:expect.stringContaining('不属于')});
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
  });

  it("GPT revisions use the selected source, correct quote and one unadopted version without prompt rewriting", async () => {
    const caller = appRouter.createCaller(createAuthContext(6597));
    const story = await caller.storyAgent.storyUpsert({ title: "GPT改图", body: { cards: [], shots: [{ shotNo: 1, cueCode: "0101", subject: "猫" }] } });
    const source = await caller.storyAgent.generateForMobile({ storyId: story!.id, shotNo: 1, prompt: "猫" });
    if (source.status !== "ok") throw new Error("Missing fixture image");
    imageGenMocks.editImage.mockClear();
    const original = await getGeneratedImageById(source.imageId!);
    const input = { storyId: story!.id, shotNo: 1, explicitInstruction: "只把伞改红", imageProvider: "gpt-image" as const, referenceRevision: true, renderReferences: { imageIds: [source.imageId!], assets: {} } };
    expect(await caller.storyAgent.generateForMobile({ ...input, costConfirmation: { accepted: true, estimatedCny: 0.68 } })).toMatchObject({ status: "error" });
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    const result = await caller.storyAgent.generateForMobile({ ...input, autoSelect: true, costConfirmation: { accepted: true, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny } });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error(result.error);
    expect(result.candidates).toHaveLength(1);
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(source.imageUrl, expect.stringContaining("只把伞改红"), expect.objectContaining({ referenceRevision: true, provider: "gpt-image", requireInputImage: true }));
    expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
    expect(await getGeneratedImageById(result.imageId!)).toMatchObject({ parentImageId: source.imageId, isCurrent: false });
    expect(await getGeneratedImageById(source.imageId!)).toEqual(original);
    expect(result).not.toHaveProperty("timelinePlacementWarning");
    const timeline = await getStoryTimeline(story!.id, 6597);
    expect(timeline?.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ imageClips: expect.arrayContaining([
        expect.objectContaining({ id: `image-revision-${result.imageId}`, imageId: result.imageId, visualLayer: 1 }),
      ]) }),
    ]));
  });

  it("chat revisions return preview candidates without automatically placing a timeline layer", async () => {
    const caller = appRouter.createCaller(createAuthContext(6688));
    const story = await caller.storyAgent.storyUpsert({ title: "对话先看后换", body: { cards: [], shots: [{ shotNo: 1, stableShotId: "chat-shot", subject: "猫" }] } });
    const source = await caller.storyAgent.generateForMobile({ storyId: story!.id, shotNo: 1, prompt: "猫" });
    if (source.status !== "ok") throw new Error("Missing source");
    const before = await getStoryTimeline(story!.id, 6688);
    const result = await caller.storyAgent.generateForMobile({ storyId: story!.id, shotNo: 1, shotImageRequestId: crypto.randomUUID(), conversationRevision: true,
      explicitInstruction: "Brighten only the face.", imageProvider: "gpt-image", referenceRevision: true, renderReferences: { imageIds: [source.imageId!], assets: {} },
      costConfirmation: { accepted: true, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny } });
    expect(result.status).toBe("ok");
    expect(await getStoryTimeline(story!.id, 6688)).toEqual(before);
    expect(await caller.storyAgent.chatImageRevisions({ storyId: story!.id })).toEqual(expect.arrayContaining([expect.objectContaining({ sourceImageId: source.imageId, status: "succeeded", candidates: expect.any(Array) })]));
    expect(imageGenMocks.editImage).toHaveBeenLastCalledWith(source.imageUrl, expect.any(String), expect.objectContaining({ gptSubmitOnly: true, referenceRevision: true, onProviderTaskAccepted: expect.any(Function) }));
  });

  it("keeps named UI and lettering when chat changes only the background or expression", async () => {
    const userId = 6598;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await caller.storyAgent.storyUpsert({ title: "改茶壶背景", body: { cards: [], shots: [{ shotNo: 1, stableShotId: "teapot-ui", subject: "小茶壶与界面" }] } });
    const source = await createGeneratedImage({ storyId: story!.id, userId, shotNo: "SH01", shotIdentity: "teapot-ui", imageUrl: "https://storage.example/teapot.png", prompt: "原图", generationType: "upload", isCurrent: false });
    const instruction = "严格保留小茶壶、对话框、图标以及现有英文文字的形状、位置和内容。只把黑灰背景改成细腻彩色微像素，小茶壶的脸明亮、有神。";
    imageGenMocks.editImage.mockClear(); imagePromptDirectorMocks.directImagePrompt.mockClear();
    const result = await caller.storyAgent.generateForMobile({ storyId: story!.id, shotNo: 1,
      explicitInstruction: instruction, imageProvider: "gpt-image", referenceRevision: true,
      renderReferences: { imageIds: [source.id], assets: {} },
      costConfirmation: { accepted: true, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny } });
    expect(result.status).toBe("ok");
    const [image, prompt] = imageGenMocks.editImage.mock.calls[0];
    expect(image).toBe(source.imageUrl);
    expect(prompt).toContain(instruction);
    expect(prompt).toContain("原图优先");
    expect(prompt).not.toMatch(/无字硬约束|风格化硬约束|keep all of it/);
    expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
  });

  it("MJ reference revisions preserve their source, store all versions and verify the edit quote", async () => {
    const caller = appRouter.createCaller(createAuthContext(6596));
    const story = await caller.storyAgent.storyUpsert({ title: "MJ参考重绘", body: { cards: [], shots: [{ shotNo: 1, cueCode: "0101", subject: "猫" }] } });
    const source = await caller.storyAgent.generateForMobile({ storyId: story!.id, shotNo: 1, prompt: "猫" });
    if (source.status !== "ok") throw new Error("Missing fixture image");
    const original = await getGeneratedImageById(source.imageId!);
    imageGenMocks.editImage.mockClear();
    const input = { storyId: story!.id, shotNo: 1, prompt: "旧场景", explicitInstruction: "只让小猫看向镜头", imageProvider: "midjourney" as const, referenceRevision: true, renderReferences: { imageIds: [source.imageId!], assets: {} } };
    expect(await caller.storyAgent.generateForMobile(input)).toMatchObject({ status: "error" });
    expect(await caller.storyAgent.generateForMobile({ ...input, costConfirmation: { accepted: true, estimatedCny: 0.34 } })).toMatchObject({ status: "error" });
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    imageGenMocks.editImage.mockResolvedValueOnce({ status: "ok", imageUrl: "/new-1.png", imageKey: "new-1", candidates: [1, 2, 3, 4].map(n => ({ imageUrl: `/new-${n}.png`, imageKey: `new-${n}` })) } as any);
    imagePromptDirectorMocks.directImagePrompt.mockResolvedValueOnce({ prompt: "A cat looks straight at the camera.", source: "302-vision", model: "test", analysis: null } as any);
    const result = await caller.storyAgent.generateForMobile({ ...input, autoSelect: true, costConfirmation: { accepted: true, estimatedCny: 0.68 } });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error(result.error);
    expect(result.candidates).toHaveLength(4);
    expect(imageGenMocks.editImage).toHaveBeenCalledTimes(1);
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(source.imageUrl, expect.stringContaining("只让小猫看向镜头"), expect.objectContaining({ referenceRevision: true, provider: "midjourney", primaryReferenceLock: false, requireInputImage: true }));
    expect(imagePromptDirectorMocks.directImagePrompt).toHaveBeenCalledTimes(1);
    expect(imagePromptDirectorMocks.directImagePrompt).toHaveBeenCalledWith(expect.objectContaining({ referencePurpose: "current-frame", narrativePrompt: expect.stringContaining("只让小猫看向镜头") }));
    for (const candidate of result.candidates!) {
      expect(await getGeneratedImageById(candidate.imageId)).toMatchObject({ parentImageId: source.imageId, isCurrent: false, storyId: story!.id, shotIdentity: original!.shotIdentity });
    }
    expect(await getGeneratedImageById(source.imageId!)).toEqual(original);
    imageGenMocks.editImage.mockClear();
    expect(await caller.storyAgent.generateForMobile({ ...input, costConfirmation: { accepted: true, estimatedCny: 0.68 } })).toMatchObject({ status: "ok" });
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(source.imageUrl, expect.stringContaining(input.explicitInstruction), expect.objectContaining({ provider: "midjourney" }));
    imageGenMocks.editImage.mockClear();
    for (const renderReferences of [undefined, { imageIds: [], assets: {} }, { imageIds: [source.imageId!, source.imageId!], assets: {} }, { imageIds: [99999999], assets: {} }]) {
      expect(await caller.storyAgent.generateForMobile({ ...input, renderReferences, costConfirmation: { accepted: true, estimatedCny: 0.68 } })).toMatchObject({ status: "error" });
    }
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
  });

  it("sends an explicitly selected image to MJ without requesting a model fallback", async () => {
    const caller = appRouter.createCaller(createAuthContext(596));
    seedProjectForTesting({ id: 7596, userId: 596 });
    const story = await caller.storyAgent.storyUpsert({title: "MJ参考", projectId: 7596, body: {cards: [], shots: [{shotNo: 1, cueCode: "0101", subject: "猫"}]}});
    const first = await caller.storyAgent.generateForMobile({storyId: story!.id, shotNo: 1, prompt: "猫"});
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    imageGenMocks.generateImage.mockClear(); imageGenMocks.editImage.mockClear();
    const result = await caller.storyAgent.generateForMobile({storyId: story!.id, shotNo: 1, prompt: "猫", explicitInstruction: "猫咬衣袖", imageProvider: "midjourney", costConfirmation: {accepted: true, estimatedCny: 0.68}, renderReferences: {imageIds: [first.imageId!], assets: {}}});
    expect(result.status).toBe("ok");
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(first.imageUrl, expect.any(String), expect.objectContaining({provider: "midjourney", primaryReferenceLock: false, requireInputImage: true}));
  });

  it("explicit foreign image IDs are rejected before any generation", async () => {
    const caller = appRouter.createCaller(createAuthContext(498));
    seedProjectForTesting({ id: 7498, userId: 498 });
    const story = await caller.storyAgent.storyUpsert({ title: "拒绝外部参考", projectId: 7498,
      body: { cards: [], shots: [{ shotNo: 1, cueCode: "0101", subject: "小猫" }] } });
    const result = await caller.storyAgent.generateForMobile({ storyId: story!.id, shotNo: 1,
      prompt: "猫", explicitInstruction: "猫", imageProvider: "midjourney",
      costConfirmation: { accepted: true, estimatedCny: 0.68 }, renderReferences: { imageIds: [99999999], assets: {} } });
    expect(result.status).toBe("error");
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
  });

  it("requires instructions, a valid shot and the current quote for explicit references", async () => {
    const caller = appRouter.createCaller(createAuthContext(499));
    seedProjectForTesting({ id: 7499, userId: 499 });
    const story = await caller.storyAgent.storyUpsert({title: "渲染前校验", projectId: 7499, body: {cards: [], shots: [{shotNo: 1, cueCode: "0101", subject: "猫"}]}});
    const base = {storyId: story!.id, shotNo: 1, prompt: "猫", explicitInstruction: "猫", imageProvider: "midjourney" as const, costConfirmation: {accepted: true as const, estimatedCny: 0.68}, renderReferences: {imageIds: [], assets: {}}};
    for (const override of [{explicitInstruction: undefined}, {shotNo: 99}, {costConfirmation: undefined}, {costConfirmation: {accepted: true as const, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny}}]) {
      expect((await caller.storyAgent.generateForMobile({...base, ...override})).status).toBe("error");
    }
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
  });

  it("故事版图片可直接读取时，公网锚点失败也继续使用原图生成", async () => {
    imageGenMocks.toPublicImageUrl.mockResolvedValue(undefined);
    const caller = appRouter.createCaller(createAuthContext(397));
    seedProjectForTesting({ id: 7397, userId: 397 });
    const story = await caller.storyAgent.storyUpsert({
      title: "连续性保护故事",
      projectId: 7397,
      body: {
        cards: [],
        characters: [{ name: "主角", role: "主角" }],
        shots: [{ shotNo: 1, cueCode: "0101", subject: "主角" }],
      },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "主角站在原有场景中",
      imageProvider: "midjourney",
      referenceImageUrl: await sourceImageFixture("storyboard"),
      referenceIdentityImageUrl: await sourceImageFixture("storyboard"),
    });

    expect(result.status).toBe("ok");
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(
      await sourceImageFixture("storyboard"),
      expect.any(String),
      expect.objectContaining({
        primaryReferenceLock: true,
        requireInputImage: true,
      })
    );
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
  });

  it("renders an owned imported reference with authenticated reading and an expiring provider URL", async () => {
    const userId = 7397;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await caller.storyAgent.storyUpsert({ title: "虚构故事", body: { cards: [], shots: [{ shotNo: 1, stableShotId: "private-ref-shot", subject: "纸船" }] } });
    const raw = `/api/wechat-import/media/${"a".repeat(64)}.png`;
    const signed = "https://example.test/api/chapter-media?key=fictional&e=9999999999999&token=fictional";
    const assets = await import("./services/imageAssets");
    const wechat = await import("./services/wechatVideoImage");
    const read = vi.spyOn(assets, "materializeImageInput").mockResolvedValue(await sourceImageFixture("owned"));
    const provider = vi.spyOn(wechat, "wechatProviderReference").mockImplementation(async value => value === raw ? signed : value);
    legnextMocks.generateLegnextImage.mockClear();
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({ status: "error", message: "模拟终止，不提交" });
    try {
      await caller.storyAgent.generateForMobile({ storyId: story!.id, shotNo: 1, prompt: "纸船在河上", imageProvider: "midjourney", shotImageRequestId: crypto.randomUUID(), referenceImageUrl: raw, referenceIdentityImageUrl: raw });
      expect(read).toHaveBeenCalledWith(raw, userId);
      expect(provider).toHaveBeenCalledWith(raw, userId);
      expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
      expect(legnextMocks.generateLegnextImage.mock.calls[0][2]).toMatchObject({ referenceImageUrl: signed });
    } finally { read.mockRestore(); provider.mockRestore(); }
  });

  it("never submits a render when a private reference is not owned", async () => {
    const userId = 7396;
    const caller = appRouter.createCaller(createAuthContext(userId));
    const story = await caller.storyAgent.storyUpsert({ title: "虚构故事", body: { cards: [], shots: [{ shotNo: 1, stableShotId: "unowned-ref-shot" }] } });
    const raw = `/api/wechat-import/media/${"b".repeat(64)}.png`;
    const assets = await import("./services/imageAssets");
    const read = vi.spyOn(assets, "materializeImageInput").mockRejectedValue(new Error("无权读取"));
    legnextMocks.generateLegnextImage.mockClear();
    try {
      const result = await caller.storyAgent.generateForMobile({ storyId: story!.id, shotNo: 1, prompt: "纸船", imageProvider: "midjourney", shotImageRequestId: crypto.randomUUID(), referenceImageUrl: raw });
      expect(result).toMatchObject({ status: "error", error: expect.stringContaining("本次未提交付费生成") });
      expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
    } finally { read.mockRestore(); }
  });

  it("故事版本地参考图已经丢失时停止，不提交付费生成", async () => {
    imageGenMocks.toPublicImageUrl.mockResolvedValue(undefined);
    const caller = appRouter.createCaller(createAuthContext(398));
    const story = await caller.storyAgent.storyUpsert({
      title: "连续性参考已丢失",
      projectId: 7398,
      body: {
        cards: [],
        characters: [{ name: "主角", role: "主角" }],
        shots: [{ shotNo: 1, cueCode: "0205", subject: "主角" }],
      },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "主角保持原有服装站在原有场景中",
      imageProvider: "midjourney",
      referenceImageUrl: "/api/images/definitely-missing-frame.webp",
      referenceIdentityImageUrl: "/api/images/definitely-missing-frame.webp",
    });

    expect(result).toEqual({
      status: "error",
      error: expect.stringContaining("本次未提交付费生成"),
    });
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
  });

  it("creationAgent.chat 的 setCharacterAnchor toolCall 会经 U6 持久化人物锚点", async () => {
    imageGenMocks.generateImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/agent-anchor.png",
      imageKey: "generated/agent-anchor.png",
    });
    const caller = appRouter.createCaller(createAuthContext(395));
    seedProjectForTesting({ id: 7395, userId: 395 });

    const story = await caller.storyAgent.storyUpsert({
      title: "对话设锚点故事",
      projectId: 7395,
      body: { cards: [], characters: [], shots: [] },
    });
    const generated = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "主角站在窗边",
    });
    expect(generated.status).toBe("ok");
    if (generated.status !== "ok") {
      throw new Error("expected image generation to succeed");
    }
    creationAgentMocks.runJsonAgent.mockResolvedValueOnce({
      parsed: {
        reply: "好，我把这张设成主角锚点。",
        toolCalls: [{ tool: "setCharacterAnchor", imageId: generated.imageId }],
        focusShotNo: "SH01",
      },
      modelLabel: "mock-model",
    });

    const result = await caller.creationAgent.chat({
      projectId: 7395,
      storyId: story!.id,
      message: `把 #${generated.imageId} 设成主角`,
      currentFocusShotNo: "SH01",
    });

    expect(result).toMatchObject({
      characterAnchorChanged: true,
      reply: expect.stringContaining("已把这张图设为人物锚点"),
    });
    const loaded = await caller.storyAgent.storyGet({ id: story!.id });
    const body = loaded?.body as Record<string, unknown>;
    const direction = body.artDirection as {
      references?: Array<Record<string, unknown>>;
    };
    expect(direction.references).toEqual([
      expect.objectContaining({
        role: "character",
        imageUrl: "https://storage.example/generated/agent-anchor.png",
      }),
    ]);
  });

  it("creationAgent.chat 可把照片重绘成风格化人物图后设为锚点", async () => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/stylized-character.png",
      imageKey: "generated/stylized-character.png",
    });
    creationAgentMocks.runJsonAgent.mockResolvedValueOnce({
      parsed: {
        reply: "我先把照片重绘成这个故事的画风。",
        toolCalls: [
          {
            tool: "createCharacterFromPhoto",
            photoUrl: await sourceImageFixture("portrait"),
          },
        ],
        focusShotNo: "SH01",
      },
      modelLabel: "mock-model",
    });
    const caller = appRouter.createCaller(createAuthContext(396));
    const story = await caller.storyAgent.storyUpsert({
      title: "照片锚点故事",
      projectId: 7396,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await caller.creationAgent.chat({
      projectId: 7396,
      storyId: story!.id,
      message: "用这张照片做主角",
      currentFocusShotNo: "SH01",
    });

    expect(imageGenMocks.editImage).toHaveBeenCalledWith(
      await sourceImageFixture("portrait"),
      expect.stringContaining("Preserve the person's recognizable face"),
      expect.objectContaining({ requireInputImage: true })
    );
    expect(result).toMatchObject({
      characterAnchorChanged: true,
      reply: expect.stringContaining("已把照片重绘成风格化人物图"),
    });
    const loaded = await caller.storyAgent.storyGet({ id: story!.id });
    const body = loaded?.body as Record<string, unknown>;
    const direction = body.artDirection as {
      references?: Array<Record<string, unknown>>;
    };
    expect(direction.references).toEqual([
      expect.objectContaining({
        role: "character",
        imageUrl: "https://storage.example/generated/stylized-character.png",
      }),
    ]);
  });

  it("照片重绘失败时不把原照或无关文生图设为人物锚点", async () => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "error",
      message: "MJ 图生图未能基于输入照片完成：malformed image prompt",
    });
    creationAgentMocks.runJsonAgent.mockResolvedValueOnce({
      parsed: {
        reply: "我试一下照片重绘。",
        toolCalls: [
          {
            tool: "createCharacterFromPhoto",
            photoUrl: await sourceImageFixture("portrait"),
          },
        ],
        focusShotNo: "SH01",
      },
      modelLabel: "mock-model",
    });
    const caller = appRouter.createCaller(createAuthContext(397));
    const story = await caller.storyAgent.storyUpsert({
      title: "照片失败故事",
      projectId: 7397,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await caller.creationAgent.chat({
      projectId: 7397,
      storyId: story!.id,
      message: "用这张照片做主角",
      currentFocusShotNo: "SH01",
    });

    expect(result).toMatchObject({
      characterAnchorChanged: false,
      reply: expect.stringContaining("不会把无关文生图或原始照片设为锚点"),
    });
    const loaded = await caller.storyAgent.storyGet({ id: story!.id });
    const body = loaded?.body as Record<string, unknown>;
    expect(body.artDirection).toBeUndefined();
  });

  it("手机端文生图成功后带 projectId 落库", async () => {
    imageGenMocks.generateImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/mobile-text.png",
      imageKey: "generated/mobile-text.png",
    });
    const caller = appRouter.createCaller(createAuthContext(301));

    const story = await caller.storyAgent.storyUpsert({
      title: "手机文生图故事",
      projectId: 7301,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "雨夜路灯下的一个停顿",
    });

    // 出图经美术网关，prompt 会被追加美术流派 DNA，这里只断言用户原 prompt 被包含。
    expect(imageGenMocks.generateImage).toHaveBeenCalledWith(
      expect.stringContaining("雨夜路灯下的一个停顿"),
      expect.any(Object)
    );
    expect(String(imageGenMocks.generateImage.mock.calls[0]?.[0])).toContain(
      "【自动构图导演】"
    );
    expect(String(imageGenMocks.generateImage.mock.calls[0]?.[0])).toContain(
      "【候选构图分叉】"
    );
    expect(imageGenMocks.generateImage.mock.calls[0][1]).not.toHaveProperty(
      "characterRef"
    );
    expect(result).toMatchObject({
      status: "ok",
      imageUrl: "https://storage.example/generated/mobile-text.png",
    });
    const projectImages = await caller.creationAgent.getProjectAssets({
      storyId: story!.id,
    });
    expect(projectImages).toEqual([
      expect.objectContaining({
        projectId: 7301,
        storyId: story!.id,
        userId: 301,
        rawShotNo: "SH01",
        canonicalShotNo: "SH01",
        imageUrl: "https://storage.example/generated/mobile-text.png",
        generationType: "initial",
        isCurrent: false,
      }),
    ]);
  });

  it("故事版原文改图必须先确认人民币费用，并原样送入最终提示词", async () => {
    const caller = appRouter.createCaller(createAuthContext(302));
    seedProjectForTesting({ id: 7302, userId: 302 });
    const story = await caller.storyAgent.storyUpsert({
      title: "故事版原文改图",
      projectId: 7302,
      body: { cards: [], characters: [], shots: [] },
    });
    const explicitInstruction = "只把背景调亮，人物、发型和物体都不要变。";

    const missingConfirmation = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "既有电影画面和全片风格",
      explicitInstruction,
    });
    expect(missingConfirmation).toMatchObject({
      status: "error",
      error: expect.stringContaining("1.36 算力"),
    });
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();

    const staleConfirmation = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "既有电影画面和全片风格",
      explicitInstruction,
      costConfirmation: { accepted: true, estimatedCny: 0.01 },
    });
    expect(staleConfirmation).toMatchObject({
      status: "error",
      error: expect.stringContaining("1.36 算力"),
    });
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();

    const approved = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "既有电影画面和全片风格",
      explicitInstruction,
      costConfirmation: { accepted: true, estimatedCny: 0.68 },
    });
    expect(approved).toMatchObject({ status: "ok" });
    expect(imageGenMocks.generateImage).toHaveBeenCalledWith(
      expect.stringContaining(explicitInstruction),
      expect.any(Object)
    );
    expect(imageGenMocks.generateImage.mock.calls[0][0]).toContain(
      "【用户持续要求】"
    );
    expect(imageGenMocks.generateImage.mock.calls[0][0]).toContain(
      "这些要求必须完整落实"
    );
  });

  it("故事版遮罩改图使用独立费用确认，并把透明遮罩送入 editImage", async () => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/masked-dress.png",
      imageKey: "generated/masked-dress.png",
    });
    const caller = appRouter.createCaller(createAuthContext(312));
    const story = await caller.storyAgent.storyUpsert({
      title: "故事版遮罩改图",
      projectId: 7312,
      body: { cards: [], characters: [], shots: [] },
    });
    const explicitInstruction = "只把白色短裙延长为裙摆触地的及地长裙。";
    const maskImageUrl = "data:image/png;base64,bWFzaw==";
    const referenceImageUrl = await sourceImageFixture("original");

    const missingConfirmation = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "保持原图不变",
      explicitInstruction,
      referenceImageUrl,
      editMaskImageUrl: maskImageUrl,
      imageProvider: "gpt-image",
    });
    expect(missingConfirmation).toMatchObject({
      status: "error",
      error: expect.stringContaining(formatComputeQuote(estimateStoryboardMaskedEditCost().estimatedCny)),
    });
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();

    const approved = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "保持原图不变",
      explicitInstruction,
      referenceImageUrl,
      editMaskImageUrl: maskImageUrl,
      imageProvider: "gpt-image",
      costConfirmation: { accepted: true, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny },
    });

    expect(approved).toMatchObject({ status: "ok" });
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(
      referenceImageUrl,
      expect.stringContaining(explicitInstruction),
      expect.objectContaining({
        provider: "gpt-image",
        editMaskImageUrl: maskImageUrl,
      })
    );
  });

  it("遮罩改图缺少原始指令或基底图时在付费调用前失败", async () => {
    const caller = appRouter.createCaller(createAuthContext(313));
    const story = await caller.storyAgent.storyUpsert({
      title: "遮罩改图失败保护",
      projectId: 7313,
      body: { cards: [], characters: [], shots: [] },
    });
    const maskImageUrl = "data:image/png;base64,bWFzaw==";
    const referenceImageUrl = await sourceImageFixture("original");

    const missingInstruction = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "保持原图不变",
      referenceImageUrl,
      editMaskImageUrl: maskImageUrl,
      imageProvider: "gpt-image",
      costConfirmation: { accepted: true, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny },
    });
    expect(missingInstruction).toMatchObject({
      status: "error",
      error: expect.stringContaining("原始修改要求"),
    });

    const missingReference = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "保持原图不变",
      explicitInstruction: "只把短裙改成及地长裙",
      editMaskImageUrl: maskImageUrl,
      imageProvider: "gpt-image",
      costConfirmation: { accepted: true, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny },
    });
    expect(missingReference).toMatchObject({
      status: "error",
      error: expect.stringContaining("视觉基底"),
    });
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();

    const draftMask = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "保持原图不变",
      explicitInstruction: "只把短裙改成及地长裙",
      referenceImageUrl,
      editMaskImageUrl: maskImageUrl,
      imageProvider: "gpt-image",
      mode: "draft",
      costConfirmation: { accepted: true, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny },
    });
    expect(draftMask).toMatchObject({
      status: "error",
      error: expect.stringContaining("正式编辑链路"),
    });
    expect(imageGenMocks.generateDraftImage).not.toHaveBeenCalled();
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
  });

  it.each([undefined,true] as const)("对话框多图重组把图号清单原样送进编辑端点，新图落在待归类且不采用（书页方图 %s）", async bookSquareEdit => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/remix.png",
      imageKey: "generated/remix.png",
    });
    const caller = appRouter.createCaller(createAuthContext(314));
    const story = await caller.storyAgent.storyUpsert({
      title: "对话框多图重组",
      projectId: 7314,
      body: { cards: [], characters: [], shots: [] },
    });
    const explicitInstruction = "用第一张的光线，第二张那件外套";
    const manifest = [
      "参考图清单（按顺序对应发给你的图片）：",
      "图1（底图）＝0102 首帧（图片 #11）",
      "图2＝待归类（图片 #22）",
      "",
      "用户要求（原话，严格执行）：",
      explicitInstruction,
    ].join("\n");

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      // 重组不绑镜头：新图先进仓库，等用户拖到某一镜才算采用。
      prompt: manifest,
      explicitInstruction,
      remixEdit: true,
      bookSquareEdit,
      referenceImageUrl: "https://storage.example/frames/11.png",
      referenceContextImageUrls: ["https://storage.example/frames/22.png"],
      imageProvider: "gpt-image",
      costConfirmation: { accepted: true, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny },
    });

    expect(result).toMatchObject({ status: "ok" });
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(
      "https://storage.example/frames/11.png",
      expect.stringContaining("图2＝待归类（图片 #22）"),
      expect.objectContaining({
        provider: "gpt-image",
        referenceContextImageUrls: ["https://storage.example/frames/22.png"],
        preferStructuralEdit: true,
        ...(bookSquareEdit ? {aspectRatio:"1:1"} : {}),
      })
    );
    const finalPrompt = imageGenMocks.editImage.mock.calls.at(-1)![1] as string;
    expect(finalPrompt).toContain(explicitInstruction);
    // 精确改图那句「keep all of it」会把用户点名的构图改动挡掉，不能跟到重组这条路。
    expect(finalPrompt).not.toContain("keep all of it");

    const materials = await caller.storyAgent.storyMaterialState({
      storyId: story!.id,
    });
    const stored = materials.unassignedImages.find(
      image => image.id === (result as { imageId: number }).imageId
    );
    expect(stored).toBeTruthy();
    expect(stored?.shotIdentity).toBeNull();
    expect(stored?.isCurrent).toBe(false);
  });

  it("多图重组缺底图、缺原话或叠遮罩时在付费调用前失败", async () => {
    const caller = appRouter.createCaller(createAuthContext(315));
    const story = await caller.storyAgent.storyUpsert({
      title: "多图重组失败保护",
      projectId: 7315,
      body: { cards: [], characters: [], shots: [] },
    });
    const base = { accepted: true as const, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny };

    const missingBase = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      prompt: "参考图清单",
      explicitInstruction: "用第一张的光线",
      remixEdit: true,
      imageProvider: "gpt-image",
      costConfirmation: base,
    });
    expect(missingBase).toMatchObject({
      status: "error",
      error: expect.stringContaining("底图"),
    });

    const missingInstruction = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      prompt: "参考图清单",
      remixEdit: true,
      referenceImageUrl: "https://storage.example/frames/11.png",
      imageProvider: "gpt-image",
      costConfirmation: base,
    });
    expect(missingInstruction).toMatchObject({
      status: "error",
      error: expect.stringContaining("取什么"),
    });

    const withMask = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      prompt: "参考图清单",
      explicitInstruction: "用第一张的光线",
      remixEdit: true,
      referenceImageUrl: "https://storage.example/frames/11.png",
      editMaskImageUrl: "data:image/png;base64,bWFzaw==",
      imageProvider: "gpt-image",
      costConfirmation: base,
    });
    expect(withMask).toMatchObject({
      status: "error",
      error: expect.stringContaining("遮罩"),
    });

    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
  });

  it("remixEdit 严格只按用户点名内容改图，不注入无关角色/定妆图/台词，且 draftImageId 正确串联版本", async () => {
    const caller = appRouter.createCaller(createAuthContext(316));
    const story = await caller.storyAgent.storyUpsert({
      title: "满城最小改图回归",
      projectId: 7316,
      body: {
        cards: [],
        characters: [
          { name: "通讯员", role: "1945年冀中满城，负责向城内送通牒的通讯员", oneLiner: "灰蓝粗布短军装", confirmedAt: 1 },
          { name: "伪军", role: "1945年冀中满城，伪警备团士兵", oneLiner: "旧卡其色立领警备团制服", confirmedAt: 1 },
          { name: "担架员", role: "担架员", oneLiner: "灰军装" },
        ],
        shots: [
          {
            shotNo: 1,
            stableShotId: "shot-1-remix-purity",
            subject: "满城城门前",
            dialogue: "一封通牒送上去，被城头挥手挡了回来。",
            shotType: "中",
          },
        ],
      },
    });
    const baseCost = { accepted: true as const, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny };

    const first = (await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "图1 这张图特写人物手上的信件。",
      explicitInstruction: "图1 这张图特写人物手上的信件。",
      remixEdit: true,
      referenceImageUrl: "https://storage.example/frames/base.png",
      imageProvider: "gpt-image",
      costConfirmation: baseCost,
    })) as { status: string; imageId: number };
    expect(first.status).toBe("ok");
    const firstCall = imageGenMocks.editImage.mock.calls.at(-1)!;
    const firstPrompt = firstCall[1] as string;
    const firstOpts = firstCall[2] as { referenceContextImageUrls?: string[] };
    expect(firstPrompt).toContain("Do NOT add any unmentioned people");
    expect(firstPrompt).not.toContain("Director intent:");
    expect(firstPrompt).not.toContain("Shot type:");
    expect(firstPrompt).not.toContain("Characters:");
    expect(firstPrompt).not.toContain("Character bible:");
    expect(firstPrompt).not.toContain("伪军");
    expect(firstPrompt).not.toContain("担架员");
    expect(firstPrompt).not.toContain("已定妆人物与衣着参考");
    expect(firstPrompt).not.toContain("keep all of it");
    expect(firstOpts.referenceContextImageUrls ?? []).toEqual([]);

    const second = (await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "把城头伪军帽型改回盔式帽",
      explicitInstruction: "把城头伪军帽型改回盔式帽",
      remixEdit: true,
      draftImageId: first.imageId,
      referenceImageUrl: "https://storage.example/frames/base.png",
      imageProvider: "gpt-image",
      costConfirmation: baseCost,
    })) as { status: string; imageId: number };
    expect(second.status).toBe("ok");
    const secondPrompt = imageGenMocks.editImage.mock.calls.at(-1)![1] as string;
    expect(secondPrompt).toContain("伪军");
    expect(secondPrompt).not.toContain("通讯员");
    expect(secondPrompt).not.toContain("担架员");

    const materials = await caller.storyAgent.storyMaterialState({ storyId: story!.id });
    const family = materials.keyframeFamilies?.find(f => f.versions.includes(first.imageId));
    expect(family).toBeTruthy();
    expect(family?.versions).toEqual([first.imageId, second.imageId]);
    const secondStored = materials.shots[0]?.imageVersions.find(v => v.id === second.imageId);
    expect(secondStored?.parentImageId).toBe(first.imageId);

    const multiRef = (await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "图1 我觉得这个场景不错，咱们可以把这个图片放在图2 书里面，然后镜头集中在书上的图片上",
      explicitInstruction: "图1 我觉得这个场景不错，咱们可以把这个图片放在图2 书里面，然后镜头集中在书上的图片上",
      remixEdit: true,
      referenceImageUrl: "https://storage.example/frames/book-scene.png",
      referenceContextImageUrls: ["https://storage.example/frames/photo-2707.png"],
      imageProvider: "gpt-image",
      costConfirmation: baseCost,
    })) as { status: string; imageId: number };
    expect(multiRef.status).toBe("ok");
    const multiCall = imageGenMocks.editImage.mock.calls.at(-1)!;
    const multiPrompt = multiCall[1] as string;
    const multiOpts = multiCall[2] as { referenceContextImageUrls?: string[] };
    expect(multiPrompt).toContain("Image 1 = 图1 (base image); Image 2 = 图2");
    expect(multiPrompt).toContain("MULTI-REFERENCE FIDELITY RULE");
    expect(multiPrompt).toContain("reframe/zoom the camera onto the exact subject or detail requested below");
    expect(multiPrompt).not.toContain("preserve its aspect ratio, composition, lighting, background, subjects, poses, and props unchanged");
    expect(multiPrompt).not.toContain("keep all of it");
    expect(multiOpts.referenceContextImageUrls).toEqual(["https://storage.example/frames/photo-2707.png"]);

    // Even when a character has a saved portraitImageId, remixEdit must NEVER sneak an unrequested 图3 portrait.
    const { updateStory, createGeneratedImage } = await import("./db");
    const portrait = await createGeneratedImage({
      storyId: story!.id,
      userId: 398,
      shotIdentity: "portrait-peng",
      imageUrl: "https://storage.example/portraits/peng.png",
      prompt: "彭正谟定妆",
      isCurrent: false,
    });
    await updateStory(story!.id, 398, {
      body: {
        ...(story!.body as Record<string, unknown>),
        characters: [
          { name: "彭正谟", role: "副攻", oneLiner: "灰军装", portraitImageId: portrait.id, confirmedAt: 1 },
        ],
      },
    });
    const noSneak = (await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "图1 彭正谟和后面的人物的脸不要是黑色的，其余按图2偏一点",
      explicitInstruction: "图1 彭正谟和后面的人物的脸不要是黑色的，其余按图2偏一点",
      remixEdit: true,
      referenceImageUrl: "https://storage.example/frames/base.png",
      referenceContextImageUrls: ["https://storage.example/frames/style2.png"],
      imageProvider: "gpt-image",
      costConfirmation: baseCost,
    })) as { status: string; imageId: number };
    expect(noSneak.status).toBe("ok");
    const noSneakCall = imageGenMocks.editImage.mock.calls.at(-1)!;
    const noSneakPrompt = noSneakCall[1] as string;
    const noSneakOpts = noSneakCall[2] as { referenceContextImageUrls?: string[] };
    expect(noSneakPrompt).not.toContain("已定妆人物与衣着参考");
    expect(noSneakPrompt).toContain("handheld weapons/rifles");
    expect(noSneakOpts.referenceContextImageUrls).toEqual(["https://storage.example/frames/style2.png"]);
  });

  it("generateForMobile draft 文生图走旧版 flux 草稿快轨", async () => {
    imageGenMocks.generateDraftImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/mobile-draft.png",
      imageKey: "generated/mobile-draft.png",
    });
    const caller = appRouter.createCaller(createAuthContext(399));

    const story = await caller.storyAgent.storyUpsert({
      title: "flux draft 文生图故事",
      projectId: 7399,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "办公室门口的迟疑瞬间",
      mode: "draft",
    });

    expect(imageGenMocks.generateDraftImage).toHaveBeenCalledWith(
      expect.stringContaining("办公室门口的迟疑瞬间")
    );
    expect(imageGenMocks.generateImage).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      status: "ok",
      imageUrl: "https://storage.example/generated/mobile-draft.png",
      mode: "draft",
    });
    const projectImages = await caller.creationAgent.getProjectAssets({
      storyId: story!.id,
    });
    expect(projectImages[0]).toMatchObject({
      projectId: 7399,
      storyId: story!.id,
      userId: 399,
      rawShotNo: "SH01",
      canonicalShotNo: "SH01",
      imageUrl: "https://storage.example/generated/mobile-draft.png",
      generationType: "generate",
      isCurrent: false,
    });
  });

  it("generateForMobile 有角色表时给正式图注入人物连续性档案", async () => {
    imageGenMocks.generateImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/character-continuity.png",
      imageKey: "generated/character-continuity.png",
    });
    const caller = appRouter.createCaller(createAuthContext(402));

    const story = await caller.storyAgent.storyUpsert({
      title: "人物连续性故事",
      projectId: 7402,
      body: {
        cards: [],
        characters: [
          {
            name: "小林",
            role: "主角",
            oneLiner: "短发，深色外套，总背着旧包",
          },
        ],
        shots: [],
      },
    });

    await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "主角走进雨夜路灯下",
    });

    const renderedPrompt = imageGenMocks.generateImage.mock.calls[0]?.[0] ?? "";
    expect(renderedPrompt).toContain("主角走进雨夜路灯下");
    expect(renderedPrompt).toContain("小林，短发，深色外套，总背着旧包");
    expect(renderedPrompt).not.toContain("Preserve face shape");
  });

  it("generateForMobile draft 也注入人物连续性档案", async () => {
    imageGenMocks.generateDraftImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/character-draft.png",
      imageKey: "generated/character-draft.png",
    });
    const caller = appRouter.createCaller(createAuthContext(403));

    const story = await caller.storyAgent.storyUpsert({
      title: "人物连续性草稿故事",
      projectId: 7403,
      body: {
        cards: [],
        characters: [
          { name: "候选人", role: "主视点", oneLiner: "黑色短发，灰色连帽衫" },
        ],
        shots: [],
      },
    });

    await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "候选人在桌前整理作品集",
      mode: "draft",
    });

    const renderedPrompt =
      imageGenMocks.generateDraftImage.mock.calls[0]?.[0] ?? "";
    expect(renderedPrompt).toContain("候选人在桌前整理作品集");
    expect(renderedPrompt).toContain(
      "Character continuity across all generated shots"
    );
    expect(renderedPrompt).toContain("候选人, 主视点: 黑色短发，灰色连帽衫");
  });

  it("generateForMobile 有 styleHint 时用共享美术配方，不混入每日流派", async () => {
    imageGenMocks.generateDraftImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/mobile-style-draft.png",
      imageKey: "generated/mobile-style-draft.png",
    });
    const caller = appRouter.createCaller(createAuthContext(401));

    const story = await caller.storyAgent.storyUpsert({
      title: "共享美术风格故事",
      projectId: 7401,
      body: { cards: [], characters: [], shots: [] },
    });

    await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "候选人在白色工作台前整理作品集",
      styleHint: "premium commercial film, product storytelling, off-white",
      mode: "draft",
    });

    const renderedPrompt =
      imageGenMocks.generateDraftImage.mock.calls[0]?.[0] ?? "";
    expect(renderedPrompt).toContain("候选人在白色工作台前整理作品集");
    expect(renderedPrompt).toContain("【故事视觉配方】");
    expect(renderedPrompt).toContain("premium commercial film");
    expect(renderedPrompt).toContain("product storytelling");
    expect(renderedPrompt).toContain("off-white");
    expect(renderedPrompt).not.toContain("【美术流派");
  });

  it("generateForMobile draft 有原图时仍先走旧版 flux 草稿快轨", async () => {
    imageGenMocks.generateDraftImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/mobile-draft-edit.png",
      imageKey: "generated/mobile-draft-edit.png",
    });
    const caller = appRouter.createCaller(createAuthContext(400));

    const story = await caller.storyAgent.storyUpsert({
      title: "flux draft 有原图故事",
      projectId: 7400,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "保留人物轮廓，换成暖色办公室灯光",
      originalImageUrl: await sourceImageFixture("mobile"),
      sceneWeight: 1.25,
      mode: "draft",
    });

    expect(imageGenMocks.generateDraftImage).toHaveBeenCalledWith(
      expect.stringContaining("保留人物轮廓，换成暖色办公室灯光")
    );
    expect(imageGenMocks.editImage).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      status: "ok",
      imageUrl: "https://storage.example/generated/mobile-draft-edit.png",
      mode: "draft",
    });
  });

  it("Story Cards 删除画面后 storyGet 不再返回该图", async () => {
    imageGenMocks.generateImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/delete-me.png",
      imageKey: "generated/delete-me.png",
    });
    const caller = appRouter.createCaller(createAuthContext(398));

    const story = await caller.storyAgent.storyUpsert({
      title: "删除故事画面",
      projectId: 7398,
      body: {
        cards: [],
        characters: [],
        shots: [{ shotNo: 1, subject: "窗边的人" }],
      },
    });

    const generated = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "窗边的人回头看见晨光",
    });
    expect(generated.status).toBe("ok");

    await caller.storyAgent.recordSignal({
      storyId: story!.id,
      imageId: generated.imageId,
      action: "swipe_right",
      metadata: { source: "story-cards-accept" },
    });

    const before = await caller.storyAgent.storyGet({ id: story!.id });
    expect(
      (before?.body as { mobileImages?: Array<{ id: number }> }).mobileImages
    ).toEqual([expect.objectContaining({ id: generated.imageId })]);

    await caller.storyAgent.recordSignal({
      storyId: story!.id,
      imageId: generated.imageId,
      action: "swipe_left",
      metadata: { source: "story-cards-delete" },
    });

    const after = await caller.storyAgent.storyGet({ id: story!.id });
    expect(
      (after?.body as { mobileImages?: Array<{ id: number }> }).mobileImages ??
        []
    ).toEqual([]);
  });

  it("只按 exact imageId 删除当前故事的时间线抽帧，不接受普通镜头图片", async () => {
    const caller = appRouter.createCaller(createAuthContext(399));
    const story = await caller.storyAgent.storyUpsert({
      title: "删除时间线抽帧",
      projectId: 7399,
      body: {
        cards: [],
        characters: [],
        shots: [
          { shotNo: 1, stableShotId: "delete-frame-shot", subject: "窗边的人" },
        ],
      },
    });
    const extracted = await createGeneratedImage({
      storyId: story!.id,
      userId: 399,
      shotNo: "1",
      shotIdentity: "delete-frame-shot",
      imageUrl: "https://storage.example/extracted-delete-me.png",
      prompt: "时间线抽帧 · 1234ms · 00:01.234 · 来源 Take 9",
      isCurrent: false,
    });
    const ordinary = await createGeneratedImage({
      storyId: story!.id,
      userId: 399,
      shotNo: "1",
      shotIdentity: "delete-frame-shot",
      imageUrl: "https://storage.example/ordinary-keep-me.png",
      prompt: "普通镜头主图",
      isCurrent: true,
    });

    await expect(
      caller.storyAgent.deleteExtractedFrame({
        storyId: story!.id,
        imageId: ordinary.id,
      })
    ).resolves.toEqual({ status: "error", error: "这张图片不是时间线抽帧" });
    await expect(
      caller.storyAgent.deleteExtractedFrame({
        storyId: story!.id,
        imageId: extracted.id,
      })
    ).resolves.toEqual({ status: "ok", imageId: extracted.id });

    expect(await getGeneratedImageById(extracted.id)).toBeNull();
    expect(await getGeneratedImageById(ordinary.id)).toMatchObject({
      id: ordinary.id,
      prompt: "普通镜头主图",
    });
    const after = await caller.storyAgent.storyGet({ id: story!.id });
    expect((after?.body as { shots?: unknown[] }).shots).toHaveLength(1);
  });

  it("recordSignal 拒绝给其他用户的故事图片打信号", async () => {
    imageGenMocks.generateImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/owned-image.png",
      imageKey: "generated/owned-image.png",
    });
    const owner = appRouter.createCaller(createAuthContext(399));
    const other = appRouter.createCaller(createAuthContext(400));

    const story = await owner.storyAgent.storyUpsert({
      title: "图片信号鉴权",
      projectId: 7399,
      body: { cards: [], characters: [], shots: [] },
    });
    const generated = await owner.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "只有故事主人能评价这张图",
    });
    expect(generated.status).toBe("ok");

    await expect(
      other.storyAgent.recordSignal({
        storyId: story!.id,
        imageId: generated.imageId,
        action: "swipe_left",
      })
    ).resolves.toMatchObject({ status: "error" });
  });

  it("generateForMobile 传入 sceneAnalysis 时按分析组 prompt，空镜不造人", async () => {
    imageGenMocks.generateImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/empty-alley.png",
      imageKey: "generated/empty-alley.png",
    });
    const caller = appRouter.createCaller(createAuthContext(321));

    const story = await caller.storyAgent.storyUpsert({
      title: "空镜故事",
      projectId: 7321,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      styleHint: "delicate watercolor",
      sceneAnalysis: {
        subjectDescription: "雨后的窄巷积水反光",
        isPerson: false,
        recurringCharacter: null,
        action: "雨水沿屋檐落下",
        emotion: "清冷",
        keyElements: ["窄巷", "积水", "路灯倒影"],
        needsCharacterAnchor: false,
        confidence: 75,
        intent: "给招聘者看她能把复杂局面降噪",
        rationale: "这一镜用空巷说明问题被她整理清楚了",
      },
    });

    expect(result.status).toBe("ok");
    expect(result).toMatchObject({
      intent: "给招聘者看她能把复杂局面降噪",
      rationale: "这一镜用空巷说明问题被她整理清楚了",
    });
    expect(imageGenMocks.generateImage).toHaveBeenCalledWith(
      expect.stringContaining("雨后的窄巷积水反光"),
      expect.anything()
    );
    const submittedPrompt = imageGenMocks.generateImage.mock
      .calls[0][0] as string;
    expect(submittedPrompt).toContain("no people");
    expect(submittedPrompt).toContain("no faces");
    expect(submittedPrompt).toContain("delicate watercolor");
    expect(submittedPrompt).not.toContain("这一镜用空巷");
  });

  it("手机生成并右划收下后，Creation 读取为标准镜号主图", async () => {
    imageGenMocks.generateImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/selected-mobile.png",
      imageKey: "generated/selected-mobile.png",
    });
    const caller = appRouter.createCaller(createAuthContext(311));
    const project = await caller.project.create({ name: "跨端图片继承" });
    // 故事为唯一单位后：先有故事，再 classify 把镜头写到该故事名下（带 storyId）
    const story = await caller.storyAgent.storyUpsert({
      title: "跨端故事",
      projectId: project.id,
      body: { cards: [], characters: [], shots: [] },
    });
    await caller.storyAgent.classify({
      projectId: project.id,
      storyId: story!.id,
      cards: [{ content: "雨夜里停在窗边的人" }],
    });

    const generated = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "雨夜窗边的安静停顿",
    });
    expect(generated.status).toBe("ok");

    const pendingAssets = await caller.creationAgent.getProjectAssets({
      storyId: story!.id,
    });
    expect(pendingAssets).toEqual([
      expect.objectContaining({
        id: generated.imageId,
        rawShotNo: "SH01",
        canonicalShotNo: "SH01",
        assignment: "shot",
        status: "pending",
        isPrimary: false,
      }),
    ]);

    await caller.storyAgent.recordSignal({
      storyId: story!.id,
      imageId: generated.imageId,
      action: "swipe_right",
    });
    const selectedAssets = await caller.creationAgent.getProjectAssets({
      storyId: story!.id,
    });
    expect(selectedAssets[0]).toMatchObject({
      status: "selected",
      isPrimary: true,
      selectionSource: "explicit",
    });
  });

  it("storyImages 和 storyGet 只投影用户收下的镜头主图", async () => {
    imageGenMocks.generateImage
      .mockResolvedValueOnce({
        status: "ok",
        imageUrl: "https://storage.example/generated/rejected-frame.png",
        imageKey: "generated/rejected-frame.png",
      })
      .mockResolvedValueOnce({
        status: "ok",
        imageUrl: "https://storage.example/generated/pending-frame.png",
        imageKey: "generated/pending-frame.png",
      })
      .mockResolvedValueOnce({
        status: "ok",
        imageUrl: "https://storage.example/generated/selected-frame.png",
        imageKey: "generated/selected-frame.png",
      });
    const caller = appRouter.createCaller(createAuthContext(312));
    const story = await caller.storyAgent.storyUpsert({
      title: "只显示收下的故事画面",
      projectId: 7312,
      body: {
        cards: [],
        characters: [],
        shots: [{ shotNo: 1, subject: "把优势画出来" }],
      },
    });

    const rejected = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "第一张不满意",
    });
    expect(rejected.status).toBe("ok");
    await caller.storyAgent.recordSignal({
      storyId: story!.id,
      imageId: rejected.imageId,
      action: "swipe_left",
    });

    const pending = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "第二张还没收下",
    });
    expect(pending.status).toBe("ok");

    const selected = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "第三张收下",
    });
    expect(selected.status).toBe("ok");
    await caller.storyAgent.recordSignal({
      storyId: story!.id,
      imageId: selected.imageId,
      action: "swipe_right",
    });

    const storyImages = await caller.storyAgent.storyImages({
      storyId: story!.id,
    });
    expect(storyImages.map(image => image.id)).toEqual([selected.imageId]);
    expect(storyImages[0]).toMatchObject({
      shotNo: "SH01",
      imageUrl: "https://storage.example/generated/selected-frame.png",
    });

    const workspace = await caller.storyAgent.storyGet({ id: story!.id });
    expect(
      (
        workspace?.body as {
          mobileImages?: Array<{ id: number; shotNo: number }>;
        }
      ).mobileImages
    ).toEqual([expect.objectContaining({ id: selected.imageId, shotNo: 1 })]);
  });

  it("storyImages 不投影划走旧图后的 pending 草稿，草稿只留在图片工作区历史", async () => {
    imageGenMocks.generateDraftImage
      .mockResolvedValueOnce({
        status: "ok",
        imageUrl: "https://storage.example/generated/rejected-draft.png",
        imageKey: "generated/rejected-draft.png",
      })
      .mockResolvedValueOnce({
        status: "ok",
        imageUrl: "https://storage.example/generated/current-draft.png",
        imageKey: "generated/current-draft.png",
      });
    const caller = appRouter.createCaller(createAuthContext(313));
    const story = await caller.storyAgent.storyUpsert({
      title: "故事版草稿不消失",
      projectId: 7313,
      body: {
        cards: [],
        characters: [],
        shots: [{ shotNo: 1, subject: "把优势画出来" }],
      },
    });

    const rejected = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "第一张草稿",
      mode: "draft",
    });
    expect(rejected.status).toBe("ok");
    await caller.storyAgent.recordSignal({
      storyId: story!.id,
      imageId: rejected.imageId,
      action: "swipe_left",
    });

    const currentDraft = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "第二张 current 草稿",
      mode: "draft",
    });
    expect(currentDraft.status).toBe("ok");

    const storyImages = await caller.storyAgent.storyImages({
      storyId: story!.id,
    });
    expect(storyImages).toEqual([]);

    const projectAssets = await caller.creationAgent.getProjectAssets({
      storyId: story!.id,
    });
    expect(
      projectAssets.find(asset => asset.id === currentDraft.imageId)
    ).toMatchObject({
      status: "pending",
      isPrimary: false,
      imageUrl: "https://storage.example/generated/current-draft.png",
    });
  });

  it("手机端图生图成功后带 projectId 落库", async () => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/mobile-edit.png",
      imageKey: "generated/mobile-edit.png",
    });
    const caller = appRouter.createCaller(createAuthContext(302));

    const story = await caller.storyAgent.storyUpsert({
      title: "手机图生图故事",
      projectId: 7302,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "保留人物，把背景换成微雨夜色",
      originalImageUrl: await sourceImageFixture("mobile"),
    });

    // 经美术网关，prompt 被追加风格 DNA → 只断言含原 prompt（基底图不变）；手机端 draft 档
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(
      await sourceImageFixture("mobile"),
      expect.stringContaining("保留人物，把背景换成微雨夜色"),
      expect.any(Object)
    );
    expect(imageGenMocks.editImage.mock.calls[0][2]).not.toHaveProperty(
      "characterRef"
    );
    expect(result).toMatchObject({
      status: "ok",
      imageUrl: "https://storage.example/generated/mobile-edit.png",
    });
    const projectImages = await caller.creationAgent.getProjectAssets({
      storyId: story!.id,
    });
    expect(projectImages[0]).toMatchObject({
      projectId: 7302,
      storyId: story!.id,
      userId: 302,
      rawShotNo: "SH01",
      canonicalShotNo: "SH01",
      imageUrl: "https://storage.example/generated/mobile-edit.png",
      generationType: "initial",
      isCurrent: false,
    });
  });

  it("故事有主角参照(role:character, 公网URL) → 图生图带 characterRef 跨镜头锁人物", async () => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/hero-shot.png",
      imageKey: "generated/hero-shot.png",
    });
    const caller = appRouter.createCaller(createAuthContext(308));
    const heroUrl = "https://file.302.ai/hero.png";

    const story = await caller.storyAgent.storyUpsert({
      title: "主角一致故事",
      projectId: 7308,
      body: {
        cards: [],
        characters: [],
        shots: [],
        artDirection: {
          phase: "locked",
          references: [
            {
              id: "r1",
              label: "主角",
              source: "visual-anchor",
              purpose: "fact",
              selected: true,
              role: "character",
              imageUrl: heroUrl,
            },
          ],
        },
      },
    });

    await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "主角在公园散步",
    });

    // 主角参照既作图生图垫图基底（第1参数），又经 --oref/--sref 锁人物长相与人物镜头画风
    expect(imageGenMocks.editImage).toHaveBeenCalledWith(
      heroUrl,
      expect.stringContaining("主角在公园散步"),
      expect.objectContaining({ characterRef: heroUrl, styleRef: heroUrl })
    );
  });

  it("故事有主角参照但 sceneAnalysis 是空镜 → 经 helper 注入 characterRef，不注入 styleRef", async () => {
    imageGenMocks.editImage.mockResolvedValueOnce({
      status: "ok",
      imageUrl: "https://storage.example/generated/empty-shot.png",
      imageKey: "generated/empty-shot.png",
    });
    const caller = appRouter.createCaller(createAuthContext(309));
    const heroUrl = "https://file.302.ai/hero.png";

    const story = await caller.storyAgent.storyUpsert({
      title: "空镜保留锚点故事",
      projectId: 7309,
      body: {
        cards: [],
        characters: [],
        shots: [],
        artDirection: {
          phase: "locked",
          references: [
            {
              id: "r1",
              label: "主角",
              source: "visual-anchor",
              purpose: "fact",
              selected: true,
              role: "character",
              imageUrl: heroUrl,
            },
          ],
        },
      },
    });

    await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      sceneAnalysis: {
        subjectDescription: "雨后的空巷积水反光",
        isPerson: false,
        recurringCharacter: null,
        action: "积水反射路灯",
        emotion: "清冷",
        keyElements: ["空巷", "积水", "路灯"],
        needsCharacterAnchor: false,
        confidence: 75,
      },
    });

    expect(imageGenMocks.editImage).toHaveBeenCalledWith(
      heroUrl,
      expect.stringContaining("雨后的空巷积水反光"),
      expect.objectContaining({
        characterRef: heroUrl,
      })
    );
    expect(imageGenMocks.editImage.mock.calls[0][2]).not.toHaveProperty(
      "styleRef"
    );
  });

  it("手机端出图失败时返回中文错误且不抛出", async () => {
    imageGenMocks.generateImage.mockResolvedValueOnce({
      status: "error",
      message: "302 GPT-image 暂时不可用（HTTP 502）。",
    });
    const caller = appRouter.createCaller(createAuthContext(304));

    const story = await caller.storyAgent.storyUpsert({
      title: "失败也不断线",
      projectId: 7304,
      body: { cards: [], characters: [], shots: [] },
    });

    const result = await caller.storyAgent.generateForMobile({
      storyId: story!.id,
      shotNo: 1,
      prompt: "这次上游失败",
    });

    expect(result.status).toBe("error");
    expect(result.error).toContain("302 GPT-image 暂时不可用");
    const projectImages = await caller.creationAgent.getProjectAssets({
      storyId: story!.id,
    });
    expect(projectImages).toEqual([]);
  });
});

describe("account image library boundary", () => {
  it("uses the authenticated account, hides private fields and rejects anonymous reads", async () => {
    const { createStory } = await import("./repositories/stories");
    const story = await createStory({ userId: 9876, title: "图片归属验收", body: {} });
    const other = await createStory({ userId: 9877, title: "另一个账号", body: {} });
    const owned = await createGeneratedImage({ storyId: story.id, userId: 9876, imageUrl: "/owned.png", prompt: "private" });
    await createGeneratedImage({ storyId: other.id, userId: 9877, imageUrl: "/other.png" });
    const page = await appRouter.createCaller(createAuthContext(9876)).storyAgent.accountImages({});
    expect(page.items.map(image => image.id)).toEqual([owned.id]);
    expect(Object.keys(page.items[0]).sort()).toEqual(["createdAt", "id", "imageUrl", "storyId", "storyTitle"]);
    await expect(appRouter.createCaller({ ...createAuthContext(), user: null }).storyAgent.accountImages({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(appRouter.createCaller(createAuthContext()).storyAgent.accountImages({ before: -1 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

it("MJ chat refinement uses only the selected original and current instruction, leaves timeline unchanged, and replays safely", async () => {
  const userId=77112; const caller=appRouter.createCaller(createAuthContext(userId));
  const story=await caller.storyAgent.storyUpsert({title:"frame refinement",body:{cards:[],shots:[{shotNo:3,stableShotId:"refine-3",subject:"invent a realistic city",videoPrompt:"dramatic shadows"}]}});
  const source=await createGeneratedImage({userId,storyId:story!.id,shotNo:"SH03",shotIdentity:"refine-3",imageUrl:"https://storage.example/source.png",prompt:"video reference",isCurrent:false});
  const { manageVisualPreference } = await import("./services/visualEditUnderstanding");
  await manageVisualPreference({userId,storyId:story!.id,action:"save",scope:"story",text:"点彩需要细腻而极简"});
  const timeline=await getStoryTimeline(story!.id,userId);
  const input={storyId:story!.id,shotNo:3,shotImageRequestId:crypto.randomUUID(),conversationRevision:true,referenceRevision:true,imageProvider:"midjourney" as const,renderReferences:{imageIds:[source.id],assets:{}},explicitInstruction:"Refine the color transitions and nuances; preserve brightness and grayscale values."};
  legnextMocks.generateLegnextImage.mockClear(); imagePromptDirectorMocks.directImagePrompt.mockClear();
  expect(await caller.storyAgent.generateForMobile({...input,costConfirmation:{accepted:true,estimatedCny:0.68}})).toMatchObject({status:"error"});
  expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
  legnextMocks.generateLegnextImage.mockImplementationOnce(async (_prompt, accepted) => {await accepted("legnext:refinement");return {status:"error",providerTaskId:"legnext:refinement",errorCode:"timeout_pending"};});
  const request={...input,shotImageRequestId:crypto.randomUUID(),costConfirmation:{accepted:true as const,estimatedCny:0.81}};
  expect(await caller.storyAgent.generateForMobile(request)).toMatchObject({status:"error",providerTaskId:"legnext:refinement"});
  const [prompt,,options]=legnextMocks.generateLegnextImage.mock.calls.at(-1)!;
  expect(options).toEqual({referenceImageUrl:source.imageUrl,editMode:"retexture",inlinePoll:false});
  // Retexture carries only the user's words plus the fixed keep-the-rest sentence, on one line.
  expect(prompt).toBe(`${input.explicitInstruction} Unless explicitly targeted by this edit, preserve overall brightness, grayscale values, contrast, composition, abstraction, object shapes, sizes, positions and existing text exactly. Do not add unrequested objects, shadows or light effects.`);
  expect(prompt).not.toMatch(/点彩需要细腻而极简|never override the current request|\n|--v/);
  expect(prompt).not.toMatch(/invent a realistic city|dramatic shadows/);
  const { getStoryById: readStory } = await import("./repositories/stories");
  const storedTask=(((await readStory(story!.id,userId))!.body as Record<string,unknown>).storyboardImageTasks as Array<{requestId:string;meta:{prompt:string}}>).find(task=>task.requestId===request.shotImageRequestId);
  expect(storedTask?.meta.prompt).toBe(prompt);
  expect(imagePromptDirectorMocks.directImagePrompt).not.toHaveBeenCalled();
  legnextMocks.resumeLegnextImage.mockResolvedValueOnce({status:"ok",imageUrl:"/refined.png",imageKey:"refined",candidates:[{imageUrl:"/refined.png",imageKey:"refined"}]});
  expect(await caller.storyAgent.recoverStoryboardImage({storyId:story!.id,requestId:request.shotImageRequestId})).toMatchObject({status:"ok"});
  expect(await caller.storyAgent.chatImageRevisions({storyId:story!.id})).toEqual(expect.arrayContaining([expect.objectContaining({sourceImageId:source.id,sourceImageUrl:source.imageUrl,editMode:"retexture",status:"succeeded"})]));
  expect(await getGeneratedImageById(source.id)).toMatchObject({isCurrent:false});expect(await getStoryTimeline(story!.id,userId)).toEqual(timeline);
  await caller.storyAgent.generateForMobile(request);expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
});


it("sends the existing art director's Chinese-edit compilation through the real render gate to MJ", async () => {
  const inference = await import("./_core/inferenceOrchestrator");
  const assets = await import("./services/imageAssets");
  const { inspectVisualEdit } = await import("./services/visualEditUnderstanding");
  const compiled = "Increase tree-species variety using delicate pointillist color transitions. Preserve the paper airplane, UI text, shapes, composition, luminance and contrast.";
  const vision = vi.spyOn(inference, "runInference").mockResolvedValueOnce({model:"test-vision",result:{choices:[{message:{content:JSON.stringify({observed:"纸飞机飞过森林",change:["更多树种"],preserve:["原有明暗和构图"],uncertain:[],editPromptEnglish:compiled})}}]}} as never);
  const materialize = vi.spyOn(assets, "materializeImageInput").mockResolvedValue(await sourceImageFixture("refinement"));
  try {
    const userId=77113; const caller=appRouter.createCaller(createAuthContext(userId));
    const recipe={version:1,updatedAt:1,sourceCandidateIds:[],style:["pointillism"],palette:[],light:[],composition:[],material:[],negative:[],system:{name:"微彩",englishPrompt:"Delicate colorful stippled surfaces.",objectRules:[],motionRules:[],continuityRules:[],referenceImageIds:[],confirmedAt:1}};
    const story=await caller.storyAgent.storyUpsert({title:"Chinese art edit",body:{cards:[],shots:[{shotNo:3,stableShotId:"art-3",subject:"old unrelated scene"}],artDirection:{recipe,recipeVersions:[recipe]}}});
    const source=await createGeneratedImage({userId,storyId:story!.id,shotNo:"SH03",shotIdentity:"art-3",imageUrl:"https://storage.example/forest.png",isCurrent:false});
    const instruction="森林的树木品种太少了，要更多一些，其他不要变";
    await inspectVisualEdit({userId,storyId:story!.id,stableShotId:"art-3",imageId:source.id,instruction,language:"zh"});
    expect(vision).toHaveBeenCalledTimes(1);
    const messages=vision.mock.calls[0][0].messages;
    expect(messages[0].content).toContain("constrained-edit mode");
    expect(JSON.stringify(messages[1].content)).toContain("Delicate colorful stippled surfaces.");
    legnextMocks.generateLegnextImage.mockClear();
    legnextMocks.generateLegnextImage.mockResolvedValueOnce({status:"error",error:"fixture: stop before provider"});
    await caller.storyAgent.generateForMobile({storyId:story!.id,shotNo:3,shotImageRequestId:crypto.randomUUID(),conversationRevision:true,referenceRevision:true,imageProvider:"midjourney",renderReferences:{imageIds:[source.id],assets:{}},explicitInstruction:instruction,costConfirmation:{accepted:true,estimatedCny:0.81}});
    expect(legnextMocks.generateLegnextImage).toHaveBeenCalledTimes(1);
    const [sent,,options]=legnextMocks.generateLegnextImage.mock.calls[0];
    expect(sent).toContain(compiled);
    expect(sent).not.toContain(instruction);
    expect(sent).not.toMatch(/old unrelated scene|no (?:text|logos)/i);
    expect(options).toMatchObject({referenceImageUrl:source.imageUrl,editMode:"retexture"});
    expect(vision).toHaveBeenCalledTimes(1);
    expect((await getGeneratedImageById(source.id))?.isCurrent).toBe(false);
  } finally {vision.mockRestore();materialize.mockRestore();}
});

it("routes an explicitly quoted 302 MJ edit to Edits, never Legnext or Imagine", async () => {
  const userId=77115; const caller=appRouter.createCaller(createAuthContext(userId));
  const story=await caller.storyAgent.storyUpsert({title:"302 edit",body:{cards:[],shots:[{shotNo:3,stableShotId:"302-shot"}]}});
  const source=await createGeneratedImage({userId,storyId:story!.id,shotNo:"SH03",shotIdentity:"302-shot",imageUrl:"https://storage.example/original.png",isCurrent:false});
  const input={storyId:story!.id,shotNo:3,shotImageRequestId:crypto.randomUUID(),conversationRevision:true,referenceRevision:true,imageProvider:"midjourney" as const,renderReferences:{imageIds:[source.id],assets:{}},explicitInstruction:"Use 302 MJ: finer existing colors only. Preserve luminance, grayscale, shapes and positions."};
  legnextMocks.generateLegnextImage.mockClear(); mj302Mocks.generate302MjEdit.mockClear();
  expect(await caller.storyAgent.generateForMobile({...input,costConfirmation:{accepted:true,estimatedCny:0.81}})).toMatchObject({status:"error"});
  expect(mj302Mocks.generate302MjEdit).not.toHaveBeenCalled();
  mj302Mocks.generate302MjEdit.mockImplementationOnce(async (_image,_prompt,accepted)=>{await accepted("123456789"); return {status:"error",providerTaskId:"123456789",errorCode:"timeout_pending"};});
  const request={...input,shotImageRequestId:crypto.randomUUID(),costConfirmation:{accepted:true as const,estimatedCny:0.34}};
  expect(await caller.storyAgent.generateForMobile(request)).toMatchObject({providerTaskId:"123456789"});
  expect(mj302Mocks.generate302MjEdit).toHaveBeenCalledWith(source.imageUrl,expect.stringContaining("finer existing colors"),expect.any(Function));
  expect(legnextMocks.generateLegnextImage).not.toHaveBeenCalled();
  mj302Mocks.resume302MjEdit.mockResolvedValueOnce({status:"ok",imageUrl:"/302.png",imageKey:"302",candidates:[{imageUrl:"/302.png",imageKey:"302"}]});
  expect(await caller.storyAgent.recoverStoryboardImage({storyId:story!.id,requestId:request.shotImageRequestId})).toMatchObject({status:"ok"});
  await caller.storyAgent.generateForMobile(request); expect(mj302Mocks.generate302MjEdit).toHaveBeenCalledTimes(1);
});

it("quotes and recovers a cheaper Kontext edit without a second POST or timeline replacement", async () => {
  const userId = 77116; const caller = appRouter.createCaller(createAuthContext(userId));
  const story = await caller.storyAgent.storyUpsert({ title: "Kontext edit", body: { cards: [], shots: [{ shotNo: 3, stableShotId: "flux-shot" }] } });
  const source = await createGeneratedImage({ userId, storyId: story!.id, shotNo: "SH03", shotIdentity: "flux-shot", imageUrl: "https://storage.example/original.png", isCurrent: false });
  const before = await getStoryTimeline(story!.id, userId);
  const input = { storyId: story!.id, shotNo: 3, shotImageRequestId: crypto.randomUUID(), conversationRevision: true, referenceRevision: true, imageProvider: "gpt-image" as const, renderReferences: { imageIds: [source.id], assets: {} }, explicitInstruction: "Use 302 FLUX Kontext Pro Edits. Refine existing colors only; preserve luminance, grayscale, shapes and positions." };
  fluxMocks.generate302FluxEdit.mockClear(); imageGenMocks.editImage.mockClear();
  expect(await caller.storyAgent.generateForMobile({ ...input, costConfirmation: { accepted: true, estimatedCny: 1.43 } })).toMatchObject({ status: "error" });
  expect(fluxMocks.generate302FluxEdit).not.toHaveBeenCalled();
  const id = "251c4e06-7bd1-4f68-8fa7-f89fa61a96e7";
  fluxMocks.generate302FluxEdit.mockImplementationOnce(async (_image, _prompt, accepted) => { await accepted(id); return { status: "error", providerTaskId: id, errorCode: "timeout_pending" }; });
  const request = { ...input, shotImageRequestId: crypto.randomUUID(), costConfirmation: { accepted: true as const, estimatedCny: 0.27 } };
  expect(await caller.storyAgent.generateForMobile(request)).toMatchObject({ providerTaskId: id });
  expect(fluxMocks.generate302FluxEdit).toHaveBeenCalledWith(source.imageUrl, expect.stringContaining("Refine existing colors only"), expect.any(Function));
  expect(imageGenMocks.editImage).not.toHaveBeenCalled();
  fluxMocks.resume302FluxEdit.mockResolvedValueOnce({ status: "ok", imageUrl: "/flux.png", imageKey: "flux" });
  expect(await caller.storyAgent.recoverStoryboardImage({ storyId: story!.id, requestId: request.shotImageRequestId })).toMatchObject({ status: "ok" });
  await caller.storyAgent.generateForMobile(request);
  expect(fluxMocks.generate302FluxEdit).toHaveBeenCalledTimes(1);
  expect(await getStoryTimeline(story!.id, userId)).toEqual(before);
  expect(await caller.storyAgent.chatImageRevisions({ storyId: story!.id })).toEqual(expect.arrayContaining([expect.objectContaining({ sourceImageId: source.id, status: "succeeded" })]));
});

it("recovers a synchronous Dev edit and preserves the explicitly acknowledged unknown Pro request",async()=>{
  const userId=77117;const caller=appRouter.createCaller(createAuthContext(userId));
  const story=await caller.storyAgent.storyUpsert({title:"Dev original edit",body:{cards:[],shots:[{shotNo:3,stableShotId:"dev-shot"}]}});
  const source=await createGeneratedImage({userId,storyId:story!.id,shotNo:"SH03",shotIdentity:"dev-shot",imageUrl:"https://storage.example/original.png",isCurrent:false});
  const before=await getStoryTimeline(story!.id,userId);
  const input={storyId:story!.id,shotNo:3,shotImageRequestId:crypto.randomUUID(),conversationRevision:true,referenceRevision:true,imageProvider:"gpt-image" as const,renderReferences:{imageIds:[source.id],assets:{}},explicitInstruction:"Use 302 FLUX Kontext Pro Edits. Refine colors only; preserve luminance and shape."};
  fluxMocks.generate302FluxEdit.mockResolvedValueOnce({status:"error",submissionUncertain:true,message:"HTTP 500"});
  await caller.storyAgent.generateForMobile({...input,costConfirmation:{accepted:true,estimatedCny:0.27}});
  fluxMocks.generate302FluxDevEdit.mockClear();
  const request={...input,shotImageRequestId:crypto.randomUUID(),explicitInstruction:input.explicitInstruction.replace("Pro","Dev"),costConfirmation:{accepted:true as const,estimatedCny:0.21}};
  await caller.storyAgent.generateForMobile(request);expect(fluxMocks.generate302FluxDevEdit).not.toHaveBeenCalled();
  fluxMocks.generate302FluxDevEdit.mockImplementationOnce(async(_image,_prompt,ready)=>{await ready("https://file.302.ai/dev.png");return {status:"error",providerResultUrl:"https://file.302.ai/dev.png",errorCode:"timeout_pending"};});
  const approved={...request,costConfirmation:{...request.costConfirmation,continueAfterUnknownRequestId:input.shotImageRequestId}};
  expect(await caller.storyAgent.generateForMobile(approved)).toMatchObject({status:"error",recoveryPending:true});
  fluxMocks.resume302FluxResult.mockResolvedValueOnce({status:"ok",imageUrl:"/dev.png",imageKey:"dev-result"});
  const recovered=await caller.storyAgent.recoverStoryboardImage({storyId:story!.id,requestId:request.shotImageRequestId});
  expect(recovered).toMatchObject({status:"ok",imageUrl:"/dev.png"});
  await caller.storyAgent.generateForMobile(approved);expect(fluxMocks.generate302FluxDevEdit).toHaveBeenCalledTimes(1);
  expect(await getStoryTimeline(story!.id,userId)).toEqual(before);
  expect(await caller.storyAgent.chatImageRevisions({storyId:story!.id})).toEqual(expect.arrayContaining([
    expect.objectContaining({requestId:input.shotImageRequestId,status:"unknown"}),
    expect.objectContaining({requestId:request.shotImageRequestId,status:"succeeded",sourceImageId:source.id})]));
});
