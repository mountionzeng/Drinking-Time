import { sourceImageFixture as sourceFixture } from "../testFixtures/sourceImage";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { onTestFinished } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertChapter } from "../repositories/chapters";
import { bookVideoShotId } from "../../shared/warehouseVideoSequence";
import { bookMediaRouter } from "../routers/bookMedia";
import type { TrpcContext } from "../_core/context";
import { ENV } from "../_core/env";
import { withVideoElementRule } from "../../shared/videoMotionPolicy";
import {
  createImageSignal,
  createGeneratedImage,
  createStory,
  createVideoTake,
  getStoryVideoTakes,
  resetMemoryStateForTesting,
  updateStory,
  updateStoryTimeline,
} from "../db";
import {
  explainVideoProviderError,
  isUnknownVideoSubmissionFailure,
  refreshVideoTakeStatus,
  sanitizeVideoPrompt,
  startShotVideoJob,
} from "./videoJobs";
import { fromYuan } from "../../shared/computeMoney";
import { grantCredit } from "./computeLedger";
import * as media from "./mediaComputeBilling";
import { migrateStoryPromptLineage } from "./promptLineageMigration";
import { getStoryPromptProjection } from "./promptLineage";

const saved = {
  api302Key: ENV.api302Key,
  api302BaseUrl: ENV.api302BaseUrl,
  openaiNextApiKey: ENV.openaiNextApiKey,
  openaiNextBaseUrl: ENV.openaiNextBaseUrl,
  openaiNextVisionModel: ENV.openaiNextVisionModel,
  databaseUrl: ENV.databaseUrl,
  video302Model: ENV.video302Model,
  video302SubmitPath: ENV.video302SubmitPath,
  video302PollPath: ENV.video302PollPath,
  video302ImageField: ENV.video302ImageField,
  video302Motion: ENV.video302Motion,
  videoPrompt302Model: ENV.videoPrompt302Model,
  videoPrompt302TimeoutMs: ENV.videoPrompt302TimeoutMs,
};

beforeEach(() => {
  resetMemoryStateForTesting();
  ENV.databaseUrl = "";
  ENV.api302Key = "test-302-key";
  ENV.api302BaseUrl = "https://api.302.ai";
  ENV.openaiNextApiKey = "";
  ENV.openaiNextBaseUrl = "https://api.openai-next.com";
  ENV.openaiNextVisionModel = "qwen3-vl-plus";
  ENV.video302Model = "test-video-model";
  ENV.video302SubmitPath = "/302/submit/{model}";
  ENV.video302PollPath = "";
  ENV.video302ImageField = "image_url";
  ENV.video302Motion = "low";
  ENV.videoPrompt302Model = "";
  ENV.videoPrompt302TimeoutMs = "30000";
});

afterEach(() => {
  ENV.api302Key = saved.api302Key;
  ENV.api302BaseUrl = saved.api302BaseUrl;
  ENV.openaiNextApiKey = saved.openaiNextApiKey;
  ENV.openaiNextBaseUrl = saved.openaiNextBaseUrl;
  ENV.openaiNextVisionModel = saved.openaiNextVisionModel;
  ENV.databaseUrl = saved.databaseUrl;
  ENV.video302Model = saved.video302Model;
  ENV.video302SubmitPath = saved.video302SubmitPath;
  ENV.video302PollPath = saved.video302PollPath;
  ENV.video302ImageField = saved.video302ImageField;
  ENV.video302Motion = saved.video302Motion;
  ENV.videoPrompt302Model = saved.videoPrompt302Model;
  ENV.videoPrompt302TimeoutMs = saved.videoPrompt302TimeoutMs;
  vi.unstubAllGlobals();
});

