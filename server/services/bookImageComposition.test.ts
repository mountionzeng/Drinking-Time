import { sourceImageFixture as sourceFixture } from "../testFixtures/sourceImage";
import { museumArticleBlocks, museumIllustration } from "../../shared/testFixtures/bookIllustration";
import { analyzeCreationEmotion } from "../../shared/creationEmotion";
import { beforeEach, expect, it, vi } from 'vitest';
import type { BookModuleImageTask } from '../../shared/bookModuleImageTask';
const fixture = vi.hoisted(()=>({ emotion: undefined as ReturnType<typeof emotionState> | undefined, tasks:[] as BookModuleImageTask[], images:[] as any[], owner:true, body:'![图片](/api/images/a.png)\n原图风格', tail:Promise.resolve() as Promise<unknown>, edit:vi.fn(), generate:vi.fn(), resume:vi.fn(), reserve:vi.fn(), settle:vi.fn() }));
const direction = vi.hoisted(() => ({value:undefined as unknown}));
const sourceState = vi.hoisted(() => ({version:1, available:true, writingStyle:[{id:'i'},{id:'t'}]}));
vi.mock('../repositories/stories',()=>({getStoryById:async()=>fixture.owner?{body:{artDirection:direction.value,creationEmotion:fixture.emotion,bookModuleImageTasks:structuredClone(fixture.tasks)}}:null}));
vi.mock('../repositories/images',()=>({getStoryGeneratedImages:async()=>fixture.images}));
vi.mock('../repositories/chapters',()=>({getChapter:async()=>({storyId:1,version:sourceState.version,blocks:{body:fixture.body,writingStyle:sourceState.writingStyle}})}));
vi.mock('../repositories/bookModuleImageTasks',()=>({
  moduleImageTasks:(body:any)=>structuredClone(body.bookModuleImageTasks),
  mutateModuleImageTasks:async (_owner:any, update:any)=>{
    const work = fixture.tail.then(async()=>{
      const tasks=structuredClone(fixture.tasks);
      const result=await update(tasks,async(images:any[])=>images.map(image=>{fixture.images.push(image);return{imageId:fixture.images.length,imageUrl:image.imageUrl};}));
      fixture.tasks=tasks; return structuredClone(result);
    });
    fixture.tail=work.catch(()=>{});return work;
  }
}));
vi.mock('./imageAssets',()=>({materializeImageInput:async(url:string)=>{
  if (!['/api/images/a.png','/new.png','https://example.test/completed.jpg'].includes(url)) throw Error('missing fixture');
  return sourceFixture(url);
},getStoryImageAssets:async()=>[{id:7,imageUrl:'/api/images/a.png',availability:sourceState.available?'available':'missing',
  prompt:'旧画面有一座铁塔。\n【艺术谱系】断续墨线与留白。\n【内容主权】旧画面故事。'}]}));
vi.mock('./previewCoverCopy',()=>({
  preparePreviewCoverCopy:async(scope:{imageId:number;storyId:number},source:string)=>{
    expect([scope.imageId,scope.storyId,source]).toEqual([7,1,'/api/images/a.png']);return 'receipt';
  },
  openPreviewCoverCopy:async()=>({url:'https://example.test/reference.jpg'}),
}));
const mj = vi.hoisted(() => ({ submit: vi.fn(), resume: vi.fn(), legnext:vi.fn() }));
const sceneCompiler = vi.hoisted(()=>vi.fn());
vi.mock('./imagePromptCompiler',()=>({invokeImagePromptCompiler:sceneCompiler}));
vi.mock('./legnextImage', async importOriginal => ({
  ...await importOriginal<typeof import('./legnextImage')>(), resumeLegnextImage:mj.legnext,
}));
vi.mock('./bookMjRender',()=>({submitBookMj:mj.submit}));
vi.mock('./imageGen',()=>({editImage:fixture.edit,generateImage:fixture.generate,resume302GptImageTask:fixture.resume,
  resume302MidjourneyTask:mj.resume,bookMjReceiptLookup:{mjTimeoutMs:8000}}));
