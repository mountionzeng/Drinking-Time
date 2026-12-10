import { expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
import { appRouter } from "../routers";
import { createStory } from "../repositories/stories";
import { insertChapter } from "../repositories/chapters";
import { updateStoryTimeline } from "../repositories/timelines";
import { createVideoTake } from "../repositories/videos";
import { bookVideoShotId } from "../../shared/warehouseVideoSequence";
import { DEFAULT_TIMELINE_TRANSFORM, DEFAULT_TIMELINE_VIDEO_EFFECTS } from "../../shared/storyMaterial";
import { readBookShotChapter } from "../../shared/bookShotDocument";
import { manuscriptTimeline } from "../../client/src/features/bookVideo/editionTimeline";

it("adopts a book render in place in both views, survives retries, and rejects stale or unrelated candidates", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  const userId = 7864;
  const api = appRouter.createCaller({ user: { id: userId, role: "user" }, req: {}, res: {} } as TrpcContext);
  const story = await createStory({ userId, title: "视频采用", body: { shots: [] } });
  const scope = { userId, storyId: story.id };
  const modules = [
    ["a", "shot", "车站", null], ["a-text", "text", "视频｜4秒：等车", "a"],
    ["b", "shot", "列车", null], ["b-text", "text", "视频｜12秒：进站", "b"],
    ["poster", "text", "![图片](/api/images/poster.png)", "b"],
    ["c", "shot", "车窗", null], ["c-text", "text", "视频｜2秒：车窗", "c"],
  ] as const;
  const chapter = await insertChapter({ ...scope, content: { title: "分镜", layout: null, blocks: {
    manuscriptKind: "storyboard", body: modules.map(row => row[2]).join("\n"), blockIds: [], containsAiText: false,
    settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [],
    writingStyle: modules.map(([id, format,, parentId]) => ({ id, format, parentId, collapsed: false })),
  } } });
  const candidate = async (moduleId: string, name: string) => createVideoTake({ ...scope, stableShotId: await bookVideoShotId(chapter.id, moduleId),
    status: "available", provider: "manual", model: "local-import", prompt: name, durationSec: 12, aspectRatio: "1:1",
    videoUrl: "/api/videos/" + name + ".mp4", extractionCapability: "available" });
  const first = await candidate("b", "one"), second = await candidate("poster", "two"), other = await candidate("a", "other");
  const placement = async (stableShotId: string) => (await api.bookVideo.renderPlacement({storyId: story.id, stableShotId}))!;
  const target = await placement(first.stableShotId);
  expect(target).toMatchObject({shotNo: 2, moduleId: "b", expectedTakeId: null});
  const command = { ...target, storyId: story.id, takeId: first.id };
  await expect(api.bookVideo.confirmRender({...command, takeId: other.id})).rejects.toThrow("本镜已更新");
  await Promise.all([api.bookVideo.confirmRender(command), api.bookVideo.confirmRender(command)]);
  const scopeForBook = { storyId: story.id, accountId: userId, workingChapterId: chapter.id };
  const pictures = await api.chapters.shotPictures(scopeForBook);
  expect(pictures.map(shot => shot.confirmedVideo?.takeId)).toEqual([undefined, first.id, undefined]);
  expect(pictures[1].placements.map(frame => frame.blockId)).toEqual(["poster"]);
  const timeline = manuscriptTimeline({ storyId: story.id, key: "working", working: true, documents: [readBookShotChapter(chapter)], pictures });
  expect(timeline.timelineItems.map(row => row.timelineStartFrame)).toEqual([0, 120, 480]);
  expect(timeline.timelineItems[1].visualClips).toMatchObject([{takeId: first.id, videoUrl: first.videoUrl, durationMs: 12000}]);
  const current = await placement(second.stableShotId);
  expect(current).toMatchObject({moduleId: "b", expectedTakeId: first.id, expectedTimelineVersion: 1});
  await expect(api.bookVideo.confirmRender({...command, takeId: second.id})).rejects.toThrow("本镜已更新");
  await api.bookVideo.confirmRender({ ...command, ...current, takeId: second.id });
  expect(await placement(first.stableShotId)).toMatchObject({expectedTakeId: second.id, expectedTimelineVersion: 2});
  const actual = (await api.storyAgent.storyMaterialState({storyId: story.id}))!;
  expect(actual.timeline.items).toHaveLength(1);
  expect(actual.shots[0].currentVideo?.id).toBe(second.id);
  const trimmed = { takeId: second.id, sourceStartSec: 1, sourceEndSec: 9, effects: {...DEFAULT_TIMELINE_VIDEO_EFFECTS, muted: true} };
  await updateStoryTimeline({ ...scope, expectedVersion: actual.timeline.version,
    items: [{...actual.timeline.items[0], primaryVideoEdit: trimmed}] });
  await api.bookVideo.confirmRender({ ...command, ...await placement(first.stableShotId) });
  const updated = (await api.chapters.shotPictures(scopeForBook))[1];
  expect(updated.confirmedVideo).toMatchObject({ takeId: first.id, startSec: 1, endSec: 9, muted: true });
});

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

