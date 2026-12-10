import { beforeEach, expect, it, vi } from "vitest";
import sharp from "sharp";
const mocks = vi.hoisted(() => ({
  story: vi.fn(), chapter: vi.fn(), material: vi.fn(), image: vi.fn(),
  read: vi.fn(), host: vi.fn(), prepare: vi.fn(), open: vi.fn(), assets: vi.fn(),
}));
vi.mock("../repositories/textSourceLineage", async original => ({
  ...await original<typeof import("../repositories/textSourceLineage")>(),
  ownedCreationStory: mocks.story,
}));
vi.mock("../repositories/chapters", () => ({ getChapter: mocks.chapter, listChapters: async () => [await mocks.chapter()] }));
vi.mock("./imageAssets", async original => ({
  ...await original<typeof import("./imageAssets")>(),
  getStoryImageAssets: mocks.assets,
}));
vi.mock("./storyMaterials", () => ({ getStoryMaterialState: mocks.material }));
vi.mock("../repositories/images", () => ({ getGeneratedImageById: mocks.image }));
vi.mock("./previewArtBasis", () => ({ previewArtBasis: () => ({
  source: "Harbour", coverImageId: 9, styleName: "Ink", direction: "ink", rules: "", filmBrief: "", coverNote: "cover",
}) }));
vi.mock("./artPreview", () => ({ readPreviewResults: () => [] }));
vi.mock("./ownedImageBytes", () => ({ readOwnedImageBytes: mocks.read }));
vi.mock("./publicReferenceHost", () => ({ hostPublicReferenceBytes: mocks.host }));
vi.mock("./previewCoverCopy", () => ({
  prepareBookSupportSketchUrl: async () => "https://files.example.com/pose.jpg",
  preparePreviewCoverCopy: mocks.prepare, openPreviewCoverCopy: mocks.open,
}));
import { bookModuleRenderStyle, bookModuleVisualBasis } from "./bookModuleVisualBasis";
import { castBasis, pictureCastKey } from "../../shared/bookCharacters";
import { bookMjOptions } from "./bookMjRender";
import * as relations from "./bookPictureRelations";
import { compileImagePrompt } from "./renderGate";
import { storyMemoryImageContext } from "../../shared/storyMemoryDocument";

const styleUrl = "/api/images/style.png";
const publicUrl = "https://files.example.com/hosted-style.jpg";
const scope = { storyId: 1, userId: 2, chapterId: 10, moduleId: "m" };

it("previews and submits the same opening beat while retaining the complete authored paragraph",async()=>{
  stub(publicUrl);
  const authored="门被推开了。随后孩子走进院子。最后孩子回头递出书包。";
  const blocks={body:["归家","画面描述｜第 1 张："+authored].join("\n"),writingStyle:[
    {id:"s",format:"shot",parentId:null,collapsed:false},{id:"m",format:"text",parentId:"s",collapsed:false},
  ]};
  mocks.chapter.mockResolvedValue({id:10,storyId:1,blocks});
  const basis=await bookModuleVisualBasis(scope,{description:authored});
  expect(basis).toMatchObject({shotPicture:authored,opening:"门被推开了。"});
  const preview=basis && "promptPreview" in basis ? basis.promptPreview : undefined;
  expect(preview).toContain("门被推开了");
  expect(preview).not.toContain("递出书包");
  for(const gpt of [true,false]){
    const style=await bookModuleRenderStyle(scope,{requestId:"beat-proof",basisHash:basis!.fingerprint,gpt,omitFilmStyleImage:true});
    expect(style?.shotPicture).toBe("门被推开了。");
  }
  expect(blocks.body).toContain(authored);
});

function stub(imageUrl = styleUrl) {
  mocks.story.mockResolvedValue({
    story: { title: "Harbour" },
    body: { shots: [{ shotNo: 2, stableShotId: "scene", publishingVideo: { sourceModuleIds: ["10:m"] } }],
      artDirection: { recipe: { version: 3, system: { name: "Ink", confirmedAt: 1, filmStyleImageId: 22 } } } },
  });
  mocks.chapter.mockResolvedValue({ id: 10, storyId: 1, blocks: { body: "蓝色港湾", writingStyle: [{ id: "m", parentId: null, format: "shot", collapsed: false }] } });
  mocks.material.mockResolvedValue({ warehouseImages: [
    { id: 9, imageUrl: "/api/wechat-import/media/" + "b".repeat(64) + ".jpg" },
    { id: 22, imageUrl },
  ] });
  mocks.image.mockResolvedValue({ id: 22, storyId: 1, userId: 2, imageUrl });
  mocks.read.mockResolvedValue({ bytes: Buffer.from("style"), fileName: "style.png", contentType: "image/png" });
  mocks.host.mockResolvedValue(publicUrl);
  mocks.prepare.mockResolvedValue("receipt");
  mocks.open.mockResolvedValue({ source: imageUrl, url: publicUrl });
}

