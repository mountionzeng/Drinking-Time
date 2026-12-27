import { expect, it } from 'vitest';
import {
  appendSpatialRelationsToInstruction,
  appendStoryContextToInstruction,
  compileImageDraft,
  compileMultiFrameImageDraft,
  composeInstructionWithCarryover,
  composerDraftStorageKey,
  composerImages,
  extractCleanUserFeedback,
  extractImageRevisionHistory,
  formatParallelFrameProgress,
  initialImagePrompt,
  loadImageComposerDraft,
  loadRecentWarehouseKeys,
  recordRecentWarehouseKeys,
  referenceToken,
  replaceLeadReferenceInDoc,
  sanitizeEditablePromptSeed,
  saveImageComposerDraft,
  shotKeyframeFamiliesForShot,
  sortWarehouseImagesForComposer,
  stripOrphanInitialTrailingChips,
} from './imageGenerationDraft';
import type { StoryMaterialState } from '@shared/storyMaterial';
const options = [1, 2, 3, 4, 5].map(id => ({ key: `image:${id}`, imageId: id, imageUrl: `/image/${id}`, label: `Image ${id}` }));
const token = (id: number) => referenceToken(`image:${id}`);
it('preserves cursor order and repeated mentions while submitting each image once', () => {
  const draft = compileImageDraft(`取${token(2)}的花，放进${token(1)}里，再用${token(2)}的颜色`, options, { imageIds: [], assets: {}, filmStyleVersion: 4 });
  expect(draft.instruction).toContain('取图1的花，放进图2里，再用图1的颜色');
  expect(draft.references).toEqual({ imageIds: [2, 1], assets: {}, filmStyleVersion: 4, instructionMode: 'composed' });
});
it('removing every chip explicitly clears all content references but retains film style version', () => {
  const draft = compileImageDraft('只有一条小船', options, { imageIds: [1], assets: {}, filmStyleVersion: 8, imagePurpose: 'scene-style' });
  expect(draft.references).toEqual({imageIds: [], assets: {}, filmStyleVersion: 8, instructionMode: 'composed'});
  expect(draft.instruction).toBe('只有一条小船');
});
it('keeps continuity purpose only for the originally selected single image', () => {
  const initial = { imageIds: [1], assets: {}, imagePurpose: 'scene-style' as const };
  expect(compileImageDraft(initialImagePrompt('船', initial), options, initial).references.imagePurpose).toBe('scene-style');
  expect(compileImageDraft(`船${token(2)}`, options, initial).references.imagePurpose).toBeUndefined();
});
it('rejects missing references, too many unique references and empty descriptions', () => {
  const refs = { imageIds: [], assets: {} };
  expect(() => compileImageDraft(`船${token(99)}`, options, refs)).toThrow('missing-reference');
  expect(() => compileImageDraft(`船${[1,2,3,4,5].map(token).join('')}`, options, refs)).toThrow('reference-limit');
  expect(() => compileImageDraft(token(1), options, refs)).toThrow('empty-prompt');
  expect(() => compileImageDraft('x'.repeat(2001), options, refs)).toThrow('prompt-limit');
});
it('includes warehouse-only images, deduplicates, and excludes missing/foreign images', () => {
  const image = { id: 1, storyId: 7, imageUrl: '/1' };
  const material = { storyId: 7, shots: [], unassignedImages: [image], warehouseImages: [image, { id: 2, storyId: 8, imageUrl: '/2' }, {id: 3, imageUrl: '/3', availability: 'missing'}] } as unknown as StoryMaterialState;
  expect(composerImages(material, 'en').map(i => i.imageId)).toEqual([1]);
});
it('retains explicit asset versions and rejects two versions of one asset kind', () => {
  const assets = [1,2].map(id => ({ key: `asset:v${id}`, label: `Person V${id}`, imageUrl: '/person', kind: 'character' as const, assetId: 'a', versionId: `v${id}` }));
  const draft = compileImageDraft(`Person ${referenceToken('asset:v1')}`, assets, {imageIds:[],assets:{}});
  expect(draft.references.assets).toEqual({character:{assetId:'a',versionId:'v1'}});
  expect(() => compileImageDraft(`Person ${assets.map(a => referenceToken(a.key)).join(' ')}`, assets, {imageIds:[],assets:{}})).toThrow('duplicate-asset-kind');
});

