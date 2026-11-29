import React from 'react';
import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({refChoices:[] as any[],translate:vi.fn(),describe:vi.fn(),image:vi.fn(),recover:vi.fn(),refetch:vi.fn(),task:null as any,taskLoading:false,taskError:null as unknown,music:vi.fn(),price:vi.fn(),invalidate:vi.fn(),states:[] as any[],index:0,refs:[] as any[],ref:0,basis:null as any,updatedAt:1,queryOptions:null as any}));
vi.mock('react',async()=>({...await vi.importActual<typeof import('react')>('react'),useCallback:(fn:any)=>fn,useEffect:(fn:any)=>fn(),useRef:(v:any)=>m.refs[m.ref++]??(m.refs[m.ref-1]={current:v}),useState:(v:any)=>{const i=m.index++;if(!(i in m.states))m.states[i]=typeof v==='function'?v():v;return [m.states[i],(n:any)=>m.states[i]=n];}}));
vi.mock('@/lib/trpc',()=>({trpc:{bookMedia:{translate:{useMutation:()=>({mutateAsync:m.translate})},quoteNarration:{useMutation:()=>({mutateAsync:m.price})},describe:{useMutation:()=>({mutateAsync:m.describe})}},storyAgent:{generateForMobile:{useMutation:()=>({mutateAsync:m.image})},bookModuleReferenceImages:{useQuery:()=>({data:m.refChoices})},bookModuleVisualBasis:{useQuery:()=>({data:m.basis})},bookModuleImageTask:{useQuery:(_i:any,o:any)=>(m.queryOptions=o,{data:m.task,isFetchedAfterMount:!m.taskLoading,dataUpdatedAt:m.updatedAt,isLoading:m.taskLoading,isFetching:false,error:m.taskError,refetch:m.refetch})},recoverBookModuleImage:{useMutation:()=>({mutateAsync:m.recover})}},timelineMedia:{generateNarrationCandidate:{useMutation:()=>({mutateAsync:m.music})},quoteSceneAudio:{useMutation:()=>({mutateAsync:m.price})},generateSceneAudio:{useMutation:()=>({mutateAsync:m.music})}},useUtils:()=>({memoryWarehouse:{forStory:{invalidate:m.invalidate}},storyAgent:{storyMaterialState:{invalidate:m.invalidate}},timelineMedia:{audioAssetLibrary:{invalidate:m.invalidate}}})}}));
import {useBookRenderReference} from "./BookRenderReferencePicker";
import {BookModuleConvert} from './BookModuleConvert';
import {TextSceneIntentReview} from '../bookVideo/TextSceneIntent';
it("automatically reuses the neighbouring shot for composition while keeping the confirmed film swatch",()=>{
 const state=useBookRenderReference({storyId:1,chapterId:4,moduleId:"next"},true,"同一间候车厅。",11,42);
 expect(state).toMatchObject({source:11,use:"scene",textOnly:true});
});
function nodes(n:any):any[]{return !n||typeof n!=='object'?[]:Array.isArray(n)?n.flatMap(nodes):[n,...nodes(n.props?.children)];}
beforeEach(()=>{vi.clearAllMocks();m.refChoices=[];m.states=[];m.refs=[];m.index=0;m.ref=0;m.task=null;m.basis=null;m.updatedAt=1;m.recover.mockReset().mockResolvedValue({status:"error",pending:true});m.taskLoading=false;m.taskError=null;vi.stubGlobal('React',React);m.invalidate.mockResolvedValue(undefined);m.refetch.mockResolvedValue(undefined);});
async function settle(){for(let i=0;i<15;i++)await Promise.resolve();}
it("uses text for a linked location and reserves private images and warehouse candidates for explicit choices",()=>{
  const render=(instruction="同一间候车厅。")=>{
    m.index=m.ref=0;
    return useBookRenderReference({storyId:1,chapterId:4,moduleId:"next"},true,instruction,11);
  };
  expect(render()).toMatchObject({source:11,textOnly:true,blocked:false});
  expect(render("沿用第11镜的场景。")).toMatchObject({textOnly:true,blocked:false});
  expect(render("参考第11镜的图片。")).toMatchObject({textOnly:false,blocked:true});
  const image={imageId:7,kind:"candidate",fingerprint:"a".repeat(64),needsCopy:true};
  m.refChoices=[image];
  expect(render()).toMatchObject({textOnly:true,reference:undefined,blocked:false});
  m.refChoices=[{...image,kind:"selected"}];
  let model=render();
  expect(model.reference).toMatchObject({source:11,imageId:7,sendThumbnail:false});
  expect(model.blocked).toBe(true);
  model.allow(true);
  expect(render().reference?.sendThumbnail).toBe(true);
  m.refChoices.push({...image,imageId:9,fingerprint:"b".repeat(64),kind:"page"});
  expect(render().reference).toBeUndefined();
  model=render("参考第3镜的图片。");
  expect(model).toMatchObject({source:3,keepLinkedScene:false});
  model.chooseSource("4"); expect(render()).toMatchObject({source:4,keepLinkedScene:false});
  model.chooseSource("none"); expect(render()).toMatchObject({reference:undefined,keepLinkedScene:true,blocked:false});
});
it("preselects continuity for a new viewpoint of the referenced shot and keeps thumbnail consent specific to the chosen use",()=>{
 m.refChoices=[{imageId:2,kind:"page",fingerprint:"a".repeat(64),needsCopy:true}];
 const render=()=>{m.index=m.ref=0;return useBookRenderReference({storyId:1,chapterId:4,moduleId:"three"},true,"沿用02的色调，亮一点，从城墙里面看");};
 let model=render(); expect(model.use).toBe("continuity"); expect(model.blocked).toBe(true);
 model.allow(true); model=render(); expect(model.reference).toMatchObject({source:2,imageId:2,use:"continuity",sendThumbnail:true});
 model.chooseRole("style"); model=render(); expect(model.use).toBe("style"); expect(model.blocked).toBe(true);
});
it("requires choosing among warehouse candidates and renews thumbnail consent when the use changes",()=>{
 const fingerprint="2".repeat(64);
 m.refChoices=[{imageId:2,kind:"candidate",fingerprint,needsCopy:true},{imageId:3,kind:"candidate",fingerprint:"3".repeat(64),needsCopy:true}];
 const render=()=>{m.index=m.ref=0; return useBookRenderReference({storyId:1,chapterId:4,moduleId:"three"},true,"沿用02的色调");};
 let model=render();
 expect(model.selected).toBeUndefined(); expect(model.blocked).toBe(true);
 model.chooseImage(fingerprint); model=render();
 expect(model.reference).toMatchObject({imageId:2,use:"style",sendThumbnail:false}); expect(model.blocked).toBe(true);
 model.allow(true); model=render(); expect(model.blocked).toBe(false);
 model.chooseRole("scene"); model=render(); expect(model.blocked).toBe(true); expect(model.reference?.sendThumbnail).toBe(false);
 model.chooseSource("none"); model=render(); expect(model.reference).toBeUndefined(); expect(model.blocked).toBe(false);
});
it.each(['text','music'] as const)('sends all selected IDs for %s conversion without starting paid music',async kind=>{
 m.describe.mockResolvedValue({text:'整合结果'});m.price.mockResolvedValue({quoteToken:'signed',estimatedCny:1});
 const props={source:{id:'a',text:'首段',kind,parts:[{id:'a',text:'首段'},{id:'b',text:'第二段'}]},storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()};
 const tree=nodes(BookModuleConvert(props));
 tree.find(n=>n.type==='button'&&n.props.children===(kind==='text'?'生成文字':'查看音乐生成费用')).props.onClick();await settle();
 if(kind==='text')expect(m.describe).toHaveBeenCalledWith({storyId:1,chapterId:2,moduleId:'a',moduleIds:['a','b']});
 else expect(m.price).toHaveBeenCalledWith(expect.objectContaining({bookTarget:{chapterId:2,moduleId:'a',moduleIds:['a','b']}}));
 expect(m.music).not.toHaveBeenCalled();
});
it('reopens an accepted task with recovery instead of a second purchase and inserts its result',async()=>{
 const props={source:{id:'x',text:'纸船',kind:'image' as const},storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()};
 m.task={id:'task',status:'accepted',providerTaskId:'paid',inserted:false,sourceChanged:false};
 m.recover.mockResolvedValue({status:'ok',imageUrl:'/api/images/recovered.png',candidates:[{imageUrl:'/api/images/recovered.png',imageId:1}]});
 const tree=nodes(BookModuleConvert(props));
 expect(tree.some(n=>n.type==='button'&&String(n.props.children).startsWith('生成图片（'))).toBe(false);
 expect(m.recover).toHaveBeenCalledTimes(1);
 tree.find(n=>n.type==='button'&&n.props.children==='恢复上次生成').props.onClick();await settle();
 expect(m.recover).toHaveBeenCalledWith({storyId:1,chapterId:2,moduleId:'x'});
 expect(m.recover).toHaveBeenCalledTimes(1);expect(m.refetch).toHaveBeenCalled();
 m.task={...m.task,status:'succeeded',candidates:[{imageUrl:'/api/images/recovered.png'}]};
 m.index=m.ref=0;BookModuleConvert(props);
 expect(props.onInsert).toHaveBeenCalledTimes(1);expect(props.onInsert).toHaveBeenCalledWith('![图片](/api/images/recovered.png)');
 expect(m.image).not.toHaveBeenCalled();expect(props.prepare).not.toHaveBeenCalled();
});
it.each(['loading','failed'])('blocks new purchases when the durable task lookup is %s',state=>{
 m.taskLoading=state==='loading';m.taskError=state==='failed'?new Error('offline'):null;
 const tree=nodes(BookModuleConvert({source:{id:'x',text:'纸船',kind:'image'},storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()}));
 expect(tree.some(n=>n.type==='button'&&String(n.props.children).startsWith('生成图片（'))).toBe(false);
 expect(m.image).not.toHaveBeenCalled();
});
it('keeps recovered candidates in the warehouse when the source module changed',async()=>{
 m.task={id:'original',providerTaskId:'paid',status:'accepted',inserted:false,sourceChanged:true};
 m.recover.mockResolvedValue({status:'ok',imageUrl:'/api/images/recovered.png',candidates:[{imageUrl:'/api/images/recovered.png',imageId:1}]});
 const insert=vi.fn();
 nodes(BookModuleConvert({source:{id:'x',text:'改过的正文',kind:'image'},storyId:1,chapterId:2,prepare:vi.fn(),onInsert:insert,onClose:vi.fn()})).find(n=>n.type==='button').props.onClick();await settle();
 expect(insert).not.toHaveBeenCalled();expect(m.image).not.toHaveBeenCalled();
});
it('automatically inserts generated text without a second confirmation',async()=>{
 m.describe.mockResolvedValue({text:'图中的雨天'});const insert=vi.fn();
 const tree=BookModuleConvert({source:{id:'x',text:'图片',kind:'text'},storyId:1,chapterId:2,prepare:async()=>{},onInsert:insert,onClose:vi.fn()});
 nodes(tree).find(n=>n.type==='button'&&n.props.children==='生成文字').props.onClick();await settle();
 expect(insert).toHaveBeenCalledWith('图中的雨天');expect(m.invalidate).toHaveBeenCalledWith({storyId:1});
});
it('inserts the first generated image while retaining all candidates in the existing warehouse',async()=>{
 m.image.mockResolvedValue({status:'ok',candidates:[{imageUrl:'/api/images/a.png'},{imageUrl:'/api/images/b.png'}]});const insert=vi.fn();
 const tree=BookModuleConvert({source:{id:'x',text:'雨天',kind:'image'},storyId:1,chapterId:2,prepare:async()=>{},onInsert:insert,onClose:vi.fn()});
 nodes(tree).find(n=>n.type==='button').props.onClick();await settle();
 expect(insert).toHaveBeenCalledTimes(1);expect(insert).toHaveBeenCalledWith('![图片](/api/images/a.png)');
 expect(m.image.mock.calls[0][0].autoSelect).toBe(false);expect(m.invalidate).toHaveBeenCalled();
});
it('automatically inserts ready music and refreshes its library',async()=>{
 m.states=[false,'','', '',[],false,{quoteToken:'quote',estimatedCny:.3}];m.music.mockResolvedValue({status:'ready',assetId:7});const insert=vi.fn();
 const tree=BookModuleConvert({source:{id:'x',text:'雨天',kind:'music'},storyId:1,chapterId:2,prepare:async()=>{},onInsert:insert,onClose:vi.fn()});
 nodes(tree).filter(n=>n.type==='button')[1].props.onClick();await settle();
 expect(insert).toHaveBeenCalledWith(expect.stringContaining('/api/story-audio-asset/1/7'));expect(m.invalidate).toHaveBeenCalledWith({storyId:1});
});
it('previews and quotes every selected narration module without starting generation',async()=>{
 m.price.mockResolvedValue({quoteToken:'signed',estimatedCny:.04});
 const source={id:'a',text:'第一句',kind:'narration' as const,parts:[{id:'a',text:'第一句'},{id:'b',text:'第二句'}]};
 const tree=nodes(BookModuleConvert({source,storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()}));
 expect(tree.find(n=>n.props?.['aria-label']==='朗读原文').props.children).toBe('第一句\n\n第二句');
 tree.find(n=>n.type==='button'&&n.props.children==='查看朗读费用').props.onClick();await settle();
 expect(m.price).toHaveBeenCalledWith({storyId:1,chapterId:2,moduleId:'a',moduleIds:['a','b'],voiceGender:'female'});
 expect(m.music).not.toHaveBeenCalled();
});
it('defaults to the approved female voice, clears a quote on voice change, and requotes the male voice',async()=>{
 const props={source:{id:'a',text:'原文',kind:'narration' as const},storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()};
 m.price.mockResolvedValue({quoteToken:'female-quote',estimatedCny:.02,subtitleCueId:'book-a'});
 let tree=nodes(BookModuleConvert(props));
 expect(tree.find(n=>n.type==='select').props.value).toBe('female');
 expect(tree.filter(n=>n.type==='option').map(n=>n.props.children)).toEqual(['女声 · 温柔小雅','男声 · 温暖阿虎']);
 tree.find(n=>n.type==='button'&&n.props.children==='查看朗读费用').props.onClick();await settle();
 m.index=m.ref=0;tree=nodes(BookModuleConvert(props));
 expect(tree.some(n=>n.type==='button'&&String(n.props.children).includes('确认按原文朗读'))).toBe(true);
 tree.find(n=>n.type==='select').props.onChange({target:{value:'male'}});
 m.index=m.ref=0;tree=nodes(BookModuleConvert(props));
 expect(tree.find(n=>n.type==='select').props.value).toBe('male');
 expect(tree.some(n=>n.type==='button'&&String(n.props.children).includes('确认按原文朗读'))).toBe(false);
 tree.find(n=>n.type==='button'&&n.props.children==='查看朗读费用').props.onClick();await settle();
 expect(m.price).toHaveBeenLastCalledWith({storyId:1,chapterId:2,moduleId:'a',voiceGender:'male'});
 expect(m.music).not.toHaveBeenCalled();
});