beforeEach(() => { vi.resetAllMocks(); stub(); });

it("previews the selected reference uses in submission order for the indoor group", async () => {
  stub(publicUrl);
  const picture = "室内，桌左的登记员摊开名册，桌右的修复师托着青瓷碗，后方的馆员扶住门。";
  mocks.chapter.mockResolvedValue({id:10, storyId:1, blocks:{body:"修复室\n画面｜第 1 张："+picture,
    writingStyle:[{id:"shot",parentId:null,format:"shot"},{id:"m",parentId:"shot",format:"text"}]}});
  const refs = [{imageId:41,use:"馆员的蓝布衣领",autoUse:"outfit" as const},
    {imageId:42,use:"青瓷碗的釉色",autoUse:"object" as const}].map(ref=>({...ref,kind:"content" as const,
    imageUrl:"https://files.example.com/"+ref.imageId+".jpg",sourceTitle:"上一镜",needsCopy:false}));
  const matches = vi.spyOn(relations,"matchBookFrameReferences").mockReturnValue({
    matches:refs,cast:[],differentOutfits:new Set(),frameNegatives:[],direction:"",
  });
  try {
    for (const ids of [[42,41],[41],[]]) {
      const preview = await bookModuleVisualBasis(scope,{description:picture,relatedImageIds:ids});
      const prompt = preview && "promptPreview" in preview ? preview.promptPreview : "";
      expect(prompt).toContain(picture);
      const style = await bookModuleRenderStyle(scope,{requestId:"indoor",naturalFrame:true,
        basisHash:preview!.fingerprint,relatedImageIds:ids});
      const uses = ids.map(id=>refs.find(ref=>ref.imageId===id)!.use);
      expect(style?.matchUses).toEqual(uses);
      expect([...prompt.matchAll(/匹配的内容参考：([^。]+)。/gu)].map(match=>match[1])).toEqual(uses);
    }
  } finally { matches.mockRestore(); }
});

it("sends automatic wall and costume matches as appearance samples for a handoff", async () => {
  stub(publicUrl);
  const frame = "墙下护理员伸出双手，托住送下来的药箱。";
  const lines = ["接应", "画面描述｜第 1 张：" + frame, "台词：志愿者用吊带，从墙头送下来两只药箱。", "视频：箱底碰到掌心时停住。"];
  mocks.chapter.mockResolvedValue({id:10,storyId:1,blocks:{body:lines.join("\n"),writingStyle:
    ["shot","m","speech","video"].map((id,i)=>({id,parentId:i ? "shot" : null,format:i ? "text" : "shot",collapsed:false}))}});
  const refs = (["scene","outfit"] as const).map((autoUse,i)=>({
    kind:"content" as const, autoUse, imageId:41+i, imageUrl:"/api/images/"+i+".png",
    sourceTitle:"参考", use:i ? "护理员的衣服" : "砖石外观", needsCopy:true,
  }));
  const matched = vi.spyOn(relations,"matchBookFrameReferences").mockReturnValue({
    matches:refs, cast:[], differentOutfits:new Set(), frameNegatives:[], direction:"",
  });
  try {
    mocks.open.mockImplementation((_receipt,req)=>({source:"",url:"https://files.example.com/"+req.imageId+".jpg"}));
    const basis=await bookModuleVisualBasis(scope);
    expect(basis?.composition?.receiving?.cargo).toBe("药箱");
    const style=await bookModuleRenderStyle(scope,{requestId:"transfer",naturalFrame:true,basisHash:basis!.fingerprint,relatedImageIds:[41,42]});
    expect(mocks.prepare.mock.calls.map(([request])=>request.appearance).filter(Boolean)).toEqual(["masonry","clothing"]);
    const options=bookMjOptions(style,"1:1",false);
    const withoutMaterials = await bookModuleRenderStyle(scope, {requestId:"base", naturalFrame:true, basisHash:basis!.fingerprint});
    const baseline = bookMjOptions(withoutMaterials,"1:1",false);
    expect(baseline.referenceImageUrl).toBe("https://files.example.com/pose.jpg");
    expect(options).toEqual({...baseline,
      referenceContextImageUrls:["https://files.example.com/41.jpg","https://files.example.com/42.jpg"], imageWeight:0.25});
    expect(style?.receiving?.cargo).toBe("药箱");
    const gpt = await bookModuleRenderStyle(scope,{requestId:"gpt",gpt:true,gptSupportSketch:true,naturalFrame:true,basisHash:basis!.fingerprint,relatedImageIds:[41,42]});
    expect(gpt?.related.map(p=>p.url.split(",")[0])).toEqual(["data:image/jpeg;base64","https://files.example.com/41.jpg","https://files.example.com/42.jpg"]);
    expect(gpt?.supportSketch).toEqual(style?.supportSketch);
    const {bookSupportSketchSvg} = await import("../../shared/bookSupportSketch");
    const pixels=await sharp(Buffer.from(bookSupportSketchSvg(gpt!.supportSketch!))).jpeg({quality:88}).toBuffer();
    expect(gpt?.related[0].url).toBe("data:image/jpeg;base64,"+pixels.toString("base64"));
    const cosmetic = await bookModuleRenderStyle(scope,{requestId:"tone",naturalFrame:true,basisHash:basis!.fingerprint,adjustment:"只把画面调暗一点"});
    expect(cosmetic?.receiving?.support?.handCount).toBe(2);
    const newAction = await bookModuleRenderStyle(scope,{requestId:"new-action",naturalFrame:true,basisHash:basis!.fingerprint,adjustment:"画面调暗一点，再加一个人"});
    expect(newAction?.receiving).toBeUndefined();
    expect(newAction?.continuityText ?? "").not.toContain("送出者在本幅画外");
    mocks.prepare.mockResolvedValue(undefined);
    const noCrop = await bookModuleRenderStyle(scope,{requestId:"no-crop",naturalFrame:true,basisHash:basis!.fingerprint,relatedImageIds:[41,42]});
    expect(bookMjOptions(noCrop,"1:1",false)).toEqual(baseline);
    expect(noCrop?.matchUses).toEqual(refs.map(ref=>ref.use));
  } finally { matched.mockRestore(); }
});

