import { bookBackgroundEdit, bookFrameEdit, bookPortraitEdit, bookPortraitSources, bookStyleEdit, requestsBookStyleMatch, twoImageRenderInput } from "./twoImageChat";
import { expect, it, vi } from "vitest";
import {
  asksForTwoImageOutputs,
  generateImageCandidates,
  orderTwoImageReferences,
  rejectsBothImageCandidates,
  selectedImageFrameRole,
  twoImageInstruction,
  twoImageReply,
} from "./twoImageChat";
import { isVideoImageEditRequest } from "./chatMediaAttachments";
import { buildChatImageRemixRequest } from "./chatImageRefs";

it("matches a selected image to the approved medium without moving its subjects or treating the swatch as a background", () => {
  const words = "这些照片都还挺好看，但是它和我们之前商量的美术风格差的太多了";
  for (const phrase of [words,"这张按全片画风改","回到之前定稿的画风"]) expect(requestsBookStyleMatch(phrase)).toBe(true);
  for (const phrase of ["图片只调色","为什么和之前画风不同？","这张先不改，和之前画风差太多","把它设为全片画风","按新的画风改成写实"]) expect(requestsBookStyleMatch(phrase)).toBe(false);
  const base = {imageId:10,imageUrl:"/original.png",label:"本镜候选"};
  const reference = {imageId:12,imageUrl:"/style.png"};
  const slot = {chapterId:21,moduleId:"second-picture"};
  const edit = bookStyleEdit(base,words,slot,{editStyle:{name:"墨线",brief:"纸面排线",reference},exposure:{imageId:8,levels:[15,34,66],shotNo:5}})!;
  expect(edit).toMatchObject({editSelectedFrame:true,bookPicture:slot,refs:[base,reference]});
  expect(edit.instruction).toContain("15、34、66");
  expect(edit.instruction).toContain("#12）仅参考画风");
  const continuity = [13,14,15].map(imageId=>({imageId,imageUrl:"/"+imageId,sourceTitle:"已采用",use:"明暗层次"}));
  const basis = {editStyle:{name:"墨线",brief:"纸面排线",reference},continuityPictures:continuity};
  expect(bookStyleEdit(base,words,slot,basis)?.refs.map(p=>p.imageId)).toEqual([10,12,13,14]);
  const chosen = {...base,imageId:15,imageUrl:"/15"};
  expect(bookStyleEdit(base,words,slot,basis,[chosen],true)?.refs.map(p=>p.imageId)).toEqual([10,15]);
  expect(bookStyleEdit(base,words,slot,basis,[],true)?.refs.map(p=>p.imageId)).toEqual([10]);
  expect(bookStyleEdit(base,words,slot,{editStyle:{brief:"纸面排线"}})?.refs).toEqual([base]);
  expect(bookStyleEdit(base,words,slot,{editStyle:{}})).toBeUndefined();
});

it("counts requested outputs separately from selected references", () => {
  for (const text of ["按这两张参考重新生成两张图", "出两张，保留图1的构图", "做2张，图2的人坐在马上"])
    expect(asksForTwoImageOutputs(text)).toBe(true);
  for (const text of ["两张参考图合成一张", "先不要生成两张", "请分析这两张图"])
    expect(asksForTwoImageOutputs(text)).toBe(false);
  const request = "图1保留构图，图2的人坐在马上，两张都回头。";
  for (const index of [0, 1]) {
    const prompt = twoImageInstruction(request, index);
    expect(prompt).toContain(request);
    expect(prompt).toContain(`第 ${index+1} 张独立成图`);
    expect(prompt).not.toContain("不同的构图");
  }
});