it('locks voice selection during a pending quote so a late quote cannot describe another voice',async()=>{
 let resolve!: (value:any)=>void;m.price.mockReturnValue(new Promise(r=>{resolve=r;}));
 const props={source:{id:'a',text:'原文',kind:'narration' as const},storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()};
 const tree=nodes(BookModuleConvert(props));tree.find(n=>n.type==='button'&&n.props.children==='查看朗读费用').props.onClick();await settle();
 tree.find(n=>n.type==='select').props.onChange({target:{value:'male'}});
 m.index=m.ref=0;let next=nodes(BookModuleConvert(props));expect(next.find(n=>n.type==='select').props.disabled).toBe(true);
 resolve({quoteToken:'female',estimatedCny:.02});await settle();
 m.index=m.ref=0;next=nodes(BookModuleConvert(props));expect(next.find(n=>n.type==='select').props.value).toBe('female');
 expect(m.music).not.toHaveBeenCalled();
});

it('quotes the duration written in an effect prompt and waits for adoption after generation',async()=>{
 const props={reviewMedia:true,source:{id:'field',text:'7 秒。风声渐弱。',kind:'sfx' as const},storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()};
 const render=()=>{m.index=m.ref=0;return nodes(BookModuleConvert(props));};
 m.price.mockResolvedValue({quoteToken:'effect',estimatedCny:.06});
 render().find(n=>n.type==='button'&&n.props.children==='查看音效费用').props.onClick();await settle();
 expect(m.price).toHaveBeenCalledWith(expect.objectContaining({kind:'sfx',soundEffectSeconds:7,bookTarget:{chapterId:2,moduleId:'field'}}));
 expect(m.music).not.toHaveBeenCalled();
 m.music.mockResolvedValue({status:'ready',assetId:71});
 render().find(n=>n.type==='button'&&String(n.props.children).includes('确认生成 7 秒音效')).props.onClick();await settle();
 expect(props.onInsert).not.toHaveBeenCalled();
 render().find(n=>n.type==='button'&&n.props.children==='插入原模块后').props.onClick();await settle();
 expect(props.onInsert).toHaveBeenCalledWith(expect.stringContaining('![音效:'));
});
it('inserts a completed audiobook with its classification and refreshes the audio library',async()=>{
 m.states=[false,'','', '',[],false,{quoteToken:'quote',estimatedCny:.02,subtitleCueId:'book-one'}];m.music.mockResolvedValue({status:'candidate-ready',candidate:{assetId:9}});const insert=vi.fn();
 const tree=BookModuleConvert({source:{id:'x',text:'照原文朗读',kind:'narration'},storyId:1,chapterId:2,prepare:async()=>{},onInsert:insert,onClose:vi.fn()});
 nodes(tree).filter(n=>n.type==='button')[1].props.onClick();await settle();
 expect(insert).toHaveBeenCalledWith(expect.stringMatching(/^!\[有声书:/));
 expect(m.music).toHaveBeenCalledWith(expect.objectContaining({subtitleCueId:'book-one',quoteToken:'quote'}));
});

it.each(['submission-unknown', 'pending'])('warns and prevents another submission in the dialog when narration is %s',async status=>{
 m.states=[false,'','', '',[],false,{quoteToken:'quote',estimatedCny:.12,subtitleCueId:'book-one'}];
 m.music.mockResolvedValue({status,message:'302 语音生成失败（HTTP 500）'});
 const props={source:{id:'x',text:'照原文朗读',kind:'narration' as const},storyId:1,chapterId:2,prepare:async()=>{},onInsert:vi.fn(),onClose:vi.fn()};
 nodes(BookModuleConvert(props)).filter(n=>n.type==='button')[1].props.onClick();await settle();
 m.index=m.ref=0;const tree=nodes(BookModuleConvert(props));
 expect(tree.find(n=>n.props?.role==='alert').props.children.join('')).toContain('结果尚未确认');
 expect(tree.find(n=>n.type==='button'&&String(n.props.children).includes('确认按原文朗读')).props.disabled).toBe(true);
 expect(tree.find(n=>n.type==='select').props.disabled).toBe(true);
 expect(tree.find(n=>n.type==='button'&&n.props.children==='查看朗读费用').props.disabled).toBe(true);
 expect(m.music).toHaveBeenCalledTimes(1);expect(props.onInsert).not.toHaveBeenCalled();
});

it('treats a lost narration response as an unconfirmed submission',async()=>{
 m.states=[false,'','', '',[],false,{quoteToken:'quote',estimatedCny:.12,subtitleCueId:'book-one'}];
 m.music.mockRejectedValue(new Error('connection lost'));
 const props={source:{id:'x',text:'照原文朗读',kind:'narration' as const},storyId:1,chapterId:2,prepare:async()=>{},onInsert:vi.fn(),onClose:vi.fn()};
 nodes(BookModuleConvert(props)).filter(n=>n.type==='button')[1].props.onClick();await settle();
 m.index=m.ref=0;const tree=nodes(BookModuleConvert(props));
 expect(tree.find(n=>n.props?.role==='alert').props.children.join('')).toContain('结果尚未确认');
 expect(tree.find(n=>n.type==='button'&&String(n.props.children).includes('确认按原文朗读')).props.disabled).toBe(true);
 expect(m.music).toHaveBeenCalledTimes(1);expect(props.onInsert).not.toHaveBeenCalled();
});

it('shows rate limiting and restores the button only for a definite HTTP 429 rejection',async()=>{
 const props={source:{id:'x',text:'雨天',kind:'image' as const},storyId:1,chapterId:2,prepare:async()=>{},onInsert:vi.fn(),onClose:vi.fn()};
 m.image.mockResolvedValue({status:'error',error:'302 Midjourney submit HTTP 429'});
 nodes(BookModuleConvert(props)).find(n=>n.type==='button').props.onClick();await settle();
 m.index=m.ref=0;const tree=BookModuleConvert(props);
 expect(nodes(tree).find(n=>n.props?.role==='alert').props.children).toContain('图片生成服务当前限流，本次未取得任务号，未扣出图算力。请稍后再试，原文字已保留。');
 expect(nodes(tree).some(n=>n.type==='button')).toBe(true);
 expect(m.image).toHaveBeenCalledTimes(1);expect(props.onInsert).not.toHaveBeenCalled();
});
it('does not offer resubmission when a provider task or uncertain submission exists',async()=>{
 const props={source:{id:'x',text:'雨天',kind:'image' as const},storyId:1,chapterId:2,prepare:async()=>{},onInsert:vi.fn(),onClose:vi.fn()};
 m.image.mockResolvedValue({status:'error',error:'302 Midjourney submit HTTP 429',providerTaskId:'accepted'});
 nodes(BookModuleConvert(props)).find(n=>n.type==='button').props.onClick();await settle();
 m.index=m.ref=0;expect(nodes(BookModuleConvert(props)).some(n=>n.type==='button')).toBe(false);
 expect(m.image).toHaveBeenCalledTimes(1);
});

it('reports provider overload accurately and leaves the manuscript untouched',async()=>{
 const props={source:{id:'x',text:'雨天',kind:'image' as const},storyId:1,chapterId:2,prepare:async()=>{},onInsert:vi.fn(),onClose:vi.fn()};
 m.image.mockResolvedValue({status:'error',error:'图片模型当前拥挤（上游过载），本次未生成，也未扣出图算力。请约 1 分钟后再试，或改用 GPT-image。',errorCode:'overloaded'});
 nodes(BookModuleConvert(props)).find(n=>n.type==='button').props.onClick();await settle();
 m.index=m.ref=0;const tree=BookModuleConvert(props);
 expect(nodes(tree).find(n=>n.props?.role==='alert').props.children).toContain('图片模型当前拥挤（上游过载），本次未生成，也未扣出图算力。请约 1 分钟后再试，或改用 GPT-image。原文字已保留。');
 expect(nodes(tree).some(n=>n.type==='button')).toBe(true);expect(m.image).toHaveBeenCalledTimes(1);expect(props.onInsert).not.toHaveBeenCalled();
});

it('offers an explicit GPT-image switch after a Midjourney overload without switching automatically',async()=>{
 const props={source:{id:'x',text:'雨天',kind:'image' as const},storyId:1,chapterId:2,prepare:async()=>{},onInsert:vi.fn(),onClose:vi.fn()};
 m.image.mockResolvedValue({status:'error',error:'图片模型当前拥挤（上游过载），本次未生成，也未扣出图算力。',errorCode:'overloaded'});
 nodes(BookModuleConvert(props)).find(n=>n.type==='button').props.onClick();await settle();
 m.index=m.ref=0;let tree=nodes(BookModuleConvert(props));
 const gpt=tree.find(n=>n.type==='button'&&n.props.children==='改用 GPT-image');
 expect(gpt).toBeTruthy();expect(m.image).toHaveBeenCalledTimes(1);
 expect(tree.find(n=>n.type==='select').props.value).toBe('midjourney');
 gpt.props.onClick();m.index=m.ref=0;tree=nodes(BookModuleConvert(props));
 expect(tree.find(n=>n.type==='select').props.value).toBe('gpt-image');
 expect(tree.some(n=>n.type==='button'&&n.props.children==='改用 GPT-image')).toBe(false);
 expect(m.image).toHaveBeenCalledTimes(1);
});

it('inserts the English translation below the unchanged source, preserving newlines',async()=>{
 m.translate.mockResolvedValue({text:'First line\nSecond line'});
 const props={source:{id:'text-1',text:'第一行\n第二行',kind:'translate-en' as const},storyId:1,chapterId:2,prepare:vi.fn().mockResolvedValue(undefined),onInsert:vi.fn(),onClose:vi.fn()};
 const tree=BookModuleConvert(props);
 nodes(tree).find(n=>n.type==='button').props.onClick();await settle();
 expect(props.prepare).toHaveBeenCalledOnce();
 expect(m.translate).toHaveBeenCalledWith({storyId:1,chapterId:2,moduleId:'text-1',targetLanguage:'en',expectedText:'第一行\n第二行'});
 expect(props.onInsert).toHaveBeenCalledWith('First line\nSecond line');
 expect(props.source.text).toBe('第一行\n第二行');
});

it('uses GPT only after an explicit choice with its own single-image estimate', async()=>{
 const props={source:{id:'x',text:'蓝色纸船'.repeat(600),kind:'image' as const},storyId:1,chapterId:2,prepare:async()=>{},onInsert:vi.fn(),onClose:vi.fn()};
 const initial=nodes(BookModuleConvert(props));
 expect(initial.find(n=>n.type==='select').props.value).toBe('midjourney');
 initial.find(n=>n.type==='select').props.onChange({target:{value:'gpt-image'}});
 expect(m.image).not.toHaveBeenCalled();
 m.index=m.ref=0;const selected=nodes(BookModuleConvert(props));
 expect(selected.find(n=>n.type==='button').props.children).toContain('GPT · 1张 · 预估');
 m.image.mockResolvedValue({status:'ok',imageUrl:'/api/images/gpt.png'});
 selected.find(n=>n.type==='button').props.onClick();await settle();
 expect(m.image).toHaveBeenCalledWith(expect.objectContaining({imageProvider:'gpt-image',gptImageModel:'gpt-image-2',mode:'final',autoSelect:false,prompt:expect.stringContaining('蓝色纸船'),costConfirmation:{accepted:true,estimatedCny:1.43}}));
 expect(m.image.mock.calls[0][0].prompt).toContain(props.source.text);
 expect(m.image.mock.calls[0][0].explicitInstruction.length).toBeLessThan(2000);
 expect(props.onInsert).toHaveBeenCalledWith('![图片](/api/images/gpt.png)');
});
it('locks the alternative model when the original submission outcome is unknown',async()=>{
 const props={source:{id:'x',text:'纸船',kind:'image' as const},storyId:1,chapterId:2,prepare:async()=>{},onInsert:vi.fn(),onClose:vi.fn()};
 m.image.mockResolvedValue({status:'error',error:'连接中断',submissionUncertain:true});
 nodes(BookModuleConvert(props)).find(n=>n.type==='button').props.onClick();await settle();
 m.index=m.ref=0;expect(nodes(BookModuleConvert(props)).find(n=>n.type==='select').props.disabled).toBe(true);
 expect(m.image).toHaveBeenCalledOnce();
});

vi.mock("@/features/uiLanguage/UiLanguage", async (importOriginal) => {
 const actual = await importOriginal<typeof import("@/features/uiLanguage/UiLanguage")>();
 return {...actual, useUiText: () => (source: string, values?: readonly (string | number | null | undefined)[]) => actual.translateUi("zh", source, values)};
});

const imgProps=()=>({source:{id:'x',text:'纸船',kind:'image' as const},storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()});
it.each(["midjourney", "gpt-image"])("keeps a book answer with its question when the style changes (%s)", async provider => {
 const props = imgProps();
 props.source.text = "姐姐把书递给妹妹，她挥手。";
 m.basis = { stableShotId: "", shotNumbers: [2, 3], fingerprint: "x".repeat(64) };
 const render = () => { m.index=m.ref=0; return nodes(BookModuleConvert(props)); };
 let tree = render();
 const review = tree.find(n=>n.type===TextSceneIntentReview).props.review;
 expect(review.question.focus).toBe("她挥手");
 review.setValue("妹妹");
 tree.find(n=>n.type==="select").props.onChange({target:{value:provider}});
 tree.find(n=>n.props?.["aria-label"]==="转换要求").props.onChange({target:{value:"蓝".repeat(800)}});
 tree=render();
 expect(tree.find(n=>n.type===TextSceneIntentReview).props.review.value).toBe("妹妹");
 expect(m.image).not.toHaveBeenCalled();
 const originalSource=props.source;
 props.source={...originalSource,id:"another"};
 expect(render().find(n=>n.type===TextSceneIntentReview).props.review.value).toBe("");
 props.source={...originalSource,text:"门开了"};
 expect(render().find(n=>n.type===TextSceneIntentReview).props.review.value).toBe("");
 props.source=originalSource;
 tree=render();
 m.image.mockResolvedValue({status:"ok",imageUrl:"/api/images/result.png"});
 tree.find(n=>n.type==="button").props.onClick(); await settle();
 const input=m.image.mock.calls[0][0];
 expect(input.imageProvider).toBe(provider);
 expect(input.moduleTarget.adjustment).toHaveLength(800);
 expect(input.moduleTarget.frameDirection).toBe("关于「她挥手」的动作归属：妹妹");
 expect(input.moduleTarget.expectedText).toBe(props.source.text);
});
it('polls a running task every few seconds and stops after ~10 minutes or when finished',()=>{
 m.task={id:'t',status:'accepted',providerTaskId:'p',inserted:false,sourceChanged:false,candidates:[]};
 BookModuleConvert(imgProps());
 const every=m.queryOptions.refetchInterval;
 vi.useFakeTimers();vi.setSystemTime(0);
 expect(every({state:{data:{status:'accepted'}}})).toBe(6000);
 vi.setSystemTime(11*60_000);
 expect(every({state:{data:{status:'accepted'}}})).toBe(30_000);
 expect(every({state:{data:{status:'succeeded'}}})).toBe(30_000);
 expect(every({state:{data:null}})).toBe(30_000);
 expect(m.queryOptions.refetchOnWindowFocus).toBe('always');expect(m.queryOptions.refetchIntervalInBackground).toBe(false);
 vi.useRealTimers();
});
it('shows and inserts the image once when a polled task finishes, without a new purchase',()=>{
 const props=imgProps();
 m.task={id:'t',status:'accepted',providerTaskId:'p',inserted:false,sourceChanged:false,candidates:[]};
 BookModuleConvert(props);
 m.index=0;m.ref=0;
 m.task={...m.task,status:'succeeded',candidates:[{imageUrl:'/api/images/done.png',imageId:3}]};
 BookModuleConvert(props);
 expect(props.onInsert).toHaveBeenCalledTimes(1);expect(props.onInsert).toHaveBeenCalledWith('![图片](/api/images/done.png)');
 expect(m.image).not.toHaveBeenCalled();
});
it('turns a 504/HTML gateway reply into a readable message and keeps following the task',async()=>{
 m.image.mockRejectedValue(new Error(`Unexpected token '<', "<html>504 Gateway Time-out" is not valid JSON`));
 const tree=BookModuleConvert({...imgProps(),prepare:async()=>{}});
 nodes(tree).find(n=>n.type==='button').props.onClick();await settle();
 expect(m.states.some(v=>typeof v==='string'&&v.includes('网关等待超时'))).toBe(true);
 expect(m.refetch).toHaveBeenCalled();
});

it('shows all completed candidates on reopening and waits for an explicit insertion',()=>{
 const props=imgProps();const candidates=Array.from({length:4},(_,i)=>({imageUrl:'/api/images/'+i+'.png'}));
 m.task={id:'old',status:'succeeded',sourceChanged:false,inserted:false,candidates};
 const tree=nodes(BookModuleConvert(props));
 expect(tree.filter(n=>n.type==='img').map(n=>n.props.src)).toEqual(candidates.map(c=>c.imageUrl));
 expect(props.onInsert).not.toHaveBeenCalled();expect(m.recover).not.toHaveBeenCalled();expect(m.image).not.toHaveBeenCalled();
});
it('waits for another poll after a transient error and keeps changed-source results viewable',async()=>{
 const props=imgProps();m.task={id:'t',status:'accepted',providerTaskId:'paid',sourceChanged:true,inserted:false,candidates:[]};
 m.recover.mockRejectedValueOnce(new Error('offline'));
 BookModuleConvert(props);await settle();
 m.index=m.ref=0;BookModuleConvert(props);expect(m.recover).toHaveBeenCalledTimes(1);
 m.updatedAt++;m.index=m.ref=0;BookModuleConvert(props);await settle();expect(m.recover).toHaveBeenCalledTimes(2);
 m.task={...m.task,status:'succeeded',candidates:[{imageUrl:'/api/images/ready.png'}]};
 m.index=m.ref=0;const tree=nodes(BookModuleConvert(props));
 expect(tree.some(n=>n.type==='img')).toBe(true);
 expect(tree.some(n=>n.props?.['aria-label']==='插入这张图片')).toBe(false);
 expect(props.onInsert).not.toHaveBeenCalled();expect(m.image).not.toHaveBeenCalled();
});

it('requires consent for the current style thumbnail and leaves linked shot candidates for review',async()=>{
 const props=imgProps();
 m.basis={fingerprint:'owned',needsCopy:true,shotNumbers:[8],aspectRatio:'16:9',styleName:'Ink',styleImageId:19};
 m.task={id:'old',status:'succeeded',sourceChanged:false,inserted:false,candidates:[{imageUrl:'/api/images/old.png'}]};
 const draw=(tree:any[])=>tree.find(n=>n.type==='button'&&String(n.props.children).includes('再生成四张'));
 let tree=nodes(BookModuleConvert(props));expect(draw(tree).props.disabled).toBe(true);
 tree.find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});
 m.index=m.ref=0;tree=nodes(BookModuleConvert(props));expect(draw(tree).props.disabled).toBe(false);
 m.image.mockResolvedValue({status:'ok',candidates:[{imageUrl:'/api/images/new.png'}]});
 draw(tree).props.onClick();await settle();
 expect(m.image).toHaveBeenCalledWith(expect.objectContaining({ moduleTarget:expect.objectContaining({followReceipt:true,basisHash:'owned',copyImageId:19,previousTaskId:'old'}) }));
 expect(props.onInsert).not.toHaveBeenCalled();
});