it("prepares a selected private scene as an owned thumbnail for MJ", async () => {
  stub(publicUrl);
  const scene = {id: 40, storyId: 1, userId: 2, imageUrl: "data:image/png;base64,cGl4ZWxz"};
  mocks.assets.mockResolvedValue([scene]);
  const copy = "https://files.example.com/scene.jpg";
  mocks.open.mockResolvedValue({source: scene.imageUrl, url: copy});
  const basis = await bookModuleVisualBasis(scope);
  const style = await bookModuleRenderStyle(scope, {
    requestId: "scene-round", basisHash: basis!.fingerprint, sceneReferenceImageId: scene.id,
  });
  expect(bookMjOptions(style, "1:1", false)).toMatchObject({referenceImageUrl: copy, styleRef: publicUrl});
  expect(mocks.prepare).toHaveBeenCalledWith(expect.objectContaining({imageId: 40, roundId: "scene-round", userId: 2, storyId: 1}), scene.imageUrl);
});

it("checks every scene before preparing thumbnails and enforces GPT's combined reference limit", async () => {
  stub(publicUrl);
  const images = [45, 46, 47, 48].map(id => ({ id, storyId:1, userId:2, imageUrl:`/api/images/${id}.png` }));
  mocks.assets.mockResolvedValue([...images, { ...images[0], id:49, status:"rejected" }]);
  const basis = await bookModuleVisualBasis(scope);
  const opts = {requestId:"multi", basisHash:basis!.fingerprint};
  for (const selection of [[45,49], [46,46], [46,999]]) {
    await expect(bookModuleRenderStyle(scope, {...opts, sceneReferenceImageIds:selection})).rejects.toThrow("本故事仓库");
  }
  await expect(bookModuleRenderStyle(scope, {...opts, sceneReferenceImageId:45, sceneReferenceImageIds:[46]})).rejects.toThrow("本故事仓库");
  const sceneReferenceImageIds = [47,45,48,46];
  await expect(bookModuleRenderStyle(scope, {...opts, sceneReferenceImageIds, gpt:true})).rejects.toThrow("四张");
  expect(mocks.prepare).not.toHaveBeenCalled();
  mocks.open.mockImplementation(async (_receipt, { imageId }) => ({url:`https://files.example.com/${imageId}`}));
  const result = await bookModuleRenderStyle(scope, {...opts, sceneReferenceImageIds});
  expect(bookMjOptions(result, "1:1", false)).toMatchObject({
    referenceImageUrl:"https://files.example.com/47", referenceContextImageUrls:[45,48,46].map(id => `https://files.example.com/${id}`), styleRef:publicUrl,
  });
});