describe("videoJobs", () => {
  it("quotes a rejected book still without purchasing and submits one nine-second Wan job for duplicate confirmations", async () => {
    const story = await createStory({ userId: 1, title: "城墙", body: {} });
    const source = await sourceFixture("book-video-retry");
    const folder = await mkdtemp(path.join(tmpdir(), "book-video-retry-"));
    const previousDir = ENV.localImageDir;
    ENV.localImageDir = folder;
    onTestFinished(async () => { ENV.localImageDir = previousDir; await rm(folder, { recursive: true, force: true }); });
    await writeFile(path.join(folder, "source.png"), Buffer.from(source.split(",")[1], "base64"));
    const image = await createGeneratedImage({ userId: 1, storyId: story.id, projectId: null, imageUrl: "/api/images/source.png",
      imageKey: "source.png", prompt: "城墙", generationType: "initial", isCurrent: false });
    const chapter = await insertChapter({ storyId: story.id, userId: 1, content: { title: "分镜", layout: null, blocks: {
      body: "有人喊话\n![图片](/api/images/source.png)", manuscriptKind: "storyboard", blockIds: ["shot", "picture"],
      writingStyle: [{ id: "shot", format: "shot", parentId: null, collapsed: false }, { id: "picture", format: "text", parentId: "shot", collapsed: false }],
      containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null,
    } } });
    const original = { storyId: story.id, userId: 1, stableShotId: await bookVideoShotId(chapter.id, "picture"), provider: "302",
      model: "viduq2-pro-fast", status: "failed" as const, errorMessage: "第 1 张输入图未通过 Vidu 审核（AuditSubmitIllegal）",
      sourceImageId: image.id, prompt: "镜头随人物目光抬起，第五秒停在城墙。", durationSec: 9, aspectRatio: "1:1", extractionCapability: "unavailable" as const };
    const failed = await createVideoTake(original);
    const duplicate = await createVideoTake(original);
    const remote = vi.fn<typeof fetch>(async (_url, init) => Response.json(init?.method === "GET"
      ? { data: { status: "processing" } } : { data: { id: "wan-123" } }));
    vi.stubGlobal("fetch", remote);
    const caller = bookMediaRouter.createCaller({ user: { id: 1 }, req: {}, res: {} } as TrpcContext);
    const target = { storyId: story.id, takeId: failed.id };
    const quote = await caller.quoteVideoRetry(target);
    expect(quote).toMatchObject({ shotNo: 1, title: "有人喊话", imageId: image.id, estimatedCny: 0.34, durationSec: 9, receipt: null });
    const confirm = { ...target, fingerprint: quote.fingerprint, estimatedCny: quote.estimatedCny, accepted: true as const };
    await expect(caller.submitVideoRetry({ ...confirm, accepted: false as true })).rejects.toThrow();
    await expect(caller.submitVideoRetry({ ...confirm, estimatedCny: 0 })).rejects.toThrow();
    await expect(caller.submitVideoRetry({ ...confirm, fingerprint: "a".repeat(64) })).rejects.toThrow();
    await expect(caller.quoteVideoRetry({ ...target, storyId: story.id + 1 })).rejects.toThrow();
    const otherUser = bookMediaRouter.createCaller({ user: { id: 2 }, req: {}, res: {} } as TrpcContext);
    await expect(otherUser.quoteVideoRetry(target)).rejects.toThrow();
    expect(remote).not.toHaveBeenCalled();
    const [first, second] = await Promise.all([caller.submitVideoRetry(confirm), caller.submitVideoRetry({ ...confirm, takeId: duplicate.id })]);
    expect(first.take.id).toBe(second.take.id);
    expect(first.take.id).not.toBe(failed.id);
    expect(remote).toHaveBeenCalledTimes(1);
    expect(String(remote.mock.calls[0][0])).toMatch(/\/wan-2\.2-i2v-fast$/);
    expect(JSON.parse(String(remote.mock.calls[0][1]?.body))).toMatchObject({ image: source, prompt: withVideoElementRule(original.prompt),
      frames_per_second: 12, num_frames: 109, resolution: "480p" });
    expect((await caller.quoteVideoRetry(target)).receipt).toMatchObject({ id: first.take.id, status: "processing" });
    await refreshVideoTakeStatus(first.take.id, 1);
    expect(String(remote.mock.lastCall?.[0])).toMatch(/\/302\/task\/wan-123\/fetch$/);
    expect((await getStoryVideoTakes(story.id, 1)).filter(take => take.status === "failed")).toHaveLength(2);
  });

  it("keeps book image video separate from unrelated storyboard context and reuses its request", async () => {
    const folder = await mkdtemp(path.join(tmpdir(),"book-video-source-"));
    const previousDir = ENV.localImageDir;
    ENV.localImageDir = folder;
    onTestFinished(async () => { ENV.localImageDir=previousDir; await rm(folder,{recursive:true,force:true}); });
    const source=await sourceFixture("book");
    await writeFile(path.join(folder,"book.png"),Buffer.from(source.split(",")[1],"base64"));
    const story = await createStory({ userId: 1, title: "书内图", body: { shots: [{ shotNo: 1, videoPrompt: "定格", subject: "不相关镜头" }] } });
    const image = await createGeneratedImage({ userId: 1, projectId: null, storyId: story.id,
      shotNo: "PUBLISHING-COVER-1", imageUrl: "/api/images/book.png", imageKey: null,
      prompt: "书内插图", generationType: "initial", isCurrent: false });
    const chapter = await insertChapter({ storyId: story.id, userId: 1, content: { title: "书", layout: null, blocks: {
      body: "![图片](/api/images/book.png)", writingStyle: [{ id: "picture", format: "text", parentId: null, collapsed: false }],
      blockIds: ["picture"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null,
    } } });
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ taskId: "book-video-task" }) }));
    vi.stubGlobal("fetch", fetch);
    const request = { storyId: story.id, shotNo: 1, stableShotId: "book:1:test", imageId: image.id, bookTarget: { chapterId: chapter.id, moduleId: "picture" }, prompt: "人物转身", directorPromptApproved: true, rerenderRequestId: "book-request-123" };
    const result = await startShotVideoJob(request, 1);
    expect(result.status).toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(1);
    const submitted = JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(submitted.image_url).toBe(source);
    expect(submitted.prompt).not.toContain("不相关镜头");
    expect(submitted.prompt).toContain("人物转身");
    await startShotVideoJob(request, 1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await startShotVideoJob({ ...request, bookTarget: { ...request.bookTarget, moduleId: "removed" } }, 1)).status).toBe("error");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("allows using an article's referenced illustration across any shot in the same story", async () => {
    const story = await createStory({ userId: 1, projectId: null, title: "复用插图", body: {} });
    const image = await createGeneratedImage({ userId: 1, projectId: null, storyId: story.id,
      shotNo: "PUBLISHING-COVER-1", imageUrl: await sourceFixture("QQ=="), imageKey: null,
      prompt: "已选插图", generationType: "initial", isCurrent: false });
    await updateStory(story.id, 1, { body: { shots: [
      { stableShotId: "article-shot", shotIdentity: "article-shot", shotNo: 1, action: "人物转身", publishingVideo: { referenceImageId: image.id } },
      { stableShotId: "unrelated-shot", shotIdentity: "unrelated-shot", shotNo: 2, action: "人物转身" },
      { stableShotId: "supplement-shot", shotIdentity: "supplement-shot", shotNo: 3, action: "手部特写", publishingVideo: { continuityImageId: image.id } },
    ] } });
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ taskId: "reuse-illustration" }) }));
    vi.stubGlobal("fetch", fetch);
    const otherShot = await startShotVideoJob({ storyId: story.id, shotNo: 2, stableShotId: "unrelated-shot", imageId: image.id, prompt: "人物转身", directorPromptApproved: true }, 1);
    expect(otherShot.status).toBe("ok");
    const result = await startShotVideoJob({ storyId: story.id, shotNo: 1, stableShotId: "article-shot", imageId: image.id, prompt: "人物转身", directorPromptApproved: true }, 1);
    expect(result.status).toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String((fetch.mock.calls[1] as unknown as [string, RequestInit])[1].body)).image_url).toBe(image.imageUrl);
    if (result.status === "ok") expect(result.take.sourceImageId).toBe(image.id);
    const wrongUser = await startShotVideoJob({ storyId: story.id, shotNo: 2, stableShotId: "unrelated-shot", imageId: image.id, prompt: "人物转身" }, 2);
    expect(wrongUser.status).toBe("error");
  });

  it("does not mark a newly submitted take unfollowable before the provider receipt arrives", async () => {
    const story = await createStory({ userId: 1, title: "Pending receipt", body: {} });
    const take = await createVideoTake({ userId: 1, projectId: null, storyId: story.id,
      stableShotId: "shot-1", sourceImageId: null, status: "submitted", taskId: null,
      provider: "302", model: "viduq2-pro-fast", prompt: "Fly", durationSec: 8,
      aspectRatio: "1:1", extractionCapability: "unavailable" });
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const result = await refreshVideoTakeStatus(take.id, 1);
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.take.status).toBe("submitted");
    expect(fetch).not.toHaveBeenCalled();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(Date.now() + 6 * 60_000));
      const stale = await refreshVideoTakeStatus(take.id, 1);
      if (stale.status === "ok") expect(stale.take.status).toBe("unfollowable");
    } finally { vi.useRealTimers(); }
  });

  it("uses an explicitly selected extracted first frame without promoting it to current image", async () => {
    const story = await createStory({ userId: 1, title: "Frame", body: {} });
    const frame = await createGeneratedImage({ userId: 1, projectId: null, storyId: story.id,
      shotNo: "SH03", shotIdentity: "imported-shot-3", imageUrl: await sourceFixture("QQ=="),
      imageKey: null, prompt: "Extracted reference", generationType: "initial", isCurrent: false });
    const shots = [
      { shotNo: 3, stableShotId: "imported-shot-3", subject: "Flight", videoPrompt: "Fly forward",
        generationParams: JSON.stringify({ storyboardFrameRoles: { firstImageId: frame.id } }) },
      { shotNo: 4, stableShotId: "other-shot", subject: "Other" },
    ];
    await updateStory(story.id, 1, { body: { shots } });
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ taskId: "extracted-frame-task" }) }));
    vi.stubGlobal("fetch", fetch);
    const request = { storyId: story.id, shotNo: 3, stableShotId: "imported-shot-3", imageId: frame.id,
      prompt: "Fly forward", directorPromptApproved: true };
    expect((await startShotVideoJob(request, 2)).status).toBe("error");
    expect(fetch).not.toHaveBeenCalled();
    const crossShot = await startShotVideoJob({ ...request, shotNo: 4, stableShotId: "other-shot" }, 1);
    expect(crossShot.status).toBe("ok");
    const result = await startShotVideoJob(request, 1);
    expect(result.status).toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(2);
    if (result.status === "ok") expect(result.take.sourceImageId).toBe(frame.id);
    await createImageSignal({ userId: 1, storyId: story.id, imageId: frame.id, action: "swipe_left", metadata: null });
    expect((await startShotVideoJob(request, 1)).status).toBe("error");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  async function selectImage(storyId: number, imageId: number) {
    await createImageSignal({
      userId: 1,
      storyId,
      imageId,
      action: "swipe_right",
      metadata: null,
    });
  }

  async function migrateStoryPrompts(storyId: number, body: unknown) {
    await migrateStoryPromptLineage({
      storyId,
      userId: 1,
      body,
      source: "initial",
    });
    const projection = await getStoryPromptProjection({ storyId, userId: 1 });
    expect(projection).not.toBeNull();
    return projection!;
  }

  it("creates a processing take from a story frame without storing raw image input in the snapshot", async () => {
    const story = await createStory({
      userId: 1,
      projectId: null,
      title: "故事",
      body: {
        cards: [],
        characters: [],
        shots: [
          {
            stableShotId: "shot-05",
            shotIdentity: "shot-05",
            shotNo: 5,
            subject: "前一镜",
            action: "走近",
            dialogue: "",
            shotType: "",
            beat: "build",
            cameraAngle: "",
            cameraMove: "",
            location: "",
            timeLight: "",
            mood: "",
            sound: "",
            styleRef: "",
            note: "",
            emotion: "",
            sourceCardContent: "",
          },
          {
            stableShotId: "shot-06",
            shotIdentity: "shot-06",
            shotNo: 6,
            subject: "窗边",
            action: "转身",
            dialogue: "",
            shotType: "",
            beat: "turn",
            cameraAngle: "",
            cameraMove: "",
            location: "",
            timeLight: "",
            mood: "",
            sound: "",
            styleRef: "",
            note: "",
            emotion: "",
            sourceCardContent: "",
          },
          {
            stableShotId: "shot-07",
            shotIdentity: "shot-07",
            shotNo: 7,
            subject: "后一镜",
            action: "离开",
            dialogue: "",
            shotType: "",
            beat: "release",
            cameraAngle: "",
            cameraMove: "",
            location: "",
            timeLight: "",
            mood: "",
            sound: "",
            styleRef: "",
            note: "",
            emotion: "",
            sourceCardContent: "",
          },
        ],
      },
    });
    const previousImage = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH05",
      shotIdentity: "shot-05",
      imageUrl: await sourceFixture("BBBB"),
      imageKey: null,
      prompt: "previous selected frame",
      generationType: "initial",
      isCurrent: true,
    });
    const image = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH06",
      shotIdentity: "shot-06",
      imageUrl: await sourceFixture("AAAA"),
      imageKey: null,
      prompt: "frame prompt",
      generationType: "initial",
      isCurrent: true,
    });
    const nextImage = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH07",
      shotIdentity: "shot-07",
      imageUrl: await sourceFixture("CCCC"),
      imageKey: null,
      prompt: "next selected frame",
      generationType: "initial",
      isCurrent: true,
    });
    await selectImage(story.id, previousImage.id);
    await selectImage(story.id, image.id);
    await selectImage(story.id, nextImage.id);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ taskId: "task-6" }),
      }))
    );

    const result = await startShotVideoJob(
      {
        storyId: story.id,
        shotNo: 6,
        stableShotId: "shot-06",
        imageId: image.id,
        previousReferenceImageId: previousImage.id,
        nextReferenceImageId: nextImage.id,
        prompt: "gentle camera move",
        durationSec: 5,
      },
      1
    );

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.take).toMatchObject({
      status: "processing",
      taskId: "task-6",
      stableShotId: "shot-06",
      sourceImageId: image.id,
    });
    expect(JSON.stringify(result.take.parameterSnapshot)).not.toContain(
      "data:image"
    );
    expect(JSON.stringify(result.take.parameterSnapshot)).toContain(
      "[source-image]"
    );
    expect(result.take.parameterSnapshot).toMatchObject({
      model: "test-video-model",
      submitPath: "/302/submit/{model}",
      imageField: "image_url",
      motion: "low",
      previousReferenceImageId: previousImage.id,
      previousReferenceShotNo: "SH05",
      nextReferenceImageId: nextImage.id,
      nextReferenceShotNo: "SH07",
      promptDirector: {
        engineering: {
          version: "video-prompt-engineering/v3",
          editorHardConstraints: expect.stringContaining("转身"),
          continuityIn: expect.stringContaining("前一镜参考图：SH05"),
          continuityOut: expect.stringContaining("后一镜参考图：SH07"),
          finalPrompt: expect.stringContaining("Editor hard constraints"),
        },
      },
    });
    const requestBody = JSON.parse(
      String((globalThis.fetch as any).mock.calls[0][1].body)
    );
    expect(requestBody.image_url).toBe(await sourceFixture("AAAA"));
    expect(requestBody.prompt).toContain("Editor hard constraints");
    expect(requestBody.prompt).toContain("转身");
    expect(requestBody.prompt).toContain("boundary guidance only");
    expect(requestBody.prompt).toContain("前一镜参考图：SH05");
    expect(requestBody.prompt).toContain("后一镜参考图：SH07");
    expect(requestBody.prompt).toContain("previous selected frame");
    expect(requestBody.prompt).toContain("next selected frame");
  });

  it("rejects a rejected source image before submitting a video job", async () => {
    const story = await createStory({
      userId: 1,
      projectId: null,
      title: "故事",
      body: {
        shots: [
          {
            stableShotId: "shot-01",
            shotIdentity: "shot-01",
            shotNo: 1,
            subject: "窗边",
          },
        ],
      },
    });
    const image = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH01",
      shotIdentity: "shot-01",
      imageUrl: await sourceFixture("AAAA"),
      imageKey: null,
      prompt: "rejected frame",
      generationType: "initial",
      isCurrent: false,
    });
    await createImageSignal({
      userId: 1,
      storyId: story.id,
      imageId: image.id,
      action: "swipe_left",
      metadata: null,
    });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    const result = await startShotVideoJob(
      {
        storyId: story.id,
        shotNo: 1,
        stableShotId: "shot-01",
        imageId: image.id,
        prompt: "gentle camera move",
      },
      1
    );

    expect(result).toEqual({
      status: "error",
      error: "首帧图不存在或不可用",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("allows rendering a video using a same-story image from another shot or unassigned pool", async () => {
    const story = await createStory({
      userId: 1,
      projectId: null,
      title: "跨镜头图片渲染",
      body: {
        shots: [
          {
            stableShotId: "shot-01",
            shotIdentity: "shot-01",
            shotNo: 1,
            subject: "窗边",
          },
          {
            stableShotId: "shot-02",
            shotIdentity: "shot-02",
            shotNo: 2,
            subject: "走廊",
          },
        ],
      },
    });
    const otherShotImage = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH02",
      shotIdentity: "shot-02",
      imageUrl: await sourceFixture("AAAA"),
      imageKey: null,
      prompt: "shot 02 frame",
      generationType: "initial",
      isCurrent: true,
    });
    const unassignedImage = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: null,
      shotIdentity: null,
      imageUrl: await sourceFixture("BBBB"),
      imageKey: null,
      prompt: "unassigned frame",
      generationType: "initial",
      isCurrent: false,
    });
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ taskId: "task-cross-shot" }),
    }));
    vi.stubGlobal("fetch", fetch);

    const fromOtherShot = await startShotVideoJob(
      {
        storyId: story.id,
        shotNo: 1,
        stableShotId: "shot-01",
        imageId: otherShotImage.id,
        prompt: "gentle camera move",
        directorPromptApproved: true,
      },
      1
    );
    expect(fromOtherShot.status).toBe("ok");

    const fromUnassigned = await startShotVideoJob(
      {
        storyId: story.id,
        shotNo: 1,
        stableShotId: "shot-01",
        imageId: unassignedImage.id,
        prompt: "gentle camera move",
        directorPromptApproved: true,
      },
      1
    );
    expect(fromUnassigned.status).toBe("ok");
  });

  it("rejects a stale video compilation id before calling the provider", async () => {
    const body = {
      shots: [
        {
          stableShotId: "shot-01",
          shotIdentity: "shot-01",
          shotNo: 1,
          subject: "窗边",
          cameraMove: "固定机位",
        },
      ],
    };
    const story = await createStory({
      userId: 1,
      projectId: null,
      title: "故事",
      body,
    });
    const image = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH01",
      shotIdentity: "shot-01",
      imageUrl: await sourceFixture("AAAA"),
      imageKey: null,
      prompt: "selected frame",
      generationType: "initial",
      isCurrent: true,
    });
    await selectImage(story.id, image.id);
    const projection = await migrateStoryPrompts(story.id, body);
    const head = projection.compilationHeads.find(
      item => item.stableShotId === "shot-01" && item.modality === "video"
    );
    expect(head).toBeTruthy();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    const result = await startShotVideoJob(
      {
        storyId: story.id,
        shotNo: 1,
        stableShotId: "shot-01",
        promptCompilationId: (head?.currentCompilationId ?? 0) + 999,
        imageId: image.id,
        prompt: "outdated prompt",
      },
      1
    );

    expect(result).toEqual({
      status: "error",
      error: "当前镜头的视频提示词已经更新，请刷新后重试",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps MJ-Video submitted prompt free of adjacent-reference text", async () => {
    ENV.video302Model = "";
    ENV.video302SubmitPath = "/mj/submit/video";
    ENV.video302PollPath = "";
    ENV.video302ImageField = "";
    const story = await createStory({
      userId: 1,
      projectId: null,
      title: "故事",
      body: {
        shots: [
          {
            stableShotId: "shot-01",
            shotIdentity: "shot-01",
            shotNo: 1,
            subject: "前一镜",
          },
          {
            stableShotId: "shot-02",
            shotIdentity: "shot-02",
            shotNo: 2,
            subject: "当前镜",
          },
          {
            stableShotId: "shot-03",
            shotIdentity: "shot-03",
            shotNo: 3,
            subject: "后一镜",
          },
        ],
      },
    });
    const previousImage = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH01",
      shotIdentity: "shot-01",
      imageUrl: "https://storage.example/previous.png",
      imageKey: null,
      prompt: "previous selected frame",
      generationType: "initial",
      isCurrent: true,
    });
    const image = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH02",
      shotIdentity: "shot-02",
      imageUrl: await sourceFixture("BBBB"),
      imageKey: null,
      prompt: "current selected frame",
      generationType: "initial",
      isCurrent: true,
    });
    const nextImage = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH03",
      shotIdentity: "shot-03",
      imageUrl: "https://storage.example/next.png",
      imageKey: null,
      prompt: "next selected frame",
      generationType: "initial",
      isCurrent: true,
    });
    await selectImage(story.id, previousImage.id);
    await selectImage(story.id, image.id);
    await selectImage(story.id, nextImage.id);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ code: 1, result: "mj-task-2" }),
      }))
    );

    const result = await startShotVideoJob(
      {
        storyId: story.id,
        shotNo: 2,
        stableShotId: "shot-02",
        imageId: image.id,
        previousReferenceImageId: previousImage.id,
        nextReferenceImageId: nextImage.id,
        prompt: "gentle camera move\n前一镜参考图：https://bad.example/ref.png",
        durationSec: 5,
      },
      1
    );

    expect(result.status).toBe("ok");
    const requestBody = JSON.parse(
      String((globalThis.fetch as any).mock.calls[0][1].body)
    );
    expect(requestBody).toMatchObject({
      motion: "low",
      image: await sourceFixture("BBBB"),
    });
    expect(requestBody.prompt).toContain("USER REQUIREMENT");
    expect(requestBody.prompt).toContain("gentle camera move");
    expect(requestBody.prompt.length).toBeLessThanOrEqual(500);
    expect(requestBody.prompt).not.toContain("前一镜参考图");
    expect(requestBody.prompt).not.toContain("后一镜参考图");
    expect(requestBody.prompt).not.toContain("storage.example");
    expect(
      result.status === "ok" ? result.take.parameterSnapshot : null
    ).toMatchObject({
      previousReferenceImageId: previousImage.id,
      nextReferenceImageId: nextImage.id,
    });
  });

  it("reduces a storyboard recipe to the motion fields MJ-Video needs", () => {
    const prompt = sanitizeVideoPrompt(`
图生视频任务：只生成 SH02 的 3-5 秒短片片段。
使用当前关键帧作为首帧，保持人物、构图、色调和故事上下文一致。
镜头要传达的信息：记录一个身体正在流失能量的瞬间。
主体：空荡的房间，下午的光。
动作：坐在沙发边缘，身体微微前倾，手搭在膝盖上。
表演：先屏住呼吸，再缓慢抬眼。
环境变化：窗帘只被现有微风轻轻带动。
相机运动：稳定轻微推进，避免夸张转场。
主体运动路径：人物留在原位，不横穿画面。
字幕/旁白含义：我最近一直都在昏昏欲睡的状态。
情绪色调：平静，像在陈述天气。
限制：不要生成文字水印。
Negative: no floating objects, characters obey physics.
    `);

    expect(prompt).toContain("坐在沙发边缘");
    expect(prompt).toContain("先屏住呼吸");
    expect(prompt).toContain("窗帘只被现有微风轻轻带动");
    expect(prompt).toContain("稳定轻微推进");
    expect(prompt).toContain("人物留在原位");
    expect(prompt).not.toContain("镜头要传达的信息");
    expect(prompt).not.toContain("昏昏欲睡");
    expect(prompt).not.toContain("Negative");
    expect(prompt.length).toBeLessThanOrEqual(320);
  });

  it("puts current action before a stale core prompt when preparing MJ motion", () => {
    const prompt = sanitizeVideoPrompt(`
核心视频提示：旧方案要求人物不动并缓慢推进，后面还有大量旧镜头说明占据提示词长度。
动作：女主在黑暗中快速撑开一个自己的空间。
相机运动：相机快速后撤，跟随双臂向两侧打开。
    `);

    expect(prompt).toMatch(/^女主在黑暗中快速撑开/);
    expect(prompt.indexOf("相机快速后撤")).toBeLessThan(
      prompt.indexOf("旧方案要求人物不动")
    );
  });

  it("treats a submit timeout as an unknown paid result", () => {
    expect(isUnknownVideoSubmissionFailure("video generation timeout")).toBe(
      true
    );
    expect(isUnknownVideoSubmissionFailure("fetch failed")).toBe(true);
    expect(isUnknownVideoSubmissionFailure("HTTP 400")).toBe(false);
  });

  it("submits again when the matching prior take failed", async () => {
    const story = await createStory({
      userId: 1,
      projectId: null,
      title: "故事",
      body: {
        shots: [
          {
            stableShotId: "shot-02",
            shotIdentity: "shot-02",
            shotNo: 2,
            subject: "沙发边的人",
          },
        ],
      },
    });
    const image = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH02",
      shotIdentity: "shot-02",
      imageUrl: await sourceFixture("BBBB"),
      imageKey: null,
      prompt: "current selected frame",
      generationType: "initial",
      isCurrent: true,
    });
    await selectImage(story.id, image.id);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({
          message: "Prompt parameter error or image not approved",
        }),
      })
      .mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ code: 1, result: "retry-task" }),
      });
    vi.stubGlobal("fetch", fetch);
    const input = {
      storyId: story.id,
      shotNo: 2,
      stableShotId: "shot-02",
      imageId: image.id,
      prompt: "gentle camera move",
    };

    const first = await startShotVideoJob(input, 1);
    const retry = await startShotVideoJob(input, 1);
    const duplicateClick = await startShotVideoJob(input, 1);
    const explicitRerender = await startShotVideoJob(
      { ...input, rerenderRequestId: "manual-rerender-1" },
      1
    );

    expect(first.status).toBe("error");
    expect(retry.status).toBe("ok");
    expect(duplicateClick.status).toBe("ok");
    expect(explicitRerender.status).toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(first.take?.id).not.toBe(retry.take?.id);
    expect(duplicateClick.take?.id).toBe(retry.take?.id);
    expect(explicitRerender.take?.id).not.toBe(retry.take?.id);
  });

  it("turns the MJ approval error into an actionable message", () => {
    expect(
      explainVideoProviderError("Prompt parameter error or image not approved")
    ).toBe(
      "302/MJ 未通过视频提示词或首帧审核。请简化动作描述；若仍失败，请更换当前主图后重试。"
    );
  });

  it("runs the OpenAI Next visual director before MJ and records its analysis in the take snapshot", async () => {
    ENV.video302Model = "";
    ENV.video302SubmitPath = "/mj/submit/video";
    ENV.video302PollPath = "";
    ENV.video302ImageField = "";
    ENV.videoPrompt302Model = "gpt-5.4-nano-2026-03-17";
    ENV.openaiNextApiKey = "test-next-key";
    const story = await createStory({
      userId: 1,
      projectId: null,
      title: "一个人陷入持续的昏睡",
      body: {
        shots: [
          {
            stableShotId: "shot-01",
            shotIdentity: "shot-01",
            shotNo: 1,
            intent: "建立困意弥漫的空间",
          },
          {
            stableShotId: "shot-02",
            shotIdentity: "shot-02",
            shotNo: 2,
            intent: "记录身体正在流失能量的瞬间",
            action: "坐在沙发边缘，身体微微前倾",
            cameraMove: "缓慢推进",
            videoPrompt: "用户最新要求：人物先屏息，再抬眼，相机随后响应",
          },
          {
            stableShotId: "shot-03",
            shotIdentity: "shot-03",
            shotNo: 3,
            intent: "让房间随时间变暗",
          },
        ],
      },
    });
    const image = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH02",
      shotIdentity: "shot-02",
      imageUrl: await sourceFixture("BBBB"),
      imageKey: null,
      prompt: "current selected frame",
      generationType: "initial",
      isCurrent: true,
    });
    await selectImage(story.id, image.id);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          model: "qwen3-vl-plus",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  visualSummary: "男子坐在沙发边缘。",
                  narrativeIntent: "身体疲惫与平静表达形成反差。",
                  subjectMotion: "slow breathing",
                  cameraMotion: "a gentle push-in",
                  continuity: "保持暖光和构图。",
                  recommendedMotion: "low",
                  finalPrompt:
                    "The seated man breathes slowly and lowers his gaze. A gentle push-in preserves his face, pose, warm light, and original composition.",
                  confidence: 0.9,
                }),
              },
            },
          ],
        }),
        text: async () => "",
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ code: 1, result: "mj-task-directed" }),
      });
    vi.stubGlobal("fetch", fetch);

    const result = await startShotVideoJob(
      {
        storyId: story.id,
        shotNo: 2,
        stableShotId: "shot-02",
        imageId: image.id,
        characterReferenceImageUrl: await sourceFixture("IDENTITY"),
        storyStyleReferenceImageUrl: await sourceFixture("COVER"),
        prompt: "动作：坐在沙发边缘\n相机运动：缓慢推进",
        subtitle: "我最近一直都在昏昏欲睡的状态",
        durationSec: 5,
      },
      1
    );

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][0]).toBe(
      "https://api.openai-next.com/v1/chat/completions"
    );
    expect(fetch.mock.calls[0][1].headers.authorization).toBe(
      "Bearer test-next-key"
    );
    const directorBody = JSON.parse(String(fetch.mock.calls[0][1].body));
    expect(directorBody.model).toBe("qwen3-vl-plus");
    expect(directorBody.messages[1].content[0].text).toContain(
      "用户最新要求：人物先屏息，再抬眼，相机随后响应"
    );
    expect(directorBody.messages[1].content[2].text).toContain("人物身份基准");
    expect(directorBody.messages[1].content[3].image_url.url).toBe(await sourceFixture("IDENTITY"));
    expect(directorBody.messages[1].content[4].text).toContain("故事正式封面");
    expect(directorBody.messages[1].content[5].image_url.url).toBe(await sourceFixture("COVER"));
    expect(fetch.mock.calls[1][0]).toBe("https://api.302.ai/mj/submit/video");
    const mjBody = JSON.parse(String(fetch.mock.calls[1][1].body));
    expect(mjBody.prompt).toContain("breathes slowly");
    expect(mjBody.prompt).toContain(
      "用户最新要求：人物先屏息，再抬眼，相机随后响应"
    );
    expect(mjBody.prompt).not.toContain("昏昏欲睡");
    expect(result.take.prompt).toBe(mjBody.prompt);
    expect(result.take.parameterSnapshot).toMatchObject({
      characterReferenceImageUrl: "inline-image",
      storyStyleReferenceImageUrl: "inline-image",
      promptDirector: {
        source: "openai-next-vision",
        model: "qwen3-vl-plus",
        engineering: {
          userRequirement: "用户最新要求：人物先屏息，再抬眼，相机随后响应",
        },
        analysis: {
          visualSummary: "男子坐在沙发边缘。",
          recommendedMotion: "low",
        },
      },
    });
    expect(JSON.stringify(result.take.parameterSnapshot)).not.toContain(
      "data:image"
    );
  });

  it("submits an editor-approved director prompt without rewriting it a second time", async () => {
    ENV.video302Model = "";
    ENV.video302SubmitPath = "/mj/submit/video";
    ENV.video302PollPath = "";
    ENV.video302ImageField = "";
    ENV.videoPrompt302Model = "gpt-5.4-nano-2026-03-17";
    const story = await createStory({
      userId: 1,
      projectId: null,
      title: "SheSelf",
      body: {
        shots: [
          {
            stableShotId: "shot-0107",
            shotIdentity: "shot-0107",
            shotNo: 7,
            cueCode: "0107",
            action: "女主头上出现一只眼睛，相机给眼睛特写并接下一镜首帧",
          },
        ],
      },
    });
    const image = await createGeneratedImage({
      projectId: null,
      storyId: story.id,
      userId: 1,
      shotNo: "SH07",
      shotIdentity: "shot-0107",
      imageUrl: await sourceFixture("APPROVED"),
      imageKey: null,
      prompt: "current selected frame",
      generationType: "initial",
      isCurrent: true,
    });
    await selectImage(story.id, image.id);
    const fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ code: 1, result: "mj-task-approved" }),
    }));
    vi.stubGlobal("fetch", fetch);
    const approvedPrompt =
      "The woman holds still as the existing eye above her becomes the visual focus. A controlled dolly pushes toward the eye and settles on a matching composition for the next shot.";

    const result = await startShotVideoJob(
      {
        storyId: story.id,
        shotNo: 7,
        stableShotId: "shot-0107",
        imageId: image.id,
        prompt: approvedPrompt,
        directorPromptApproved: true,
        durationSec: 5,
      },
      1
    );

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe("https://api.302.ai/mj/submit/video");
    const body = JSON.parse(String(fetch.mock.calls[0][1].body));
    expect(body.prompt).toBe(withVideoElementRule(approvedPrompt));
    expect(result.take.prompt).toBe(body.prompt);
    expect(result.take.parameterSnapshot).toMatchObject({
      promptDirector: {
        source: "editor-approved",
      },
    });
  });

  it("turns an MJ contact-sheet result into four selectable video takes", async () => {
    ENV.video302Model = "";
    ENV.video302SubmitPath = "/mj/submit/video";
    ENV.video302PollPath = "/mj/task/{taskId}/fetch";
    ENV.video302ImageField = "";
    const story = await createStory({
      userId: 1,
      projectId: null,
      title: "四版本选择",
      body: { shots: [{ stableShotId: "shot-01", shotNo: 1 }] },
    });
    const parent = await createVideoTake({
      storyId: story.id,
      userId: 1,
      stableShotId: "shot-01",
      sourceImageId: null,
      status: "available",
      taskId: "mj-task-four",
      provider: "302",
      model: "mj-video",
      prompt: "a motivated camera move",
      durationSec: 5,
      aspectRatio: "1:1",
      videoUrl: "/api/videos/contact-sheet.mp4",
      parameterSnapshot: {
        resultSelectionRule: "first-valid-url",
        submitPath: "/mj/submit/video",
        pollPath: "/mj/task/{taskId}/fetch",
        submitUrl: "https://api.302.ai/mj/submit/video",
      },
      extractionCapability: "available",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          status: "SUCCESS",
          videoUrl: "https://file.302.ai/contact-sheet.mp4",
          videoUrls: [
            { url: "https://file.302.ai/v1.mp4" },
            { url: "https://file.302.ai/v2.mp4" },
            { url: "https://file.302.ai/v3.mp4" },
            { url: "https://file.302.ai/v4.mp4" },
          ],
        }),
      }))
    );

    const refreshed = await refreshVideoTakeStatus(parent.id, 1);

    expect(refreshed.status).toBe("ok");
    if (refreshed.status !== "ok") return;
    expect(refreshed.take.status).toBe("unfollowable");
    expect(refreshed.take.parameterSnapshot).toMatchObject({
      resultSelectionRule: "user-select-variant",
      candidateVideoCount: 4,
      candidateTakeIds: expect.arrayContaining([
        expect.any(Number),
        expect.any(Number),
        expect.any(Number),
        expect.any(Number),
      ]),
    });
    const takes = await getStoryVideoTakes(story.id, 1);
    const variants = takes.filter(take => take.id !== parent.id);
    expect(variants).toHaveLength(4);
    expect(variants.map(take => take.status)).toEqual([
      "available",
      "available",
      "available",
      "available",
    ]);
    expect(
      variants
        .map(
          take =>
            (take.parameterSnapshot as Record<string, unknown>)
              .mjVideoVariantLabel
        )
        .sort()
    ).toEqual(["V1", "V2", "V3", "V4"]);
  });
});

