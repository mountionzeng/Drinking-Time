import { expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
import { appRouter } from "../routers";
import { createStory } from "../repositories/stories";
import { insertChapter } from "../repositories/chapters";
import { updateStoryTimeline } from "../repositories/timelines";
import { createVideoTake } from "../repositories/videos";
import { bookVideoShotId } from "../../shared/warehouseVideoSequence";
import { DEFAULT_TIMELINE_TRANSFORM, DEFAULT_TIMELINE_VIDEO_EFFECTS } from "../../shared/storyMaterial";

it("links a book shot without taking over an older shot and reads the adopted take and its edited range", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  const userId = 7863;
  const api = appRouter.createCaller({ user: { id: userId, role: "user", name: "作者" }, req: {}, res: {} } as TrpcContext);
  const previous = { stableShotId: "old-edition", shotNo: 1, durationMs: 2000, scriptText: "旧版开场" };
  const story = await createStory({ userId, title: "共用视频", body: { shots: [previous] } });
  const scope = { storyId: story.id, userId };
  await updateStoryTimeline({ ...scope, expectedVersion: 0, items: [{ ...previous, position: 0, included: true,
    plannedDurationMs: 2000, transform: DEFAULT_TIMELINE_TRANSFORM }] });
  const chapter = await insertChapter({ ...scope, content: { title: "新分镜", layout: null, blocks: {
    manuscriptKind: "storyboard", body: "马停了\n视频｜10秒：第八秒切远景", blockIds: [], containsAiText: false,
    settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [], writingStyle: [
      { id: "new-shot", format: "shot", parentId: null, collapsed: false },
      { id: "motion", format: "text", parentId: "new-shot", collapsed: false },
    ],
  } } });
  const request = { storyId: story.id, chapterId: chapter.id, moduleId: "new-shot", expectedChapterVersion: chapter.version };
  const bookId = await bookVideoShotId(chapter.id,"new-shot");
  const file = {storyId:story.id,fileName:"candidate.mp4",mimeType:"video/mp4",fileBase64:"AAAAFGZ0eXA="};
  const before = (await api.storyAgent.storyMaterialState({storyId:story.id}))!.timeline.items;
  expect(await api.creationAgent.importStoryMaterial({...file,targetStableShotId:bookId})).toMatchObject({status:"ok",stableShotId:bookId});
  expect(await api.creationAgent.importStoryMaterial({...file,targetStableShotId:await bookVideoShotId(chapter.id,"wrong")})).toMatchObject({status:"error"});
  expect((await api.storyAgent.storyMaterialState({storyId:story.id}))!.timeline.items).toEqual(before);
  await expect(api.bookVideo.ensureShotLink({ ...request, expectedChapterVersion: request.expectedChapterVersion + 1 })).rejects.toThrow("分镜已更新");
  const { stableShotId } = await api.bookVideo.ensureShotLink(request);
  expect(await api.bookVideo.ensureShotLink(request)).toEqual({ stableShotId });
  const materials = () => api.storyAgent.storyMaterialState({ storyId: story.id });
  const catalog = async () => (await api.chapters.shotPictures({ storyId: story.id, accountId: userId }))[0];
  const timeline = (await materials())!.timeline;
  expect(timeline.items.map(item => item.stableShotId)).toEqual([previous.stableShotId, stableShotId]);
  expect(timeline.items[1]).toMatchObject({ timelineStartFrame: 60, plannedDurationMs: 10000 });
  const take = await createVideoTake({ ...scope, stableShotId, status: "available", provider: "manual", model: "local-import",
    prompt: "两段相接", durationSec: 10, aspectRatio: "1:1", videoUrl: "/fixture.mp4", extractionCapability: "available" });
  expect((await catalog()).confirmedVideo).toBeUndefined();
  expect(await api.creationAgent.adoptVideoTake({ storyId: story.id, stableShotId, takeId: take.id, plannedDurationSec: 10 })).toMatchObject({ status: "ok" });
  expect((await catalog()).confirmedVideo).toMatchObject({ takeId: take.id, startSec: 0, endSec: 10 });
  const adopted = (await materials())!.timeline;
  await updateStoryTimeline({ ...scope, expectedVersion: adopted.version, items: adopted.items.map(item => item.stableShotId === stableShotId ? {
    ...item, primaryVideoEdit: { takeId: take.id, sourceStartSec: 1, sourceEndSec: 7, effects: DEFAULT_TIMELINE_VIDEO_EFFECTS },
  } : item) });
  expect((await catalog()).confirmedVideo).toMatchObject({ takeId: take.id, startSec: 1, endSec: 7 });
});