it("passes only the selected owned identity to Legnext, separate from the film swatch", async () => {
  stub(publicUrl);
  const portrait = "/api/images/portrait.png";
  const saved = await mocks.story();
  saved.body.artDirection.references = [{ id: "person", label: "Actor", role: "character", selected: true, imageUrl: portrait }];
  mocks.material.mockResolvedValue({ warehouseImages: [
    { id: 33, imageUrl: portrait, storyId: 2, userId: 2 }, { id: 34, imageUrl: portrait, storyId: 1, userId: 2 },
  ] });
  const basis = await bookModuleVisualBasis(scope);
  expect(basis?.characterPicture?.imageId).toBe(34);
  const opts = { requestId: "portrait-round", basisHash: basis!.fingerprint, mjGateways: "legnext-only" as const };
  await expect(bookModuleRenderStyle(scope, { ...opts, useCharacterReference: true, basisHash: "previous" })).rejects.toThrow("已变化");
  await expect(bookModuleRenderStyle(scope, opts)).resolves.toMatchObject({ styleRef: publicUrl, characterRef: undefined });
  expect(mocks.prepare).not.toHaveBeenCalled();
  const copy = "https://file.302.ai/actor.jpg";
  mocks.open.mockResolvedValue({ source: portrait, url: copy });
  await expect(bookModuleRenderStyle(scope, { ...opts, useCharacterReference: true }))
    .resolves.toMatchObject({ styleRef: publicUrl, characterRef: copy });
  expect(mocks.prepare).toHaveBeenCalledWith(expect.objectContaining({ imageId: 34, reuseHostedThumbnail: true }), portrait);
  saved.body.artDirection.references[0].imageUrl = "https://file.302.ai/legacy-portrait.jpg";
  const legacy = await bookModuleVisualBasis(scope);
  expect(legacy?.characterPicture?.imageId).toBeUndefined();
  await expect(bookModuleRenderStyle(scope, { ...opts, basisHash: legacy!.fingerprint, useCharacterReference: true }))
    .resolves.toMatchObject({ characterRef: "https://file.302.ai/legacy-portrait.jpg" });
});

it("carries the chosen actor through the render compiler, scoped to the current picture and text", async () => {
  stub("https://cdn.example.com/style.jpg");
  const saved = await mocks.story();
  const text = "他低头理绳。";
  saved.body.characters = [{name:"林舟", role:"船工", oneLiner:"灰白眉毛"}, {name:"阿海",role:"守灯人",oneLiner:"红围巾"}];
  saved.body.bookWorkflow = {pictureCast:{[pictureCastKey(10,"first")]:{basis:castBasis(text),names:["林舟"]}}};
  mocks.chapter.mockResolvedValue({id:10, storyId:1, blocks:{
    body:["渡口","画面｜第 1 张：",text,"画面｜第 2 张：空船。"].join("\n"),
    writingStyle:["m","first","paragraph","second"].map((id,i)=>({id,parentId:i?"m":null,format:i?"text":"shot",collapsed:false})),
  }});
  const target = {...scope, moduleId:"paragraph"};
  const basis = await bookModuleVisualBasis(target);
  const ready = await bookModuleRenderStyle(target, {requestId:"cast", basisHash:basis!.fingerprint});
  expect(ready?.confirmedCast).toEqual(["林舟，船工，灰白眉毛"]);
  const {prompt} = await compileImagePrompt({prompt:text,storyImage:{body:saved.body,memory:storyMemoryImageContext(saved.body),
    confirmedCast:ready?.confirmedCast,source:text,compact:true,aspectRatio:"3:2"}});
  expect(prompt).toContain("林舟，船工，灰白眉毛");
  expect(prompt).toContain(text);
  expect(prompt).not.toContain("红围巾");
  expect((await bookModuleVisualBasis({...scope,moduleId:"second"}))?.confirmedCast).toBeUndefined();
  saved.body.bookWorkflow.pictureCast[pictureCastKey(10,"first")].basis = castBasis("她站在船头。");
  expect((await bookModuleVisualBasis(target))?.confirmedCast).toBeUndefined();
  saved.body.artDirection.references = [{id:"person",label:"旧人物",role:"character",selected:true,imageUrl:"https://example.com/old.png"}];
  saved.body.bookWorkflow.pictureCast[pictureCastKey(10,"first")] = {basis:castBasis(text),excludedNames:["林舟"]};
  const excluded = await bookModuleVisualBasis(target);
  expect(excluded?.confirmedCast).toEqual([]);
  expect(excluded?.characterPicture).toBeUndefined();
  const filtered = await bookModuleRenderStyle(target, {requestId:"removed",basisHash:excluded!.fingerprint});
  expect(filtered?.characterRef).toBeUndefined();
  const afterRemoval = await compileImagePrompt({prompt:text,storyImage:{body:saved.body,memory:storyMemoryImageContext(saved.body),
    confirmedCast:filtered?.confirmedCast,source:text,compact:true,aspectRatio:"3:2"}});
  expect(afterRemoval.prompt).toContain(text);
  expect(afterRemoval.prompt).not.toContain("无人入画");
  saved.body.bookWorkflow.pictureCast[pictureCastKey(10,"first")] = {basis:castBasis(text),names:[]};
  const empty = await bookModuleVisualBasis(target);
  const emptyPrompt = await compileImagePrompt({prompt:text,storyImage:{body:saved.body,memory:storyMemoryImageContext(saved.body),
    confirmedCast:empty?.confirmedCast,source:text,compact:true,aspectRatio:"3:2"}});
  expect(emptyPrompt.prompt).toContain("无人入画");
  expect((await bookModuleVisualBasis({...scope,moduleId:"second"}))?.characterPicture).toBeDefined();
});