it('extracts clean revision feedback across parentImageId lineage without snowballing', () => {
  expect(extractCleanUserFeedback('在候选图 #2745 基础上修改画面（保留整体美术风格与构图基调，把想改的地方写在这里）：\n最右边的人往画外走\n\n参考图片按图1至图2的顺序提供，仅使用描述中要求的内容。')).toBe('最右边的人往画外走');
  expect(extractCleanUserFeedback('历史修改要求（请继续保留未改动的设定）：\n1. [#2745] 旧要求\n\n本轮新增修改要求：\n手中不要拿担架\n\n参考图片按图1至图1的顺序提供，仅使用描述中要求的内容。')).toBe('手中不要拿担架');

  const material = {
    storyId: 1226,
    shots: [
      {
        stableShotId: 'sh03',
        shotNo: 3,
        imageVersions: [
          {
            id: 2745,
            storyId: 1226,
            shotIdentity: 'sh03',
            parentImageId: null,
            imageUrl: '/2745.png',
            prompt: '图1最右边的人往右边画外走\n\n参考图片按图1至图2的顺序提供，仅使用描述中要求的内容。',
          },
          {
            id: 2746,
            storyId: 1226,
            shotIdentity: 'sh03',
            parentImageId: 2745,
            imageUrl: '/2746.png',
            prompt: '图1担架在他的前方\n\n参考图片按图1至图2的顺序提供，仅使用描述中要求的内容。',
          },
          {
            id: 2747,
            storyId: 1226,
            shotIdentity: 'sh03',
            parentImageId: 2746,
            imageUrl: '/2747.png',
            prompt: '历史修改要求（请继续保留未改动的设定）：\n1. [#2745] 忽略旧头\n\n本轮新增修改要求：\n他手上不要拿其他的东西\n\n参考图片按图1至图1的顺序提供，仅使用描述中要求的内容。',
          },
        ],
      },
    ],
    unassignedImages: [],
    keyframeFamilies: [
      { rootId: 2745, stableShotId: 'sh03', code: '0331', label: '', versions: [2745, 2746, 2747], latestImageId: 2747 },
    ],
  } as unknown as StoryMaterialState;

  const history = extractImageRevisionHistory(material, 2747, 'zh-CN');
  expect(history).toEqual([
    { imageId: 2745, versionLabel: '第 03 镜 · 图31 · V01', feedback: '图1最右边的人往右边画外走' },
    { imageId: 2746, versionLabel: '第 03 镜 · 图31 · V02', feedback: '图1担架在他的前方' },
    { imageId: 2747, versionLabel: '第 03 镜 · 图31 · V03', feedback: '他手上不要拿其他的东西' },
  ]);

  const carried = composeInstructionWithCarryover(
    '图1 人物表情更坚定\n\n参考图片按图1至图1的顺序提供，仅使用描述中要求的内容。',
    history,
    true,
    'zh-CN',
  );
  expect(carried).toContain('历史修改要求');
  expect(carried).toContain('[第 03 镜 · 图31 · V01] 图1最右边的人往右边画外走');
  expect(carried).toContain('本轮新增修改要求：\n图1 人物表情更坚定');
  expect(carried.endsWith('参考图片按图1至图1的顺序提供，仅使用描述中要求的内容。')).toBe(true);

  const raw = '图1 人物表情更坚定\n\n参考图片按图1至图1的顺序提供，仅使用描述中要求的内容。';
  expect(composeInstructionWithCarryover(raw, history, false, 'zh-CN')).toBe(raw);
});