vi.mock('./mediaComputeBilling',()=>({mediaBillingEnabled:()=>true}));
vi.mock('./publishingCoverBilling',()=>({reservePublishingCoverRender:fixture.reserve,publishingCoverOperationId:()=> 'billing-test',finishPublishingCoverBilling:fixture.settle}));
import { generateBookImageComposition, refreshBookImageComposition, listBookImageCompositions, readCompositionRetryBasis } from './bookImageComposition';
import { compositionQuote, BOOK_SCENE_MAX_CNY } from '../../shared/bookImageComposition';
import { InferenceError, type AttemptError } from '../_core/inferenceOrchestrator';
const sources=[{id:'i',text:'![图片](/api/images/a.png)'},{id:'t',text:'原图风格'}];
const target={userId:2,storyId:1,chapterId:3,moduleIds:['i','t']};
const input=()=>({...target,sources,instruction:'整合两块',previousTaskId:null,estimatedCny:compositionQuote(sources,['整合两块'],false)});
beforeEach(()=>{
  sourceState.version=1; sourceState.available=true;
  sourceState.writingStyle=[{id:'i'},{id:'t'}];
  mj.submit.mockReset();
  sceneCompiler.mockReset();
  direction.value=undefined;
  vi.clearAllMocks(); fixture.emotion=undefined; fixture.tasks=[]; fixture.images=[]; fixture.owner=true;fixture.body='![图片](/api/images/a.png)\n原图风格';fixture.tail=Promise.resolve();
  fixture.reserve.mockResolvedValue({billed:true,replayed:false});fixture.settle.mockResolvedValue({});
  fixture.edit.mockImplementation(async(_url,_prompt,options)=>{await options.onProviderTaskAccepted('receipt'); return {status:'error',providerTaskId:'receipt',message:'排队中'};});
  fixture.resume.mockResolvedValue({status:'ok',imageUrl:'/new.png',imageKey:'new'});
});
it('rerenders the clicked failed version using its own instructions and only the explicitly chosen MJ gateway',async()=>{
  fixture.edit.mockResolvedValueOnce({status:'error',message:'failed'});
  const old=await generateBookImageComposition(input());
  fixture.edit.mockResolvedValueOnce({status:'error',message:'failed'});
  const newer=await generateBookImageComposition({...input(),previousTaskId:old.id,instruction:'另一轮的要求',
    estimatedCny:compositionQuote(sources,['整合两块','另一轮的要求'],false)});
  const request={...input(),provider:'midjourney' as const,mjGateway:'302' as const,instruction:'',previousTaskId:newer.id,retryFromId:old.id,
    estimatedCny:compositionQuote(sources,['整合两块'],false,'midjourney'),sceneMaxCny:BOOK_SCENE_MAX_CNY};
  sceneCompiler.mockResolvedValueOnce({text:'Watercolor illustration of a teapot on a table.'});
  mj.submit.mockResolvedValueOnce({status:'error',message:'failed'});
  const retried=await generateBookImageComposition(request);
  expect(retried.composition).toMatchObject({instructions:['整合两块'],retrySourceId:old.id,previousTaskId:newer.id});
  expect(mj.submit.mock.calls.at(-1)?.[3]).toBe('302');
  await expect(generateBookImageComposition(request)).rejects.toThrow('新回执');
  expect(mj.submit).toHaveBeenCalledTimes(1);
});
it('quotes and submits the new instruction without sending an explicitly omitted, review-rejected image',async()=>{
  const selected=[sources[0]], articleContext=[sources[1]];
  const setup={...input(),moduleIds:['i'],sources:selected,articleContext,instruction:'',estimatedCny:compositionQuote(sources,[],false)};
  fixture.edit.mockResolvedValueOnce({status:'error',message:'The Prompt image has not passed the review'});
  const failed=await generateBookImageComposition(setup);
  const adjustment='晨光柔和一些';
  const retry={...setup,previousTaskId:failed.id,retryFromId:failed.id,instruction:adjustment,withoutImages:true,
    estimatedCny:compositionQuote(articleContext,[adjustment],false)};
  await expect(generateBookImageComposition({...retry,estimatedCny:0.01})).rejects.toThrow('费用');
  fixture.generate.mockResolvedValueOnce({status:'error',message:'transport failed'});
  const next=await generateBookImageComposition(retry);
  expect(next.composition).toMatchObject({textOnlyRetry:true,articleContext,instructions:[adjustment],sources:selected});
  expect(fixture.generate.mock.calls[0][0]).toContain(adjustment);
  expect(fixture.generate.mock.calls[0][0]).toContain(articleContext[0].text);
  expect(fixture.edit).toHaveBeenCalledTimes(1);
  fixture.generate.mockResolvedValueOnce({status:'ok',imageUrl:'/final.png'});
  const again=await generateBookImageComposition({...retry,previousTaskId:next.id,retryFromId:next.id,instruction:'杯子放右侧',
    estimatedCny:compositionQuote(articleContext,[adjustment,'杯子放右侧'],false)});
  expect(again.composition?.instructions).toEqual([adjustment,'杯子放右侧']);
  expect(fixture.tasks[0].composition?.instructions).toEqual([]);
});
it('requires an explicit text-only quote for a lost reference and protects a changed manuscript before either client can pay',async()=>{
  fixture.edit.mockResolvedValueOnce({status:'error',message:'transport failed'});
  const failed=await generateBookImageComposition(input());
  sourceState.available=false;
  const scope={storyId:1,userId:2,id:failed.id};
  const basis=await readCompositionRetryBasis(scope);
  expect(basis).toMatchObject({chapterVersion:1,missingReference:true});
  const adjustment='窗边多一些晨光';
  const retry={...input(),retryFromId:failed.id,previousTaskId:failed.id,expectedChapterVersion:basis.chapterVersion,
    instruction:adjustment,estimatedCny:compositionQuote([sources[1]],['整合两块',adjustment],false)};
  fixture.reserve.mockClear();
  await expect(generateBookImageComposition(retry)).rejects.toThrow('参考图');
  sourceState.version++; fixture.body=fixture.body.replace('原图风格','作者已改文');
  await expect(generateBookImageComposition({...retry,withoutImages:true})).rejects.toThrow('稿件已变化');
  expect(fixture.reserve).not.toHaveBeenCalled();
  const confirmed={...retry,expectedChapterVersion:(await readCompositionRetryBasis(scope)).chapterVersion,withoutImages:true};
  fixture.generate.mockResolvedValueOnce({status:'ok',imageUrl:'/final.png'});
  const results=await Promise.allSettled([generateBookImageComposition(confirmed),generateBookImageComposition(confirmed)]);
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(fixture.generate).toHaveBeenCalledOnce();expect(fixture.reserve).toHaveBeenCalledOnce();
  expect(fixture.generate.mock.calls[0][0]).toContain(adjustment);
  expect(fixture.tasks.at(-1)?.composition).toMatchObject({retrySourceId:failed.id,textOnlyRetry:true});
  expect(fixture.images).toHaveLength(1);
  expect(await refreshBookImageComposition({...target,taskId:failed.id})).toMatchObject({id:failed.id,status:'failed'});
});
it('claims once across concurrent confirmations and reopens the same accepted task',async()=>{
  const [a,b]=await Promise.all([generateBookImageComposition(input()),generateBookImageComposition(input())]);
  expect(a.id).toBe(b.id);expect(fixture.edit).toHaveBeenCalledOnce();expect(fixture.reserve).toHaveBeenCalledOnce();
  await generateBookImageComposition(input());expect(fixture.edit).toHaveBeenCalledOnce();
  expect(fixture.edit.mock.calls[0][2]).toMatchObject({gptImageModel:'gpt-image-2.5-sunburst',gptSubmitOnly:true,preferStructuralEdit:true});
});
it('lists every composition version in stable order, with timestamps and owner checks, without submitting work',async()=>{
 await generateBookImageComposition(input());const first=(await refreshBookImageComposition(target))!;
 await generateBookImageComposition({...input(),previousTaskId:first.id,instruction:'减弱阴影',estimatedCny:compositionQuote(sources,['整合两块','减弱阴影'],true)});
 fixture.tasks.push({id:'ordinary-module',chapterId:3,moduleId:'text',requestId:'ordinary',sourceHash:'h',provider:'gpt-image',candidates:[],status:'succeeded'});
 const records=await listBookImageCompositions(target);
 expect(records.map(r=>r.version)).toEqual([1,2]);expect(records[0].createdAt).toEqual(expect.any(Number));
 expect(records[0].composition?.instructions).toEqual(['整合两块']);expect(records[1].composition?.instructions).toEqual(['整合两块','减弱阴影']);
 expect(fixture.edit).toHaveBeenCalledTimes(2);
 fixture.owner=false;await expect(listBookImageCompositions(target)).rejects.toThrow('无权访问');
});
it.each(['302','legnext'] as const)('submits the confirmed MJ quote once and recovers all candidates via %s',async gateway=>{
  const request={...input(),provider:'midjourney' as const,estimatedCny:compositionQuote(sources,['整合两块'],false,'midjourney')};
  await expect(generateBookImageComposition({...request,estimatedCny:input().estimatedCny})).rejects.toThrow('费用');
  const receipt=gateway==='302'?'mj-receipt':'legnext:test-receipt';
  mj.submit.mockImplementation(async(_prompt,_options,accept,_routing,recordAttempt)=>{
    await recordAttempt(gateway);
    await accept(receipt);
    return {status:'error',providerTaskId:receipt};
  });
  const first=await generateBookImageComposition(request);
  expect(first).toMatchObject({provider:'midjourney',status:'accepted',providerTaskId:receipt,composition:{renderProfile:{provider:gateway}}});
  expect(mj.submit).toHaveBeenCalledWith(expect.any(String),expect.objectContaining({referenceImageUrl:'https://example.test/reference.jpg',aspectRatio:'3:2'}),expect.any(Function),true,expect.any(Function));
  expect(fixture.reserve).toHaveBeenCalledWith(expect.objectContaining({serverEstimateCny:request.estimatedCny,provider:'midjourney'}));
  const replay=await generateBookImageComposition(input());
  expect(replay.id).toBe(first.id);
  const candidates=[1,2,3,4].map(i=>({imageUrl:`/mj-${i}.png`}));
  const lookup=gateway==='302'?mj.resume:mj.legnext;
  lookup.mockResolvedValue({status:'ok',candidates});
  expect((await refreshBookImageComposition(target))?.candidates.map(c=>c.imageUrl)).toEqual(candidates.map(c=>c.imageUrl));
  expect(lookup.mock.calls[0][0]).toBe(receipt);
  expect(mj.submit).toHaveBeenCalledOnce();expect(fixture.reserve).toHaveBeenCalledOnce();
  expect(fixture.edit).not.toHaveBeenCalled();expect(fixture.resume).not.toHaveBeenCalled();
});
it('recovers by GET only and inserts a single warehouse asset',async()=>{
  await generateBookImageComposition(input());
  const [a,b]=await Promise.all([refreshBookImageComposition(target),refreshBookImageComposition(target)]);
  expect(a?.status).toBe('succeeded');expect(b?.id).toBe(a?.id);expect(fixture.images).toHaveLength(1);
  expect(fixture.edit).toHaveBeenCalledOnce();expect(fixture.resume).toHaveBeenCalledOnce();
  expect(fixture.settle).toHaveBeenCalledWith('billing-test','succeeded');
});
it('retains an unknown submission and refuses a new paid request',async()=>{
  fixture.edit.mockRejectedValueOnce(new Error('connection lost'));
  const task=await generateBookImageComposition(input());expect(task.status).toBe('unknown');
  await generateBookImageComposition({...input(),previousTaskId:task.id});
  expect(fixture.edit).toHaveBeenCalledOnce();expect(fixture.settle).toHaveBeenCalledWith('billing-test','uncertain');
});
it('uses original references plus the completed image for the next revision',async()=>{
  await generateBookImageComposition(input());const prior=(await refreshBookImageComposition(target))!;
  await generateBookImageComposition({...input(),previousTaskId:prior.id,instruction:'去掉阴影',estimatedCny:compositionQuote(sources,['整合两块','去掉阴影'],true)});
  const [url,prompt,options]=fixture.edit.mock.calls[1];expect(url).toBe('/new.png');expect(options.referenceContextImageUrls).toEqual(['/api/images/a.png']);expect(prompt).toContain('整合两块');expect(prompt).toContain('去掉阴影');
});
it('does not reserve or call the provider for stale source, wrong owner, or wrong quote',async()=>{
  fixture.body='![图片](/api/images/a.png)\n已修改';await expect(generateBookImageComposition(input())).rejects.toThrow('已变化');
  fixture.owner=false;await expect(generateBookImageComposition(input())).rejects.toThrow('无权访问');fixture.owner=true;
  fixture.body='![图片](/api/images/a.png)\n原图风格';await expect(generateBookImageComposition({...input(),estimatedCny:0.01})).rejects.toThrow('费用');
  expect(fixture.reserve).not.toHaveBeenCalled();expect(fixture.edit).not.toHaveBeenCalled();
});
it('stores candidates even after the original source changes during processing',async()=>{
  await generateBookImageComposition(input());fixture.body='changed';
  expect((await refreshBookImageComposition(target))?.status).toBe('succeeded');expect(fixture.images).toHaveLength(1);
});
it('releases the reservation only on a provider-confirmed task failure',async()=>{
  await generateBookImageComposition(input());fixture.resume.mockResolvedValueOnce({status:'error',providerTaskId:'receipt',providerConfirmedFailure:true,message:'模型拒绝'});
  expect((await refreshBookImageComposition(target))?.status).toBe('failed');expect(fixture.settle).toHaveBeenCalledWith('billing-test','definite_failure');
});
it('rejects a too-long brief before reservation rather than truncating the user requirements',async()=>{
  const long='文'.repeat(12000);fixture.body=`![图片](/api/images/a.png)\n${long}`;
  const selected=[sources[0],{id:'t',text:long}];
  await expect(generateBookImageComposition({...input(),sources:selected,estimatedCny:compositionQuote(selected,['整合两块'],false)})).rejects.toThrow('不会截断');
  expect(fixture.reserve).not.toHaveBeenCalled();
});

