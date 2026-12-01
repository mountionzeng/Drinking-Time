import { expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
import { appRouter } from "../routers";
import { createStory, updateStory } from "../repositories/stories";
import {
  createGeneratedImage,
  getStoryGeneratedImages,
} from "../repositories/images";
import {
  getChapter,
  insertChapter,
  listChapterVersions,
} from "../repositories/chapters";
import { updateStoryTimeline } from "../repositories/timelines";
import { getStoryMaterialState } from "./storyMaterials";
import { bookImageText } from "../../shared/bookImageBlock";
import { resolveTimelineVisualFrame } from "../../shared/timelineLayout";

const userId = 7861;
const caller = (id = userId) =>
  appRouter.createCaller({
    user: { id, openId: "picture-test-" + id, role: "user", name: "作者" },
    req: { protocol: "http", headers: {} },
    res: {},
  } as TrpcContext);
async function fixture(count = 2) {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  const story = await createStory({ userId, title: "纸船", body: {} });
  const scope = { userId, storyId: story.id };
  const shots = [];
  for (let i = 0; i < count; i++) {
    const moduleId = "heading-" + i,
      stableShotId = "river-" + i;
    const image = (v: string, parentImageId?: number) =>
      createGeneratedImage({
        ...scope,
        shotIdentity: stableShotId,
        shotNo: "SH0" + (count - i),
        imageUrl: "/uploads/" + story.id + "-" + i + "-" + v + ".png",
        parentImageId,
        isCurrent: false,
      });
    const original = await image("original"),
      revision = await image("revision", original.id);
    shots.push({ moduleId, stableShotId, original, revision });
  }
  const texts = shots.flatMap(s => [
    "纸船",
    "画面：水面一只船。",
    bookImageText(s.original.imageUrl),
  ]);
  const writingStyle = shots.flatMap(s =>
    [s.moduleId, s.moduleId + "-p", s.moduleId + "-i"].map((id, i) => ({
      id,
      format: i ? ("text" as const) : ("shot" as const),
      parentId: i ? s.moduleId : null,
      collapsed: false,
    }))
  );
  const chapter = await insertChapter({
    ...scope,
    content: {
      title: "河道",
      layout: null,
      blocks: {
        body: texts.join("\n"),
        blockIds: writingStyle.map(r => r.id),
        writingStyle,
        manuscriptKind: "storyboard",
        containsAiText: false,
        settings: null,
        coverKey: null,
        bodyTextureKey: null,
        images: {},
        illustrations: [],
      },
    },
  });
  const items = shots.map((s, position) => ({
    stableShotId: s.stableShotId,
    position,
    included: true,
    plannedDurationMs: 1000,
    referencedImageId: s.original.id,
    transform: {
      cropX: 0,
      cropY: 0,
      cropWidth: 1,
      cropHeight: 1,
      zoom: 1,
      panX: 0,
      panY: 0,
    },
  }));
  // The book and video deliberately have different shot numbers.
  await updateStory(story.id, userId, {
    body: {
      shots: shots.map((s, i) => ({
        stableShotId: s.stableShotId,
        shotNo: count - i,
        publishingVideo: {
          draftShotId: "book-shot-" + chapter.id + "-" + s.moduleId,
          sourceModuleIds: [chapter.id + ":" + s.moduleId],
        },
      })),
    },
  });
  await updateStoryTimeline({ ...scope, expectedVersion: 0, items });
  return {
    api: caller(),
    request: { storyId: story.id, accountId: userId },
    scope,
    shots,
    chapter,
    items,
  };
}
it("selects the same revision in both editors, retains history and rejects unrelated choices", async () => {
  const {
    api,
    request,
    scope,
    shots: [a, b],
    chapter,
  } = await fixture();
  const read = () => api.chapters.shotPictures(request);
  const initial = await read();
  expect(initial[0]).toMatchObject({
    moduleId: a.moduleId,
    videoShotId: a.stableShotId,
    currentUrl: a.original.imageUrl,
  });
  expect(initial[0].choices).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: a.original.id,
        name: "0201 · V01",
        status: "current",
      }),
      expect.objectContaining({ id: a.revision.id, name: "0201 · V02" }),
    ])
  );
  const change = {
    ...request,
    chapterId: chapter.id,
    moduleId: a.moduleId,
    expectedVersion: chapter.version,
    timelineVersion: initial[0].timelineVersion,
    imageId: a.revision.id,
  };
  await expect(
    caller(userId + 1).chapters.chooseShotPicture(change)
  ).rejects.toThrow();
  await expect(
    api.chapters.chooseShotPicture({ ...change, imageId: b.revision.id })
  ).rejects.toThrow();
  await expect(
    api.chapters.chooseShotPicture({ ...change, timelineVersion: 0 })
  ).rejects.toThrow();
  await api.chapters.chooseShotPicture(change);
  const video = () => getStoryMaterialState(scope.storyId, userId);
  const after = await video();
  expect(
    after?.shots.find(s => s.stableShotId === a.stableShotId)?.currentImage?.id
  ).toBe(a.revision.id);
  expect(
    (await read())[0].choices.find(i => i.status === "current")?.name
  ).toBe("0201 · V02");
  expect((await getChapter(chapter.id, userId))?.blocks.body).toBe(
    chapter.blocks.body.replace(a.original.imageUrl, a.revision.imageUrl)
  );
  await api.chapters.chooseShotPicture(change);
  expect((await video())?.timeline.version).toBe(after?.timeline.version);
  expect(await listChapterVersions(chapter.id, userId)).toHaveLength(1);
  await expect(
    api.creationAgent.updateStoryTimeline({
      storyId: scope.storyId, expectedVersion: after!.timeline.version,
      items: after!.timeline.items.map(item => item.stableShotId === a.stableShotId ? { ...item, referencedImageId: a.original.id } : item),
    })
  ).resolves.toMatchObject({ status: "ok" });
  expect((await read())[0].choices.find(i => i.status === "current")?.id).toBe(
    a.original.id
  );
  expect((await getChapter(chapter.id, userId))?.blocks.body).toBe(
    chapter.blocks.body
  );
  const images = await getStoryGeneratedImages(scope.storyId, userId);
  expect(images).toHaveLength(4);
  const beforeEdit = await getChapter(chapter.id, userId);
  const nextBody = chapter.blocks.body.replace(
    a.original.imageUrl,
    a.revision.imageUrl
  );
  await api.chapters.save({
    chapterId: chapter.id,
    expectedVersion: beforeEdit!.version,
    body: nextBody,
    writingStyle: chapter.blocks.writingStyle,
  });
  expect(
    (await video())?.shots.find(s => s.stableShotId === a.stableShotId)
      ?.currentImage?.id
  ).toBe(a.revision.id);
  expect(
    (await read())[0].choices.find(i => i.status === "current")?.name
  ).toBe("0201 · V02");
});
it("keeps separate placements of one image, swaps its version in place, and removes only that occurrence", async () => {
  const {api,request,scope,shots:[a,b],chapter,items}=await fixture();
  const independent={id:"editor-clip",imageId:b.original.id,imageUrl:b.original.imageUrl,label:"独立层",offsetFrames:2,durationFrames:1,visualLayer:2};
  await updateStoryTimeline({...scope,expectedVersion:1,items:items.map((s,i)=>i===0?{...s,imageClips:[independent]}:s)});
  const read=async()=>(await api.chapters.shotPictures(request)).find(s=>s.moduleId===a.moduleId)!;
  const base={...request,chapterId:chapter.id,moduleId:a.moduleId};
  const edit=async(action:Parameters<typeof api.chapters.editShotPlacement>[0]["action"])=>
    api.chapters.editShotPlacement({...base,expectedVersion:(await read()).revision,action});
  const video=async()=>(await getStoryMaterialState(scope.storyId,userId))!.timeline.items.find(s=>s.stableShotId===a.stableShotId)!;
  const first=(await read()).placements[0];
  await edit({kind:"append",imageId:a.original.id});
  const second=(await read()).placements[1];
  expect(second.blockId).not.toBe(first.blockId);
  expect((await video()).imageClips?.map(c=>c.id)).toEqual([independent.id]);
  await edit({kind:"time",blockId:first.blockId,atFrame:0});
  await edit({kind:"time",blockId:second.blockId,atFrame:15});
  await expect(edit({kind:"time",blockId:second.blockId,atFrame:0})).rejects.toThrow("时间点");
  await expect(edit({kind:"time",blockId:second.blockId,atFrame:30})).rejects.toThrow("时长");
  await expect(caller(userId+1).chapters.editShotPlacement({...base,expectedVersion:(await read()).revision,action:{kind:"remove",blockId:first.blockId}})).rejects.toThrow();
  await expect(edit({kind:"remove",blockId:b.moduleId+"-i"})).rejects.toThrow();
  await expect(api.chapters.editShotPlacement({...base,expectedVersion:chapter.version,action:{kind:"remove",blockId:first.blockId}})).rejects.toThrow();
  await edit({kind:"replace",blockId:second.blockId,imageId:a.revision.id});
  expect((await read()).placements.map(p=>[p.name,p.atFrame])).toEqual([["0201 · V01",0],["0201 · V02",15]]);
  expect((await video()).imageClips?.map(c=>[c.imageId,c.offsetFrames,c.durationFrames])).toEqual([
    [a.original.id,0,15],[b.original.id,2,1],[a.revision.id,15,15]]);
  const sequence=[await video()];
  for (const [frame,id] of [[0,a.original.id],[2,b.original.id],[14,a.original.id],[15,a.revision.id],[29,a.revision.id]]) {
    expect(resolveTimelineVisualFrame({items:sequence,frame})).toMatchObject({kind:"image",placement:{clip:{imageId:id}}});
  }
  const timeline=(await getStoryMaterialState(scope.storyId,userId))!.timeline;
  const moved=await api.creationAgent.updateStoryTimeline({
    storyId:scope.storyId,expectedVersion:timeline.version,
    items:timeline.items.map(s=>s.stableShotId===a.stableShotId ? {...s,imageClips:s.imageClips?.map(c=>
      c.id==="book-frame:"+second.blockId ? {...c,offsetFrames:12,durationFrames:18} : c)} : s),
  });
  expect(moved.status).toBe("ok");
  expect((await read()).placements[1].atFrame).toBe(12);
  await edit({kind:"remove",blockId:first.blockId});
  expect((await read()).placements.map(p=>p.blockId)).toEqual([second.blockId]);
  expect((await read()).placements[0].atFrame).toBe(12);
  expect((await video()).referencedImageId).toBe(a.revision.id);
  await edit({kind:"time",blockId:second.blockId,atFrame:null});
  expect((await video()).imageClips?.map(c=>c.id)).toEqual([independent.id]);
  await edit({kind:"remove",blockId:second.blockId});
  expect((await read()).placements).toEqual([]);
  expect((await video()).referencedImageId ?? null).toBeNull();
  expect((await read()).currentUrl).toBeUndefined();
  expect(await getStoryGeneratedImages(scope.storyId,userId)).toHaveLength(4);
  expect((await listChapterVersions(chapter.id,userId)).length).toBeGreaterThan(1);
});

