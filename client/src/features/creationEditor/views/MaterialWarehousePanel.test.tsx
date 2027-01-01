vi.mock('@/lib/trpc', () => ({ trpc: {
  useQueries: () => [],
  useUtils: () => ({}),
  bookMedia: { compositionHistory: { useQuery: () => ({data:[]}) } },
  bookVideo: { renderPlacements: { useQuery: () => ({data:undefined}) }, confirmRender: { useMutation: () => ({}) } },
  creationAgent: { chatFrameReferences: { useMutation: () => ({ mutateAsync: vi.fn() }) }, adviseStoryImages: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) }, applyImageAdvice: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) } },
  storyAgent: { chatImageRevisions: { useQuery: () => ({ data: [] }) }, warehouseImageAttempts: { useQuery: () => ({ data: [] }) }, directorAdvice: { useQuery: () => ({ data: [] }) } },
  timelineMedia: { audioAssetLibrary: { useQuery: () => ({ data: [] }) } },
} }));
vi.mock('../visualAssets/ArtSystemLibrary', () => ({ default: () => null }));
vi.mock('../visualAssets/VisualAssetLibrary', () => ({ default: () => null }));
vi.mock('@/features/storyAgent/views/ArtPreviewGallery', () => ({ ArtPreviewGallery: () => null }));
vi.mock('./OneClickEditAssistant', () => ({ default: () => null }));
import React from 'react';
import type { WarehouseRenderJob } from '../warehouseRenderActivity';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  videos: undefined as unknown[] | undefined,
  select: vi.fn(),
  assign: vi.fn().mockResolvedValue(undefined),
  editorShots: [] as Array<{ shotNo: number; stableShotId: string; shotIdentity?: string }>,
  images: undefined as Array<{ id: number; storyId: number; imageUrl: string; shotIdentity?: string | null; assignment?: string; createdAt?: string }> | undefined,
}));
const timeline = vi.hoisted(() => ({
  rows: [] as Array<{ item: { stableShotId: string }; startFrame: number; endFrame: number }>,
  overlays: [] as Array<{ endFrame: number }>,
  shots: [] as unknown[],
  pending: false,
  insert: vi.fn(),
  reuse: vi.fn(),
  discard: vi.fn(),
  commitUndo: vi.fn(),
  focus: vi.fn(),
}));
vi.mock('@/features/storyAgent/StoryAgentContext', () => ({ useStoryAgentActions: () => ({ setActiveSelection: mock.select }) }));
vi.mock('@/features/storyAgent/timelineFeedbackLocation', () => ({ focusTimelineVideoAt: timeline.focus }));
vi.mock('../CreationEditorContext', () => ({ useCreationEditor: () => ({
  activeStoryId: 7, shots: mock.editorShots, selectedShot: null, selectedShotNo: null,
  timelineShotIds: [],
  materialState: { storyId: 7, shots: timeline.shots, unassignedImages: [], unassignedVideoTakes:mock.videos, warehouseImages: mock.images ?? [{ id: 19, storyId: 7, imageUrl: '/api/images/test.png', prompt: '虚构测试图' }] },
  timelineLayoutRows: timeline.rows, timelineOverlays: timeline.overlays, timelineWritePending: timeline.pending,
  insertTimelineShotAt: timeline.insert, reuseVideoTake: timeline.reuse, discardPersistedShot: timeline.discard,
  commitInsertedTimelineShotUndo: timeline.commitUndo,
  assignStoryImageToShot: mock.assign,
  promoteStoryImage: vi.fn(),
}) }));
import MaterialWarehousePanel from './MaterialWarehousePanel';
import { chatImageRefsStore } from '@/features/storyAgent/chatImageRefsStore';

beforeEach(() => { mock.images = undefined; mock.videos = undefined; mock.editorShots = []; mock.assign.mockClear(); vi.stubGlobal('React', React); chatImageRefsStore.getState().scopeToStory(7); chatImageRefsStore.getState().clear(); mock.select.mockClear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); chatImageRefsStore.getState().clear(); });