function emotionState(raw = "温暖怀念", revision = 1) {
  return { schemaVersion: 1 as const, revision, history: [{ revision, scope: { kind: "story" as const }, intent: { raw, mediumDirections: {} }, reading: analyzeCreationEmotion(raw), createdAt: "2026-11-10T00:00:00.000Z", userId: 3 }] };
}

it("adds chapter intent to new text compositions but never restyles a strict reference", async () => {
  fixture.emotion=emotionState();
  fixture.emotion.history.push({ ...emotionState("释然平静",2).history[0], scope: {kind:"chapter",id:"3"} } as any); fixture.emotion.revision=2;
  fixture.body="白瓷茶杯\n细腻彩色像素";
  const textSources=[{id:"i",text:"白瓷茶杯"},{id:"t",text:"细腻彩色像素"}];
  fixture.generate.mockResolvedValue({status:"ok",imageUrl:"/generated.png"});
  const task=await generateBookImageComposition({...input(),sources:textSources,estimatedCny:compositionQuote(textSources,["整合两块"],false)});
  expect(task.status,task.error).toBe("succeeded");
  const prompt=fixture.generate.mock.calls[0][0];
  expect(prompt).toContain("温暖怀念");expect(prompt).toContain("释然平静");expect(prompt).toContain("白瓷茶杯");expect(prompt).toContain("细腻彩色像素");
  expect(task.composition?.compiledPrompt).toBe(prompt);
  fixture.tasks=[];fixture.body='![图片](/api/images/a.png)\n原图风格';
  const editInstruction="只改杯口，其他保持原样";
  await generateBookImageComposition({...input(),instruction:editInstruction,estimatedCny:compositionQuote(sources,[editInstruction],false)});
  expect(fixture.edit.mock.calls[0][1]).toContain("原图优先");
  expect(fixture.edit.mock.calls[0][1]).not.toContain("作品情绪依据");
});