it('appends timeline story context before the reference manifest and strips it from prior feedback', () => {
  const ctxBlock = '【时间轴剧情与情绪】\n时间位置：50.1s–53.1s · 阶段：高潮 · 情绪：激烈喊话\n对应台词：西城墙下，战士们一边打，一边朝城头喊话。';
  const raw = '图1 士兵朝城头喊话\n\n参考图片按图1至图1的顺序提供，仅使用描述中要求的内容。';
  const enriched = appendStoryContextToInstruction(raw, ctxBlock);

  expect(enriched).toContain('【时间轴剧情与情绪】');
  expect(enriched.indexOf('【时间轴剧情与情绪】')).toBeLessThan(
    enriched.indexOf('参考图片按图1至图1的顺序提供'),
  );
  // Idempotent when called twice
  expect(appendStoryContextToInstruction(enriched, ctxBlock)).toBe(enriched);
  // Prior revision carryover stays clean
  expect(extractCleanUserFeedback(enriched)).toBe('图1 士兵朝城头喊话');
});

it('compiles multi-frame image drafts with per-frame tags, descriptions and reference URLs', () => {
  const result = compileMultiFrameImageDraft({
    documents: [
      `${token(1)} 战士在城墙下俯身隐蔽`,
      `${token(1)} ${token(2)} 战士抬手朝城头喊话`,
      `${token(2)} 城头守军探出头神情动摇`,
    ],
    options,
    initial: { imageIds: [1], assets: {}, filmStyleVersion: 4 },
    storyContextBlock: '【时间轴剧情与情绪】\n时间位置：50.1s–53.1s',
    language: 'zh-CN',
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.frames).toHaveLength(3);
  expect(result.frames[0]?.roleLabel).toBe('起势');
  expect(result.frames[1]?.roleLabel).toBe('推进');
  expect(result.frames[2]?.roleLabel).toBe('落点');
  expect(result.frames[0]?.instruction).toContain('【分帧 1/3 · 起势】');
  expect(result.frames[1]?.referenceUrls).toEqual(['/image/1', '/image/2']);
  expect(result.frames[2]?.userDescription).toBe('图1 城头守军探出头神情动摇');
  expect(result.frames[2]?.instruction).toContain('【时间轴剧情与情绪】');

  const invalid = compileMultiFrameImageDraft({
    documents: ['第一张有内容', '   '],
    options,
    initial: { imageIds: [], assets: {}, filmStyleVersion: 0 },
  });
  expect(invalid).toEqual({ ok: false, frameIndex: 1, code: 'empty-prompt' });
});

it('appends spatial relations block idempotently before the reference manifest', () => {
  const spatial = '【人-物空间关系与朝向】\n已确认调度：前景战士侧背对镜头面向城头';
  const raw = '图1 战士朝城头喊话\n\n参考图片按图1至图1的顺序提供，仅使用描述中要求的内容。';
  const next = appendSpatialRelationsToInstruction(raw, spatial);
  expect(next).toContain('【人-物空间关系与朝向】');
  expect(next.indexOf('【人-物空间关系与朝向】')).toBeLessThan(next.indexOf('参考图片按图1至图1'));
  expect(appendSpatialRelationsToInstruction(next, spatial)).toBe(next);
});

it('formats parallel multi-frame render progress across all states', () => {
  expect(
    formatParallelFrameProgress(
      [
        { index: 1, roleLabel: '起势', state: 'running' },
        { index: 2, roleLabel: '落点', state: 'running' },
      ],
      false,
    ),
  ).toBe('正在同时生成 2 张图：第 1 张（起势）生成中 · 第 2 张（落点）生成中');

  expect(
    formatParallelFrameProgress(
      [
        { index: 1, roleLabel: '起势', state: 'done', imageId: 2801 },
        { index: 2, roleLabel: '落点', state: 'running' },
      ],
      false,
    ),
  ).toBe('2 张并行生成中（已完成 1/2）：第 1 张（起势）已完成 #2801 · 第 2 张（落点）生成中');

  expect(
    formatParallelFrameProgress(
      [
        { index: 1, roleLabel: '起势', state: 'done', imageId: 2801 },
        { index: 2, roleLabel: '落点', state: 'done', imageId: 2802 },
      ],
      true,
    ),
  ).toBe('已并行生成 2 张分帧（#2801、#2802），已全部归属本镜并可供视频分析参考');

  expect(
    formatParallelFrameProgress(
      [
        { index: 1, roleLabel: '起势', state: 'done', imageId: 2801 },
        { index: 2, roleLabel: '落点', state: 'error', error: '超时' },
      ],
      true,
    ),
  ).toBe('已并行生成 1/2 张（其余失败已保留成功结果）：第 1 张（起势）已完成 #2801 · 第 2 张（落点）失败（超时）');

  expect(
    formatParallelFrameProgress(
      [
        { index: 1, roleLabel: '起势', state: 'error', error: '超时' },
        { index: 2, roleLabel: '落点', state: 'error', error: '余额不足' },
      ],
      true,
    ),
  ).toBe('2 张并行生成全部失败：第 1 张（起势）失败（超时） · 第 2 张（落点）失败（余额不足）');
});

it('sanitizes snowballed compiled prompts back to editable user text while keeping tokens', () => {
  const snowballed = [
    '历史修改要求（请继续保留未改动的设定）：',
    '1. [第 09 镜 · 图3 · V01] 旧轮次',
    '',
    '本轮新增修改要求：',
    '【分帧 1/2 · 起势】历史修改要求（请继续保留未改动的设定）：',
    '1. [第 06 镜 · 图1 · V01] 时间线抽帧',
    '',
    '本轮新增修改要求：',
    `${token(1)} 场景拉得更广一点`,
    '大家都在战斗',
    '',
    '图1 图2',
    '',
    '参考图片按图1至图2的顺序提供，仅使用描述中要求的内容。',
    '',
    '【时间轴剧情与情绪】',
    '时间位置：50.1s–53.1s',
    '',
    '【人-物空间关系与朝向】',
    '定向动作「朝城头喊话」',
    '',
    '参考图片按图1至图2的顺序提供，仅使用描述中要求的内容。',
  ].join('\n');
  expect(sanitizeEditablePromptSeed(snowballed)).toBe(`${token(1)} 场景拉得更广一点\n大家都在战斗`);
  expect(sanitizeEditablePromptSeed('普通描述\n第二行')).toBe('普通描述\n第二行');
});

it('persists, restores, scopes, and protects multi-frame composer drafts', () => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
  };
  const shotKey = composerDraftStorageKey(1226, 'manual-sh09', 'shot-9');
  const editKey = composerDraftStorageKey(1226, 'manual-sh09', 'shot-9', 2751);
  expect(shotKey).toBe('dt:image-composer-draft:1226:manual-sh09');
  expect(editKey).toBe('dt:image-composer-draft:1226:manual-sh09:edit-2751');
  expect(composerDraftStorageKey(null, 'manual-sh09')).toBeNull();

  // Empty active frames do not overwrite saved drafts
  expect(
    saveImageComposerDraft(
      shotKey,
      { frameCount: 2, frameDocs: ['   ', '', '', ''] },
      storage,
    ),
  ).toBeNull();

  saveImageComposerDraft(
    shotKey,
    {
      frameCount: 2,
      frameDocs: [`${token(1)} 第一张描述`, `${token(2)} 第二张描述`, '', ''],
      spatialNote: '前景战士抬头面向城头',
      provider: 'gpt-image',
      gptQuality: 'high',
      userPickedModel: true,
      carryPreviousFeedback: false,
      includeStoryContext: true,
      includeSpatialGuidance: true,
    },
    storage,
  );
  // Attempting to save empty frames later leaves existing draft intact
  saveImageComposerDraft(shotKey, { frameCount: 1, frameDocs: ['', '', '', ''] }, storage);

  const loaded = loadImageComposerDraft(shotKey, storage);
  expect(loaded?.frameCount).toBe(2);
  expect(loaded?.frameDocs).toEqual([`${token(1)} 第一张描述`, `${token(2)} 第二张描述`, '', '']);
  expect(loaded?.spatialNote).toBe('前景战士抬头面向城头');
  expect(loaded?.provider).toBe('gpt-image');
  expect(loaded?.gptQuality).toBe('high');
  expect(loaded?.userPickedModel).toBe(true);
  expect(loaded?.carryPreviousFeedback).toBe(false);

  // Corrupt JSON fails gracefully
  mem.set(editKey!, '{bad json');
  expect(loadImageComposerDraft(editKey, storage)).toBeNull();
});