beforeEach(() => {
  timeline.rows = [];
  timeline.overlays = [];
  timeline.shots = [];
  timeline.pending = false;
  timeline.insert.mockReset().mockResolvedValue({ stableShotId: 'new-clip' });
  timeline.reuse.mockReset().mockResolvedValue({ takeId: 1702 });
  timeline.discard.mockReset().mockResolvedValue(undefined);
  timeline.commitUndo.mockReset();
  timeline.focus.mockReset().mockReturnValue(true);
});

function draw(videoActions: boolean, insertIntoLayout = false) {
  const close = vi.fn();
  let select: (() => void) | undefined;
  let preview: (() => void) | undefined;
  let hover: ((event: { pointerType: string; currentTarget: { isConnected: boolean } }) => void) | undefined;
  let edit: ((event: {preventDefault: () => void}) => void) | undefined;
  const create = React.createElement;
  vi.spyOn(React, 'createElement').mockImplementation(((type: any, props: any, ...children: any[]) => {
    if (type === 'button' && props?.['aria-label'] === '使用图片 19') select = props.onClick;
    if (type === 'button' && props?.['aria-label'] === '预览图片 19') { preview = props.onClick; hover = props.onPointerEnter; }
    if (type === 'button' && props?.['aria-label'] === '编辑图片 / Edit image 19') edit = props.onClick;
    return create(type, props, ...children);
  }) as typeof React.createElement);
  const html = renderToStaticMarkup(<MaterialWarehousePanel variant="drawer" videoActions={videoActions} insertIntoLayout={insertIntoLayout} onClose={close} />);
  return { html, close, select: () => select!(), edit: () => edit!({preventDefault: vi.fn()}), preview: () => preview!(),
    hover: () => hover!({ pointerType: "mouse", currentTarget: { isConnected: false } }) };
}

it("shows the pending book render under its picture and gives existing candidates their archive time",()=>{
  const chapter={id:21,blocks:{body:"车站\n画面：屋里。",writingStyle:[
    {id:"shot",format:"shot" as const,parentId:null,collapsed:false,lineCount:1},
    {id:"cue",format:"text" as const,parentId:"shot",collapsed:false,lineCount:1}]}};
  mock.images=[{id:19,storyId:7,imageUrl:"/19.png",createdAt:"2026-12-02T07:14:57Z"}];
  const book={edition:"working",trial:false,loading:false,chapters:[chapter],liveChapters:[chapter],
    livePictures:[{chapterId:21,moduleId:"shot",title:"车站",revision:2,videoShotId:undefined,timelineVersion:undefined,
      durationFrames:undefined,picture:"屋里。",pageUrl:"",currentUrl:"",hasVideo:false,placements:[],
      plan:[{number:1,moduleId:"cue",url:undefined,adopted:false,hasCandidates:true}],
      choices:[{id:19,url:"/19.png",name:"#19",status:"candidate" as const,sourceModuleIds:["cue"]}]}]};
  const job={id:"mine",kind:"image" as const,state:"rendering" as const,storyId:7,startedAt:1,bookPicture:{chapterId:21,moduleId:"cue"}};
  const html=renderToStaticMarkup(<MaterialWarehousePanel variant="drawer" videoActions={false} bookWarehouse={book}
    renderJobs={[job,{...job,id:"other-picture",bookPicture:{chapterId:21,moduleId:"other"}},{...job,id:"other-story",storyId:8}]}/>);
  expect(html.match(/data-render-state="rendering"/g)).toHaveLength(1);
  expect(html).toContain("第 1 张 · 生成中");
  expect(html).toContain("入库时间");
});