it("previews an unsaved description with its own cast and canvas without hosting or changing the manuscript", async () => {
  stub(publicUrl);
  const saved = await mocks.story();
  saved.body.characters = [
    {name:"林舟",role:"船工",oneLiner:"灰白眉毛",confirmedAt:1},
    {name:"阿海",role:"守灯人",oneLiner:"红围巾",confirmedAt:1},
  ];
  const original = "林舟在码头理绳。";
  mocks.chapter.mockResolvedValue({id:10,storyId:1,blocks:{body:["渡口","画面｜第 1 张",original].join("\n"),
    writingStyle:["shot","picture","p"].map((id,i)=>({id,parentId:i?"shot":null,format:i?"text":"shot",collapsed:false}))}});
  const target = {...scope,moduleId:"p"};
  const next = "屋里，阿海与众人挨着坐。画幅为3:2。";
  const preview = await bookModuleVisualBasis(target,{description:next});
  expect(preview).toMatchObject({aspectRatio:"3:2", confirmedCast:["阿海，守灯人，红围巾"], promptPreview:expect.stringContaining("红围巾")});
  expect(preview && "promptPreview" in preview && preview.promptPreview).toMatch(/^Interior view[\s\S]*people seated close together[\s\S]*屋里，阿海与众人挨着坐/u);
  expect(preview && "promptPreview" in preview && preview.promptPreview).not.toContain("灰白眉毛");
  expect((await bookModuleVisualBasis(target))?.shotPicture).toBe(original);
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(mocks.host).not.toHaveBeenCalled();
});

it("carries only the confirmed exposure into the next shot's preview and render settings", async () => {
  stub(publicUrl);
  const saved = await mocks.story();
  const ref = {imageId:55, levels:[15,34,66]};
  saved.body.bookExposureReferences = {"10:street":ref};
  mocks.chapter.mockResolvedValue({id:10,storyId:1,blocks:{body:"街口\n城墙\n画面｜第 1 张\n两个人在墙下等候。",
    writingStyle:[
      {id:"street",format:"shot",parentId:null}, {id:"wall",format:"shot",parentId:null},
      {id:"picture",format:"text",parentId:"wall"}, {id:"p",format:"text",parentId:"wall"},
    ].map(row=>({...row,collapsed:false}))}});
  const target = {...scope,moduleId:"p"};
  const basis = await bookModuleVisualBasis(target,{description:"墙下一盏小灯。"});
  expect(basis).toMatchObject({exposure:{...ref,shotNo:1},promptPreview:expect.stringContaining("15、34、66")});
  const options = {requestId:"exposure-preview",basisHash:basis!.fingerprint};
  expect(await bookModuleRenderStyle(target,options)).toMatchObject({exposure:{...ref,shotNo:1}});
  const override = await bookModuleVisualBasis(target,{description:"墙下一盏小灯。这一镜整体再亮一点。"});
  expect(override && "promptPreview" in override && override.promptPreview).not.toContain("15、34、66");
  saved.body.bookExposureReferences["10:street"] = {imageId:67,levels:[20,46,74]};
  await expect(bookModuleRenderStyle(target,options)).rejects.toThrow("已变化");
});

