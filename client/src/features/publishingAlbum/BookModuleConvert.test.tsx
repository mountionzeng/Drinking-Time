import React from 'react';
import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({refChoices:[] as any[],translate:vi.fn(),describe:vi.fn(),image:vi.fn(),recover:vi.fn(),refetch:vi.fn(),task:null as any,taskLoading:false,taskError:null as unknown,music:vi.fn(),price:vi.fn(),invalidate:vi.fn(),states:[] as any[],index:0,refs:[] as any[],ref:0,basis:null as any,updatedAt:1,queryOptions:null as any}));
vi.mock('react',async()=>({...await vi.importActual<typeof import('react')>('react'),useCallback:(fn:any)=>fn,useEffect:(fn:any)=>fn(),useSyncExternalStore:(_subscribe:unknown,getSnapshot:()=>unknown)=>getSnapshot(),useRef:(v:any)=>m.refs[m.ref++]??(m.refs[m.ref-1]={current:v}),useState:(v:any)=>{const i=m.index++;if(!(i in m.states))m.states[i]=typeof v==='function'?v():v;return [m.states[i],(n:any)=>m.states[i]=typeof n==='function'?n(m.states[i]):n];}}));
vi.mock('@/lib/trpc',()=>({trpc:{bookMedia:{translate:{useMutation:()=>({mutateAsync:m.translate})},quoteNarration:{useMutation:()=>({mutateAsync:m.price})},describe:{useMutation:()=>({mutateAsync:m.describe})}},storyAgent:{generateForMobile:{useMutation:()=>({mutateAsync:m.image})},bookModuleReferenceImages:{useQuery:()=>({data:m.refChoices})},bookModuleVisualBasis:{useQuery:()=>({data:m.basis,refetch:m.refetch})},bookModuleImageTask:{useQuery:(_i:any,o:any)=>(m.queryOptions=o,{data:m.task,isFetchedAfterMount:!m.taskLoading,dataUpdatedAt:m.updatedAt,isLoading:m.taskLoading,isFetching:false,error:m.taskError,refetch:m.refetch})},recoverBookModuleImage:{useMutation:()=>({mutateAsync:m.recover})}},timelineMedia:{generateNarrationCandidate:{useMutation:()=>({mutateAsync:m.music})},quoteSceneAudio:{useMutation:()=>({mutateAsync:m.price})},generateSceneAudio:{useMutation:()=>({mutateAsync:m.music})}},useUtils:()=>({memoryWarehouse:{forStory:{invalidate:m.invalidate}},storyAgent:{storyMaterialState:{invalidate:m.invalidate}},timelineMedia:{audioAssetLibrary:{invalidate:m.invalidate}}})}}));
import {useBookRenderReference} from "./BookRenderReferencePicker";
import {BookModuleConvert} from './BookModuleConvert';
import {BookRoundImageReference} from './BookRoundImageReference';
import {BookPicturePromptLink} from './BookPicturePromptLink';
import { storySpineStore } from '../storyAgent/spine/storySpine';
import { trpc } from '@/lib/trpc';
import {TextSceneIntentReview} from '../bookVideo/TextSceneIntent';
import { Dialog } from '@/components/ui/dialog';
import { IMAGE_RECEIPT_LOOKUP_UNAVAILABLE } from '@shared/imageOrderAdmission';
it("automatically reuses the neighbouring shot for composition while keeping the confirmed film swatch",()=>{
 const state=useBookRenderReference({storyId:1,chapterId:4,moduleId:"next"},true,"同一间候车厅。",11,42);
 expect(state).toMatchObject({source:11,use:"scene",textOnly:true});
});
function nodes(n:any):any[]{return !n||typeof n!=='object'?[]:Array.isArray(n)?n.flatMap(nodes):[n,...nodes(n.props?.children)];}
beforeEach(()=>{vi.clearAllMocks();m.refChoices=[];m.states=[];m.refs=[];m.index=0;m.ref=0;m.task=null;m.basis=null;m.updatedAt=1;m.recover.mockReset().mockResolvedValue({status:"error",pending:true});m.taskLoading=false;m.taskError=null;vi.stubGlobal('React',React);m.invalidate.mockResolvedValue(undefined);m.refetch.mockResolvedValue(undefined);});
async function settle(){for(let i=0;i<15;i++)await Promise.resolve();}
it("shows the frame sequence on ordinary open, and offers only uncovered moments when adding pictures",async()=>{
  const source={id:"p",kind:"image" as const,shotOwner:"s",heading:"画面描述｜第 1 张",text:"码头",nextPicture:3,
    sequence:{reason:"动作有先后",frames:[{text:"她在岸上。",number:1,key:"a"},{text:"她跨进船里。",number:2,key:"b"},{text:"船离了岸。",number:undefined,key:"c"}]}};
  const onAddPictures=vi.fn().mockResolvedValue(undefined);
  const render=()=>{m.index=m.ref=0;return nodes(BookModuleConvert({source,storyId:2,chapterId:3,
    prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn(),onAddPictures}));};
  let tree=render();
  expect(tree.find(n=>n.props?.["aria-label"]==="配图顺序")).toBeTruthy();
  tree.find(n=>n.type==="button" && n.props.children==="增加图片").props.onClick();
  tree=render();
  expect(tree.filter(n=>n.type==="textarea").map(n=>n.props.value)).toEqual(["船离了岸。"]);
  tree.find(n=>n.type==="textarea").props.onChange({target:{value:"船尾与木桩已隔开一段水面。"}});
  render().find(n=>n.type==="button" && n.props.children==="保存 1 张补图描述").props.onClick();
  await settle();
  expect(onAddPictures).toHaveBeenCalledWith(["船尾与木桩已隔开一段水面。"],["c"]);
  expect(m.image).not.toHaveBeenCalled();
});
it("opens the chat-requested extra frames and retries saving their wording without generating a candidate", async()=>{
  const source={id:"p",kind:"image" as const,shotOwner:"s",heading:"画面描述｜第 2 张",prompt:"门开了。客人进屋。主人起身。",text:"原文",nextPicture:3,extraPictures:2};
  const onAddPictures=vi.fn().mockRejectedValueOnce(new Error("书稿保存失败")).mockResolvedValue(undefined);
  const render=()=>{m.index=m.ref=0;return nodes(BookModuleConvert({source,storyId:2,chapterId:3,
    prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn(),onAddPictures}));};
  let tree=render();
  expect(tree.filter(n=>n.type==="textarea").map(n=>n.props.value)).toEqual(["客人进屋。","主人起身。"]);
  tree.find(n=>n.type==="textarea" && n.props.value==="主人起身。").props.onChange({target:{value:"主人起身迎上前。"}});
  const save=()=>render().find(n=>n.type==="button" && n.props.children==="保存 2 张补图描述").props.onClick;
  const click=save();click();click();await settle();
  expect(onAddPictures).toHaveBeenCalledTimes(1);
  tree=render();expect(tree.find(n=>n.props?.role==="alert").props.children).toContain("书稿保存失败");
  save()();await settle();expect(onAddPictures).toHaveBeenLastCalledWith(["客人进屋。","主人起身迎上前。"]);
  expect(m.image).not.toHaveBeenCalled();
});
it("updates one shot-labelled chat receipt from the click through a pre-submit failure", async () => {
  const before = storySpineStore.getState();
  storySpineStore.setState({accountId: 48, activeStoryId: 3, messages: []});
  try {
    const source = {id:"part", shotOwner:"shot", heading:"画面描述｜第 1 张", kind:"image" as const, text:"黄昏。", prompt:"黄昏。"};
    m.basis = {shotNo:5, shotNumbers:[], separatePicture:true, aspectRatio:"1:1", relatedPictures:[], fingerprint:"basis"};
    let release!: () => void;
    const prepare = () => new Promise<void>(resolve => { release=resolve; });
    m.image.mockResolvedValueOnce({status:"error", error:"参考图读取失败。本次没有提交图片任务。"});
    const tree = nodes(BookModuleConvert({source, storyId:3, chapterId:2, prepare, onClose:vi.fn(), onInsert:vi.fn()}));
    tree.find(n=>n.type==="button" && String(n.props.children).startsWith("生成 4 张")).props.onClick();
    const first = storySpineStore.getState().messages;
    expect(first).toHaveLength(1);
    expect(first[0].content).toMatch(/第 05 镜.*第 1 张[\s\S]*准备/);
    release();
    await settle();
    expect(storySpineStore.getState().messages).toMatchObject([{id:first[0].id, content:expect.stringContaining("本次没有提交图片任务")}]);
  } finally { storySpineStore.setState(before); }
});
it("closes on confirmation before preparation and submits the selected slot once without adopting a candidate", async () => {
  const source={id:"part",pictureModuleId:"slot",shotOwner:"shot",heading:"第 2 张",kind:"image" as const,text:"门外。",prompt:"门外。"};
  m.basis={shotNumbers:[],separatePicture:true,aspectRatio:"3:2",relatedPictures:[],fingerprint:"basis"};
  m.task={id:"old-round",status:"succeeded",inserted:false,candidates:[{imageUrl:"/old.png"}]};
  let release!:()=>void;
  const prepare=vi.fn(()=>new Promise<void>(resolve=>{release=resolve;}));
  const onClose=vi.fn(),onInsert=vi.fn();
  m.image.mockResolvedValueOnce({status:"ok",candidates:[{imageUrl:"/new.png"}]});
  const button=nodes(BookModuleConvert({source,storyId:3,chapterId:2,prepare,onClose,onInsert}))
    .find(n=>n.type==="button" && String(n.props.children).startsWith("生成 4 张"));
  button.props.onClick(); button.props.onClick();
  expect(onClose).toHaveBeenCalledOnce(); expect(prepare).toHaveBeenCalledOnce(); expect(m.image).not.toHaveBeenCalled();
  release(); await settle();
  expect(m.image).toHaveBeenCalledOnce();
  expect(m.image.mock.calls[0][0]).toMatchObject({storyId:3,autoSelect:false,moduleTarget:{chapterId:2,moduleId:"part",previousTaskId:"old-round",followReceipt:true}});
  expect(onInsert).not.toHaveBeenCalled();
});
it("edits a named storyboard picture as one description and previews the draft before any order", async () => {
  const source = {id:"first", kind:"image" as const, shotOwner:"shot", pictureModuleId:"first", heading:"画面描述｜第 1 张",
    text:"屋里。", prompt:"屋里。\n\n众人围坐。", pictureFields:[{id:"first",start:0,value:"屋里。"},{id:"second",start:0,value:"众人围坐。"}]};
  m.basis = {shotNumbers:[],separatePicture:true,aspectRatio:"3:2",relatedPictures:[],fingerprint:"basis"};
  const save = vi.fn().mockResolvedValue(undefined);
  const render = () => {m.index=m.ref=0;return nodes(BookModuleConvert({source,storyId:1,chapterId:4,
    prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn(),onSaveDescription:save}));};
  const initial = render();
  const boxes = initial.filter(n => n.type==="textarea");
  expect(boxes).toHaveLength(1);
  expect(boxes[0].props.value).toBe(source.prompt);
  expect(initial.some(n=>n.type===TextSceneIntentReview)).toBe(false);
  expect(initial.some(n=>n.type==="details")).toBe(true);
  boxes[0].props.onChange({currentTarget:{value:"屋里，几个人挨着坐在桌旁。"}});
  const editing = render();
  expect(editing.find(n=>n.type===BookPicturePromptLink)?.props.description).toBe("屋里，几个人挨着坐在桌旁。");
  expect(save).not.toHaveBeenCalled();
  expect(m.image).not.toHaveBeenCalled();
  editing.find(n=>n.type==="button" && n.props.children==="保存修改").props.onClick();
  await settle();
  expect(save).toHaveBeenCalledWith(["屋里，几个人挨着坐在桌旁。",""]);
});
it("saves the description in the render window, refreshes its basis, and uses the new text only on an explicit generation", async () => {
  let source = {id:"image-edit",text:"画面｜第 1 张：旧描述。",kind:"image" as const,
    heading:"画面描述｜第 1 张",prompt:"旧描述。",pictureFields:[{id:"image-edit",start:9,value:"旧描述。"}]};
  const save = vi.fn(async ([value]:string[])=>{
    source = {...source,prompt:value,text:"画面｜第 1 张："+value,pictureFields:[{...source.pictureFields[0],value}]};
    m.basis = {...m.basis,fingerprint:"updated-hash"};
  });
  m.basis = {shotNumbers:[], stableShotId:"shot",separatePicture:true,aspectRatio:"1:1",relatedPictures:[],fingerprint:"initial-hash"};
  const close=vi.fn(), prepare=vi.fn();
  const render=()=>{m.index=m.ref=0;return nodes(BookModuleConvert({source,storyId:3,chapterId:1,prepare,onClose:close,onInsert:vi.fn(),onSaveDescription:save}));};
  const description=(tree:any[])=>tree.find(n=>n.type==="textarea" && n.props["aria-label"]==="画面描述").props;
  const generate=(tree:any[])=>tree.find(n=>n.type==="button" && String(n.props.children).startsWith("生成图片（")).props;
  description(render()).onChange({currentTarget:{value:"通讯员从左下进入城门。"}});
  expect(generate(render()).disabled).toBeTruthy();
  render().find(n=>n.type==="button" && n.props.children==="保存修改").props.onClick();
  await settle();
  expect(save).toHaveBeenCalledWith(["通讯员从左下进入城门。"]);
  expect(m.refetch).toHaveBeenCalledTimes(2);
  expect(description(render()).value).toBe("通讯员从左下进入城门。");
  expect(m.image).not.toHaveBeenCalled();
  m.image.mockResolvedValueOnce({status:"error",pending:true});
  const button=generate(render()); expect(button.disabled).toBeFalsy(); button.onClick(); await settle();
  expect(m.image).toHaveBeenCalledOnce();
  expect(m.image.mock.calls[0][0]).toMatchObject({prompt:"通讯员从左下进入城门。",moduleTarget:{moduleId:"image-edit",expectedText:source.text,basisHash:"updated-hash"}});
});
it("saves a pending edit on close and keeps the draft for retry when saving fails", async () => {
  const source={id:"image-close",kind:"image" as const,text:"画面：黄昏。",heading:"画面描述",prompt:"黄昏。",pictureFields:[{id:"image-close",start:3,value:"黄昏。"}]};
  const onSaveDescription=vi.fn().mockRejectedValueOnce(new Error("保存失败")).mockResolvedValueOnce(undefined), onClose=vi.fn();
  const render=()=>{m.index=m.ref=0;return nodes(BookModuleConvert({source,storyId:2,chapterId:3,prepare:vi.fn(),onClose,onInsert:vi.fn(),onSaveDescription}));};
  render().find(n=>n.props?.["aria-label"]==="画面描述").props.onChange({currentTarget:{value:"清晨。"}});
  render().find(n=>n.type===Dialog).props.onOpenChange(false); await settle();
  expect(onClose).not.toHaveBeenCalled();
  expect(render().find(n=>n.props?.["aria-label"]==="画面描述").props.value).toBe("清晨。");
  render().find(n=>n.type===Dialog).props.onOpenChange(false); await settle();
  expect(onClose).toHaveBeenCalledOnce(); expect(m.image).not.toHaveBeenCalled();
});
it("delivers a saved description and its next step to the story chat only after the save succeeds", async () => {
  const before = storySpineStore.getState();
  storySpineStore.setState({activeStoryId:2,accountId:4,messages:[]});
  const source = {id:"pier",kind:"image" as const,text:"渡口。",heading:"第二张",pictureFields:[{id:"pier",start:0,value:"渡口。"}]};
  const save = vi.fn().mockRejectedValueOnce(Error("保存失败")).mockResolvedValueOnce(undefined);
  const query = vi.fn().mockResolvedValue({reply:"第 02 镜第 2 张已有候选待选。要先挑已有候选，还是自己看着办？"});
  const original = trpc.useUtils();
  const utils = vi.spyOn(trpc,"useUtils").mockReturnValue({...original,client:{bookWorkflow:{nextStep:{query}}}} as unknown as typeof original);
  const render = () => {m.index=m.ref=0; return nodes(BookModuleConvert({source,storyId:2,chapterId:1,prepare:vi.fn(),
    onInsert:vi.fn(),onClose:vi.fn(),onSaveDescription:save}));};
  try {
    render().find(n=>n.props?.["aria-label"]==="画面描述").props.onChange({currentTarget:{value:"船靠岸。"}});
    const submit = () => render().find(n=>n.type==="button" && n.props.children==="保存修改").props.onClick();
    submit(); await settle();
    expect(storySpineStore.getState().messages).toEqual([]); expect(query).not.toHaveBeenCalled();
    submit(); await settle();
    expect(query).toHaveBeenCalledOnce(); expect(query).toHaveBeenCalledWith({storyId:2});
    expect(storySpineStore.getState().messages).toMatchObject([{role:"assistant", interfaceAction:true,
      content:"已保存「第二张」的修改。\n\n第 02 镜第 2 张已有候选待选。要先挑已有候选，还是自己看着办？"}]);
    expect(m.image).not.toHaveBeenCalled();
  } finally { utils.mockRestore(); storySpineStore.setState(before); }
});
it('closes during image submission, keeps the request alive and blocks a duplicate on reopen', async () => {
  let finishSave!: () => void;
  let finishSubmit!: (result: { status: string; pending: boolean }) => void;
  const prepare = vi.fn(() => new Promise<void>(resolve => { finishSave = resolve; }));
  m.image.mockImplementationOnce(() => new Promise(resolve => { finishSubmit = resolve; }));
  const props = { source: { id: 'dismiss-pending', text: '纸船', kind: 'image' as const },
    storyId: 1, chapterId: 2, prepare, onInsert: vi.fn(), onClose: vi.fn() };
  const render = () => { m.index = m.ref = 0; return nodes(BookModuleConvert(props)); };
  const generate = (tree: any[]) => tree.find(node => node.type === 'button' && String(node.props.children).startsWith('生成图片（'));
  generate(render()).props.onClick();
  render().find(node => node.type === Dialog).props.onOpenChange(false);
  expect(props.onClose).toHaveBeenCalledOnce();
  m.states = []; m.refs = [];
  expect(generate(render())).toBeUndefined();
  expect(m.image).not.toHaveBeenCalled();
  finishSave(); await settle();
  expect(m.image).toHaveBeenCalledOnce();
  finishSubmit({ status: 'error', pending: true }); await settle();
  expect(props.onInsert).not.toHaveBeenCalled();
  expect(m.refetch).toHaveBeenCalled();
});
it('offers two picture descriptions from the manuscript before rendering and saves the plan without ordering', async () => {
 const onPicturePlan = vi.fn().mockResolvedValue(undefined);
 const source = {id:'scene',shotOwner:'shot',kind:'image' as const,
   text:'画面：守门人站在桥上。再切到桥下的小船。',prompt:'守门人站在桥上。桥下的小船。'};
 const tree = nodes(BookModuleConvert({source,storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn(),onPicturePlan}));
 tree.find(node => node.type === 'button' && node.props.children === '把这几张加入本镜画面描述').props.onClick();
 await settle();
 expect(onPicturePlan).toHaveBeenCalledWith(['守门人站在桥上','桥下的小船。']);
 expect(m.image).not.toHaveBeenCalled();
});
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
  expect(model.reference).toBeUndefined();
  model.chooseImage(image.fingerprint); model=render();
  expect(model.reference).toMatchObject({source:11,imageId:7,sendThumbnail:false});
  expect(model.blocked).toBe(false);
  expect(render().reference?.sendThumbnail).toBe(false);
  m.refChoices.push({...image,imageId:9,fingerprint:"b".repeat(64),kind:"page"});
  expect(render().reference?.imageId).toBe(7);
  model=render("参考第3镜的图片。");
  expect(model).toMatchObject({source:3,keepLinkedScene:false});
  model.chooseSource("4"); expect(render()).toMatchObject({source:4,keepLinkedScene:false});
  model.chooseSource("none"); expect(render()).toMatchObject({reference:undefined,keepLinkedScene:true,blocked:false});
});
it("preselects continuity for a new viewpoint without uploading the complete frame",()=>{
 m.refChoices=[{imageId:2,kind:"page",fingerprint:"a".repeat(64),needsCopy:true}];
 const render=()=>{m.index=m.ref=0;return useBookRenderReference({storyId:1,chapterId:4,moduleId:"three"},true,"沿用02的色调，亮一点，从城墙里面看");};
 let model=render(); expect(model.use).toBe("continuity"); expect(model.blocked).toBe(false);
 expect(model.reference).toMatchObject({source:2,imageId:2,use:"continuity",sendThumbnail:false});
 model.chooseRole("style"); model=render(); expect(model.use).toBe("style"); expect(model.blocked).toBe(false);
});
it("requires choosing among warehouse candidates and never sends the selected thumbnail",()=>{
 const fingerprint="2".repeat(64);
 m.refChoices=[{imageId:2,kind:"candidate",fingerprint,needsCopy:true},{imageId:3,kind:"candidate",fingerprint:"3".repeat(64),needsCopy:true}];
 const render=()=>{m.index=m.ref=0; return useBookRenderReference({storyId:1,chapterId:4,moduleId:"three"},true,"沿用02的色调");};
 let model=render();
 expect(model.selected).toBeUndefined(); expect(model.blocked).toBe(true);
 model.chooseImage(fingerprint); model=render();
 expect(model.reference).toMatchObject({imageId:2,use:"style",sendThumbnail:false}); expect(model.blocked).toBe(false);
 model.chooseRole("scene"); model=render(); expect(model.blocked).toBe(false); expect(model.reference?.sendThumbnail).toBe(false);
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
it('explains an unavailable provider lookup and keeps the original recovery action', () => {
 const props=imgProps();
 m.task={id:'paid-task',status:'accepted',providerTaskId:'paid',error:IMAGE_RECEIPT_LOOKUP_UNAVAILABLE,candidates:[]};
 const tree=nodes(BookModuleConvert(props));
 expect(tree.some(node=>node.props?.role==='status' && node.props.children===IMAGE_RECEIPT_LOOKUP_UNAVAILABLE)).toBe(true);
 expect(tree.some(node=>node.type==='button' && node.props.children==='恢复上次生成')).toBe(true);
 expect(tree.some(node=>node.type==='button' && String(node.props.children).startsWith('生成图片（'))).toBe(false);
 expect(m.image).not.toHaveBeenCalled();
});
it("lets the author use a partial candidate while the same paid order is being retrieved",async()=>{
 const props={source:{id:"slot",kind:"image" as const,shotOwner:"shot",heading:"第 2 张",text:"纸船"},storyId:1,chapterId:2,prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn()};
 m.task={id:"accepted",status:"accepted",providerTaskId:"legnext:receipt",inserted:true,candidates:[
   {imageId:77,imageUrl:"/api/images/b.png",candidateIndex:1},{imageId:79,imageUrl:"/api/images/d.png",candidateIndex:3}]};
 const tree=nodes(BookModuleConvert(props));
 expect(tree.some(n=>n.props?.role==="status" && String(n.props.children).includes("2/4"))).toBe(true);
 expect(tree.some(n=>n.type==="img" && n.props.alt==="候选 4 · #79")).toBe(true);
 expect(tree.some(n=>n.type==="button" && String(n.props.children).startsWith("生成图片（"))).toBe(false);
 tree.find(n=>n.type==="button" && n.props["aria-label"]==="插入这张图片 · #79").props.onClick();
 await settle();
 expect(props.onInsert).toHaveBeenCalledWith("![图片](/api/images/d.png)");
 expect(m.image).not.toHaveBeenCalled();
});
it('reopens a days-old receipt with the recovery action and without restarting its progress clock', () => {
 const props=imgProps();
 m.task={id:'old-task',status:'accepted',providerTaskId:'old',createdAt:Date.now()-4*24*60*60*1000,candidates:[]};
 m.recover.mockResolvedValue({status:'error',pending:true});
 const tree=nodes(BookModuleConvert(props));
 expect(tree.some(node=>node.props?.role==='status' && String(node.props.children).includes('再次查询原任务'))).toBe(true);
 expect(tree.some(node=>node.type==='button' && node.props.children==='恢复上次生成')).toBe(true);
 expect(m.image).not.toHaveBeenCalled();
});
it("lets the author edit the next round's shot references while a previous order is pending", () => {
  const source = {id:"picture",kind:"image" as const,shotOwner:"shot",heading:"第 2 张",text:"雨后的院子。"};
  m.basis = {fingerprint:"basis",aspectRatio:"1:1",shotNumbers:[1],styleImageId:17,styleImageUrl:"/ink.png"};
  m.task = {id:"previous",status:"accepted",providerTaskId:"receipt",inserted:false,candidates:[]};
  const render = () => { m.index=m.ref=0; return nodes(BookModuleConvert({source,storyId:3,chapterId:2,prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn()})); };
  const tree=render();
  const picker=tree.find(n=>n.type===BookRoundImageReference);
  expect(picker.props.disabled).toBe(false);
  const remove=tree.find(n=>n.props["aria-label"]==="移除参考图 · 画风参考 #17");
  expect(remove.props.disabled).toBe(false);
  remove.props.onClick();
  picker.props.onSelect({imageId:23,imageUrl:"/rain.png",label:"仓库图片"});
  const changed=render();
  expect(changed.some(n=>n.props["aria-label"]==="移除参考图 · 仓库图片 #23")).toBe(true);
  expect(changed.some(n=>n.props["aria-label"]==="移除参考图 · 画风参考 #17")).toBe(false);
  expect(changed.some(n=>n.type==="button" && n.props.children==="恢复上次生成")).toBe(true);
  expect(changed.some(n=>n.type==="button" && /^生成.*算力/u.test(String(n.props.children)))).toBe(false);
  expect(m.image).not.toHaveBeenCalled();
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
 m.price.mockResolvedValue({quoteToken:'signed',estimatedCny:.04,renderContext:['台词与旁白：第一句','声音与配乐方向：风声压低']});
 const source={id:'a',text:'第一句',kind:'narration' as const,parts:[{id:'a',text:'第一句'},{id:'b',text:'第二句'}]};
 const tree=nodes(BookModuleConvert({source,storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()}));
 expect(tree.find(n=>n.props?.['aria-label']==='朗读原文').props.children).toBe('第一句\n\n第二句');
 tree.find(n=>n.type==='button'&&n.props.children==='查看朗读费用').props.onClick();await settle();
 expect(m.price).toHaveBeenCalledWith({storyId:1,chapterId:2,moduleId:'a',moduleIds:['a','b'],voiceGender:'female'});
 expect(m.music).not.toHaveBeenCalled();
 m.index=m.ref=0;const quoted=nodes(BookModuleConvert({source,storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()}));
 expect(quoted.some(n=>n.props?.['aria-label']==='渲染依据')).toBe(true);
 expect(JSON.stringify(quoted)).toContain('声音与配乐方向：风声压低');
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

it.each([true, false])("quotes the pinned Legnext request with the selected identity (%s)", async selected => {
  const props = imgProps();
  m.basis = {fingerprint:"book", shotNumbers:[], aspectRatio:"1:1", legnextAvailable:true, relatedPictures:[],
    characterPicture:{imageId:71,imageUrl:"/api/images/actor.png"}};
  m.image.mockResolvedValue({status:"ok",candidates:[{imageUrl:"/test.jpg"}]});
  const render = () => { m.ref = m.index = 0; return nodes(BookModuleConvert(props)); };
  let tree = render();
  expect(tree.find(n => n.props?.["aria-label"] === "图片生成方式").props.value).toBe("legnext");
  if (!selected) {
    tree.find(n => n.type === "input" && n.props.type === "checkbox").props.onChange({target:{checked:false}});
    tree = render();
  }
  tree.find(n => n.type === "button" && String(n.props.children).startsWith("生成图片（")).props.onClick();
  await settle();
  expect(m.image).toHaveBeenCalledTimes(1);
  const request = m.image.mock.calls[0][0];
  expect(request.moduleTarget.mjGateways).toBe("legnext-only");
  expect(request.moduleTarget.useCharacterReference).toBe(selected ? true : undefined);
  expect(request.costConfirmation.estimatedCny).toBe(selected ? 1.08 : 0.68);
});
it("sends exactly the selected cast member to Legnext when two adopted portraits appear together", async()=>{
  const props=imgProps();
  const people=[{name:"船工",imageId:71,imageUrl:"/api/a.png"},{name:"领航员",imageId:72,imageUrl:"/api/b.png"}];
  m.basis={stableShotId:"",shotNumbers:[1],fingerprint:"v".repeat(64),legnextAvailable:true,
    characterPicture:people[0],characterPictures:people};
  m.image.mockResolvedValue({status:"ok",candidates:[{imageUrl:"/test.jpg"}]});
  const render=()=>{m.ref=m.index=0;return nodes(BookModuleConvert(props));};
  let tree=render();
  const choice=tree.find(n=>n.type==="select" && n.props.value===71);
  choice.props.onChange({target:{value:"72"}});
  tree=render();
  expect(tree.find(n=>n.type==="img" && n.props.alt==="人物参考").props.src).toBe("/api/b.png");
  tree.find(n=>n.type==="button" && String(n.props.children).startsWith("生成图片（")).props.onClick();
  await settle();
  expect(m.image.mock.calls[0][0].moduleTarget).toMatchObject({characterImageId:72,useCharacterReference:true,mjGateways:"legnext-only"});
});
it.each([
  {provider:"midjourney", omit:false},
  {provider:"gpt-image", omit:false},
  {provider:"gpt-image", omit:true},
])("submits the portraits checked in the book dialog ($provider, omit first: $omit)", async ({provider,omit}) => {
  const props = imgProps();
  const people = [{name:"船工",imageId:71,imageUrl:"/a.png"}, {name:"领航员",imageId:72,imageUrl:"/b.png"}];
  m.basis = {fingerprint:"b".repeat(64), shotNumbers:[1], aspectRatio:"1:1", legnextAvailable:true,
    relatedPictures:[], characterPicture:people[0], characterPictures:people};
  m.image.mockResolvedValue({status:"ok", imageUrl:"/candidate.png"});
  const render = () => { m.index=m.ref=0; return nodes(BookModuleConvert(props)); };
  render().find(n => n.props?.["aria-label"] === "图片生成方式").props.onChange({target:{value:provider}});
  let tree = render();
  const checks = tree.filter(n => n.type==="input" && n.props.type==="checkbox");
  expect(checks.map(n=>n.props.checked)).toEqual(provider==="midjourney" ? [true] : [true,true]);
  if (omit) {
    checks[0].props.onChange({target:{checked:false}});
    tree = render();
  }
  tree.find(n=>n.type==="button" && String(n.props.children).startsWith("生成图片（")).props.onClick();
  await settle();
  expect(m.image).toHaveBeenCalledOnce();
  const request = m.image.mock.calls[0][0];
  expect(request.imageProvider).toBe(provider);
  expect(request.moduleTarget).toMatchObject(provider==="midjourney"
    ? {mjGateways:"legnext-and-302",characterImageId:71,useCharacterReference:true}
    : {gptCharacterImageIds:omit ? [72] : [71,72]});
  expect(request.costConfirmation.estimatedCny).toBe(provider==="midjourney" ? 1.08 : 1.43);
});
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

it.each([false, true])('opens a signed-in picture slot with the latest thumbnails and keeps adoption manual (source changed: %s)', (sourceChanged) => {
  const before = storySpineStore.getState();
  storySpineStore.setState({ activeStoryId: 1, accountId: 4 });
  try {
    const props = imgProps();
    const source = { ...props.source, shotOwner: 'shot', pictureModuleId: 'frame', heading: '第 2 张' };
    const candidates = [41, 42, 43, 44].map(imageId => ({ imageId, imageUrl: '/api/images/' + imageId + '.png' }));
    m.task = { id: 'round', status: 'succeeded', sourceChanged, inserted: false, candidates };
    const tree = nodes(BookModuleConvert({ ...props, source }));
    expect(tree.filter(n => n.type === 'img').map(n => n.props.src)).toEqual(candidates.map(c => c.imageUrl));
    expect(tree.some(n => n.type === 'button' && n.props['aria-label']?.includes('#44'))).toBe(!sourceChanged);
    expect(props.onInsert).not.toHaveBeenCalled();
    expect(m.image).not.toHaveBeenCalled();
  } finally { storySpineStore.setState(before); }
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

it('preselects the current style thumbnail, respects opting out, and sends it only on confirmation',async()=>{
 const props=imgProps();
 m.basis={fingerprint:'owned',needsCopy:true,shotNumbers:[8],aspectRatio:'16:9',styleName:'Ink',styleImageId:19};
 m.task={id:'old',status:'succeeded',sourceChanged:false,inserted:false,candidates:[{imageUrl:'/api/images/old.png'}]};
 const draw=(tree:any[])=>tree.find(n=>n.type==='button'&&String(n.props.children).includes('再生成四张'));
 const checkbox=(tree:any[])=>tree.find(n=>n.type==='input'&&n.props.type==='checkbox');
 let tree=nodes(BookModuleConvert(props));
 expect(checkbox(tree).props.checked).toBe(true);
 expect(draw(tree).props.disabled).toBe(false);
 expect(m.image).not.toHaveBeenCalled();
 checkbox(tree).props.onChange({target:{checked:false}});
 m.index=m.ref=0;tree=nodes(BookModuleConvert(props));
 expect(checkbox(tree).props.checked).toBe(false);expect(draw(tree).props.disabled).toBe(true);
 expect(m.image).not.toHaveBeenCalled();
 checkbox(tree).props.onChange({target:{checked:true}});
 m.index=m.ref=0;tree=nodes(BookModuleConvert(props));expect(draw(tree).props.disabled).toBe(false);
 m.image.mockResolvedValue({status:'ok',candidates:[{imageUrl:'/api/images/new.png'}]});
 draw(tree).props.onClick();await settle();
 expect(m.image).toHaveBeenCalledOnce();
 expect(m.image).toHaveBeenCalledWith(expect.objectContaining({ moduleTarget:expect.objectContaining({followReceipt:true,basisHash:'owned',allowPublicHosting:true,copyImageId:19,previousTaskId:'old'}) }));
 expect(props.onInsert).not.toHaveBeenCalled();
});

it.each([false,true])('sends the adopted picture for style alongside the inherited scene unless manually removed (%s)', async removeStyle => {
  const source = {id:"frame", kind:"image" as const, shotOwner:"shot", heading:"第 4 张",text:"她抬起头。",prompt:"她抬起头。"};
  m.basis = {fingerprint:"basis", aspectRatio:"1:1", shotNumbers:[1], styleImageId:19, needsCopy:true, legnextAvailable:true,
    characterPictures:[{name:"来客",source:"identity",imageId:21,imageUrl:"/person.png"}],
    frameParameters:{sourceImageId:50},priorOrder:{provider:"midjourney",gateway:"legnext",sameShot:true,hasReceipt:true, imageId:50,
      relatedImageIds:[],continuityImageIds:[],omitFilmStyleImage:true,scenes:[{imageId:25,imageUrl:"/scene",label:"原单场景"}],
      grades:[{algorithm:"book-palette-continuity-v1",refs:[9,12,15]}]},
    adoptedStyleImageId:50, adoptedExamples:[{imageId:50,palette:"#725126"}], relatedPictures:[],
    continuityPictures:[{imageId:24,imageUrl:"/older",sourceTitle:"此前插图"},{imageId:50,imageUrl:"/adopted",sourceTitle:"本镜已采用画面",use:"笔触、材质和色调"}]};
  m.image.mockResolvedValueOnce({status:"error",pending:true});
  const render=()=>{m.index=m.ref=0;return nodes(BookModuleConvert({source,storyId:3,chapterId:2,prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn()}));};
  const remove=render().find(n=>n.type==="button" && n.props["aria-label"]?.startsWith("移除参考图") && n.props["aria-label"].includes("#50"));
  expect(remove).toBeDefined();
  if(removeStyle) remove.props.onClick();
  render().find(n=>n.type==="button" && String(n.props.children).startsWith("生成 4 张")).props.onClick();
  await settle();
  const [order]=m.image.mock.calls[0];
  expect(order).toMatchObject({autoSelect:false,imageProvider:"midjourney",moduleTarget:{mjGateways:"legnext-only",sceneReferenceImageIds:[25],omitFilmStyleImage:true}});
  expect(order.moduleTarget.continuityImageIds ?? []).toEqual(removeStyle ? [] : [50]);
  for(const key of ["characterImageId","relatedImageIds","copyImageId"])
    expect(order.moduleTarget).not.toHaveProperty(key);
});

it.each(["midjourney", "gpt-image"])("adds the chat prop to a previous order alongside its scene, costume and style (%s)", async provider => {
  const source = { id: "frame", kind: "image" as const, shotOwner: "shot", heading: "第 2 张", text: "馆员托住画轴。", prompt: "馆员托住画轴。" };
  const ref = (id: number, autoUse: string) => ({ imageId: id, imageUrl: "/ref" + id, sourceTitle: "道具库", kind: "content", use: "外观", autoUse });
  m.basis = {
    fingerprint: "basis", aspectRatio: "1:1", shotNumbers: [1], inheritedWallDetailId: 25,
    shotPropImageId: 8, matchedReferenceIds: [8,7], relatedPictures: [ref(8,"object"),ref(7,"outfit")],
    adoptedStyleImageId: 50, continuityPictures: [{imageId:50,imageUrl:"/style",sourceTitle:"已采用图",use:"画风"}],
    composition: {visible:["画轴","吊带"],relations:[],evidence:[],receiving:{cargo:"画轴",instrument:"吊带",support:{focus:"load",singleReceiver:true,handCount:2}}},
    priorOrder: {provider, sameShot:true, hasReceipt:true, relatedImageIds:[7], continuityImageIds:[50],
      omitFilmStyleImage:true, scenes:[{imageId:25,imageUrl:"/scene",label:"场景"}]},
  };
  m.image.mockResolvedValueOnce({status:"error",pending:true});
  const tree = nodes(BookModuleConvert({source,storyId:3,chapterId:2,prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn()}));
  expect(tree.some(n => String(n.props?.["aria-label"]).includes("自动物件") && n.props["aria-label"].endsWith("#8"))).toBe(true);
  tree.find(n => n.type === "button" && /^生成 [14] 张/u.test(String(n.props.children))).props.onClick();
  await settle();
  const [order] = m.image.mock.calls[0];
  expect(order).toMatchObject({imageProvider:provider,autoSelect:false,moduleTarget:{relatedImageIds:[7,8],sceneReferenceImageIds:[25],continuityImageIds:[50]}});
  expect(order.moduleTarget.gptSupportSketch).toBeUndefined();
});

it("lets a failed picture use the same V7 order on 302 from the book", async () => {
  const source = {id:"frame",kind:"image" as const,shotOwner:"shot",heading:"第 3 张",text:"箱子下落。",prompt:"箱子下落。"};
  const scene={imageId:25,imageUrl:"/scene",label:"原单场景"};
  m.basis={fingerprint:"basis",aspectRatio:"1:1",inheritedWallDetailId:25,shotNumbers:[1],legnextAvailable:true,mj302Available:true,
    priorOrder:{provider:"midjourney",gateway:"legnext",sameShot:true,hasReceipt:true,scenes:[scene],relatedImageIds:[],continuityImageIds:[]}};
  m.task={id:"declined",status:"failed",candidates:[],error:"HTTP 402"};
  const render=()=>{m.index=m.ref=0;return nodes(BookModuleConvert({source,storyId:3,chapterId:2,prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn()}));};
  render().find(n=>n.type==="select" && n.props["aria-label"]==="图片生成方式").props.onChange({target:{value:"302"}});
  expect(m.image).not.toHaveBeenCalled();
  m.image.mockResolvedValueOnce({status:"error",pending:true});
  render().find(n=>n.type==="button" && String(n.props.children).startsWith("生成 4 张")).props.onClick();
  await settle();
  expect(m.image).toHaveBeenCalledTimes(1);
  expect(m.image.mock.calls[0][0]).toMatchObject({imageProvider:"midjourney",autoSelect:false,
    costConfirmation:{estimatedCny:0.68},moduleTarget:{mjGateways:"302-only",sceneReferenceImageIds:[25],sceneDetailImageId:25}});
});

it.each([false,true])('only crops a carried-over backdrop while keeping a freshly selected scene whole (%s)', async reselect => {
  const source = {id:"frame",kind:"image" as const,shotOwner:"shot",heading:"第 2 张",text:"墙边接箱。",prompt:"墙边接箱。"};
  const scene = {imageId:25,imageUrl:"/scene",label:"原单场景"};
  m.basis = {fingerprint:"basis",aspectRatio:"1:1",inheritedWallDetailId:25,shotNumbers:[1],legnextAvailable:true,
    priorOrder:{provider:"midjourney",sameShot:true,hasReceipt:true,scenes:[scene],relatedImageIds:[],continuityImageIds:[]}};
  const render = () => {m.index=m.ref=0;return nodes(BookModuleConvert({source,storyId:3,chapterId:2,prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn()}));};
  expect(render().some(n=>n.type==="figcaption" && String(n.props.children).includes("优先取墙面局部"))).toBe(true);
  if(reselect) {
    render().find(n=>n.type===BookRoundImageReference).props.onRemove(25);
    render().find(n=>n.type===BookRoundImageReference).props.onSelect(scene);
  }
  m.image.mockResolvedValueOnce({status:"error",pending:true});
  render().find(n=>n.type==="button" && String(n.props.children).startsWith("生成 4 张")).props.onClick();
  await settle();
  expect(m.image.mock.calls[0][0].moduleTarget.sceneDetailImageId).toBe(reselect ? undefined : 25);
  expect(m.image.mock.calls[0][0].moduleTarget.sceneReferenceImageIds).toEqual([25]);
});

it('removes selected warehouse, character and film style images from the same shot reference panel and order', async () => {
  const source = {id:"frame",kind:"image" as const,shotOwner:"shot",heading:"第 1 张",text:"城外。",prompt:"城外。"};
  m.basis = {fingerprint:"basis",aspectRatio:"1:1",shotNumbers:[3],styleImageId:19,styleImageUrl:"/style.png",needsCopy:true,
    legnextAvailable:true,characterPictures:[{name:"黄甫俊",source:"identity",imageId:21,imageUrl:"/person.png"}]};
  const props = {source,storyId:3,chapterId:2,prepare:vi.fn(),onClose:vi.fn(),onInsert:vi.fn()};
  const render = () => { m.index=m.ref=0; return nodes(BookModuleConvert(props)); };
  const remove = (tree: ReturnType<typeof render>, id: number) => tree.find(n => n.type === "button" &&
    n.props["aria-label"]?.startsWith("移除参考图") && n.props["aria-label"].endsWith(`#${id}`));
  const panel = render().filter(n => n.type === "section" && n.props["aria-label"] === "镜头参考图");
  expect(panel).toHaveLength(1);
  const picker = nodes(panel[0]).find(n => n.type === BookRoundImageReference);
  for (const id of [27,23,25,27]) picker.props.onSelect({imageId:id,imageUrl:`/warehouse-${id}.png`,label:"仓库图片"});
  for (const id of [23,21,19]) {
    remove(render(),id).props.onClick();
    expect(remove(render(),id)).toBeUndefined();
  }
  expect(m.image).not.toHaveBeenCalled();
  m.image.mockResolvedValueOnce({status:"error",pending:true});
  const generate = render().find(n => n.type === "button" && String(n.props.children).startsWith("生成 4 张"));
  expect(generate.props.disabled).toBeFalsy();
  generate.props.onClick();
  await settle();
  const target = m.image.mock.calls[0][0].moduleTarget;
  expect(target).toMatchObject({basisHash:"basis",omitFilmStyleImage:true,sceneReferenceImageIds:[27,25]});
  for (const key of ["sceneReferenceImageId","reference","characterImageId","useCharacterReference","allowPublicHosting","copyImageId"])
    expect(target).not.toHaveProperty(key);
});

it.each(["automatic","manual scene","omit outfit","adopted palette"])("submits the visible scene and clothing once with %s selection",async(mode)=>{
  const source={id:"frame",kind:"image" as const,shotOwner:"shot",heading:"第 2 张",text:"墙下的人。",prompt:"墙下的人。"};
  const picture=(id:number,autoUse:"outfit"|"scene")=>({imageId:id,imageUrl:"/ref"+id,kind:"content",sourceTitle:"前镜",use:"外观",autoUse});
  const outfit=picture(7,"outfit"),scene=picture(8,"scene");
  m.basis={fingerprint:"matched",aspectRatio:"1:1",shotNumbers:[7],relatedPictures:[outfit,scene],matchedReferenceIds:[8,7],continuityPictures:[outfit,scene]};
  if (mode==="adopted palette") m.basis.adoptedExamples=[{imageId:8,palette:"#123456"}];
  const props={source,storyId:1,chapterId:2,prepare:vi.fn(),onInsert:vi.fn(),onClose:vi.fn()};
  const render=()=>{m.index=m.ref=0;return nodes(BookModuleConvert(props));};
  const remove=(id:number)=>render().find(n=>n.type==="button" && n.props["aria-label"]?.startsWith("移除参考图") && n.props["aria-label"].endsWith("#"+id));
  expect(remove(7).props["aria-label"]).toContain("自动服饰");
  if (mode==="adopted palette") expect(remove(8).props["aria-label"]).toContain("前镜");
  else expect(remove(8).props["aria-label"]).toContain("自动场景");
  if(mode==="omit outfit") {remove(7).props.onClick();expect(remove(7)).toBeUndefined();}
  if(mode==="manual scene") {
    render().find(n=>n.type===BookRoundImageReference).props.onSelect({imageId:20,imageUrl:"/replacement",label:"本轮场景"});
    expect(remove(8)).toBeUndefined();
    expect(remove(7)).toBeTruthy();
  }
  m.image.mockResolvedValueOnce({status:"error",pending:true});
  render().find(n=>n.type==="button" && String(n.props.children).startsWith("生成 4 张")).props.onClick();
  await settle();
  const order=m.image.mock.calls[0][0].moduleTarget;
  expect(order.relatedImageIds).toEqual(mode==="automatic" ? [8,7] : mode==="omit outfit" ? [8] : [7]);
  if (mode==="adopted palette") expect(order.continuityImageIds).toEqual([8]);
  else expect(order.continuityImageIds).toBeUndefined();
  if(mode==="manual scene") expect(order.sceneReferenceImageIds).toEqual([20]);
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
 draw(tree).props.onClick();await settle();
 m.index=m.ref=0;tree=nodes(BookModuleConvert(props));
 expect(alertText(tree)).toContain('无法读取');
 expect(alertText(tree)).not.toContain('暂勿重复提交');
 expect(draw(tree)).toBeTruthy();
 expect(tree.find(n=>n.type==='input'&&n.props.type==='checkbox').props.checked).toBe(true);
 expect(draw(tree).props.disabled).toBe(false);
});
