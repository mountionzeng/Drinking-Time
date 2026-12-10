import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { readBookShotChapter, shotDirections, shotMediaDirections, type BookShotChapter } from "../../shared/bookShotDocument";
import { bookPictureSlots } from "../../shared/bookShotActions";
import { bookProductionChapters } from "../../shared/bookShotFormat";
import { currentManuscript, readBookWorkflow } from "../../shared/bookWorkflow";
import { bookImageText, readBookImage } from "../../shared/bookImageBlock";
import { historicalBookImageFeedback } from "../../shared/bookImageFeedback";
import { chapterPackageBlockId } from "../../shared/chapterPackage";
import { realignBlockIds } from "../../shared/chapterStore";
import { normalizeWritingColumns } from "../../shared/bookWritingStyle";
import { readProductionSeconds } from "../../shared/bookShotProduction";
import { frameVersionName, keyframesByImage } from "../../shared/storyKeyframes";
import { buildTimelineLayout, durationFramesForItem } from "../../shared/timelineLayout";
import { STORY_TIMELINE_FPS, timelineImageClipStartFrame } from "../../shared/storyMaterial";
import { moduleImageTasks } from "../repositories/bookModuleImageTasks";
import { getChapter, listChapters, saveChapterContent } from "../repositories/chapters";
import { getImageTaskStore } from "../repositories/imageGenerationTasks";
import { getStoryById } from "../repositories/stories";
import { jsonRecord } from "../repositories/storyValues";
import { getStoryMaterialState } from "./storyMaterials";
import { updateStoryTimeline } from "../repositories/timelines";
import { adoptedBookPictureChanges } from "./bookPictureVersions";
import type { Task as StoryboardImageTask } from "./storyboardImageTask";
import { checkBookFrameTimes } from "./bookFrameClips";
import { resolveImageAvailability } from "./imageAssets";
import { syncLinkedShots } from "./bookShotSync";

type Scope = { storyId: number; userId: number };
const missing = () => new TRPCError({ code: "NOT_FOUND", message: "找不到本镜的图片。" });
const conflict = () => new TRPCError({ code: "CONFLICT", message: "镜头或用图已有更新，请重新查看图片版本。" });