it('keeps dated failures in history while showing saved images, current failures and pending jobs', () => {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const base: WarehouseRenderJob = { id: 'old', kind: 'image', storyId: 7, startedAt: midnight - 1, state: 'failed', error: '旧失败' };
  const jobs: WarehouseRenderJob[] = [base,
    { ...base, id: 'today', startedAt: midnight, error: '今天失败' },
    { ...base, id: 'pending', state: 'rendering' },
    { ...base, id: 'unknown', state: 'unknown' },
    { ...base, id: 'foreign', storyId: 8, error: '其他作品' }];
  const html = renderToStaticMarkup(<MaterialWarehousePanel variant="drawer" videoActions={false} renderJobs={jobs} />);
  const history = html.match(/<details\b[^>]*>[\s\S]*?<\/details>/)?.[0];
  expect(history).toBeDefined();
  expect(history).not.toMatch(/<details[^>]*\bopen\b/);
  expect(history).toContain('以往的生成失败记录（1）');
  expect(history).toContain(new Date(base.startedAt).toISOString());
  expect(history).toContain('旧失败');
  expect(history).toContain('反馈问题');
  const current = html.replace(history!, '');
  expect(current).not.toContain('旧失败');
  expect(current).toContain('今天失败');
  expect(current).toContain('data-render-state="rendering"');
  expect(current).toContain('缺少任务编号');
  expect(current).toContain('预览图片 19');
  expect(html).not.toContain('其他作品');
});

it('collapses all failed render jobs in video editing warehouse so succeeded media stay first', () => {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const jobs: WarehouseRenderJob[] = [
    { id: 'f1', kind: 'image', storyId: 7, startedAt: midnight + 1000, state: 'failed', error: '今日失败1' },
    { id: 'f2', kind: 'video', storyId: 7, startedAt: midnight + 2000, state: 'failed', error: '今日失败2' },
    { id: 'r1', kind: 'image', storyId: 7, startedAt: midnight + 3000, state: 'rendering' },
  ];
  const html = renderToStaticMarkup(<MaterialWarehousePanel variant="drawer" videoActions={true} renderJobs={jobs} />);
  const history = html.match(/<details\b[^>]*>[\s\S]*?<\/details>/)?.[0];
  expect(history).toBeDefined();
  expect(history).not.toMatch(/<details[^>]*\bopen\b/);
  expect(history).toContain('以往的生成失败记录（2）');
  expect(history).toContain('今日失败1');
  expect(history).toContain('今日失败2');
  const current = html.replace(history!, '');
  expect(current).not.toContain('今日失败1');
  expect(current).not.toContain('今日失败2');
  expect(current).toContain('data-render-state="rendering"');
});

it('puts newest images at the left, with missing dates last and stable ties', () => {
  mock.images = [
    {id:19,storyId:7,imageUrl:'/old.png',createdAt:'2026-11-10T00:00:00Z'},
    {id:21,storyId:7,imageUrl:'/unknown.png'},
    {id:22,storyId:7,imageUrl:'/latest.png',createdAt:'2026-11-15T00:00:00Z'},
    {id:20,storyId:7,imageUrl:'/same-time.png',createdAt:'2026-11-15T00:00:00Z'},
  ];
  const {html}=draw(false);
  expect(html.indexOf('预览图片 22')).toBeLessThan(html.indexOf('预览图片 20'));
  expect(html.indexOf('预览图片 20')).toBeLessThan(html.indexOf('预览图片 19'));
  expect(html.indexOf('预览图片 19')).toBeLessThan(html.indexOf('预览图片 21'));
  expect(chatImageRefsStore.getState().refs).toEqual([]);
});

it('uses the existing warehouse in book/image views and adds the chosen image to chat without changing the writing target', () => {
  const view = draw(false);
  expect(view.html).toContain('素材仓库悬浮窗');
  expect(view.html).toContain('预览图片 19');
  expect(view.html).not.toContain('绑定到当前镜头');
  view.select(); view.select();
  expect(chatImageRefsStore.getState().refs).toMatchObject([{ imageId: 19, imageUrl: '/api/images/test.png' }]);
  expect(chatImageRefsStore.getState().refs).toHaveLength(1);
  expect(mock.select).not.toHaveBeenCalled();
});

it('previewing an image does not insert it or change the writing selection', () => {
  const dispatchEvent=vi.fn(); vi.stubGlobal('window',{dispatchEvent});
  const view=draw(false,true);
  view.preview();
  expect(dispatchEvent).not.toHaveBeenCalled();
  expect(mock.select).not.toHaveBeenCalled();
  expect(chatImageRefsStore.getState().refs).toEqual([]);
});

