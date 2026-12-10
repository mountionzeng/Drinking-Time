import { sourceImageFixture as sourceFixture } from "../testFixtures/sourceImage";
import { beforeEach, expect, it, vi } from 'vitest';
import type { TrpcContext } from '../_core/context';
import { createChatImageEditPlan } from '../../shared/chatImageEditPlan';
import type { Task } from './storyboardImageTask';
import { jsonRecord } from '../repositories/storyValues';
import { adjustedImageEditPlanId } from '../../shared/chatImageEditPlan';
import { checkReviewedImageBalance } from './providerImageBalance';
import { listUserBillingStatementSources } from '../repositories/computeLedger';
import { randomUUID } from 'node:crypto';
import { estimateStoryboardImageCost, estimateStoryboardMaskedEditCost } from '../../shared/imageRenderCost';
vi.mock('./providerImageBalance', () => ({ checkReviewedImageBalance: vi.fn(async () => 'sufficient') }));
const provider = vi.hoisted(() => ({ editImage: vi.fn(), resume302GptImageTask: vi.fn(), toPublicImageUrl: vi.fn(async (url: string) => url) }));
vi.mock('./imageGen', async actual => ({ ...await actual<typeof import('./imageGen')>(), ...provider }));
vi.mock('./imageEditDimensions', () => ({ readImageDimensions: async () => ({ width: 960, height: 960 }), normalizeImageEditResult: async (result: unknown) => ({ result, checks: {} }) }));
// Keep the real gateway and router. Provider calls are fixtures; unexpected network fails the test.
process.env.DATABASE_URL = '';
const { storyAgentRouter } = await import('../routers/storyAgent');
const { createStory, updateStory, getStoryById } = await import('../repositories/stories');
const { createGeneratedImage, getStoryGeneratedImages } = await import('../repositories/images');
const { resetMemoryStateForTesting } = await import('../repositories/runtime');
function caller(userId = 123) {
  return storyAgentRouter.createCaller({ user: { id: userId, openId: `user-${userId}`, email: null, name: 'Test', role: 'user', loginMethod: 'manus', createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() }, req: { protocol: 'https', headers: {} }, res: {} } as TrpcContext);
}
beforeEach(() => { resetMemoryStateForTesting(); vi.clearAllMocks(); vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('unexpected network'); })); });
async function fixture(count=2) {
  const story = await createStory({ userId: 123, title: 'two images', body: {} });
  const images = await Promise.all(Array.from({length:count+1},(_,i)=>i+1).map(async n => createGeneratedImage({ storyId: story.id, userId: 123, imageUrl: await sourceFixture(n), isCurrent: false })));
  const plan = createChatImageEditPlan(images.map(image => ({ imageId: image.id, imageUrl: image.imageUrl, label: `${image.id}` })), '只调整树冠配色');
  plan.status = 'submitted'; plan.preserve = '飞机大小、位置、数量、形状和颜色';
  plan.images.forEach((image, i) => { image.role = i === count ? 'reference' : 'target'; image.purpose = '饱和度与颜色层次'; });
  const selectionQuote={storyId:story.id,stableShotId:'s3'};
  if (count>2) plan.keyframeBoardId='saved-photos:fixture';
  const board=plan.keyframeBoardId ? [{id:plan.keyframeBoardId,who:'s',selectionQuote,text:'关键帧初稿（'+count+' 张）\n'+images.slice(0,count).map(i=>'[[ref:image%3A'+i.id+']]').join(' ')}] : [];
  await updateStory(story.id, 123, { body: { shots: [{ shotNo: 3, stableShotId: 's3' }], videoWorkflow: { keep: 'draft' }, messages: [...board,{ id: 'plan', who: 's', timestamp: 1, imageEditPlan: plan, selectionQuote: { storyId: story.id, stableShotId: 's3' } }] } });
  return { story, images, c: caller(), input: { storyId: story.id, imageEditPlanOutput: { planMessageId: 'plan', imageId: images[0].id, copy: 1 } } };
}
it("book chat sends both owned originals for each output, honors the composition, and recovers each receipt without another edit", async () => {
  const { story, images, c } = await fixture();
  const [base, person] = images;
  const instruction = "保留图1的构图和人物位置，图2的通讯员穿原衣装，坐在马上回头。";
  const requests = [1, 2].map(index => ({
    storyId: story.id, bookChatImageIds: [base.id, person.id], shotImageRequestId: randomUUID(),
    explicitInstruction: instruction + "输出第" + index + "张。",
    referenceImageUrl: "/wrong-base", referenceContextImageUrls: ["/wrong-reference"],
    prompt: "错误场景", conversationShotId: "s3", autoSelect: true,
  }));
  const costConfirmation = { accepted: true as const, estimatedCny: estimateStoryboardMaskedEditCost().estimatedCny };
  expect(await c.generateForMobile(requests[0])).toMatchObject({status:"error", error:expect.stringContaining("请先确认每张")});
  const other = await fixture();
  await expect(c.generateForMobile({...requests[0], costConfirmation, bookChatImageIds:[base.id,other.images[0].id]})).rejects.toThrow("当前故事");
  await expect(caller(124).generateForMobile({...requests[0],costConfirmation})).rejects.toThrow();
  expect(provider.editImage).not.toHaveBeenCalled();
  provider.editImage.mockImplementation(async (_url, prompt, opts) => {
    const id = prompt.includes("输出第1张") ? "book-1" : "book-2";
    await opts.onProviderTaskAccepted(id);
    return {status:"error", providerTaskId:id, errorCode:"timeout_pending"};
  });
  const results = await Promise.all(requests.map(request=>c.generateForMobile({...request,costConfirmation})));
  expect(results.map(r => "providerTaskId" in r && r.providerTaskId)).toEqual(["book-1","book-2"]);
  expect(provider.editImage).toHaveBeenCalledTimes(2);
  for (const [index,request] of requests.entries()) {
    const args = provider.editImage.mock.calls.find(call=>call[1].includes(request.explicitInstruction));
    expect(args).toEqual([base.imageUrl, expect.stringContaining("图1（底图）"), expect.objectContaining({
      provider:"gpt-image", gptImageModel:"gpt-image-2", referenceContextImageUrls:[person.imageUrl],
      requireInputImage:true, aspectRatio:"1:1",
    })]);
    expect(args![1]).toContain("图2＝#"+person.id);
    expect(args![1]).not.toContain("错误场景");
    provider.resume302GptImageTask.mockResolvedValueOnce({status:"ok",imageUrl:"/book-"+index+".png", imageKey:"book-"+index});
    expect(await c.recoverStoryboardImage({storyId:story.id,requestId:request.shotImageRequestId})).toMatchObject({status:"ok"});
    expect(await c.generateForMobile({...request,costConfirmation})).toMatchObject({status:"ok"});
  }
  const outputs=(await getStoryGeneratedImages(story.id,123)).filter(i=>i.parentImageId===base.id);
  expect(outputs).toHaveLength(2);
  expect(outputs.every(i=>!i.isCurrent && i.shotNo===null && i.shotIdentity===null)).toBe(true);
  expect(await c.chatImageRevisions({storyId:story.id})).toEqual([]);
  expect(provider.editImage).toHaveBeenCalledTimes(2);
  expect(fetch).not.toHaveBeenCalled();
});