/** Only explicit shot links, page images and owned book receipts establish membership. */
async function pictureCatalog(scope: Scope, workingChapterId?: number) {
  const { storyId, userId } = scope;
  const story = await getStoryById(storyId, userId);
  if (!story) throw missing();
  const storyboard = await listChapters(storyId, userId, "storyboard");
  const chapters = workingChapterId === undefined ? storyboard.filter(c => !c.blocks.shotTextOrigin) :
    bookProductionChapters(storyboard, workingChapterId);
  if (!chapters.length) return { rows: [], timeline: undefined, archive:[], workflow:undefined };
  const [material, stored] = await Promise.all([
    getStoryMaterialState(storyId, userId),
    getImageTaskStore().then(store => store.listBookResults(userId, storyId)),
  ]);
  if (!material) throw new Error("无法读取本故事素材。");
  const body = jsonRecord(story.body);
  const links = (Array.isArray(body.shots) ? body.shots : []).map(jsonRecord);
  const tasks = [...moduleImageTasks(body).filter(t => t.candidates?.length && !t.composition), ...stored];
  const archive = (material.warehouseImages ?? []).filter(i => i.availability !== "missing" && i.status !== "rejected");
  const receipts: StoryboardImageTask[] = Array.isArray(body.storyboardImageTasks) ? body.storyboardImageTasks : [];
  const imageById = new Map(archive.map(image => [image.id, image]));
  for (const receipt of receipts) {
    const target = receipt?.meta?.bookChatPicture;
    const parentId = receipt?.meta?.parentImageId;
    if (!target || !receipt.meta?.detached || !parentId || receipt.status !== "succeeded" ||
        receipt.shotIdentity !== "book-chat:" + receipt.requestId || receipt.result?.status !== "ok") continue;
    const candidates = (receipt.result.candidates ?? []).filter(candidate =>
      imageById.get(candidate.imageId)?.parentImageId === parentId);
    if (candidates.length) tasks.push({...target, candidates});
  }
  const frames = keyframesByImage(material.keyframeFamilies);
  const layout = new Map(buildTimelineLayout(material.timeline.items).map(row => [row.item.stableShotId, row]));
  const baselines = jsonRecord(body.bookShotSourceHashes);
  const rows = chapters.flatMap(chapter => {
    const document = readBookShotChapter(chapter);
    const rows = (chapter.blocks.writingStyle ?? []).map((row, index) => ({ ...row, text: document.texts[index] ?? "" }));
    return document.shots.map((shot, index) => {
    const linked = links.filter(row => jsonRecord(row.publishingVideo).draftShotId === shot.id);
    const link = linked.length === 1 ? linked[0] : undefined;
    const stableId = link && (link.stableShotId ?? link.shotIdentity ?? link.shotKey);
    const video = material.shots.find(s => s.stableShotId === stableId);
    const stills = shot.images.filter(i => !i.videoUrl);
    const pages = stills.map(i => i.url);
    const currentUrl = video?.currentImage?.imageUrl ?? pages[0];
    const sourceIds = new Set(shot.sourceModuleIds);
    const imageIds = new Set(video?.imageVersions.map(i => i.id));
    const pictureSources = new Map<number, Set<string>>();
    for (const task of tasks) {
      if (task.chapterId !== chapter.id) continue;
      if (task.shotModuleId ? task.shotModuleId !== shot.moduleId : !sourceIds.has(chapter.id + ":" + task.moduleId)) continue;
      for (const c of task.candidates ?? []) {
        imageIds.add(c.imageId);
        if (!task.moduleId) continue;
        const sources = pictureSources.get(c.imageId) ?? new Set<string>();
        sources.add(task.moduleId);
        pictureSources.set(c.imageId, sources);
      }
    }
    for (const image of archive) {
      if (!pages.includes(image.imageUrl) && image.imageUrl !== currentUrl && !imageIds.has(image.id)) continue;
      for (const revision of frames.get(image.id)?.versions ?? []) imageIds.add(revision);
    }
    const choices = archive.filter(i => imageIds.has(i.id) || pages.includes(i.imageUrl) || i.imageUrl === currentUrl).map(i => {
      const frame = frames.get(i.id);
      return {
        id: i.id, url: i.imageUrl, name: frame ? frameVersionName(frame, i.id) : "#" + i.id,
        ...(pictureSources.has(i.id) ? { sourceModuleIds: [...pictureSources.get(i.id)!] } : {}),
        status: i.imageUrl === currentUrl ? "current" as const : pages.includes(i.imageUrl) ? "page" as const
          : frame && frame.latestImageId !== i.id ? "previous" as const : "candidate" as const,
      };
    });
    const plan = bookPictureSlots(rows, shot.moduleId).map(({partIds,number,moduleId,placed,singleUnnumbered}) => {
      const hasCandidates = tasks.some(task => task.chapterId === chapter.id && task.moduleId != null && partIds.has(task.moduleId)
        && task.candidates.some(candidate => choices.some(image => image.id === candidate.imageId)));
      return { number, moduleId, ...(partIds.size > 1 ? {partIds: [...partIds]} : {}), url: placed && readBookImage(placed.text)?.url,
        adopted: Boolean(placed || singleUnnumbered && (currentUrl || video?.currentVideo)),
        hasCandidates: hasCandidates || singleUnnumbered && choices.length > 0 };
    });
    const videoRow = video && layout.get(video.stableShotId);
    const take = video?.currentVideo;
    const edition = videoRow?.item.primaryVideoEdit;
    const range = take?.ranges.find(entry => entry.id === take.selectedRangeId);
    const edit = edition?.takeId === take?.id ? edition : undefined;
    const cut = jsonRecord(jsonRecord(take?.parameterSnapshot).bookCut);
    const offsetSec = cut.chapterId===chapter.id && cut.moduleId===shot.moduleId && typeof cut.offsetSec==="number" ? cut.offsetSec : undefined;
    const pacingSegments = edit?.takeId === take?.id && videoRow?.item.visualClipsReplacePrimary
      ? (videoRow.item.visualClips ?? []).filter(clip => clip.takeId === take?.id).map(clip => ({
          sourceStartSec: clip.sourceStartSec,
          sourceEndSec: clip.sourceEndSec,
          playbackRate: clip.effects?.playbackRate ?? 1,
        }))
      : undefined;
    const confirmedVideo = take?.videoUrl ? { takeId: take.id, url: take.videoUrl, poster: currentUrl,
      ...(offsetSec ? {offsetSec} : {}),
      startSec: edit?.sourceStartSec ?? range?.startSec ?? 0,
      endSec: edit?.sourceEndSec ?? range?.endSec ?? take.durationSec,
      ...(pacingSegments?.length ? { pacingSegments } : {}),
      playbackRate: edit?.effects.playbackRate ?? 1, muted: edit?.effects.muted ?? false } : undefined;
    const appliedOffsets = jsonRecord(jsonRecord(video && baselines[video.stableShotId]).pictureOffsets);
    const seconds = readProductionSeconds(shot.notes.split("\n"));
    const durationFrames = videoRow ? durationFramesForItem(videoRow.item)
      : seconds ? Math.round(seconds * STORY_TIMELINE_FPS) : undefined;
    const placements = stills.map(image => {
      const choice = choices.find(candidate => candidate.url === image.url);
      const clip = videoRow?.item.imageClips?.find(candidate => candidate.id === "book-frame:" + image.moduleId && candidate.imageId === choice?.id);
      return {
        blockId: image.moduleId, url: image.url, imageId: choice?.id, name: choice?.name, authoredAtFrame: image.atFrame,
        atFrame: clip && videoRow ? timelineImageClipStartFrame(clip, videoRow.startFrame) - videoRow.startFrame
          : videoRow && appliedOffsets[image.moduleId] === image.atFrame ? undefined : image.atFrame,
      };
    });
    const directions = shotMediaDirections(shotDirections(shot.notes), "");
    return { chapterId: chapter.id, moduleId: shot.moduleId, videoShotId: video?.stableShotId, title: shot.title,
      ...(workingChapterId && chapter.blocks.shotTextOrigin?.shotNo ? {sourceShotNo:chapter.blocks.shotTextOrigin.shotNo+index} : {}),
      revision: chapter.version, timelineVersion: video ? material.timeline.version : undefined, durationFrames, placements,
      picture: directions.picture, ...(directions.video ? {videoDirection:directions.video}:{}), pageUrl: pages[0], currentUrl,
      hasVideo: Boolean(video?.currentVideo), choices, ...(plan.length ? { plan } : {}), ...(confirmedVideo ? { confirmedVideo } : {}) };
    });
  });
  // A book-chat edit stays unassigned in the warehouse. Its completed receipt
  // and the stored image parent must agree before it can be shown beside a base.
  const parents = new Map<number, number>();
  for (const image of archive) {
    if (image.parentImageId && image.generationType === "inpaint" && image.rawShotNo == null &&
        image.prompt && historicalBookImageFeedback(image.prompt)) parents.set(image.id, image.parentImageId);
  }
  for (const task of receipts) {
    if (task?.status !== "succeeded" || task.shotIdentity !== "book-chat:" + task.requestId ||
        !task.meta?.detached || !task.meta.parentImageId || task.result?.status !== "ok") continue;
    for (const output of task.result.candidates ?? []) parents.set(output.imageId, task.meta.parentImageId);
  }
  if (parents.size) {
    type Row = (typeof rows)[number];
    const locations = new Map<number, { row: Row; choice: Row["choices"][number] } | null>();
    for (const row of rows) for (const choice of row.choices) {
      locations.set(choice.id, locations.has(choice.id) ? null : {row, choice});
    }
    // ID order lets a later edit inherit the same slot from its previous candidate.
    for (const image of archive.filter(i => parents.has(i.id)).sort((a,b) => a.id-b.id)) {
      const parent = parents.get(image.id)!;
      if (locations.has(image.id) || image.parentImageId !== parent || parent >= image.id) continue;
      const location = locations.get(parent);
      if (!location) continue;
      const parentSlots = location.row.plan?.filter(slot => slot.url === location.choice.url) ?? [];
      const sourceModuleIds = parentSlots.length ? parentSlots.map(slot=>slot.moduleId) : location.choice.sourceModuleIds;
      const choice = { id: image.id, url: image.imageUrl, name: "#" + image.id, status: "candidate" as const, sourceModuleIds };
      location.row.choices.push(choice);
      locations.set(image.id, {row: location.row, choice});
    }
  }
  return { rows, timeline: material.timeline, archive, workflow:body.bookWorkflow };
}