it('shows fresh durable results ahead of old video trials when a second window finishes',()=>{
 const props=imgProps();m.states=[false,'','', '',['/old-book.png']];
 m.basis={fingerprint:'owned',shotNumbers:[3],aspectRatio:'16:9',previewVersion:5,previewImages:[{imageUrl:'/old-video.png',imageId:7}]};
 m.task={id:'latest',status:'succeeded',sourceChanged:false,inserted:false,candidates:[{imageUrl:'/new-book.png'}]};
 const tree=nodes(BookModuleConvert(props));
 expect(tree.filter(n=>n.type==='img').map(n=>n.props.src)).toEqual(['/new-book.png','/old-video.png']);
 expect(m.image).not.toHaveBeenCalled();expect(m.recover).not.toHaveBeenCalled();
});

it('discovers a round submitted elsewhere without inserting into the watching manuscript',async()=>{
 const props=imgProps();BookModuleConvert(props);
 m.task={id:'elsewhere',requestId:'external',status:'accepted',providerTaskId:'receipt',candidates:[]};
 m.index=m.ref=0;m.updatedAt++;BookModuleConvert(props);await settle();
 m.task={...m.task,status:'succeeded',candidates:[{imageUrl:'/remote-result.png'}]};
 m.index=m.ref=0;const tree=nodes(BookModuleConvert(props));
 expect(tree.some(n=>n.type==='img'&&n.props.src==='/remote-result.png')).toBe(true);
 expect(props.onInsert).not.toHaveBeenCalled();expect(m.image).not.toHaveBeenCalled();
});