it.each(['gpt-image','midjourney'] as const)('sends narrative and art direction for an illustrated manuscript with a reference to %s',async provider=>{
  const story='晨光落在杯沿。她咬下一口面包，按在桌边的手慢慢松开。';
  fixture.body='![图片](/api/images/a.png)\n'+story;
  fixture.emotion=emotionState('清醒与克制');
  const selected=[sources[0],{id:'t',text:story}];
  mj.submit.mockImplementation(async(_prompt,_options,_accepted,_routing,recordAttempt)=>{
    await recordAttempt('legnext');return {status:'ok',imageUrl:'/mj.png'};
  });
  const task=await generateBookImageComposition({...input(),sources:selected,provider,instruction:'',
    estimatedCny:compositionQuote(selected,[],false,provider)});
  const prompt=provider==='midjourney'?mj.submit.mock.calls[0][0]:fixture.edit.mock.calls[0][1];
  expect(task.composition?.compiledPrompt).toBe(prompt);
  expect(prompt.split(story)).toHaveLength(2);
  expect(prompt).toContain('清醒与克制');
  if (provider==='gpt-image') {
    expect(prompt).toContain('【书稿插画】');expect(prompt).toContain('笔触');expect(prompt).toContain('【风格化硬约束】');
  } else {
    expect(prompt).toContain('plain unmarked surfaces');expect(prompt).not.toContain('内容主权');
  }
  expect(prompt).toContain('断续墨线与留白');
  expect(prompt).not.toMatch(/原图优先|用户持续要求|edit region|lettering and controls|旧画面有一座铁塔/);
});