it('preserves video selection and shot binding when opened from video', () => {
  const dispatchEvent=vi.fn(); vi.stubGlobal('window',{dispatchEvent});
  const view = draw(true);
  expect(view.html).toContain('绑定到当前镜头');
  view.edit();
  expect(view.close).not.toHaveBeenCalled();
  expect(mock.select).toHaveBeenCalledWith(expect.objectContaining({ imageId: 19, storyId: 7 }));
  expect(chatImageRefsStore.getState().refs).toEqual([]);
  expect(dispatchEvent.mock.calls[0][0].detail).toEqual({ kind: 'clear', storyId: 7 });
  expect(dispatchEvent.mock.calls[1][0].type).toBe('dt:open-creation-chat');
  expect(dispatchEvent.mock.calls[1][0].detail).toMatchObject({ preserveSelection: true, focusComposer: true, imageId: 19, storyId: 7 });
  expect(view.html).not.toContain('使用图片 19');
});

it('requests insertion into the current layout using only story and image identity', () => {
  const dispatchEvent = vi.fn((event: Event) => { event.preventDefault(); return false; });
  vi.stubGlobal('window', { dispatchEvent });
  const view = draw(false, true);
  expect(view.html).toContain('data-testid="image-ref-toggle-19"');
  expect(view.html).toContain("加入对话");
  view.select();
  const event = dispatchEvent.mock.calls[0][0] as CustomEvent;
  expect(event.type).toBe('dt:insert-warehouse-image');
  expect(event.detail).toEqual({ storyId: 7, imageId: 19 });
  expect(chatImageRefsStore.getState().refs).toEqual([]);
});

it('hover previews without inserting or replacing the thumbnail grid', () => {
  const dispatchEvent=vi.fn(); vi.stubGlobal('window',{dispatchEvent});
  const view=draw(false,true);
  view.hover();
  expect(dispatchEvent).not.toHaveBeenCalled();
  expect(view.html).toContain('84px');
  expect(view.html).toContain('flex-nowrap');
  expect(view.html).toContain('overflow-x-auto');
  expect(view.html).not.toContain('grid-cols-');
  expect(view.html).not.toContain('← 全部图片');
  expect(chatImageRefsStore.getState().refs).toEqual([]);
});

it("puts the completed take first and exposes it as a draggable video in the placement flow", () => {
  mock.videos=[{id:1700,storyId:7,stableShotId:"book:21:example",status:"available",videoUrl:"/1700.mp4",durationSec:8,createdAt:"2026-12-02"},
    {id:1701,storyId:7,stableShotId:"another-shot",status:"available",videoUrl:"/1701.mp4",createdAt:"2026-12-03"}];
  const html=renderToStaticMarkup(<MaterialWarehousePanel variant="drawer" videoActions focus={{groupId:null,tab:"videos",takeId:1700}}/>);
  expect(html.indexOf('aria-label="Take 1700"')).toBeGreaterThan(-1);
  expect(html.indexOf('aria-label="Take 1700"')).toBeLessThan(html.indexOf('aria-label="Take 1701"'));
  expect(html).toContain('aria-label="Take 1700" draggable="true"');
  const instruction = '把高亮的视频拖到下方视频轨的目标位置。放下后可以播放或修剪片段。';
  expect(html).toContain('role="status" aria-label="放入剪辑线的下一步"');
  expect(html).toContain(instruction);
  expect(html).toContain('right:16px;top:84px');
  expect(html.indexOf(instruction)).toBeLessThan(html.indexOf('aria-label="Take 1700"'));
});

it("gives placement feedback when the requested video cannot be dragged", () => {
  mock.videos = [{id:1700,storyId:7,stableShotId:"book:21:example",status:"failed",videoUrl:null}];
  const drawer = (takeId?: number) => renderToStaticMarkup(
    <MaterialWarehousePanel variant="drawer" focus={{groupId:null,tab:"videos",takeId}}/>
  );
  expect(drawer(1700)).toContain("这条视频暂时无法拖入剪辑线。可以回到聊聊查看生成回执。");
  expect(drawer(1701)).toContain("仓库里暂时找不到这条视频。可以回到聊聊查看生成回执。");
  expect(drawer()).not.toContain("放入剪辑线的下一步");
});