it("routes the user’s natural request to image generation rather than feature extraction", () => {
  expect(
    isVideoImageEditRequest(
      "我希望这张图它再改一下，第一张是一个比较暗的环境，然后整个世界都亮起来了"
    )
  ).toBe(true);
  expect(isVideoImageEditRequest("不要生成图片，只分析这张图")).toBe(false);
  expect(isVideoImageEditRequest("只保存图片")).toBe(false);
});
it("recognizes a direct frame assignment without mistaking questions for actions", () => {
  expect(selectedImageFrameRole("把这张图设为参考帧")).toBe("reference");
  expect(selectedImageFrameRole("这张图作为尾帧")).toBe("last");
  expect(selectedImageFrameRole("这张图适合作为首帧吗？")).toBeNull();
});
it("uses the confirmed scene as the base, unless the user explicitly chooses another", () => {
  const refs = [
    { imageId: 1, imageUrl: "/teapot.png", label: "上传图片" },
    { imageId: 2, imageUrl: "/scene.png", label: "当前镜头已选画面（美术参考）" },
  ];
  const ordered = orderTwoImageReferences(refs, "背景变亮");
  expect(ordered.refs.map(ref => ref.imageId)).toEqual([2, 1]);
  expect(ordered.lockedBase).toBe(true);
  expect(buildChatImageRemixRequest({ refs: ordered.refs, instruction: "背景变亮" })).toMatchObject({ referenceImageUrl: "/scene.png", referenceContextImageUrls: ["/teapot.png"] });
  expect(twoImageInstruction("背景变亮", 0, ordered.lockedBase)).toContain("相对位置、比例与构图");
  expect(orderTwoImageReferences(refs, "用第一张作为底图").refs.map(ref => ref.imageId)).toEqual([1, 2]);
  expect(orderTwoImageReferences(refs, "图2作为底图").refs.map(ref => ref.imageId)).toEqual([1, 2]);
  expect(orderTwoImageReferences(refs.slice(0, 1), "背景变亮").lockedBase).toBe(false);
});
it("only explicit text confirms payment or adopts candidates", () => {
  expect(twoImageReply("确认", "confirming")).toEqual({ kind: "confirm" });
  expect(twoImageReply("取消", "confirming")).toEqual({ kind: "cancel" });
  expect(twoImageReply("这个想法可以更温暖", "confirming")).toBeNull();
  expect(twoImageReply("加入第1张", "done")).toEqual({
    kind: "adopt",
    indices: [0],
  });
  expect(twoImageReply("第2张", "done")).toEqual({ kind: "adopt", indices: [1] });
  expect(twoImageReply("add image 2", "done")).toEqual({
    kind: "adopt",
    indices: [1],
  });
  expect(twoImageReply("两张都加入", "done")).toEqual({
    kind: "adopt",
    indices: [0, 1],
  });
  expect(twoImageReply("第1张再改暖一些", "done")).toBeNull();
  expect(twoImageReply("都不要", "done")).toEqual({ kind: "cancel" });
  expect(twoImageReply("不要改变茶壶", "done")).toBeNull();
  expect(rejectsBothImageCandidates("都不要，你这个茶壶的位置放偏了")).toBe(true);
  expect(rejectsBothImageCandidates("都不要改变颜色")).toBe(false);
});
it("keeps the original intent in each independent result and never retries a failure", async () => {
  const request = "黑暗，然后整个世界亮起来";
  expect(twoImageInstruction(request, 0)).toContain(request);
  expect(twoImageInstruction(request, 1)).toContain(request);
  const run = vi.fn(async (index: number) => {
    if (index === 1) throw Error("unknown");
    return { index, imageId: 10 };
  });
  expect(await generateImageCandidates(run, 2)).toEqual({
    candidates: [{ index: 0, imageId: 10 }],
    failures: 1,
  });
  expect(run.mock.calls).toEqual([[0], [1]]);
});

it("renders each independent book edit from its own base and only its own instruction", () => {
  const refs = [
    {imageId:21,imageUrl:"/images/21",label:"第 1 张"},
    {imageId:22,imageUrl:"/images/22",label:"第 2 张"},
  ];
  const draft = {refs,instruction:"两张一起调亮",bookEdits:{
    shotNo:3,chapterId:21,moduleIds:["a","b"] as [string,string],
    instructions:["提亮室内","提亮画面，让太阳落山"] as [string,string],
  }};
  expect(twoImageRenderInput(draft,0,true)).toEqual({refs:[refs[0]],instruction:"提亮室内"});
  expect(twoImageRenderInput(draft,1,true)).toEqual({refs:[refs[1]],instruction:"提亮画面，让太阳落山"});
});

it("quotes one background edit from two book candidates and sends the named base first", async () => {
  const refs = [
    { imageId: 2477, imageUrl: "/one.png", label: "原图一" },
    { imageId: 2481, imageUrl: "/two.png", label: "原图二" },
  ];
  const shot = {
    chapterId:21,
    choices:refs.map((ref,index)=>({id:ref.imageId,url:ref.imageUrl,name:ref.label,status:"candidate" as const,sourceModuleIds:["part"+index]})),
    plan:refs.map((_,index)=>({number:index+1,moduleId:"slot"+index,partIds:["part"+index],url:undefined,adopted:false,hasCandidates:true})),
  };
  for (const [words, baseIndex] of [
    ["第一张图背景改成和图二一样就行", 0],
    ["把第二张图的背景换成和图一一样", 1],
  ] as const) {
    const singleOutput = bookBackgroundEdit(refs, words, [shot])!;
    expect(singleOutput.bookPicture).toEqual({chapterId:21,moduleId:"slot"+baseIndex});
    expect(bookBackgroundEdit(refs, words, [shot,{...shot,chapterId:22}])?.bookPicture).toBeUndefined();
    const render = twoImageRenderInput({ refs, instruction: words, singleOutput }, 0, true);
    expect(render.refs.map(ref => ref.imageId)).toEqual([refs[baseIndex].imageId, refs[1 - baseIndex].imageId]);
    expect(render.instruction).toContain("保留底图人物的身份、脸");
    expect(render.instruction).toContain("仅提供背景");
  }
  expect(bookBackgroundEdit(refs, "不要把第一张图的背景改成和图二一样")).toBeUndefined();
  expect(bookBackgroundEdit(refs, "生成两张图")).toBeUndefined();
  const turn = "我后悔了。我希望是战士把担架抬进屋子里面。咱们需要改一下人物的朝向";
  const pose = bookFrameEdit(refs,turn,[shot]);
  expect(pose).toMatchObject({refs,editSelectedFrame:true,bookPicture:{chapterId:21,moduleId:"slot0"}});
  expect(pose?.instruction).toContain(turn);
  expect(pose?.instruction).toContain("只提供色调和画风");
  const run = vi.fn(async (index: number) => index);
  expect(await generateImageCandidates(run, 1)).toEqual({ candidates: [0], failures: 0 });
  expect(run.mock.calls).toEqual([[0]]);
});