it('uses the confirmed visual recipe while a replacement is being discussed',async()=>{
  direction.value={phase:'recipe-review',recipe:{version:2,style:['未确认的油画'],system:{name:'暂定'}},
    recipeVersions:[{version:1,style:['双色木刻'],material:['露出纸纹'],system:{name:'木刻',confirmedAt:1}}]};
  const t=await generateBookImageComposition(input());
  expect(t.composition?.compiledPrompt).toContain('双色木刻');
  expect(t.composition?.compiledPrompt).toContain('露出纸纹');
  expect(t.composition?.compiledPrompt).not.toContain('未确认的油画');
});

it.each([['rate_limit',false,true],['rate_limit',true,false],['auth',false,false]] as const)(
  'handles optional scene preparation %s (acceptance unknown=%s)', async(category, acceptanceUnknown, shouldRender)=>{
    const attempt: AttemptError = {provider:'302',model:'scene',status:category==='rate_limit'?429:401,category,acceptanceUnknown,aborted:false};
    sceneCompiler.mockRejectedValueOnce(new InferenceError('scene preparation rejected', [attempt]));
    mj.submit.mockImplementationOnce(async(_prompt,_options,_accept,_routing,record)=>{
      await record('legnext');return {status:'ok',imageUrl:'/mj.png'};
    });
    const task = await generateBookImageComposition({...input(),provider:'midjourney',mjGateway:'legnext',
      estimatedCny:compositionQuote(sources,['整合两块'],false,'midjourney'),sceneMaxCny:BOOK_SCENE_MAX_CNY});
    expect(mj.submit).toHaveBeenCalledTimes(shouldRender?1:0);
    if (shouldRender) {
      expect(task.status).toBe('succeeded');
      expect(task.composition?.compiledPrompt).toContain('原图风格');
      expect(task.composition?.compiledPrompt).toContain('整合两块');
      expect(mj.submit.mock.calls[0][1].referenceImageUrl).toBe('https://example.test/reference.jpg');
      expect(task.composition).toMatchObject({sceneFallback:'rate_limit'});
    } else expect(task.status).toBe('failed');
  });