it("takes an adopted portrait from the visual asset warehouse and exposes only this picture's cast", async () => {
  stub(publicUrl);
  const saved=await mocks.story();
  const names=["林舟","阿海","船主"];
  const text="林舟和阿海并肩站在码头。";
  saved.body.characters=names.map(name=>({name,confirmedAt:1}));
  saved.body.bookWorkflow={pictureCast:{[pictureCastKey(10,"first")]:{basis:castBasis(text),names:names.slice(0,2)}}};
  mocks.chapter.mockResolvedValue({id:10,storyId:1,blocks:{body:["渡口","画面｜第 1 张：",text].join("\n"),
    writingStyle:["m","first","p"].map((id,i)=>({id,parentId:i?"m":null,format:i?"text":"shot",collapsed:false}))}});
  const imgs=names.map((_,i)=>({id:50+i,imageUrl:"https://example.com/portrait-"+i,storyId:1,userId:2,status:"pending",availability:"available"}));
  mocks.material.mockResolvedValue({warehouseImages:[],visualAssets:{assets:names.map((name,i)=>({kind:"character",name,portraitVersionId:"adopted",
    versions:[{id:"adopted",references:[{role:"character-identity",imageId:50+i}]}]})),images:imgs}});
  const target={...scope,moduleId:"p"};
  const basis=await bookModuleVisualBasis(target);
  expect(basis?.characterPictures?.map(p=>p.name)).toEqual(["林舟","阿海"]);
  const opts={requestId:"round",basisHash:basis!.fingerprint,mjGateways:"legnext-only" as const,useCharacterReference:true};
  await expect(bookModuleRenderStyle(target,{...opts,characterImageId:51})).resolves.toMatchObject({characterRef:imgs[1].imageUrl});
  await expect(bookModuleRenderStyle(target,{...opts,characterImageId:52})).rejects.toThrow("出场人物");
  const automatic = {...opts, mjGateways:"legnext-and-302" as const};
  await expect(bookModuleRenderStyle(target,{...opts,mjGateways:"302-only",characterImageId:50})).resolves.toMatchObject({characterRef:imgs[0].imageUrl});
  await expect(bookModuleRenderStyle(target,{...automatic,characterImageId:50})).resolves.toMatchObject({characterRef:imgs[0].imageUrl});
  await expect(bookModuleRenderStyle(target,{...automatic,useCharacterReference:false})).resolves.toMatchObject({characterRef:undefined});
  await expect(bookModuleRenderStyle(target,{requestId:"round",basisHash:basis!.fingerprint,gpt:true,gptCharacterImageIds:[52]})).rejects.toThrow("出场人物");
});

it("keeps a chosen warehouse frame and an older portrait separate in the provider inputs", async () => {
  stub(publicUrl);
  const { body } = await mocks.story();
  body.characters = [
    { name: "通讯员", confirmedAt: 1, identityImageId: 42 },
    { name: "伪军", aliases: ["守军"], confirmedAt: 1, identityImageId: 30 },
  ];
  mocks.chapter.mockResolvedValue({ id: 10, storyId: 1, blocks: {
    body: "城门\n画面｜第 1 张：从城下通讯员的视角仰拍。守军抬手拒绝。通讯员在镜头外。",
    writingStyle: [{ id: "m", parentId: null, format: "shot" }, { id: "pic", parentId: "m", format: "text" }],
  } });
  const images = [30, 31, 32, 40, 41, 42].map(id => ({
    id, storyId: id === 41 ? 9 : 1, userId: 2, imageUrl: `https://example.com/${id}.jpg`,
    status: "pending", availability: "available",
  }));
  mocks.assets.mockResolvedValue(images);
  mocks.material.mockResolvedValue({ warehouseImages: images, visualAssets: { assets: [{
    kind: "character", name: "守军", portraitVersionId: "adopted", versions: [
      { id: "previous", version: 1, references: [{ role: "character-identity", imageId: 31 }] },
      { id: "adopted", version: 2, references: [{ role: "character-identity", imageId: 32 }] },
    ],
  }] } });
  const target = { ...scope, moduleId: "pic" };
  const basis = await bookModuleVisualBasis(target, { description: "从城下通讯员的视角仰拍。守军抬手拒绝。通讯员在镜头外。" });
  expect(basis).toMatchObject({ promptPreview: expect.stringContaining("伪军抬手拒绝") });
  expect(basis).not.toMatchObject({ promptPreview: expect.stringContaining("守军") });
  expect(basis?.characterPictures?.map(p => p.imageId)).toEqual([32]);
  expect(basis?.characterVersions?.map(p => p.imageId)).toEqual([30, 31]);

  const opts = { requestId: "test", basisHash: basis!.fingerprint, sceneReferenceImageId: 40 };
  const style = await bookModuleRenderStyle(target, {
    ...opts, mjGateways: "legnext-only", useCharacterReference: true, characterImageId: 31,
  });
  expect(bookMjOptions(style, "1:1", false)).toMatchObject({
    referenceImageUrl: images[3].imageUrl, characterRef: images[1].imageUrl, styleRef: publicUrl,
  });
  await expect(bookModuleRenderStyle(target, { ...opts, gpt: true, gptCharacterImageIds: [30] })).resolves.toMatchObject({
    related: [{ kind: "content", url: images[3].imageUrl }],
    gptPortraits: [{ name: "伪军", imageId: 30, url: images[0].imageUrl }],
  });
  await expect(bookModuleRenderStyle(target, { ...opts, gpt: true, gptCharacterImageIds: [30, 31] })).rejects.toThrow("出场人物");
  await expect(bookModuleRenderStyle(target, { ...opts, sceneReferenceImageId: 41 })).rejects.toThrow("本故事仓库");
});