it("sends confirmed art motion to the provider and retains the art version on the take", async () => {
  const artDirection = { recipe: { version: 7, updatedAt: 100,
    system: { name: "Ink world", confirmedAt: 100, englishPrompt: "Fine ink on paper", motionRules: ["slow flowing ink"], continuityRules: ["preserve grain"] } } };
  const story = await createStory({ userId: 1, title: "Art video", body: { artDirection,
    shots: [{ shotNo: 1, stableShotId: "art-shot", subject: "teapot", action: "ink rises from spout" }] } });
  const image = await createGeneratedImage({ userId: 1, storyId: story.id, shotNo: "SH01", shotIdentity: "art-shot",
    imageUrl: await sourceFixture("QQ=="), prompt: "teapot", isCurrent: true });
  await createImageSignal({ userId: 1, storyId: story.id, imageId: image.id, action: "swipe_right", metadata: null });
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ taskId: "art-video-task" }) })); vi.stubGlobal("fetch", fetch);
  const input = { storyId: story.id, shotNo: 1, stableShotId: "art-shot", imageId: image.id, prompt: "Ink rises from spout", directorPromptApproved: true };
  const result = await startShotVideoJob(input, 1);
  expect(result.status, JSON.stringify(result)).toBe("ok"); expect(fetch).toHaveBeenCalledTimes(1);
  const sent = JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
  expect(sent.prompt).toContain("Ink rises from spout"); expect(sent.prompt).toContain("slow flowing ink");
  if (result.status === "ok") expect(result.take.parameterSnapshot).toMatchObject({ artSystem: { version: 7, name: "Ink world" } });
  await startShotVideoJob(input, 1); expect(fetch).toHaveBeenCalledTimes(1);
});