it('passes the scene prepared from verified sibling prose to MJ and saves its billed usage and actual prompt', async()=>{
  const selected=[sources[0]], articleContext=[sources[1]];
  const scene='A person opens a hand above a workbench, a soft edge of light across the knuckles.';
  sceneCompiler.mockResolvedValue({text:scene,modelLabel:'scene-model',billing:{chargeMinor:312,operationId:'text-charge'}});
  mj.submit.mockImplementation(async(_prompt,_options,_accept,_routing,record)=>{
    await record('legnext');return {status:'ok',imageUrl:'/mj.png'};
  });
  const task=await generateBookImageComposition({...input(),moduleIds:['i'],sources:selected,articleContext,instruction:'',provider:'midjourney',
    sceneMaxCny:BOOK_SCENE_MAX_CNY,estimatedCny:compositionQuote(sources,[],false,'midjourney')});
  expect(sceneCompiler.mock.calls[0][0][1].content).toContain(articleContext[0].text);
  const rendered=mj.submit.mock.calls[0][0];
  expect(rendered).toContain('Hand-rendered illustration. '+scene);
  expect(rendered).toMatch(/--no .*photorealism.*speech bubbles/);
  expect(mj.submit.mock.calls[0][1]).toMatchObject({styleRef:'https://example.test/reference.jpg'});
  expect(task.composition).toMatchObject({compiledPrompt:mj.submit.mock.calls[0][0],articleContext,scenePreparation:{chargeMinor:312}});
});