it('lets the author retry after a style or analysis rejection that never submitted generation',async()=>{
 const props=imgProps();
 m.basis={fingerprint:'owned',needsCopy:true,shotNumbers:[8],aspectRatio:'16:9',styleName:'Ink',styleImageId:19};
 m.task={id:'old',status:'succeeded',sourceChanged:false,inserted:false,candidates:[{imageUrl:'/api/images/old.png'}]};
 m.image.mockResolvedValue({status:'error',error:'全片画风参考图片无法读取，请在对话中更换或停用；本次未提交生成'});
 const draw=(tree:any[])=>tree.find(n=>n.type==='button'&&String(n.props.children).includes('再生成四张'));
 const alertText=(tree:any[])=>JSON.stringify(tree.find(n=>n.props?.role==='alert')?.props?.children??'');
 let tree=nodes(BookModuleConvert(props));
 tree.find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});
 m.index=m.ref=0;tree=nodes(BookModuleConvert(props));
 draw(tree).props.onClick();await settle();
 m.index=m.ref=0;tree=nodes(BookModuleConvert(props));
 expect(alertText(tree)).toContain('无法读取');
 expect(alertText(tree)).not.toContain('暂勿重复提交');
 expect(draw(tree)).toBeTruthy();
 expect(draw(tree).props.disabled).toBe(true);
 tree.find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});
 m.index=m.ref=0;tree=nodes(BookModuleConvert(props));
 expect(draw(tree).props.disabled).toBe(false);
});