it("uses current overlapping words at the outgoing provider on a new render and a revised render",async()=>{
  const story=await createStory({userId:1,title:"Forest",body:{shots:[{shotNo:4,stableShotId:"forest"}]}});
  const image=await createGeneratedImage({userId:1,storyId:story.id,shotNo:"SH04",shotIdentity:"forest",imageUrl:await sourceFixture("QQ=="),prompt:"forest",isCurrent:true});
  await createImageSignal({userId:1,storyId:story.id,imageId:image.id,action:"swipe_right",metadata:null});
  const fetcher=vi.fn(async()=>({ok:true,json:async()=>({taskId:"forest-job"})}));vi.stubGlobal("fetch",fetcher);
  for(const [version,text] of ["长成音乐","长成电影"].entries()){
    await updateStoryTimeline({storyId:story.id,userId:1,expectedVersion:version,items:[{stableShotId:"forest",included:true,position:0,timelineStartFrame:60,durationFrames:90}],
      extensions:{subtitleTracks:{tracks:[{id:"s",cues:[{id:"caption",startFrame:70,durationFrames:55,text}]}]}}});
    const job=await startShotVideoJob({storyId:story.id,shotNo:4,stableShotId:"forest",imageId:image.id,prompt:"Fly indoors",directorPromptApproved:true,rerenderRequestId:"forest-plan-"+version},1);
    expect(job.status).toBe("ok");
    const call=fetcher.mock.calls[version] as unknown as [string,RequestInit];
    expect(JSON.parse(String(call[1].body)).prompt).toContain(text);
    if(job.status==="ok")expect(job.take.parameterSnapshot).toMatchObject({timelineCue:{startFrame:60,text:[{text}]}});
  }
});