it('sends all five paragraphs of the selected section for a placement without a paragraph link', async () => {
  const rows = museumArticleBlocks();
  sourceState.writingStyle = rows.map(({text,pictureTextAnchor,...style}) => style);
  fixture.body = rows.map(row => row.text).join('\n');
  const selected = [{id:'i',text:museumIllustration.image}];
  const context = rows.filter(row=>['catalogue','bowl','tray','brush','light'].includes(row.id)).map(({id,text})=>({id,text}));
  const task = await generateBookImageComposition({...target,moduleIds:['i'],sources:selected,articleContext:context,
    instruction:'',previousTaskId:null,estimatedCny:compositionQuote([...selected,...context],[],false)});
  expect(task.composition?.articleContext).toEqual(context);
  const [reference,prompt] = fixture.edit.mock.calls[0];
  expect(reference).toBe('/api/images/a.png');
  expect(prompt).toContain(context.map(row=>row.text).join('\n\n'));
  expect(prompt).not.toContain(museumIllustration.otherParagraph);
});

it('keeps the selected paragraph and style image through feedback and a retry after the article changes', async () => {
  const rows = museumArticleBlocks();
  const {image, paragraph, otherParagraph, instruction} = museumIllustration;
  sourceState.writingStyle = rows.map(({text, ...style}) => style);
  fixture.body = rows.map(row => row.text).join('\n');
  const selected = [{id:'i', text:image}], articleContext = [{id:'bowl', text:paragraph}];
  const materials = [...selected, ...articleContext];
  const request = {...target, moduleIds:['i'], sources:selected, articleContext, provider:'midjourney' as const,
    instruction, previousTaskId:null, sceneMaxCny:BOOK_SCENE_MAX_CNY,
    estimatedCny:compositionQuote(materials,[instruction],false,'midjourney')};
  await expect(generateBookImageComposition({...request, articleContext:[{id:'outside',text:otherParagraph}]})).rejects.toThrow('正文已变化');
  expect(fixture.reserve).not.toHaveBeenCalled();
  const firstScene = 'The conservator holds a celadon bowl in soft morning light.';
  sceneCompiler.mockResolvedValueOnce({text:firstScene,modelLabel:'fixture'});
  mj.submit.mockResolvedValueOnce({status:'error',message:'failed'});
  const failed = await generateBookImageComposition(request);
  expect(failed.status).toBe('failed');
  expect(mj.submit.mock.calls[0][0]).toContain(firstScene);
  const nextInstruction = '碗口朝左';
  fixture.body = fixture.body.replace(paragraph,'修复师已收起青瓷碗。');
  const scene = 'The conservator holds a celadon bowl facing left in soft window light.';
  sceneCompiler.mockResolvedValueOnce({text:scene,modelLabel:'fixture'});
  mj.submit.mockImplementationOnce(async (_prompt,_opts,_accept,_route,record) => {
    await record('legnext'); return {status:'ok',imageUrl:'/retried.png'};
  });
  const retry = await generateBookImageComposition({...request, retryFromId:failed.id, previousTaskId:failed.id,
    instruction:nextInstruction, sceneMaxCny:BOOK_SCENE_MAX_CNY, estimatedCny:compositionQuote(materials,[instruction,nextInstruction],false,'midjourney')});
  const firstPrompt = sceneCompiler.mock.calls[0][0][1].content, retryBrief = sceneCompiler.mock.calls[1][0][1].content;
  for (const prompt of [firstPrompt,retryBrief]) {
    expect(prompt).toContain(paragraph);
    expect(prompt).toContain(instruction);
    expect(prompt).toContain('断续墨线与留白');
    expect(prompt).not.toMatch(/黄旗|盖章|已收起|铁塔/);
  }
  expect(retryBrief).toContain(nextInstruction);
  expect(mj.submit.mock.calls[1][0]).toContain(scene);
  expect(retry.composition).toMatchObject({sources:selected,articleContext,instructions:[instruction,nextInstruction],
    retrySourceId:failed.id,compiledPrompt:mj.submit.mock.calls[1][0]});
  for (const [,options] of mj.submit.mock.calls) {
    expect(options.styleRef).toBe('https://example.test/reference.jpg');
    expect(options.referenceImageUrl).toBeUndefined();
  }
});