export async function bookShotPictures(scope: Scope, workingChapterId?: number) {
  return (await pictureCatalog(scope, workingChapterId)).rows;
}

export async function validateBookPlacementDraft(scope: Scope, chapter: BookShotChapter, previous?: BookShotChapter) {
  const style = chapter.blocks.writingStyle;
  if (!style?.some(row=>row.format==="shot" || row.pictureAtFrame!==undefined)) return;
  const draft = readBookShotChapter(chapter);
  const durations = new Map(previous ? readBookShotChapter(previous).shots.map(s=>[s.id,readProductionSeconds([s.notes])]) : []);
  const retimed = draft.shots.filter(s=>previous && durations.has(s.id) && readProductionSeconds([s.notes]) !== durations.get(s.id));
  const timedPictures = style.some(row=>row.pictureAtFrame!==undefined);
  if (!retimed.length && !timedPictures) return;
  const {rows,timeline} = await pictureCatalog(scope);
  const layout = buildTimelineLayout(timeline?.items ?? []);
  for (const shot of retimed) {
    const seconds = readProductionSeconds([shot.notes]);
    if (!seconds) continue;
    const id = rows.find(r=>r.chapterId===chapter.id && r.moduleId===shot.moduleId)?.videoShotId;
    const row = layout.find(r=>r.item.stableShotId===id);
    if (row?.item.anchors?.some(a=>a.timelineFrame >= row.startFrame + Math.round(seconds*STORY_TIMELINE_FPS)))
      throw new TRPCError({code:"BAD_REQUEST",message:"新时长会越过本镜的位置锚点，请先移动锚点。"});
  }
  const stills = new Set(draft.shots.flatMap(shot=>shot.images.filter(i=>!i.videoUrl).map(i=>i.moduleId)));
  if (style.some(row=>row.pictureAtFrame!==undefined && !stills.has(row.id)))
    throw new TRPCError({code:"BAD_REQUEST",message:"出场时间需要绑定到本镜的一张图片。"});
  for (const shot of draft.shots) {
    const timed = shot.images.filter(i=>i.atFrame!==undefined);
    if (!timed.length) continue;
    const live = rows.find(r=>r.chapterId===chapter.id && r.moduleId===shot.moduleId);
    const bookSeconds = readProductionSeconds(shot.notes.split("\n"));
    const duration = bookSeconds && retimed.some(s=>s.id===shot.id) ? Math.round(bookSeconds*STORY_TIMELINE_FPS) : live?.durationFrames ?? (bookSeconds ? Math.round(bookSeconds*STORY_TIMELINE_FPS) : undefined);
    checkBookFrameTimes(timed.map(i=>i.atFrame!),duration);
  }
}