function drawPlacement() {
  mock.videos = [{ id: 1700, storyId: 7, stableShotId: 'source', status: 'available', videoUrl: '/1700.mp4', durationSec: 8 }];
  const buttons = new Map<string, () => void | Promise<void>>();
  const close = vi.fn();
  const create = React.createElement;
  vi.spyOn(React, 'createElement').mockImplementation(((type: any, props: any, ...children: any[]) => {
    if (type === 'button' && typeof children[0] === 'string') buttons.set(children[0], props.onClick);
    return create(type, props, ...children);
  }) as typeof React.createElement);
  const html = renderToStaticMarkup(
    <MaterialWarehousePanel variant="drawer" videoActions focus={{ groupId: null, tab: 'videos', takeId: 1700 }} onClose={close} />
  );
  return { buttons, html, close };
}

it('appends the focused take after the last visual clip and records one undo', async () => {
  timeline.rows = [{ item: { stableShotId: 'existing' }, startFrame: 0, endFrame: 90 }];
  timeline.overlays = [{ endFrame: 120 }];
  const { buttons } = drawPlacement();
  const append = buttons.get('加到视频轨末尾')!;
  await Promise.all([append(), append()]);
  expect(timeline.commitUndo).toHaveBeenCalledWith('new-clip');
  expect(timeline.insert).toHaveBeenCalledTimes(1);
  expect(timeline.insert).toHaveBeenCalledWith({ timelineFrame: 120, visualLayer: 0 });
  expect(timeline.reuse).toHaveBeenCalledTimes(1);
  expect(timeline.reuse).toHaveBeenCalledWith({
    sourceTakeId: 1700, targetStableShotId: 'new-clip', plannedDurationSec: 8,
  });
  expect(timeline.discard).not.toHaveBeenCalled();
});

it('disables appending while a timeline write is pending', () => {
  timeline.rows = [{ item: { stableShotId: 'existing' }, startFrame: 0, endFrame: 90 }];
  timeline.pending = true;
  const { html } = drawPlacement();
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>加到视频轨末尾<\/button>/);
});

it('cleans up the inserted shot if applying the take fails', async () => {
  timeline.rows = [{ item: { stableShotId: 'existing' }, startFrame: 0, endFrame: 90 }];
  timeline.reuse.mockRejectedValueOnce(new Error('could not apply take'));
  await drawPlacement().buttons.get('加到视频轨末尾')!();
  expect(timeline.discard).toHaveBeenCalledTimes(1);
  expect(timeline.discard).toHaveBeenCalledWith('new-clip');
  expect(timeline.commitUndo).not.toHaveBeenCalled();
});

it('offers to jump to the existing clip when the focused take has already been placed', () => {
  timeline.rows = [{ item: { stableShotId: 'existing' }, startFrame: 120, endFrame: 360 }];
  timeline.shots = [{
    stableShotId: 'existing', shotNo: 1, imageVersions: [], videoTakes: [], timelineItem: { included: true },
    currentVideo: { id: 1702, videoUrl: '/1700.mp4', parameterSnapshot: { reusedFromTakeId: 1700 } },
  }];
  const { html, buttons, close } = drawPlacement();
  expect(html).toContain('已放入剪辑线');
  expect(html).not.toContain('加到视频轨末尾');
  buttons.get('定位片段')!();
  expect(timeline.focus).toHaveBeenCalledTimes(1);
  expect(timeline.focus).toHaveBeenCalledWith(7, 4000);
  expect(close).toHaveBeenCalledOnce();
});