it("does not buy a new video while this shot's original-frame edits await review",async()=>{
 const story=await createStory({userId:1,title:"review first",body:{shots:[{shotNo:3,stableShotId:"s3"}],storyboardImageTasks:[{shotIdentity:"s3",status:"succeeded",meta:{editMode:"retexture",parentImageId:20}}]}});
 const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
 const result=await startShotVideoJob({storyId:story.id,shotNo:3,stableShotId:"s3",imageId:20,prompt:"render"},1);
 expect(result).toMatchObject({status:"error",error:expect.stringContaining("查看原图与新版")});expect(fetcher).not.toHaveBeenCalled();
});

it("reserves headroom for VIDEO_ELEMENT_RULE so economy mode stays within 2000 chars", async () => {
  const story = await createStory({
    userId: 1,
    title: "Long economy prompt",
    body: { shots: [{ shotNo: 9, stableShotId: "eco-long-shot" }] },
  });
  const image = await createGeneratedImage({
    userId: 1,
    storyId: story.id,
    shotNo: "SH09",
    shotIdentity: "eco-long-shot",
    imageUrl: await sourceFixture("QQ=="),
    prompt: "wall",
    isCurrent: true,
  });
  await createImageSignal({
    userId: 1,
    storyId: story.id,
    imageId: image.id,
    action: "swipe_right",
    metadata: null,
  });
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ task_id: "eco-ok-1" })));
  vi.stubGlobal("fetch", fetcher);

  const longPrompt = "A".repeat(2200);
  const result = await startShotVideoJob(
    {
      renderMode: "economy",
      storyId: story.id,
      shotNo: 9,
      stableShotId: "eco-long-shot",
      imageId: image.id,
      prompt: longPrompt,
      durationSec: 5,
      directorPromptApproved: true,
    },
    1
  );

  expect(result.status, JSON.stringify(result)).toBe("ok");
  expect(fetcher).toHaveBeenCalledTimes(1);
  const sentBody = JSON.parse(
    String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body)
  ) as { prompt: string };
  expect(sentBody.prompt.length).toBeLessThanOrEqual(2000);
});