type PlacementAction = { kind:"remove"; blockId:string } | {kind:"time"; blockId:string; atFrame:number | null} | {kind:"append"; imageId:number} | {kind:"replace"; blockId:string; imageId:number}
  | {kind:"assign"; imageId:number; shotNo:number; number:number; pictureModuleId:string; versionId?:string; workingChapterId?:number; keepFraming?:true};
export async function editBookShotPlacement(input: Scope & {chapterId:number; moduleId:string; expectedVersion:number; editorName:string; action:PlacementAction}) {
  const {action} = input;
  const chapter = await getChapter(input.chapterId,input.userId);
  if (!chapter || chapter.storyId !== input.storyId || chapter.blocks.manuscriptArchived) throw missing();
  if (chapter.version !== input.expectedVersion) throw conflict();
  const {rows,archive,workflow} = await pictureCatalog(input, action.kind === "assign" ? action.workingChapterId : undefined);
  const shotIndex = rows.findIndex(r => r.chapterId === input.chapterId && r.moduleId === input.moduleId);
  const shot = rows[shotIndex];
  if (!shot || shot.revision !== input.expectedVersion) throw conflict();
  const doc = readBookShotChapter(chapter);
  const style = [...chapter.blocks.writingStyle!], texts = [...doc.texts];
  if (action.kind === "assign") {
    if ((shot.sourceShotNo ?? shotIndex + 1) !== action.shotNo) throw conflict();
    const modules=style.map((row,i)=>({...row,text:texts[i]}));
    const slots=bookPictureSlots(modules,shot.moduleId).filter(p=>p.number===action.number);
    const slot=slots[0];
    if (slots.length!==1 || slot.moduleId!==action.pictureModuleId) throw conflict();
    if (action.versionId) {
      const current=currentManuscript(readBookWorkflow(workflow),"storyboard");
      if (current?.id!==action.versionId) throw conflict();
      const saved=current.chapters.filter(c=>!c.blocks.shotTextOrigin).flatMap(c=>{
        const doc=readBookShotChapter({id:0,blocks:c.blocks});
        const modules=(c.blocks.writingStyle??[]).map((row,i)=>({...row,text:doc.texts[i]}));
        return doc.shots.map(s=>({shot:s,modules}));
      })[action.shotNo-1];
      const matches=saved && bookPictureSlots(saved.modules,saved.shot.moduleId).filter(p=>p.number===action.number);
      if (saved?.shot.moduleId!==shot.moduleId || matches?.length!==1 || matches[0].moduleId!==slot.moduleId || matches[0].prompt!==slot.prompt)
        throw conflict();
    }
    const image=archive.find(i=>i.id===action.imageId);
    if (!image || await resolveImageAvailability(image.imageUrl)==="missing") throw missing();
    const previous=slot.placed && readBookImage(slot.placed.text);
    if (previous?.url===image.imageUrl) return {version:chapter.version};
    const text=bookImageText(image.imageUrl,action.keepFraming ? previous?.crop : undefined,previous?.scale,previous?.frame,action.keepFraming ? previous?.videoUrl : undefined);
    if (slot.placed) texts[style.findIndex(row => row.id === slot.placed?.id)] = text;
    else {
      style.splice(slot.anchor+1,0,{id:randomUUID(),parentId:shot.moduleId,format:"text",collapsed:false});
      texts.splice(slot.anchor+1,0,text);
    }
  } else if (action.kind === "append") {
    const choice = shot.choices.find(c => c.id === action.imageId);
    if (!choice || await resolveImageAvailability(choice.url) === "missing") throw missing();
    const at = style.findLastIndex(r => doc.nodes.get(r.id)?.shot === input.moduleId) + 1;
    style.splice(at,0,{id:randomUUID(), parentId:input.moduleId, format:"text", collapsed:false});
    texts.splice(at,0,bookImageText(choice.url));
  } else {
    if (!shot.placements.some(p => p.blockId === action.blockId)) throw missing();
    const i = style.findIndex(r => r.id === action.blockId);
    if (action.kind === "remove") { style.splice(i,1); texts.splice(i,1); }
    else if (action.kind === "replace") {
      const choice = shot.choices.find(c=>c.id===action.imageId);
      if (!choice || await resolveImageAvailability(choice.url)==="missing") throw missing();
      const previous = readBookImage(texts[i]);
      texts[i] = bookImageText(choice.url, undefined, previous?.scale, previous?.frame);
    }
    else {
      if (action.atFrame !== null && !shot.placements.find(p=>p.blockId===action.blockId)?.imageId)
        throw new TRPCError({code:"BAD_REQUEST",message:"请先将这张图加入本镜素材，再设置出场时间。"});
      if (action.atFrame !== null && (shot.durationFrames !== undefined && action.atFrame >= shot.durationFrames ||
          shot.placements.some(p => p.blockId !== action.blockId && p.atFrame === action.atFrame)))
        throw new TRPCError({code:"BAD_REQUEST",message:"请在镜头时长内选择一个空的时间点。"});
      style[i] = {...style[i],pictureAtFrame:action.atFrame ?? undefined};
    }
  }
  const body = texts.join("\n");
  if (body.length > 200000 || style.length > 20000) throw new TRPCError({code:"BAD_REQUEST",message:"章节已达长度上限。"});
  const writingStyle = normalizeWritingColumns(style);
  const blocks = {...chapter.blocks, body, writingStyle, draftMirror:undefined,
    blockIds:realignBlockIds(chapter.blocks.body,chapter.blocks.blockIds,body,()=>chapterPackageBlockId(["book-picture",randomUUID()]),chapter.blocks.writingStyle,writingStyle),
    attribution:{...chapter.blocks.attribution, action:"edited" as const, editorName:input.editorName,editedAt:Date.now(),changeNote:"更新本镜关键帧"} };
  await validateBookPlacementDraft(input, { id: chapter.id, blocks }, chapter);
  const saved = await saveChapterContent({id:chapter.id,userId:input.userId,expectedVersion:chapter.version,content:{blocks},reason:"edit",
    bookImageRevisions: await adoptedBookPictureChanges(input.storyId, input.userId, chapter.blocks, blocks)});
  await syncLinkedShots(input, chapter);
  return {version:saved.version};
}