it('shows dynamic 第X镜 · 第Y秒 for classified images and hides caption for unclassified images', () => {
  mock.editorShots = [
    { shotNo: 1, stableShotId: 'shot-a' },
    { shotNo: 3, stableShotId: 'shot-b' },
  ];
  timeline.rows = [
    { item: { stableShotId: 'shot-a' }, startFrame: 0, endFrame: 90 },
    { item: { stableShotId: 'shot-b' }, startFrame: 210, endFrame: 300 },
  ];
  mock.images = [
    { id: 101, storyId: 7, imageUrl: '/101.png', shotIdentity: 'shot-b', createdAt: '2026-12-01T00:00:00Z' },
    { id: 102, storyId: 7, imageUrl: '/102.png', shotIdentity: null, assignment: 'unassigned', createdAt: '2026-12-02T00:00:00Z' },
  ];
  const html = renderToStaticMarkup(<MaterialWarehousePanel variant="drawer" videoActions focus={{ groupId: null, tab: "images" }} />);
  expect(html).toContain('第3镜 · 第7秒');
  expect(html).not.toMatch(/<p[^>]*>\s*未归类\s*<\/p>/);
  expect(html).not.toMatch(/<p[^>]*>\s*未绑定\s*<\/p>/);
});

it('lets every image card pick any shot or clear classification via select', async () => {
  mock.editorShots = [
    { shotNo: 1, stableShotId: 'shot-a' },
    { shotNo: 2, stableShotId: 'shot-b' },
  ];
  timeline.rows = [
    { item: { stableShotId: 'shot-a' }, startFrame: 0, endFrame: 90 },
    { item: { stableShotId: 'shot-b' }, startFrame: 90, endFrame: 180 },
  ];
  mock.images = [
    { id: 201, storyId: 7, imageUrl: '/201.png', shotIdentity: 'shot-a' },
  ];
  const selects: Array<{ onChange: (e: { currentTarget: { value: string } }) => void }> = [];
  const create = React.createElement;
  vi.spyOn(React, 'createElement').mockImplementation(((type: any, props: any, ...children: any[]) => {
    if (type === 'select' && props?.['aria-label'] === '选择所属镜头') selects.push(props);
    return create(type, props, ...children);
  }) as typeof React.createElement);
  const html = renderToStaticMarkup(<MaterialWarehousePanel variant="page" videoActions />);
  expect(html).toContain('aria-label="选择所属镜头"');
  expect(html).toContain('不归类');
  expect(html).toContain('第1镜 · 第0秒');
  expect(html).toContain('第2镜 · 第3秒');
  expect(selects).toHaveLength(1);
  selects[0].onChange({ currentTarget: { value: 'shot-b' } });
  await Promise.resolve();
  expect(mock.assign).toHaveBeenCalledWith({ imageId: 201, targetStableShotId: 'shot-b' });
  selects[0].onChange({ currentTarget: { value: '' } });
  await Promise.resolve();
  expect(mock.assign).toHaveBeenCalledWith({ imageId: 201, targetStableShotId: null });
});

it('renders a single enabled 放到指针处 button for videos even when already adopted on a shot', () => {
  mock.editorShots = [
    { shotNo: 10, stableShotId: 'shot-10' },
  ];
  timeline.rows = [
    { item: { stableShotId: 'shot-10' }, startFrame: 0, endFrame: 270 },
  ];
  const take = {
    id: 1795,
    storyId: 7,
    stableShotId: 'shot-10',
    status: 'available',
    videoUrl: '/api/videos/take-1795.mp4',
    durationSec: 9,
  };
  timeline.shots = [
    {
      stableShotId: 'shot-10',
      shotNo: 10,
      imageVersions: [],
      currentVideo: take,
      videoTakes: [take],
      timelineItem: { included: true, plannedDurationMs: 9000 },
    },
  ];
  const html = renderToStaticMarkup(
    <MaterialWarehousePanel variant="drawer" videoActions focus={{ groupId: null, tab: 'videos' }} />
  );
  expect(html).toContain('data-testid="warehouse-video-place-1795"');
  expect(html).toContain('放到指针处');
  expect(html).not.toContain('已放入第 10 镜');
  expect(html).not.toContain('绑定到当前镜头');
});