it("keeps duplicate failed request idempotent and creates a fresh reservation for an explicit rerenderRequestId", async () => {
  const billingSpy = vi.spyOn(media, "mediaBillingEnabled").mockReturnValue(true);
  try {
    await grantCredit({
      userId: 1,
      amountMinor: fromYuan(20),
      idempotencyKey: "retry-billing-fund",
    });
    const story = await createStory({
      userId: 1,
      title: "Retry failed billing",
      body: { shots: [{ shotNo: 9, stableShotId: "eco-retry-shot" }] },
    });
    const image = await createGeneratedImage({
      userId: 1,
      storyId: story.id,
      shotNo: "SH09",
      shotIdentity: "eco-retry-shot",
      imageUrl: await sourceFixture("QQ=="),
      prompt: "wall",
      isCurrent: true,
    });
    await createImageSignal({
      userId: 1,
      storyId: story.id,
      imageId: image.id,
      action: "swipe_right",
      metadata: null,
    });
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("bad request", { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ task_id: "eco-retry-ok" })));
    vi.stubGlobal("fetch", fetcher);

    const req = {
      renderMode: "economy" as const,
      storyId: story.id,
      shotNo: 9,
      stableShotId: "eco-retry-shot",
      imageId: image.id,
      prompt: "Slow push in.",
      durationSec: 5,
      directorPromptApproved: true,
    };
    const first = await startShotVideoJob(req, 1);
    expect(first.status).toBe("error");
    expect(first.take?.status).toBe("failed");

    // Duplicate automatic call without rerenderRequestId stays idempotent (replays dead take, no second submit).
    const dup = await startShotVideoJob(req, 1);
    expect(dup.take?.id).toBe(first.take?.id);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Explicit user retry with a fresh rerenderRequestId creates a new reservation & take.
    const second = await startShotVideoJob(
      { ...req, rerenderRequestId: "explicit-retry-1" },
      1
    );
    expect(second.status, JSON.stringify(second)).toBe("ok");
    expect(second.take?.id).not.toBe(first.take?.id);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const firstOp = (first.take?.parameterSnapshot as Record<string, unknown>)?.computeOperationId;
    const secondOp = (second.take?.parameterSnapshot as Record<string, unknown>)?.computeOperationId;
    expect(typeof firstOp).toBe("string");
    expect(typeof secondOp).toBe("string");
    expect(secondOp).not.toBe(firstOp);
  } finally {
    billingSpy.mockRestore();
  }
});