it('isolates per-frame spatial blocking rules without cross-frame leakage and stays within 2000 chars', () => {
  const result = compileMultiFrameImageDraft({
    documents: [
      `${token(1)} 我觉得这张图本身是不错的，但是可以把场景拉的更广一点，不要显示一个人的动作要显示大家都在战斗的动作`,
      `${token(1)} 这张图改成以城头向下望的视角，主要特写士兵喊话的场景`,
    ],
    options,
    initial: { imageIds: [1], assets: {}, filmStyleVersion: 4 },
    storyContextBlock: '【时间轴剧情与情绪】\n时间位置：50.1s–53.1s · 阶段：高潮 · 情绪：激烈喊话',
    includeSpatialGuidance: true,
    storyDialogue: '西城墙下，战士们一边打，一边朝城头喊话。',
    language: 'zh-CN',
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  const f1 = result.frames[0]!.instruction;
  const f2 = result.frames[1]!.instruction;
  expect(f1).toContain('COMPOSITION REBUILD');
  expect(f1).not.toContain('8–12m');
  expect(f2).toContain('8–12m');
  expect(f2).toContain('15–35m');
  expect(f2).not.toContain('COMPOSITION REBUILD');
  expect(f1.length).toBeLessThanOrEqual(2000);
  expect(f2.length).toBeLessThanOrEqual(2000);

  // When a frame has reference images, storyDialogue must not inject unrequested 定向动作 rules.
  const refEditResult = compileMultiFrameImageDraft({
    documents: [`${token(1)} 这张图特写人物手上的信件。`],
    options,
    initial: { imageIds: [1], assets: {}, filmStyleVersion: 4 },
    includeSpatialGuidance: true,
    storyDialogue: '一封通牒朝城内送上去，被城头挥手挡了回来。',
    language: 'zh-CN',
  });
  expect(refEditResult.ok).toBe(true);
  if (refEditResult.ok) {
    expect(refEditResult.frames[0]!.instruction).not.toContain('定向动作');
    expect(refEditResult.frames[0]!.instruction).not.toContain('Spatial orientation constraint');
  }

  const recomposeCarried = composeInstructionWithCarryover(
    '图1 把场景拉的更广一点，不要显示一个人的动作要显示大家都在战斗的动作',
    [{ imageId: 2750, versionLabel: '第 09 镜 · 图2 · V01', feedback: '旧单人前景描述' }],
    true,
    'zh-CN',
  );
  expect(recomposeCarried).toContain('覆写历史构图');
  const normalCarried = composeInstructionWithCarryover(
    '图1 把天空颜色调暖一点',
    [{ imageId: 2750, versionLabel: '第 09 镜 · 图2 · V01', feedback: '旧单人前景描述' }],
    true,
    'zh-CN',
  );
  expect(normalCarried).not.toContain('覆写历史构图');
});

it('ignores system-generated image metadata when extracting prior user revision feedback', () => {
  expect(
    extractCleanUserFeedback(
      '视频参考帧 / Video reference · 第 08 镜 · Take 1783 · 源 3.533s · 剪辑修订 358 · 时间线帧 1664 · 原素材 960×960 / Native source; timeline placement unchanged',
    ),
  ).toBe('');
  expect(extractCleanUserFeedback('时间线抽帧 · 45333ms · 来源 Take 1761')).toBe('');
  expect(extractCleanUserFeedback('本地调色：按图片 #2559 的颜色，匹配整体色调')).toBe('');
  expect(extractCleanUserFeedback('本地只调亮度（中档）：AI 新图 #2742')).toBe('');
  expect(extractCleanUserFeedback('本地画风匹配：按图片 #2577 的色调')).toBe('');
  expect(extractCleanUserFeedback('外部导入：photo.png')).toBe('');
});

it('strips stale auto-seeded trailing initial chips once user embeds inline image chips', () => {
  const shot15Options = [2707, 2708, 2809].map(id => ({
    key: `image:${id}`,
    imageId: id,
    imageUrl: `/image/${id}`,
    label: `Image ${id}`,
  }));
  const docWithGhost = `${token(2809)} 我觉得这个场景不错，咱们可以把这个图片放在${token(2707)} 书里面，然后镜头集中在书上的图片上\n\n${token(2708)}`;
  const compiled = compileImageDraft(docWithGhost, shot15Options, {
    imageIds: [2708],
    assets: {},
    filmStyleVersion: 4,
  });
  expect(compiled.references.imageIds).toEqual([2809, 2707]);
  expect(compiled.instruction).toContain('图1');
  expect(compiled.instruction).toContain('图2');
  expect(compiled.instruction).not.toContain('图3');
  expect(compiled.instruction).toContain('图1至图2');

  // Plain prose with no inline chips keeps the initial trailing reference chip.
  const plainDoc = `老人在窗边看书\n\n${token(2708)}`;
  expect(stripOrphanInitialTrailingChips(plainDoc, [2708])).toBe(plainDoc);
  expect(
    compileImageDraft(plainDoc, shot15Options, { imageIds: [2708], assets: {}, filmStyleVersion: 4 })
      .references.imageIds
  ).toEqual([2708]);

  // A newly added trailing chip NOT in initialImageIds is preserved.
  const withNewTrailing = `${token(2809)} 把新图放进书里\n\n${token(2707)}`;
  expect(stripOrphanInitialTrailingChips(withNewTrailing, [2708])).toBe(withNewTrailing);
  expect(
    compileImageDraft(withNewTrailing, shot15Options, { imageIds: [2708], assets: {}, filmStyleVersion: 4 })
      .references.imageIds
  ).toEqual([2809, 2707]);
});

it('sorts shot keyframe families by slot and switches version tokens in-place', () => {
  const mat = {
    storyId: 1226,
    shots: [],
    keyframeFamilies: [
      { rootId: 2, stableShotId: 'shot-15', code: '1502', label: '图2', versions: [201, 202], latestImageId: 202 },
      { rootId: 1, stableShotId: 'shot-15', code: '1501', label: '图1', versions: [101, 102], latestImageId: 102 },
      { rootId: 3, stableShotId: 'shot-14', code: '1401', label: '图1', versions: [99], latestImageId: 99 },
    ],
  } as unknown as StoryMaterialState;
  expect(shotKeyframeFamiliesForShot(mat, 'shot-15').map(f => f.code)).toEqual(['1501', '1502']);

  // Switching V02 -> V01 replaces in-place without touching unrelated token 2707.
  const swapped = replaceLeadReferenceInDoc(
    `${token(102)} 把${token(2707)}放进书里`,
    101,
    [101, 102]
  );
  expect(swapped).toBe(`${token(101)} 把${token(2707)}放进书里`);

  // When doc had no token from this family yet, prepend the chosen version.
  expect(replaceLeadReferenceInDoc('窗边特写', 101, [101, 102])).toBe(`${token(101)} 窗边特写`);
});

it('prioritizes currently referenced and recently selected warehouse images at the front', () => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
  };
  recordRecentWarehouseKeys(1226, ['image:2', 'image:4'], storage);
  recordRecentWarehouseKeys(1226, ['image:4', 'image:3'], storage);
  expect(loadRecentWarehouseKeys(1226, storage)).toEqual(['image:4', 'image:3', 'image:2']);

  const warehouse = [
    { key: 'style:1', kind: 'style' },
    { key: 'image:6', imageId: 6 },
    { key: 'image:5', imageId: 5 },
    { key: 'image:4', imageId: 4 },
    { key: 'image:3', imageId: 3 },
    { key: 'image:2', imageId: 2 },
    { key: 'image:1', imageId: 1 },
  ];
  const refOrder = new Map<string, number>([
    ['image:1', 1],
    ['image:5', 2],
  ]);
  const sorted = sortWarehouseImagesForComposer(warehouse, {
    referencedOrderByKey: refOrder,
    recentKeys: loadRecentWarehouseKeys(1226, storage),
  });
  expect(sorted.map(i => i.key)).toEqual([
    'image:1',
    'image:5',
    'image:6',
    'image:4',
    'image:3',
    'image:2',
    'style:1',
  ]);
});