it.each([false,true])('keeps the completed illustration as the revision base (local edit %s)',async localEdit=>{
  const selected = [sources[0]], articleContext = [sources[1]];
  const completed = 'https://example.test/completed.jpg';
  const request = {...target,moduleIds:['i'],sources:selected,articleContext,provider:'midjourney' as const,
    instruction:'',previousTaskId:null,estimatedCny:compositionQuote(sources,[],false,'midjourney')};
  mj.submit.mockResolvedValueOnce({status:'ok',imageUrl:completed});
  const first = await generateBookImageComposition(request);
  expect(first.status,first.error).toBe('succeeded');
  const instruction = localEdit ? '只改杯口' : '窗边的光更柔和';
  mj.submit.mockResolvedValueOnce({status:'ok',imageUrl:'https://example.test/revised.jpg'});
  const revised = await generateBookImageComposition({...request,instruction,previousTaskId:first.id,articleContext:localEdit ? [] : articleContext,
    estimatedCny:compositionQuote(localEdit ? selected : sources,[instruction],true,'midjourney')});
  expect(revised.status,revised.error).toBe('succeeded');
  expect(mj.submit).toHaveBeenCalledTimes(2);
  const [prompt,options] = mj.submit.mock.calls[1];
  expect(prompt).toContain(instruction);
  expect(options.referenceImageUrl).toBe(completed);
  expect(options.styleRef).toBe(localEdit ? undefined : 'https://example.test/reference.jpg');
  expect(options.referenceContextImageUrls ?? []).toEqual(localEdit ? ['https://example.test/reference.jpg'] : []);
});

it('restores missing prose on a legacy single-image round and omits its unrelated previous result', async () => {
  const selected=[sources[0]], moduleIds=['i'];
  const previous=await generateBookImageComposition({...input(),moduleIds,sources:selected,instruction:'只改背景',
    estimatedCny:compositionQuote(selected,['只改背景'],false)});
  const old=(await refreshBookImageComposition({...target,moduleIds}))!;
  expect(old.id).toBe(previous.id);
  const articleContext=[sources[1]];
  const request={...input(),moduleIds,sources:selected,articleContext,instruction:'按正文重画',previousTaskId:old.id,
    estimatedCny:compositionQuote(sources,['只改背景','按正文重画'],false)};
  await expect(generateBookImageComposition({...request,articleContext:[]})).rejects.toThrow('正文已变化');
  const next=await generateBookImageComposition(request);
  expect(next.composition?.articleContext).toEqual(articleContext);
  expect(fixture.edit.mock.calls.at(-1)?.[0]).toBe('/api/images/a.png');
  expect(next.composition?.compiledPrompt).toContain(sources[1].text);
});