it("matches an authored video cut to the subtitle boundary and exposes the same pacing in both book views", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  const userId = 7862;
  const api = appRouter.createCaller({ user: { id: userId, role: "user" }, req: {}, res: {} } as TrpcContext);
  const story = await createStory({ userId, title: "字幕节奏", body: { shots: [] } });
  const chapter = await insertChapter({ userId, storyId: story.id, content: {
    title: "分镜", layout: null, blocks: {
      manuscriptKind: "storyboard",
      body: "城墙\n视频｜10秒：第五秒切到城门。\n台词｜第 2 秒开口\n部队向城墙靠近。南门受挫，士兵向屋里抬担架。",
      blockIds: [], containsAiText: false, settings: null, coverKey: null,
      bodyTextureKey: null, images: {}, illustrations: [],
      writingStyle: [
        { id: "shot", format: "shot", parentId: null, collapsed: false },
        { id: "motion", format: "text", parentId: "shot", collapsed: false },
        { id: "voice", format: "text", parentId: "shot", collapsed: false },
        { id: "line", format: "text", parentId: "shot", collapsed: false, videoRole: "dialogue" },
      ],
    },
  } });
  const stableShotId = await bookVideoShotId(chapter.id, "shot");
  const take = await createVideoTake({
    userId, storyId: story.id, stableShotId, status: "available",
    provider: "manual", model: "local-import", prompt: "前后两段",
    durationSec: 10, aspectRatio: "1:1", videoUrl: "/api/videos/pacing.mp4",
    extractionCapability: "available",
    parameterSnapshot: {
      kind: "warehouse-image-sequence", segmentSeconds: 5,
      bookCut: { chapterId: chapter.id, moduleId: "shot" },
    },
  });
  const target = (await api.bookVideo.renderPlacement({ storyId: story.id, stableShotId }))!;
  await api.bookVideo.confirmRender({ storyId: story.id, takeId: take.id, ...target });

  const material = (await api.storyAgent.storyMaterialState({ storyId: story.id }))!;
  const timelineItem = material.timeline.items[0];
  expect(timelineItem.visualClips).toHaveLength(2);
  expect(timelineItem.visualClips?.map(clip => [clip.sourceStartSec, clip.sourceEndSec, clip.offsetMs]))
    .toEqual([[0, 5, 0], [5, 10, timelineItem.visualClips?.[1].offsetMs]]);
  expect(timelineItem.visualClips?.every(clip => clip.rangeId > 0)).toBe(true);

  const pictures = await api.chapters.shotPictures({
    storyId: story.id, accountId: userId, workingChapterId: chapter.id,
  });
  expect(pictures[0].confirmedVideo?.pacingSegments).toHaveLength(2);
  const edition = manuscriptTimeline({
    storyId: story.id, key: "working", working: true,
    documents: [readBookShotChapter(chapter)], pictures,
  });
  expect(edition.timelineItems[0].visualClips).toHaveLength(2);
  expect(edition.timelineItems[0].visualClips?.map(clip => clip.effects?.playbackRate))
    .toEqual(timelineItem.visualClips?.map(clip => clip.effects?.playbackRate));
});