/** Update just the primary still in the editable chapter. Other illustrations and saved editions keep their content. */
export async function writeBookShotPicture(
  input: Scope & {
    chapterId: number;
    moduleId: string;
    url: string;
    expectedVersion: number;
    editorName: string;
  }
) {
  const chapter = await getChapter(input.chapterId, input.userId);
  if (
    !chapter ||
    chapter.storyId !== input.storyId ||
    chapter.blocks.manuscriptArchived
  )
    throw missing();
  const doc = readBookShotChapter(chapter);
  if (!doc.shots.some(s => s.moduleId === input.moduleId)) throw missing();
  const style = [...chapter.blocks.writingStyle!],
    texts = [...doc.texts];
  const index = style.findIndex(
    (row, i) =>
      doc.nodes.get(row.id)?.shot === input.moduleId &&
      readBookImage(texts[i]) &&
      !readBookImage(texts[i])!.videoUrl
  );
  const source = index >= 0 ? readBookImage(texts[index]) : null;
  if (source?.url === input.url) return { version: chapter.version };
  if (chapter.version !== input.expectedVersion) throw conflict();
  const other = style.findIndex(
    (row, i) =>
      i !== index &&
      doc.nodes.get(row.id)?.shot === input.moduleId &&
      readBookImage(texts[i])?.url === input.url &&
      !readBookImage(texts[i])?.videoUrl
  );
  if (index >= 0) {
    if (other >= 0) [texts[index], texts[other]] = [texts[other], texts[index]];
    else
      texts[index] = bookImageText(
        input.url,
        undefined,
        source?.scale,
        source?.frame
      );
  } else {
    const at = style.findIndex(r => r.id === input.moduleId) + 1;
    style.splice(at, 0, {
      id: randomUUID(),
      parentId: input.moduleId,
      format: "text",
      collapsed: false,
    });
    texts.splice(at, 0, bookImageText(input.url));
  }
  const body = texts.join("\n");
  if (body.length > 200000 || style.length > 20000)
    throw new TRPCError({ code: "BAD_REQUEST", message: "章节已达长度上限。" });
  const blocks = {
    ...chapter.blocks,
    body,
    writingStyle: style,
    draftMirror: undefined,
    blockIds: realignBlockIds(
      chapter.blocks.body,
      chapter.blocks.blockIds,
      body,
      () => chapterPackageBlockId(["book-picture", randomUUID()]),
      chapter.blocks.writingStyle,
      style
    ),
    attribution: {
      ...chapter.blocks.attribution,
      action: "edited" as const,
      editorName: input.editorName,
      editedAt: Date.now(),
      changeNote: "选择本镜图片",
    },
  };
  const saved = await saveChapterContent({
    id: chapter.id,
    userId: input.userId,
    expectedVersion: chapter.version,
    content: { blocks },
    reason: "edit",
    bookImageRevisions: await adoptedBookPictureChanges(input.storyId, input.userId, chapter.blocks, blocks),
  });
  if (style.some(row => row.pictureAtFrame !== undefined)) await syncLinkedShots(input);
  return { version: saved.version };
}