it("uses the subject's bound photo and adopted costume instead of the rejected face", () => {
  const ref = (id:number) => ({imageId:id, imageUrl:"/image/"+id, label:"#"+id});
  const refs = [ref(10),ref(11)];
  const shot = {chapterId:20, choices:[{id:10,url:"/image/10",name:"candidate",status:"candidate" as const,sourceModuleIds:["slot"]}],
    plan:[{number:1,moduleId:"slot",adopted:false,hasCandidates:true,url:undefined}]};
  const words = "侧脸和咱们提供的人物完全没关系，按本人原照校正阿兰";
  expect(bookBackgroundEdit(refs,"这完全不是一个人，第一张图背景改成和图二一样就行",[shot])).toBeUndefined();
  expect(bookPortraitSources(refs,"只要换背景",[shot])).toBeUndefined();
  const sources = bookPortraitSources(refs,words,[shot])!;
  const face = {...ref(12),name:"阿兰",source:"identity" as const};
  const look = {...ref(13),name:"阿兰"};
  const other = {...ref(14),name:"阿华",source:"identity" as const};
  const edited = bookPortraitEdit(sources,words,["阿兰","阿华"],[look,face,other])!;
  expect(edited.refs.map(r=>r.imageId)).toEqual([11,12,13]);
  expect(edited.instruction).toContain(words);
  expect(edited.instruction).not.toContain("保留底图人物的身份");
  expect(edited).toMatchObject({portraitParentId:10,bookPicture:{chapterId:20,moduleId:"slot"}});
  expect(bookPortraitEdit(sources,"这完全不是一个人",["阿兰","阿华"],[look,face,other])).toBeUndefined();
  expect(bookPortraitEdit(sources,words,["阿兰"],[look])).toBeUndefined();
  expect(bookPortraitEdit(sources,words,["阿兰"],[face])?.refs.map(r=>r.imageId)).toEqual([11,12]);
});

it("quotes ordinary edits against the single selected candidate and its own slot", () => {
  const refs = [{imageId:11,imageUrl:"/image/11",label:"候选图 #11"}];
  const shot = {chapterId:20, choices:[{id:11,url:"/image/11",name:"#11",status:"candidate" as const,sourceModuleIds:["slot"]}],
    plan:[{number:1,moduleId:"slot",adopted:false,hasCandidates:true,url:undefined}]};
  const words = "人物不要有包，其他士兵一人背一杆枪。";
  expect(bookFrameEdit(refs,words,[shot])).toEqual({refs,instruction:words,bookPicture:{chapterId:20,moduleId:"slot"}});
  expect(bookFrameEdit(refs,words,[])).toEqual({refs,instruction:words,bookPicture:undefined});
  expect(bookFrameEdit(refs,"只分析怎么去掉包，先别生成",[shot])).toBeUndefined();
});

it("keeps a regional color adjustment with the selected image, including feedback without 改", () => {
  const refs = [{imageId:2553,imageUrl:"/image/2553",label:"候选图 #2553"}];
  for (const words of ["这个不错，但是我希望背景的红色压暗一点","背景再浅一些","天空的颜色淡一点","背景的红色再暗点吧","让背景更暗，人物保持原样"]) {
    expect(bookFrameEdit(refs,words,[])).toEqual({refs,instruction:words,bookPicture:undefined});
  }
  for (const words of ["这个不错","背景为什么这么暗","只分析背景应该怎么压暗","先不要压暗背景","我不想把红色压暗一点","红色压暗一点会好看吗","让旁白的情绪更冷一点","视频背景压暗一点","背景太暗了还是太亮了？","把正文里“红色压暗一点”这句话删掉","按图片 #10 的亮度把图片 #12 提亮一点"]) {
    expect(bookFrameEdit(refs,words,[])).toBeUndefined();
  }
});