it("uses the bound face until a look is adopted, keeping outfit, other cast and unavailable images out of the quote", async () => {
  stub(publicUrl);
  const {body} = await mocks.story();
  const names = ["船长","客人","渡工","旅人","路人","乘客"];
  const line = "船长站在甲板上。";
  body.characters = names.map((name,i) => ({name,confirmedAt:1,identityImageId:30+i,outfitReference:{imageId:40,offset:0}}));
  body.bookWorkflow = {pictureCast:{[pictureCastKey(10,"pic")]:{basis:castBasis(line),names:names.slice(0,5)}}};
  mocks.chapter.mockResolvedValue({id:10,storyId:1,blocks:{body:"渡口\n画面｜第 1 张："+line,
    writingStyle:[{id:"m",parentId:null,format:"shot"},{id:"pic",parentId:"m",format:"text"}]}});
  const imgs = [30,31,32,33,34,35,40,50].map(id => ({id, imageUrl:"https://example.com/"+id+".jpg",
    storyId:id===31?7:1, userId:id===32?9:2, status:id===33?"rejected":"pending", availability:id===34?"missing":"available"}));
  const character = {kind:"character",name:"船长",portraitVersionId:null as string|null,
    versions:[{id:"candidate",references:[{role:"character-identity",imageId:50}]}]};
  mocks.material.mockResolvedValue({warehouseImages:imgs,visualAssets:{assets:[character],images:[]}});
  const target = {...scope,moduleId:"pic"};
  const basis = await bookModuleVisualBasis(target);
  expect(basis?.characterPictures).toEqual([{name:"船长",imageId:30,imageUrl:imgs[0].imageUrl,source:"identity"}]);
  const opts = {requestId:"first",basisHash:basis!.fingerprint};
  await expect(bookModuleRenderStyle(target,{...opts,mjGateways:"legnext-only",useCharacterReference:true,characterImageId:30}))
    .resolves.toMatchObject({characterRef:imgs[0].imageUrl,styleRef:publicUrl});
  await expect(bookModuleRenderStyle(target,{...opts,gpt:true,gptCharacterImageIds:[30]}))
    .resolves.toMatchObject({gptPortraits:[{name:"船长",imageId:30,url:imgs[0].imageUrl}]});
  character.portraitVersionId = "candidate";
  await expect(bookModuleVisualBasis(target)).resolves.toMatchObject({characterPictures:[{name:"船长",imageId:50}]});
  await expect(bookModuleRenderStyle(target,{...opts,gpt:true,gptCharacterImageIds:[30]})).rejects.toThrow("已变化");
  expect(mocks.prepare).not.toHaveBeenCalled();
});

it("quotes each planned picture with its own text and a shared film ratio", async () => {
  stub("https://cdn.example.com/style.jpg");
  mocks.chapter.mockResolvedValue({ id: 10, storyId: 1, blocks: {
    body: "城墙\n画面：整座城墙\n画面｜第 1 张：城垛上举手的人\n画面｜第 2 张：城墙下仰头的骑士和马",
    writingStyle: ["m", "old", "up", "down"].map((id, index) => ({
      id, parentId: index ? "m" : null, format: index ? "text" : "shot", collapsed: false,
    })),
  } });
  const first = await bookModuleVisualBasis({ ...scope, moduleId: "up" });
  const second = await bookModuleVisualBasis({ ...scope, moduleId: "down" });
  expect(first).toMatchObject({ shotPicture: "城垛上举手的人", separatePicture: true, sceneFacts: "", aspectRatio: "1:1", styleImageId: 22 });
  expect(second).toMatchObject({ shotPicture: "城墙下仰头的骑士和马", separatePicture: true, sceneFacts: "", aspectRatio: "1:1", styleImageId: 22 });
  expect(first?.fingerprint).not.toBe(second?.fingerprint);
  const ready = await bookModuleRenderStyle({ ...scope, moduleId: "down" }, { requestId: "frame-two", basisHash: second!.fingerprint });
  expect(ready).toMatchObject({ shotPicture: "城墙下仰头的骑士和马", separatePicture: true, aspectRatio: "1:1" });
});