type BookSelection = Scope & {
  chapterId: number;
  moduleId: string;
  imageId: number;
  expectedVersion: number;
  timelineVersion?: number;
  editorName: string;
};
type Catalog = Awaited<ReturnType<typeof pictureCatalog>>;
async function saveChoice(
  input: BookSelection,
  shot: Catalog["rows"][number] | undefined,
  timeline: Catalog["timeline"]
) {
  const choice = shot?.choices.find(i => i.id === input.imageId);
  if (
    !shot ||
    !choice ||
    (await resolveImageAvailability(choice.url)) === "missing"
  )
    throw missing();
  const item = shot.videoShotId
    ? timeline?.items.find(i => i.stableShotId === shot.videoShotId)
    : undefined;
  const selected = shot.videoShotId
    ? item?.referencedImageId === choice.id
    : choice.status === "current";
  if (selected && shot.pageUrl === choice.url)
    return { version: shot.revision };
  if (shot.revision !== input.expectedVersion) throw conflict();
  if (shot.videoShotId && !selected) {
    if (!timeline || input.timelineVersion !== timeline.version || !item)
      throw conflict();
    await updateStoryTimeline({
      ...input,
      expectedVersion: timeline.version,
      recordVideoRevision: true,
      items: timeline.items.map(i =>
        i.stableShotId === shot.videoShotId
          ? { ...i, referencedImageId: choice.id }
          : i
      ),
      overlays: timeline.overlays,
      visualLayerState: timeline.visualLayerState,
    });
  }
  if (shot.videoShotId) {
    await reflectVideoPictures(input, [shot.videoShotId]);
    const chapter = await getChapter(input.chapterId, input.userId);
    if (!chapter) throw missing();
    return { version: chapter.version };
  }
  return writeBookShotPicture({ ...input, url: choice.url });
}
export async function chooseBookShotPicture(input: BookSelection) {
  const { rows, timeline } = await pictureCatalog(input);
  return saveChoice(
    input,
    rows.find(
      s => s.chapterId === input.chapterId && s.moduleId === input.moduleId
    ),
    timeline
  );
}

export async function reflectVideoPictures(
  input: Scope & { editorName: string },
  videoShotIds: string[]
) {
  if (!videoShotIds.length) return;
  for (let pass = 0; pass < 3; pass++) {
    const rows = await bookShotPictures(input);
    const changes = rows.filter(
      r =>
        r.videoShotId &&
        videoShotIds.includes(r.videoShotId) &&
        r.currentUrl &&
        r.pageUrl !== r.currentUrl
    );
    if (!changes.length) return;
    const revisions = new Map<number, number>();
    for (const row of changes) {
      try {
        const saved = await writeBookShotPicture({
          ...input,
          chapterId: row.chapterId,
          moduleId: row.moduleId,
          url: row.currentUrl!,
          expectedVersion: revisions.get(row.chapterId) ?? row.revision,
        });
        revisions.set(row.chapterId, saved.version);
      } catch (e) {
        if (!(e instanceof TRPCError && e.code === "CONFLICT")) throw e;
      }
    }
  }
  const pending = (
    await bookShotPictures(input)
  ).some(
    r =>
      r.videoShotId &&
      videoShotIds.includes(r.videoShotId) &&
      r.currentUrl &&
      r.pageUrl !== r.currentUrl
  );
  if (pending) throw conflict();
}
