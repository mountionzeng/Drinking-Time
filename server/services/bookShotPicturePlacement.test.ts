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
it("places an owned warehouse image into the requested numbered picture without switching the first still",async()=>{
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED","true");
  const story=await createStory({userId,title:"码头",body:{}});
  const scope={userId,storyId:story.id};
  const make=(s:string)=>createGeneratedImage({...scope,imageUrl:"/uploads/"+story.id+s+".png",isCurrent:false});
  const first=await make("first"), chosen=await make("new"), next=await make("other");
  const texts=["归来","画面｜第 1 张：门外",bookImageText(first.imageUrl),"画面｜第 2 张：门内","视频：从门外切到门内"];
  const writingStyle=texts.map((_,i)=>({id:"b"+i,format:i?"text" as const:"shot" as const,parentId:i?"b0":null,collapsed:false}));
  const chapter=await insertChapter({...scope,content:{title:"黄昏",layout:null,blocks:{body:texts.join("\n"),writingStyle,
    manuscriptKind:"storyboard",blockIds:[],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
  const api=caller().chapters, request={storyId:story.id,accountId:userId};
  const read=async()=>(await api.shotPictures(request))[0];
  const set=(imageId:number,expectedVersion:number, overrides:Record<string,unknown>={})=>api.editShotPlacement({...request,
    chapterId:chapter.id,moduleId:"b0",expectedVersion,action:{kind:"assign",shotNo:1,number:2,pictureModuleId:"b3",imageId,...overrides}});
  expect((await read()).choices.find(c=>c.id===chosen.id)).toBeUndefined();
  const v=await set(chosen.id,chapter.version);
  expect((await read()).plan?.[1]).toMatchObject({number:2,moduleId:"b3",url:chosen.imageUrl});
  expect((await set(chosen.id,v.version)).version).toBe(v.version);
  await expect(set(next.id,chapter.version)).rejects.toThrow();
  await expect(set(next.id,v.version,{pictureModuleId:"b1"})).rejects.toThrow();
  await expect(set(next.id,v.version,{versionId:"old"})).rejects.toThrow();
  const foreign=await createStory({userId,title:"另一故事",body:{}});
  const other=await createGeneratedImage({userId,storyId:foreign.id,imageUrl:"/uploads/other.png",isCurrent:false});
  await expect(set(other.id,v.version)).rejects.toThrow();
  await set(next.id,v.version);
  expect((await read()).placements.map(p=>p.imageId)).toEqual([first.id,next.id]);
  expect((await getChapter(chapter.id,userId))?.blocks.body.split("\n")).toEqual([...texts.slice(0,4),bookImageText(next.imageUrl),texts[4]]);
});
const caller = (id = userId) =>
  appRouter.createCaller({
    user: { id, openId: "picture-test-" + id, role: "user", name: "作者" },
    req: { protocol: "http", headers: {} },
    res: {},
  } as TrpcContext);

it("validates a numbered placement against the selected manuscript, including after another chapter is reordered", async () => {
  const {api,request,scope,chapter,shots} = await fixture(2);
  const content = {title:"展柜",layout:null,blocks:{...chapter.blocks,
    body:"展柜\n画面｜第1张：画轴\n画面｜第2张：茶杯",
    writingStyle:["display","one","two"].map((id,i)=>({id,format:i?"text" as const:"shot" as const,parentId:i?"display":null,collapsed:false}))}};
  const tail=await insertChapter({...scope,content});
  const alternate=await insertChapter({...scope,content:{...content,blocks:{...content.blocks,
    body:content.blocks.body.replace("茶杯","青瓷碗"),shotTextOrigin:{shotId:"trial-shot",trialId:"trial",source:"单镜",shotNo:3}}}});
  const lookup=(id:number)=>api.chapters.shotPictures({...request,workingChapterId:id});
  expect((await lookup(tail.id)).map(row=>row.chapterId)).toEqual([chapter.id,chapter.id,tail.id]);
  expect(await lookup(alternate.id)).toMatchObject([{chapterId:alternate.id,sourceShotNo:3}]);
  const place=(id:number,workingChapterId:number,revision:number)=>api.chapters.editShotPlacement({...request,chapterId:id,
    moduleId:"display",expectedVersion:revision,action:{kind:"assign",workingChapterId,shotNo:3,number:2,
      pictureModuleId:"two",imageId:shots[0].revision.id}});
  await expect(place(tail.id,alternate.id,tail.version)).rejects.toThrow();
  await expect(place(alternate.id,tail.id,alternate.version)).rejects.toThrow();
  const result=await place(alternate.id,alternate.id,alternate.version);
  expect((await getChapter(tail.id,userId))?.blocks.body).toBe(content.blocks.body);
  expect((await lookup(alternate.id))[0].plan?.[1].url).toBe(shots[0].revision.imageUrl);
  // Another tab adds an earlier shot. The destination chapter still has the very same revision.
  await api.chapters.save({chapterId:chapter.id,expectedVersion:chapter.version,body:chapter.blocks.body+"\n新镜",
    writingStyle:[...chapter.blocks.writingStyle!,{id:"extra",format:"shot",parentId:null,collapsed:false}]});
  await expect(place(tail.id,chapter.id,tail.version)).rejects.toThrow();
  expect((await getChapter(tail.id,userId))?.blocks.body).toBe(content.blocks.body);
  // Independent clients submit against the same displayed chapter revision. Exactly one save may win.
  const current=(await getChapter(alternate.id,userId))!;
  const bodies=["釉色浅青","釉色深青"].map(t=>current.blocks.body.replace("青瓷碗",t));
  const saves=await Promise.allSettled(bodies.map(body=>caller().chapters.save({chapterId:alternate.id,
    expectedVersion:result.version,body,writingStyle:current.blocks.writingStyle})));
  expect(saves.filter(s=>s.status==="fulfilled")).toHaveLength(1);
  expect(saves.find(s=>s.status==="rejected")).toMatchObject({reason:{code:"CONFLICT"}});
  await expect(place(alternate.id,alternate.id,result.version)).rejects.toThrow();
  expect((await getChapter(alternate.id,userId))?.blocks.body).toBe(bodies[saves.findIndex(s=>s.status==="fulfilled")]);
});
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