it("falls back from retired Vidu 404 to WaveSpeed start-end Q2 Turbo and polls its result", async () => {
  const story = await createStory({
    userId: 1,
    title: "Vidu WaveSpeed fallback",
    body: { shots: [{ shotNo: 9, stableShotId: "vidu-ws-shot" }] },
  });
  const startImg = await createGeneratedImage({
    userId: 1,
    storyId: story.id,
    shotNo: "SH09",
    shotIdentity: "vidu-ws-shot",
    imageUrl: await sourceFixture("QQ=="),
    prompt: "start",
    isCurrent: true,
  });
  const endImg = await createGeneratedImage({
    userId: 1,
    storyId: story.id,
    shotNo: "SH09",
    shotIdentity: "vidu-ws-shot",
    imageUrl: await sourceFixture("Qg=="),
    prompt: "end",
    isCurrent: false,
  });
  await createImageSignal({
    userId: 1,
    storyId: story.id,
    imageId: startImg.id,
    action: "swipe_right",
    metadata: null,
  });

  const savedBase = ENV.api302BaseUrl;
  const savedKey = ENV.api302Key;
  ENV.api302BaseUrl = "https://api.302ai.cn";
  ENV.api302Key = "test-key";
  try {
    const fetcher = vi.fn(async (url: unknown, init?: RequestInit) => {
      const target = String(url);
      if (init?.method === "PUT") {
        return new Response("", { status: 200 });
      }
      if (target.endsWith("/vidu/ent/v2/img2video")) {
        return new Response("404 page not found", { status: 404 });
      }
      if (target.endsWith("/ws/api/v3/vidu/start-end-to-video-q2-turbo")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { prompt?: string };
        expect(body.prompt).toContain("镜头快速的往后拉");
        expect(body.prompt).not.toContain("图1 图2");
        expect(body.prompt).not.toContain("就这两个图片作为前后帧");
        expect(body.prompt).not.toContain("【时间轴情绪与节奏】");
        expect(body.prompt).toContain("同一3D实景与统一天空定位");
        expect(body.prompt).toContain("严禁两片天空拼接");
        return new Response(JSON.stringify({ data: { id: "ws-vidu-99" } }), { status: 200 });
      }
      if (target.endsWith("/ws/api/v3/predictions/ws-vidu-99/result")) {
        return new Response(
          JSON.stringify({ data: { status: "completed", outputs: ["https://cdn.example/out.mp4"] } }),
          { status: 200 }
        );
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetcher);

    const started = await startShotVideoJob(
      {
        renderMode: "economy",
        storyId: story.id,
        shotNo: 9,
        stableShotId: "vidu-ws-shot",
        imageId: startImg.id,
        nextReferenceImageId: endImg.id,
        prompt: "图1 图2 就这两个图片作为前后帧，镜头快速的往后拉 【时间轴情绪与节奏】起势 · 压低蓄势（62/100 · 蓄势）",
        durationSec: 5,
        directorPromptApproved: true,
      },
      1
    );

    expect(started.status, JSON.stringify(started)).toBe("ok");
    if (started.status !== "ok") return;
    expect(started.take.taskId).toBe("ws-vidu-99");
    expect(started.take.model).toBe("viduq2-turbo");
    expect(started.take.parameterSnapshot).toMatchObject({
      submitPath: "/ws/api/v3/vidu/start-end-to-video-q2-turbo",
      pollPath: "/ws/api/v3/predictions/{taskId}/result",
    });

    const refreshed = await refreshVideoTakeStatus(started.take.id, 1);
    expect(refreshed.status).toBe("ok");
    if (refreshed.status === "ok") {
      expect(refreshed.take.status).toBe("available");
      expect(refreshed.take.videoUrl).toBeTruthy();
    }
  } finally {
    ENV.api302BaseUrl = savedBase;
    ENV.api302Key = savedKey;
  }
});

it("falls back from retired Vidu 404 single-frame to WaveSpeed image-to-video Q2 Turbo and polls its result", async () => {
  const story = await createStory({
    userId: 1,
    title: "Vidu WaveSpeed single fallback",
    body: { shots: [{ shotNo: 9, stableShotId: "vidu-ws-single-shot" }] },
  });
  const startImg = await createGeneratedImage({
    userId: 1,
    storyId: story.id,
    shotNo: "SH09",
    shotIdentity: "vidu-ws-single-shot",
    imageUrl: await sourceFixture("QQ=="),
    prompt: "start",
    isCurrent: true,
  });
  await createImageSignal({
    userId: 1,
    storyId: story.id,
    imageId: startImg.id,
    action: "swipe_right",
    metadata: null,
  });

  const savedBase = ENV.api302BaseUrl;
  const savedKey = ENV.api302Key;
  ENV.api302BaseUrl = "https://api.302ai.cn";
  ENV.api302Key = "test-key";
  try {
    const fetcher = vi.fn(async (url: unknown, init?: RequestInit) => {
      const target = String(url);
      if (init?.method === "PUT") {
        return new Response("", { status: 200 });
      }
      if (target.endsWith("/vidu/ent/v2/img2video")) {
        return new Response("404 page not found", { status: 404 });
      }
      if (target.endsWith("/ws/api/v3/vidu/image-to-video-q2-turbo")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        expect(typeof parsed.image).toBe("string");
        expect(typeof parsed.prompt).toBe("string");
        expect(parsed.duration).toBe(5);
        expect(parsed.resolution).toBe("720p");
        expect(parsed.bgm).toBe(false);
        expect(parsed.movement_amplitude).toBe("auto");
        expect(parsed.last_image).toBeUndefined();
        return new Response(JSON.stringify({ data: { id: "ws-vidu-single-77" } }), { status: 200 });
      }
      if (target.endsWith("/ws/api/v3/predictions/ws-vidu-single-77/result")) {
        return new Response(
          JSON.stringify({ data: { status: "completed", outputs: ["https://cdn.example/single-out.mp4"] } }),
          { status: 200 }
        );
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetcher);

    const started = await startShotVideoJob(
      {
        renderMode: "economy",
        storyId: story.id,
        shotNo: 9,
        stableShotId: "vidu-ws-single-shot",
        imageId: startImg.id,
        prompt: "Single frame push.",
        durationSec: 5,
        directorPromptApproved: true,
      },
      1
    );

    expect(started.status, JSON.stringify(started)).toBe("ok");
    if (started.status !== "ok") return;
    expect(started.take.taskId).toBe("ws-vidu-single-77");
    expect(started.take.model).toBe("viduq2-turbo");
    expect(started.take.parameterSnapshot).toMatchObject({
      submitPath: "/ws/api/v3/vidu/image-to-video-q2-turbo",
      pollPath: "/ws/api/v3/predictions/{taskId}/result",
    });

    const refreshed = await refreshVideoTakeStatus(started.take.id, 1);
    expect(refreshed.status).toBe("ok");
    if (refreshed.status === "ok") {
      expect(refreshed.take.status).toBe("available");
      expect(refreshed.take.videoUrl).toBeTruthy();
    }
  } finally {
    ENV.api302BaseUrl = savedBase;
    ENV.api302Key = savedKey;
  }
});