it("remembers the source slot and withdraws its prop without another purchase or image", async () => {
  const {story, images, c} = await fixture();
  const { insertChapter } = await import("../repositories/chapters");
  const text = "画面｜第2张：桌上放着茶杯。";
  const chapter = await insertChapter({storyId:story.id,userId:123,content:{title:"美术馆",layout:null,blocks:{
    body:["开馆","画面｜第1张：树影落在窗台。",text,"画面｜第3张：手里捧着茶杯。"].join("\n"),
    writingStyle:["shot","one","two","third"].map((id,i)=>({id,format:i?"text" as const:"shot" as const,parentId:i?"shot":null,lineCount:1,collapsed:false})),
    manuscriptKind:"storyboard",blockIds:[],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
  await updateStory(story.id,123,{body:{...jsonRecord((await getStoryById(story.id,123))?.body),bookModuleImageTasks:[{chapterId:chapter.id,moduleId:"third",status:"succeeded",
    candidates:[{imageId:images[0].id,imageUrl:images[0].imageUrl}]}]}});
  const slot = {storyId:story.id,chapterId:chapter.id,moduleId:"two"};
  const request = {storyId:story.id, bookChatImageIds:[images[0].id], bookChatPicture:{chapterId:chapter.id,moduleId:"third"},
    shotImageRequestId:randomUUID(), explicitInstruction:"本镜出现茶杯的其他图也沿用。",
    costConfirmation:{accepted:true as const,estimatedCny:estimateStoryboardMaskedEditCost().estimatedCny}};
  provider.editImage.mockImplementationOnce(async (_url, _prompt, opts) => {
    await opts.onProviderTaskAccepted("cup-edit");
    return {status:"error",providerTaskId:"cup-edit",errorCode:"timeout_pending"};
  });
  await c.generateForMobile(request);
  provider.resume302GptImageTask.mockResolvedValueOnce({status:"ok",imageUrl:"/museum-cup.png",imageKey:"cup-edit"});
  const recovered = await c.recoverStoryboardImage({storyId:story.id,requestId:request.shotImageRequestId});
  if (recovered.status !== "ok") throw new Error("missing test candidate");
  const stop = {storyId:story.id, imageId:recovered.imageId, instruction:"本镜其他图不再沿用这张图的道具。"};
  const quoted = await c.bookModuleVisualBasis(slot);
  expect(quoted?.shotPropImageId).toBe(recovered.imageId);
  const preview = () => c.bookPicturePrompt({...slot,description:"桌上放着茶杯。"});
  expect((await preview()).prompt).toContain(request.explicitInstruction.slice(0,-1));
  const read = async () => jsonRecord((await getStoryById(story.id,123))?.body);
  const before = await read();
  const task = (before.storyboardImageTasks as Task[])[0];
  expect(task.meta?.bookChatPicture).toEqual(request.bookChatPicture);
  const assets = await getStoryGeneratedImages(story.id,123);
  const statement = () => listUserBillingStatementSources({userId:123,limit:20,cursor:null});
  const previousCharges = await statement();
  vi.clearAllMocks();
  await expect(caller(124).stopBookPropReference(stop)).rejects.toThrow();
  await expect(c.stopBookPropReference({...stop,storyId:(await fixture()).story.id})).rejects.toThrow();
  await expect(c.stopBookPropReference({...stop,instruction:"不再沿用花瓶。"})).rejects.toThrow();
  expect(await read()).toEqual(before);
  await Promise.all([c.stopBookPropReference(stop), c.stopBookPropReference(stop)]);
  const saved = await read();
  expect(saved.storyboardImageTasks).toEqual([{...task,bookPropStops:[{instruction:stop.instruction,at:expect.any(Number),userId:123}]}]);
  await c.stopBookPropReference(stop);
  expect(await read()).toEqual(saved);
  expect((await c.bookModuleVisualBasis(slot))?.shotPropImageId).toBeUndefined();
  expect((await preview()).prompt).not.toContain(request.explicitInstruction.slice(0,-1));
  const stale = await c.generateForMobile({storyId:story.id,mode:"final",imageProvider:"midjourney",prompt:text,autoSelect:false,
    moduleTarget:{chapterId:chapter.id,moduleId:"two",requestId:randomUUID(),expectedText:text,basisHash:quoted!.fingerprint,
      relatedImageIds:[recovered.imageId],shotPicture:true,naturalFrame:true},
    costConfirmation:{accepted:true,estimatedCny:estimateStoryboardImageCost().estimatedCny}});
  expect(stale).toMatchObject({status:"error",error:expect.stringContaining("重新打开")});
  expect(await getStoryGeneratedImages(story.id,123)).toEqual(assets);
  expect(await statement()).toEqual(previousCharges);
  expect(provider.editImage).not.toHaveBeenCalled();
  expect(provider.resume302GptImageTask).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("sends only the scene, original face photo and approved wardrobe while retaining the corrected slot's parent", async () => {
  const {story,images,c} = await fixture(3);
  const [original,scene,face,look] = images;
  const {insertChapter}=await import("../repositories/chapters");
  const chapter=await insertChapter({storyId:story.id,userId:123,content:{title:"画室",layout:null,blocks:{
    body:"进门\n画面｜第1张：窗前肖像。",writingStyle:[{id:"shot",format:"shot",parentId:null,lineCount:1,collapsed:false},
      {id:"slot",format:"text",parentId:"shot",lineCount:1,collapsed:false}],manuscriptKind:"storyboard",
    blockIds:[],containsAiText:false,settings:null,coverKey:null,bodyTextureKey:null,images:{},illustrations:[]}}});
  const request = {storyId:story.id,bookChatImageIds:[scene.id,face.id,look.id],bookPortraitParentId:original.id,
    bookChatPicture:{chapterId:chapter.id,moduleId:"slot"},shotImageRequestId:randomUUID(),explicitInstruction:"按本人原照校正侧脸。",
    prompt:"保留错误侧脸",costConfirmation:{accepted:true as const,estimatedCny:estimateStoryboardMaskedEditCost().estimatedCny}};
  const other = await fixture();
  await expect(c.generateForMobile({...request,bookPortraitParentId:other.images[0].id})).rejects.toThrow("当前故事");
  await expect(c.generateForMobile({...request,bookChatPicture:{chapterId:chapter.id,moduleId:"removed"}})).rejects.toThrow("图位");
  expect(provider.editImage).not.toHaveBeenCalled();
  provider.editImage.mockImplementationOnce(async (_url,_prompt,options) => {
    await options.onProviderTaskAccepted("portrait-fix");
    return {status:"error",providerTaskId:"portrait-fix",errorCode:"timeout_pending"};
  });
  expect(await c.generateForMobile(request)).toMatchObject({providerTaskId:"portrait-fix"});
  const [[canvas,prompt,options]] = provider.editImage.mock.calls;
  expect(canvas).toBe(scene.imageUrl);
  expect(options.referenceContextImageUrls).toEqual([face.imageUrl,look.imageUrl]);
  expect(prompt).toContain("按本人原照校正侧脸。");
  expect(prompt).not.toContain("保留错误侧脸");
  provider.resume302GptImageTask.mockResolvedValueOnce({status:"ok",imageUrl:"/portrait.png",imageKey:"portrait"});
  expect(await c.recoverStoryboardImage({storyId:story.id,requestId:request.shotImageRequestId})).toMatchObject({status:"ok"});
  expect((await getStoryGeneratedImages(story.id,123)).find(i=>i.imageUrl==="/portrait.png")).toMatchObject({parentImageId:original.id,isCurrent:false});
});

it("edits the background canvas and saves the result as a candidate of the original foreground image", async () => {
  const {story,images,c} = await fixture();
  const [original,background] = images;
  const request = {
    storyId:story.id,bookChatImageIds:[original.id,background.id],bookBackgroundReplacement:true as const,
    shotImageRequestId:randomUUID(),explicitInstruction:"保留底图人物，只更换背景。",prompt:"旧的整图构图",
    costConfirmation:{accepted:true as const,estimatedCny:estimateStoryboardMaskedEditCost().estimatedCny},
  };
  await expect(c.generateForMobile({...request,bookChatImageIds:[original.id]})).rejects.toThrow("背景参考图");
  provider.editImage.mockImplementationOnce(async (_url,_prompt,options) => {
    await options.onProviderTaskAccepted("background-swap");
    return {status:"error",providerTaskId:"background-swap",errorCode:"timeout_pending"};
  });
  expect(await c.generateForMobile(request)).toMatchObject({providerTaskId:"background-swap"});
  const [[canvas,prompt,options]] = provider.editImage.mock.calls;
  expect(canvas).toBe(background.imageUrl);
  expect(options.referenceContextImageUrls).toEqual([original.imageUrl]);
  expect(prompt).toContain("附件1（图片 #"+background.id+"）是背景画布");
  expect(prompt).toContain("附件2（图片 #"+original.id+"）是人物与前景来源");
  expect(prompt).not.toMatch(/构图均沿用图1|旧的整图构图/);
  provider.resume302GptImageTask.mockResolvedValueOnce({status:"ok",imageUrl:"/swapped.png",imageKey:"swapped"});
  const saved = await c.recoverStoryboardImage({storyId:story.id,requestId:request.shotImageRequestId});
  expect(saved).toMatchObject({status:"ok"});
  const candidate = (await getStoryGeneratedImages(story.id,123)).find(i=>i.imageUrl==="/swapped.png");
  expect(candidate).toMatchObject({parentImageId:original.id,isCurrent:false});
  expect(await c.generateForMobile(request)).toMatchObject({status:"ok"});
  expect(provider.editImage).toHaveBeenCalledTimes(1);
});

it.each([2,5])('requires current quote confirmation and resolves each base from a %i-target plan', async count => {
  const f = await fixture(count); const batch = await f.c.chatImageEditBatch({ storyId: f.story.id, planMessageId: 'plan' });
  expect(await f.c.generateForMobile(f.input)).toMatchObject({ status: 'error' });
  expect(await f.c.generateForMobile({ ...f.input, costConfirmation: { accepted: true, estimatedCny: 0 } })).toMatchObject({ status: 'error' });
  expect(provider.editImage).not.toHaveBeenCalled();
  for (const [i, item] of batch.items.entries()) {
    provider.editImage.mockImplementationOnce(async (_url, _prompt, options) => { await options.onProviderTaskAccepted(`receipt-${i}`); return { status: 'error', providerTaskId: `receipt-${i}`, errorCode: 'timeout_pending' }; });
    const input = { ...f.input, imageEditPlanOutput: { ...f.input.imageEditPlanOutput, imageId: item.imageId },
      autoSelect: true, referenceImageUrl: 'https://evil.example/incorrect.png', imageProvider: 'midjourney' as const,
      costConfirmation: { accepted: true as const, estimatedCny: batch.unitEstimatedCny } };
    expect(await f.c.generateForMobile(input)).toMatchObject({ status: 'error', providerTaskId: `receipt-${i}` });
    expect(provider.editImage.mock.calls.at(-1)).toEqual([f.images[i].imageUrl, expect.stringContaining('飞机大小、位置、数量、形状和颜色'), expect.objectContaining({ provider: 'gpt-image', preferStructuralEdit: true, referenceContextImageUrls: count===5 ? [f.images[count].imageUrl] : expect.arrayContaining([f.images[count].imageUrl]) })]);
    await f.c.generateForMobile(input); expect(provider.editImage).toHaveBeenCalledTimes(i + 1);
    provider.resume302GptImageTask.mockResolvedValueOnce({ status: 'ok', imageUrl: `/result-${i}.png`, imageKey: `result-${i}` });
    expect(await f.c.recoverStoryboardImage({ storyId: f.story.id, requestId: item.requestId })).toMatchObject({ status: 'ok' });
    expect(await f.c.generateForMobile(input)).toMatchObject({ status: 'ok' });
    expect(provider.editImage).toHaveBeenCalledTimes(i + 1);
  }
  const finished = await f.c.chatImageEditBatch({ storyId: f.story.id, planMessageId: 'plan' });
  expect(finished.items.map(item => item.status)).toEqual(Array(count).fill('done')); expect(finished.remainingEstimatedCny).toBe(0);
  const images = await getStoryGeneratedImages(f.story.id, 123);
  expect(images).toHaveLength(count*2+1); expect(images.every(image => !image.isCurrent)).toBe(true);
  expect(finished.items.map(item => images.find(image => image.id === item.result!.imageId)?.parentImageId)).toEqual(f.images.slice(0, count).map(image => image.id));
  expect((await getStoryById(f.story.id, 123))?.body).toMatchObject({ videoWorkflow: { keep: 'draft' } });
  expect(fetch).not.toHaveBeenCalled();
});
it('double submission and unknown receipts cannot purchase twice', async () => {
  const f = await fixture(); const batch = await f.c.chatImageEditBatch({ storyId: f.story.id, planMessageId: 'plan' });
  provider.editImage.mockResolvedValue({ status: 'error', submissionUncertain: true, message: 'timeout' });
  const input = { ...f.input, costConfirmation: { accepted: true as const, estimatedCny: batch.unitEstimatedCny } };
  await Promise.all([f.c.generateForMobile(input), f.c.generateForMobile(input)]);
  await f.c.generateForMobile(input); expect(provider.editImage).toHaveBeenCalledTimes(1);
  expect((await f.c.chatImageEditBatch({ storyId: f.story.id, planMessageId: 'plan' })).items[0].status).toBe('unknown');
  await expect(caller(124).generateForMobile(input)).rejects.toThrow();
});


async function withPriorFailure(status: Task["status"] = "failed", flags = {}) {
  const f = await fixture();
  const query = { storyId: f.story.id, planMessageId: "plan" };
  const batch = await f.c.chatImageEditBatch(query);
  const body = (await getStoryById(f.story.id, 123))!.body!;
  const task: Task = { id: "legacy", requestId: batch.items[0].requestId, shotIdentity: "s3", status,
    reviewedOutput: f.input.imageEditPlanOutput, createdAt: 1, providerTaskId: "original-302-receipt",
    result: { status: "error", error: "302 GPT-image 状态 401，错误码 -10004", recoveryPending: false }, ...flags };
  const sibling: Task = { id: "sibling", requestId: batch.items[1].requestId, status: "succeeded", shotIdentity: "s3",
    result: {status:"ok", imageId:f.images[1].id, imageUrl:f.images[1].imageUrl, candidates:[]} };
  await updateStory(f.story.id, 123, {body:{ ...body, storyboardImageTasks:[task, sibling] }});
  return { ...f, query, batch, task };
}

it("retries one terminal receipt on the original shot once, reusing the original inputs and preserving the edit", async () => {
  const f = await withPriorFailure();
  const warehouse = () => f.c.warehouseImageAttempts({storyId:f.story.id});
  const [row] = await warehouse();
  const offer = row.offer!;
  expect(row.error).toContain("余额不足");
  const current = await f.c.chatImageEditBatch(f.query);
  expect(current.items[0].retry).toEqual(offer);
  expect(current.items[1].status).toBe("done");
  const retry = { ...f.input, retryFailedImageRequestId:offer.failedId, shotImageRequestId:offer.nextId, conversationShotId:"s3",
    costConfirmation:{accepted:true as const, estimatedCny:offer.unitCny}, autoSelect:true, referenceImageUrl:"wrong" };
  for (const change of [{costConfirmation:undefined}, {costConfirmation:{accepted:true as const,estimatedCny:0}},
    {shotImageRequestId:offer.failedId}, {conversationShotId:"other"}, {retryFailedImageRequestId:undefined}]) {
    expect(await f.c.generateForMobile({...retry,...change})).toMatchObject({status:"error"});
  }
  await expect(caller(124).generateForMobile(retry)).rejects.toThrow();
  await expect(caller(124).warehouseImageAttempts({storyId:f.story.id})).rejects.toThrow();
  expect(checkReviewedImageBalance).not.toHaveBeenCalled();
  provider.editImage.mockImplementation(async (_url, _prompt, opts) => {
    await opts.onProviderTaskAccepted("new-receipt");
    return {status:"error",providerTaskId:"new-receipt",errorCode:"timeout_pending"};
  });
  await Promise.all([f.c.generateForMobile(retry), f.c.generateForMobile(retry)]);
  expect(checkReviewedImageBalance).toHaveBeenCalledOnce();
  expect(provider.editImage).toHaveBeenCalledOnce();
  expect(provider.editImage.mock.calls[0]).toEqual([f.images[0].imageUrl, expect.stringContaining("只调整树冠配色"),
    expect.objectContaining({provider:"gpt-image",referenceContextImageUrls:expect.arrayContaining([f.images[2].imageUrl])})]);
  expect((await warehouse())[0]).toMatchObject({requestIds:[offer.failedId,offer.nextId],status:"accepted",offer:undefined});
  provider.resume302GptImageTask.mockResolvedValueOnce({status:"ok",imageUrl:"/retry-result.png",imageKey:"retry-result"});
  expect(await f.c.recoverStoryboardImage({storyId:f.story.id,requestId:offer.nextId})).toMatchObject({status:"ok"});
  expect(await f.c.generateForMobile(retry)).toMatchObject({status:"ok"});
  expect(provider.editImage).toHaveBeenCalledOnce();
  expect((await warehouse())[0]).toMatchObject({status:"succeeded",offer:undefined});
  const completed = await f.c.chatImageEditBatch(f.query);
  expect(completed.items[1]).toEqual(current.items[1]);
  expect(completed.items[0].result?.imageUrl).toBe("/retry-result.png");
  const result = (await getStoryGeneratedImages(f.story.id,123)).find(row=>row.imageUrl==="/retry-result.png");
  expect(result).toMatchObject({parentImageId:f.images[0].id,isCurrent:false,shotIdentity:"s3"});
  expect((await getStoryById(f.story.id,123))!.body).toMatchObject({videoWorkflow:{keep:"draft"}});
});

it("checks credit before preparation and requires a fresh click after each definite failure", async () => {
  const f = await fixture();
  const query={storyId:f.story.id,planMessageId:"plan"};
  const original = await f.c.chatImageEditBatch(query);
  const first = {...f.input, costConfirmation:{accepted:true as const,estimatedCny:original.unitEstimatedCny}};
  vi.mocked(checkReviewedImageBalance).mockResolvedValueOnce("insufficient").mockResolvedValueOnce("insufficient");
  expect(await f.c.generateForMobile(first)).toMatchObject({status:"error",error:expect.stringContaining("尚未提交")});
  const a=(await f.c.chatImageEditBatch(query)).items[0].retry!;
  const click = {...first, retryFailedImageRequestId:a.failedId,shotImageRequestId:a.nextId,conversationShotId:"s3"};
  expect(await f.c.generateForMobile(click)).toMatchObject({status:"error",error:expect.stringContaining("余额不足")});
  const b=(await f.c.chatImageEditBatch(query)).items[0].retry!;
  expect(b.failedId).toBe(a.nextId);
  expect(b.nextId).not.toBe(a.nextId);
  await f.c.generateForMobile(click);
  expect(checkReviewedImageBalance).toHaveBeenCalledTimes(2);
  expect(provider.editImage).not.toHaveBeenCalled();
  const body=jsonRecord((await getStoryById(f.story.id,123))!.body);
  const messages=Array.isArray(body.messages) ? body.messages : [];
  await updateStory(f.story.id,123,{body:{...body,messages:[...messages,{id:adjustedImageEditPlanId("plan"),who:"s",text:"changed",timestamp:2}]}});
  expect((await f.c.warehouseImageAttempts({storyId:f.story.id}))[0].offer).toBeUndefined();
  await expect(f.c.generateForMobile({...click,retryFailedImageRequestId:b.failedId,shotImageRequestId:b.nextId})).rejects.toThrow("已调整");
});

it.each([["unknown",{}],["accepted",{}],["failed",{providerResultUrl:"/existing"}],
  ["failed",{result:{status:"error",submissionUncertain:true,error:"timeout"}}]] as const)(
  "cannot buy another output for a %s receipt with protected state", async (status,flags) => {
    const f=await withPriorFailure(status,flags);
    expect((await f.c.chatImageEditBatch(f.query)).items[0].retry).toBeUndefined();
    expect((await f.c.warehouseImageAttempts({storyId:f.story.id})).some(row=>row.offer)).toBe(false);
    expect(await f.c.generateForMobile({...f.input,retryFailedImageRequestId:f.task.requestId,
      costConfirmation:{accepted:true,estimatedCny:f.batch.unitEstimatedCny}})).toMatchObject({status:"error"});
    expect(provider.editImage).not.toHaveBeenCalled();
  });

it("recovers a historical output without saved output metadata using the original request ID", async () => {
  const f = await withPriorFailure("failed", { reviewedOutput: undefined });
  const [row] = await f.c.warehouseImageAttempts({storyId: f.story.id});
  expect(row.offer?.failedId).toBe(f.task.requestId);
  expect(row.offer?.imageId).toBe(f.images[0].id);
});