it("asks for a hosted copy of a non-cover private style image and fails the quote when bytes are missing", async () => {
  const basis = await bookModuleVisualBasis(scope);
  expect(basis).toMatchObject({ styleImageId: 22, coverImageId: 9, needsCopy: true });
  expect(mocks.host).not.toHaveBeenCalled();
  mocks.read.mockResolvedValueOnce(null);
  await expect(bookModuleVisualBasis(scope)).rejects.toThrow("无法读取");
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(mocks.host).not.toHaveBeenCalled();
});

it("returns the prepared thumbnail as coverCopy so generation can use the public URL", async () => {
  const basis = await bookModuleVisualBasis(scope);
  await expect(bookModuleRenderStyle(scope, { requestId: "round-1", basisHash: basis!.fingerprint }))
    .rejects.toThrow("请先确认本轮发送画风参考的缩图");
  expect(mocks.prepare).not.toHaveBeenCalled();
  const styled = await bookModuleRenderStyle(scope, { requestId: "round-1", basisHash: basis!.fingerprint, copyImageId: 22 });
  expect(styled).toMatchObject({ styleRef: publicUrl, coverCopy: { source: styleUrl, url: publicUrl }, aspectRatio: "1:1" });
  expect(mocks.prepare).toHaveBeenCalledWith(expect.objectContaining({ imageId: 22, roundId: "round-1", storyId: 1, userId: 2 }), styleUrl);
});

it.each([false,true])("keeps textual style while omitting the bound style image (GPT: %s)", async gpt => {
  const basis = await bookModuleVisualBasis(scope);
  const rendered = await bookModuleRenderStyle(scope, {requestId:"round-omit",basisHash:basis!.fingerprint,omitFilmStyleImage:true,gpt});
  expect(rendered).toMatchObject({styleImageId:null,styleRef:undefined,coverCopy:undefined,direction:basis!.direction});
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(mocks.host).not.toHaveBeenCalled();
});

it("passes through an already public style URL without requiring a thumbnail", async () => {
  stub("https://cdn.example.com/style.jpg");
  const basis = await bookModuleVisualBasis(scope);
  expect(basis).toMatchObject({ styleImageId: 22, needsCopy: false });
  const styled = await bookModuleRenderStyle(scope, { requestId: "round-2", basisHash: basis!.fingerprint });
  expect(styled).toMatchObject({ styleRef: "https://cdn.example.com/style.jpg", coverCopy: undefined });
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(mocks.host).not.toHaveBeenCalled();
});

it("reviews the owned, bound source pixels and refuses a stale selection or an unreadable image", async () => {
  const sourceUrl = "/api/images/authored.png";
  const saved = await mocks.story();
  saved.body.shots[0].publishingVideo.referenceImageId = 43;
  const material = await mocks.material();
  material.warehouseImages.push({ id: 43, storyId: scope.storyId, userId: scope.userId, imageUrl: sourceUrl });
  const style = await mocks.image();
  mocks.image.mockImplementation(async (id: number) => id === 43
    ? { id, storyId: scope.storyId, userId: scope.userId, imageUrl: sourceUrl } : style);
  const bytes = await sharp({ create: { width: 100, height: 80, channels: 3, background: "#888888" } }).png().toBuffer();
  const sourceBytes = vi.fn(async () => bytes);
  mocks.read.mockImplementation(async (url: string) => ({
    bytes: url === sourceUrl ? await sourceBytes() : Buffer.from("style"), fileName: "reference.png", contentType: "image/png",
  }));
  const basis = await bookModuleVisualBasis(scope);
  expect(basis?.sourceImage).toEqual({ id: 43, url: sourceUrl });
  const input = { requestId: "review", basisHash: basis!.fingerprint, sourceImageId: 43 };
  await expect(bookModuleRenderStyle(scope, { ...input, sourceImageId: 99 })).rejects.toThrow("重新确认");
  const result = await bookModuleRenderStyle(scope, input);
  expect(result).toMatchObject({ sourceImage: { id: 43, input: expect.stringMatching(/^data:image\/png;base64,/) }, styleRef: undefined, related: [] });
  expect(mocks.prepare).not.toHaveBeenCalled();
  sourceBytes.mockResolvedValueOnce(Buffer.from("corrupt image"));
  await expect(bookModuleRenderStyle(scope, input)).rejects.toThrow("原图无法读取");
});
