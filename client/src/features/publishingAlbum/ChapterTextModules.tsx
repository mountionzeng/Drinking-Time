import { readBookShotChapter } from "@shared/bookShotDocument";
import { BookPageOrImage, BookPageCatalog } from "./BookPageExcerpt";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { MediaPlayer } from "@/components/ui/media-player";
import { useBookModuleActions } from "./bookModuleActions";
import { compositionSources, compositionArticleContext, illustrationContext, illustrationParagraphs } from '@shared/bookImageComposition';
import { gatherBookMaterials, useBookImageCompositionSession } from './bookImageCompositionSession';
import { toast } from 'sonner';
import { BookVideoStartButton } from "@/features/bookVideo/BookVideoStartButton";
import { selectedPictureBlock, useBookCutSelection } from "../bookVideo/bookCutSelection";
import { useBookVideoSession } from '@/features/bookVideo/bookVideoSession';
import { mergeBookText } from "./mergeBookText";
import { INSERT_WAREHOUSE_BOOK, type WarehouseBookInsert } from "./warehouseBookInsert";
import { BookModuleConvert, type ModuleConversion } from "./BookModuleConvert";
import { readBookAudio } from "@shared/bookAudioBlock";
import { BookMusicInsert } from "./BookMusicInsert";
import { normalizeWritingColumns } from '@shared/bookWritingStyle';
import { confirmedBookCutToken, focusBookPictureChat, referenceBookPictureForEdit, useBookMediaSession } from "./bookMediaSession";
import { trpc } from "@/lib/trpc";
import { BookFrameCatalog, type BookPictureChatSource } from "./BookFrameChip";
import { shotVideoCandidateFrames } from "./bookVideoFrames";
import { bookVideoShotId } from "@shared/warehouseVideoSequence";
import { BookShotJoinPreview, type ShotJoinPreview } from "./BookShotJoinPreview";
import { bookBlockNumbers, chineseBookNumber } from "@shared/bookBlockNumbering";
import { storySpineStore } from "@/features/storyAgent/spine/storySpine";
import type { BookWritingStyle } from '@shared/bookWritingStyle';
import { blockAncestors, writingStyleOf, restoreStyledBlocks } from './chapterBlockTree';
import type { BookShotEditTarget } from "./BookShotDocument";
import { BookInlineImage } from "./BookImageCrop";
import { bookImageUrl, bookImageText, readBookImage } from "@shared/bookImageBlock";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react';
import { type TextPosition } from './moduleTextEditing';
import { writingBlockOffset, writingBlockPosition, splitWritingBlock, insertBlockText, blockBody, mergeWritingBlocks, restoreWritingBlocks, newWritingBlock, blockSubtreeEnd, isHeading, type WritingBlock } from './chapterBlockTree';
import { BookBlockCanvas } from './BookBlockCanvas';
import { BookFrameText } from "./BookFrameText";
import { reconcileFrameAnchors } from "./bookFrameAnchor";
import { deleteBookBlock } from './bookBlockLayout';
import { BookTextRangeOverlay, bookFieldStart, selectBookOffsets, syncBookTextScroll, useBookTextRange } from './useBookTextRange';
import { BookMathText } from './BookMathText';
import { BookDialogueText } from './BookDialogueText';
import { insideBookLatex, splitBookTextModules } from './bookLatex';
import { bookBlockContext, bookSelectionContext } from './bookBlockContext';
import { captureBookRewrite, applyBookRewrite } from './bookRewrite';
import { locateSentenceEdit, type SentenceEdit } from './sentenceEditTarget';
import { BookSentenceReview, reviewStillMatches, useBookSentenceReview } from './BookSentenceReview';
import type { BookRewriteTarget } from '@shared/bookRewrite';
import { textChanges } from './textChanges';
import { ChangedText, afterTextSlice, type WritingComparison } from './WritingComparison';
import type { LayoutModuleContext } from '@shared/layoutModuleContext';
import { BookImageImportBoundary } from './BookImageImportBoundary';
import { insertBookImages } from './bookImageInsert';

import { pictureSourcePages } from "@shared/pictureSourcePages";
import { PictureSourceLinks } from "./PictureSourceLinks";
import { continuesShotHeading, insertShotPictureFields, shotParagraphs } from "./bookShotParagraph";
import { readShotField } from "@shared/bookShotFormat";
import { ShotSubtitlePreview } from "./ShotSubtitlePreview";
import { openReading, selectedBookVersion, selectedReading } from "../publishingDraft/readingTrialSelection";
import { useBookPictureFocus } from "./bookPictureNavigation";
import { selectionContentFingerprint } from "@shared/selectionContext";
import { askProductionQuestion, bookActionReceipt, clearProductionQuestion, recordBookProductionTurn, videoFrameOrdinal } from "./bookProductionChat";
import { answeredSeconds, productionTurnHint, productionLabels, readProductionSeconds } from "@shared/bookShotProduction";
import { motionTextPrefix, readMotionDraft } from "./bookShotMotion";
import { bookPictureCoverage, bookPictureSlots, numberedBookPictureSources, requestsSilentTrack, shotActionHeading, shotOutputLabels, shotOutputSource, type ShotOutput } from "@shared/bookShotActions";

import { matchesPictureScene, revisePictureDescription, type PictureSelection } from "./savedPictureSource";
import { ShotCueButton } from "./ShotCueButton";
import { BookStoryboardTable } from "./BookStoryboardTable";
import { BookConfirmedShotVideoForShot } from "./BookConfirmedShotVideo";
import { shotCueSourceKey } from "./savedShotCue";

type Snapshot = TextPosition & { blocks: WritingBlock[] };
function readEditorShots(blocks: WritingBlock[], chapterId: number, showScenes?: boolean, preceding?: number) {
  return readBookShotChapter({ id: chapterId, blocks: {
    body: blockBody(blocks), writingStyle: writingStyleOf(blocks),
  } }, showScenes, preceding).shots;
}
type ChapterTextModulesProps = {
  storyboard?:boolean;
  manuscriptKind?: import('@shared/bookWorkflow').ManuscriptKind;
  table?:boolean;
  showScenes?: boolean;
  reviewMedia?: boolean;
  shotTarget?: BookShotEditTarget | null; onShotFocused?(): void;
  precedingShots?: number;
  footerActions?: ReactNode;
  importedChapterIds?: readonly string[];
  prepareMedia?(picture?: PictureSelection): Promise<void>;
  writingStyle?: BookWritingStyle;
  onFormattedChange?(body:string,style:BookWritingStyle):void;
  imageInsert?: MutableRefObject<((url: string) => void) | null>;
  comparison?: WritingComparison;
  value: string; onChange(value: string): void; disabled: boolean;
  selection: MutableRefObject<TextPosition | null>; formatScope?: string;
  contextSource?: { storyId: number; scope: string; chapterId: string };
  onContextChange?(context: LayoutModuleContext | null): void;
};

export function ChapterTextModules(props: ChapterTextModulesProps) {
  return props.contextSource ? <ConnectedChapterTextModules {...props} /> : <ChapterTextEditor {...props} />;
}

function ConnectedChapterTextModules(props: ChapterTextModulesProps) {
  const utils = trpc.useUtils();
  return <ChapterTextEditor {...props} utils={utils} />;
}

function ChapterTextEditor({ storyboard=false, manuscriptKind=storyboard?'storyboard':'text', table=false, showScenes, shotTarget, onShotFocused, reviewMedia, precedingShots, footerActions, importedChapterIds, prepareMedia, writingStyle, onFormattedChange, imageInsert, value, onChange, disabled, selection, formatScope, contextSource, onContextChange, comparison , utils }: ChapterTextModulesProps & { utils?: ReturnType<typeof trpc.useUtils> }) {
  const _ui = useDesktopUiText();
  const cutSelection = useBookCutSelection();
  const sentenceReview = useBookSentenceReview(contextSource);
  const changes = useMemo(() => comparison ? textChanges(comparison.body, value) : [], [comparison?.body, value]);
  // An imported heading can be visually open even if its previously saved
  // collapsed flag is true. Splitting that visible heading must still insert
  // text under the heading, never as a sibling chapter.
  const editableBlocks = (id: string) => importedChapterIds?.includes(id)
    ? blocks.map(item => item.id === id && item.collapsed ? { ...item, collapsed: false } : item)
    : blocks;
  const key = formatScope ? `chapter-block-formats:${formatScope}` : null;
  const [blocks, setBlocks] = useState(() => {
    if (writingStyle) return restoreStyledBlocks(value,writingStyle);
    try { return restoreWritingBlocks(value, key ? JSON.parse(localStorage.getItem(key) || 'null') : null); }
    catch { return restoreWritingBlocks(value, null); }
  });
  const inlineReviews = !comparison && !disabled && sentenceReview
    ? new Map([...sentenceReview.pending].filter(([, review]) => reviewStillMatches(blocks, review.proposal)))
    : undefined;
  const shotRelations = useMemo(() => storyboard
    ? readEditorShots(blocks, Number(contextSource?.chapterId ?? 0), showScenes, precedingShots)
    : [], [storyboard, blocks, contextSource?.chapterId, showScenes, precedingShots]);
  function goToLinkedShot(id:string) {
    const index=blocks.findIndex(b=>b.id===id);
    if(index<0) return;
    const ancestors=blockAncestors(blocks,id);
    if(blocks.some(b=>ancestors.includes(b.id) && b.collapsed)) commit(blocks.map(b=>ancestors.includes(b.id)?{...b,collapsed:false}:b),writingBlockOffset(blocks,index),false);
    setActiveId(id);
    requestAnimationFrame(()=>{const field=fields.current[index];field?.focus({preventScroll:true});field?.scrollIntoView({block:"center"});});
  }
  const storyboardParagraphs = useMemo(() => storyboard ? shotParagraphs(blocks) : undefined, [storyboard, blocks]);
  // Legacy plain-text chapters have no stable module IDs on the server yet.
  // Persist the same IDs rendered here before media preparation can quote them.
  useLayoutEffect(() => {
    if (!writingStyle && onFormattedChange && blockBody(blocks) === value)
      onFormattedChange(value, writingStyleOf(blocks));
  }, [writingStyle, value, blocks, onFormattedChange]);
  const [conversion,setConversion]=useState<(ModuleConversion & { fromSavedVersion?: boolean; edition?: {version:string;reading:string} }) | null>(null);
  // Reset the old chapter before a pending cue opens its dialog in the new chapter.
  useLayoutEffect(()=>setConversion(null),[formatScope]);
  const motion = useRef<{id: string; prompt: string; durationSec: number; renderConfirmedCut: boolean} | null>(null);
  const [editingHeading, setEditingHeading] = useState<string | null>(null);
  const pendingMotion = useRef(0);
  const [captions,setCaptions] = useState<{moduleId:string; title:string; text:string; heading:string; seconds:number}|null>(null);
  const questionOwner = useRef<string | null>(null);
  const frameCatalog = useContext(BookFrameCatalog);
  const [joinPreview, setJoinPreview] = useState<ShotJoinPreview>();
  const currentFrameCatalog = useRef(frameCatalog);
  currentFrameCatalog.current = frameCatalog;
  useEffect(() => () => clearProductionQuestion(formatScope), [formatScope]);
  const shotSeconds = (rows: WritingBlock[], id: string) => readProductionSeconds(rows.filter(b=>b.parentId===id).map(b=>b.text));
  async function prepareShotVideo(shotId:string, prompt:string, durationSec:number, image:Pick<WritingBlock,"id"|"text">, renderConfirmedCut = false) {
    const scope = mountedScope.current, request = ++pendingMotion.current;
    const latest = mediaLatest.current;
    if (!scope || latest.disabled || !latest.prepareMedia) return;
    if (prompt.length > 2000) throw Error("渲染一次最多使用 2000 字运镜要求。");
    await latest.prepareMedia();
    if (mountedScope.current !== scope || request !== pendingMotion.current || mediaLatest.current.disabled) return;
    const current = mediaLatest.current.blocks;
    if (readMotionDraft(current,shotId).values.map(s=>s.trim()).filter(Boolean).join("\n\n") !== prompt ||
        shotSeconds(current,shotId) !== durationSec || !current.some(b=>b.id===image.id && b.text===image.text) ||
        !blockAncestors(current,image.id).includes(shotId))
      throw Error("本镜已变化，请重新选择。");
    motion.current={id:image.id,prompt,durationSec,renderConfirmedCut}; setSelectedModuleIds([]); setActiveId(image.id); setMediaSelection(n=>n+1);
    return true;
  }
  function videoFrameKey(rows: WritingBlock[], shotIndex: number) {
    const { accountId, activeStoryId } = storySpineStore.getState();
    return selectionContentFingerprint(JSON.stringify([accountId, activeStoryId, contextSource?.scope, contextSource?.chapterId,
      selectedReading(accountId, activeStoryId), activeStoryId && selectedBookVersion(accountId, activeStoryId),
      shotCueSourceKey(rows, shotIndex, "video")]));
  }
  function previousShotVideo(rows: WritingBlock[], shotIndex: number) {
    const previous = rows.slice(0, shotIndex).findLast(row => row.format === "shot");
    return previous && currentFrameCatalog.current.find(row =>
      row.chapterId === Number(contextSource?.chapterId) && row.moduleId === previous.id)?.confirmedVideo;
  }
  async function selectVideoFrame(shotNo: number, sourceKey: string, ordinal: string, join?: Pick<ShotJoinPreview, "takeId" | "endSec">) {
    const rows = mediaLatest.current.blocks;
    const numbers = bookBlockNumbers(writingStyleOf(rows), precedingShots);
    const index = rows.findIndex(row => row.format === "shot" && numbers.get(row.id)?.shotNumber === shotNo);
    if (index < 0 || videoFrameKey(rows, index) !== sourceKey) return "本镜内容已变化，请重新点视频标签选择起始图。";
    const shot = rows[index];
    const frames = shotOutputSource(rows, index, "video")?.images ?? [];
    if (ordinal === "join") {
      const video = previousShotVideo(rows, index);
      const opening = frames[0] && bookImageUrl(frames[0].text);
      if (!video?.endSec || !opening) return "上一镜的确认视频或本镜开场图已变化，请重新点视频标签。";
      setJoinPreview({ shotNo, takeId: video.takeId, endSec: Number(video.endSec.toFixed(3)), tailUrl: `/api/video-frames/${video.takeId}?atSec=${video.endSec.toFixed(3)}&before=1`, opening, sourceKey });
      return "已打开上一镜实际尾帧到本镜第一张的叠化预览。看完可以继续准备本镜视频。";
    }
    if (join) {
      const video = previousShotVideo(rows,index);
      if (video?.takeId !== join.takeId || Number(video?.endSec?.toFixed(3)) !== join.endSec)
        return "上一镜确认视频已变化，请重新选择。";
    }
    const frameIndex = frames.findIndex((_, i) => Number(ordinal) === i + 1 || ordinal === chineseBookNumber(i + 1));
    if (frameIndex < 0) return;
    const prompt = readMotionDraft(rows, shot.id).values.map(value => value.trim()).filter(Boolean).join("\n\n");
    const seconds = shotSeconds(rows, shot.id);
    const frame = frames[frameIndex];
    if (!utils || !contextSource || !seconds || (!join && !await prepareShotVideo(shot.id, prompt, seconds, frame, true))) return "本镜已切换，请重新选择。";
    const target = {storyId:contextSource.storyId, chapterId:Number(contextSource.chapterId), moduleId:frame.id};
    const stillCurrent = () => {
      const latest = mediaLatest.current;
      const owner = latest.blocks.findIndex(row => row.id === shot.id);
      return mountedScope.current === contextSource.scope && !latest.disabled &&
        owner >= 0 && videoFrameKey(latest.blocks,owner) === sourceKey;
    };
    const label = `第 ${String(shotNo).padStart(2, "0")} 镜`;
    if (join) {
      await mediaLatest.current.prepareMedia?.();
      if (!stillCurrent()) return "本镜已变化，请重新选择。";
    }
    const quote = await utils.bookMedia.resolve.fetch({...target,durationSec:seconds,videoPrompt:prompt},{staleTime:0});
    if (!stillCurrent()) return "本镜已变化，请重新选择。";
    if (!quote.image || quote.image.url !== bookImageUrl(frame.text)) return label + "的起始图已变化，请重新选择。";
    if (quote.videoIssue) return label + " · " + quote.videoIssue;
    const fingerprint = quote.videoQuoteFingerprint;
    if (!quote.videoCutPreview || quote.videoCost !== 0 || quote.videoDurationSec !== seconds || !fingerprint)
      return join ? `${label}还缺明确的片内切点和完整时长。可以在书稿补上「第几秒切到第二张」，再发这条要求。`
        : `${label}已选第 ${frameIndex + 1} 张作起始画面。涉及费用时，请在视频卡片确认后生成。`;
    const takeQuery = {...target,imageId:quote.image.id,pictureCutQuote:fingerprint};
    const readyReceipt = (takeId: number) => join
      ? `${label}的衔接渲染计划 · 预览 #${takeId} · 上一镜 #${join.takeId} · ${join.endSec} 秒`
      : `${label}的切换预览 #${takeId} 已可播放。`;
    const existing = await utils.bookMedia.latestVideo.fetch(takeQuery,{staleTime:0});
    if (!stillCurrent()) return "本镜已变化，请重新选择。";
    if (existing?.status === "available" && existing.videoUrl) return readyReceipt(existing.id);
    if (existing?.status === "processing") return `${label}正在本地渲染，可在视频卡片查看进度。`;
    if (existing?.status === "failed") return `${label}上次本地渲染失败，可在视频卡片重试。`;
    const reply = await utils.client.bookMedia.video.mutate({
      ...target,imageId:quote.image.id,prompt,durationSec:seconds,quoteFingerprint:fingerprint,
      pictureCutPreview:true,estimatedCny:0,operationToken:confirmedBookCutToken(fingerprint),
    });
    if ("take" in reply && reply.take) utils.bookMedia.latestVideo.setData(takeQuery,reply.take);
    if (reply.status !== "ok") return `${label}本地渲染失败。${reply.error}`;
    void utils.bookMedia.latestVideo.invalidate({...target,imageId:quote.image.id,localCutHistory:true});
    void utils.storyAgent.storyVideoAssets.invalidate({storyId:target.storyId});
    void utils.storyAgent.storyMaterialState.invalidate({storyId:target.storyId});
    return reply.take.videoUrl ? (join ? readyReceipt(reply.take.id) : `${label}已渲染完成。可播放切换预览 #${reply.take.id}，确认后再放回书稿。`)
      : `${label}正在本地渲染，可在视频卡片查看进度。`;
  }
  async function produceShot(index:number,kind:ShotOutput,selectedImage?:string,fromSavedVersion=false,chatAction?:string,initialDescription?:string,extraPictures?:number) {
    const rows = mediaLatest.current.blocks;
    const source=shotOutputSource(rows,index,kind,kind === "image");
    if(!source || !contextSource || disabled || comparison)return;
    const request = ++pendingMotion.current;
    clearProductionQuestion(formatScope);
    questionOwner.current = source.owner.id;
    const {id:ownerId} = source.owner;
    const scope = contextSource.scope, spine = storySpineStore.getState(), storyId = contextSource.storyId;
    const shotNo = bookBlockNumbers(writingStyleOf(rows),precedingShots).get(ownerId)?.shotNumber ?? 1;
    const title = "第 " + String(shotNo).padStart(2,"0") + " 镜";
    const reading = selectedReading(spine.accountId,storyId);
    const version = selectedBookVersion(spine.accountId,storyId);
    const sameScope = () => {
      const now = storySpineStore.getState();
      return mountedScope.current===scope && !mediaLatest.current.disabled && now.activeStoryId===storyId &&
        now.accountId===spine.accountId && now.storyScopeEpoch===spine.storyScopeEpoch && selectedReading(now.accountId,storyId)===reading &&
        selectedBookVersion(now.accountId,storyId)===version;
    };
    const fingerprint = (items:WritingBlock[])=>JSON.stringify(items.filter(b=>b.id===ownerId || b.parentId===ownerId).map(b=>[b.id,b.text,b.videoRole]));
    const original = fingerprint(rows);
    const current = () => sameScope() && fingerprint(mediaLatest.current.blocks)===original;
    const ask = (prompt:string, answer:(text:string)=>Promise<string>, frame?: {shotNo:number;sourceKey:string;choices?:"join"|"stills"})=>{
      askProductionQuestion({storyId,scope:formatScope ?? scope,current,answer,frame},title+" · "+prompt,chatAction ?? "制作"+title+"的"+(kind==="sfx"||kind==="subtitle"?shotOutputLabels[kind].name:productionLabels[kind]));
      window.dispatchEvent(new CustomEvent("dt:open-creation-chat",{detail:{focusComposer:true,preserveSelection:true,followLatest:true}}));
    };
    const appendCue = async(label:string,value:string)=>{
      if (!current()) throw Error("本镜内容已变化，请重新点选。");
      const latest = mediaLatest.current.blocks;
      const planned = kind === "image" && numberedBookPictureSources(latest, ownerId).find(picture => picture.moduleId === source.moduleId);
      const fieldIndex = planned ? latest.findIndex(row => row.id === planned.moduleId) : -1;
      const old = latest[fieldIndex];
      const field = old ? { ...old, text: shotActionHeading(old.text)!.prefix + value } : newWritingBlock(label+"："+value,ownerId);
      const at = old ? fieldIndex : blockSubtreeEnd(latest,latest.findIndex(b=>b.id===ownerId));
      const next=[...latest.slice(0,at),field,...latest.slice(at + (old ? 1 : 0))];
      if (blockBody(next).length>200000) throw Error("文章过长，无法保存本次补充。");
      commitLatest.current(next,writingBlockOffset(next,at),false);
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (!sameScope() || !mediaLatest.current.blocks.some(b=>b.id===field.id && b.text===field.text)) throw Error("本镜已切换，请重新打开。");
      await mediaLatest.current.prepareMedia?.();
      if (sameScope()) produceShot(mediaLatest.current.blocks.findIndex(b=>b.id===(planned ? field.id : ownerId)),kind,selectedImage);
    };
    function collect(field:"image"|"video"|"music"|"narration"|"sfx"|"subtitle"|"duration",question:string, maximumSeconds = 10) {
      const label=field==="duration" ? "已确认视频时长" : field==="sfx" || field==="subtitle" ? shotOutputLabels[field].name : productionLabels[field];
      const hint=field!=="sfx" && field!=="subtitle" && !reading && !reviewMedia ? productionTurnHint(spine.messages,shotNo,field) : "";
      const useAnswer=async(text:string) => {
        const seconds=field==="duration" ? answeredSeconds(text,maximumSeconds) : undefined;
        const minimumSeconds = maximumSeconds > 10 ? 2 : 1;
        if (field==="duration" && (!seconds || seconds < minimumSeconds)) {
          ask(`请告诉我本镜总长，填 ${minimumSeconds}–${maximumSeconds} 之间的整秒数。`,useAnswer);
          return "";
        }
        if (text.length>2000) { ask("单项最多 2000 字，请缩短这条要求。",useAnswer); return ""; }
        await appendCue(label,seconds ? seconds+"秒" : text);
        return "";
      };
      if (hint && (field!=="duration" || answeredSeconds(hint,maximumSeconds))) { void useAnswer(hint).catch(err=>toast.error(err.message)); return; }
      ask(question,useAnswer);
    }
    if(kind==="video") {
      const prompt=readMotionDraft(rows,ownerId).values.map(s=>s.trim()).filter(Boolean).join("\n\n");
      if (!prompt) {collect("video","这段视频里，主体或镜头要怎样动？也可以说「固定机位」。");return;}
      const seconds=shotSeconds(rows,ownerId);
      const chosen = selectedImage ?? (bookImageUrl(rows[index].text) ? rows[index].id : undefined);
      if (seconds===undefined) {
        const slots = bookPictureSlots(rows, ownerId);
        const maximum = !chosen && slots.length >= 2 ? 16 : 10;
        collect("duration",`这段视频总共几秒？当前最多可制作 ${maximum} 秒。`, maximum);
        return;
      }
      if (!chosen && spine.accountId && (!fromSavedVersion || shotTarget?.currentEditionPictures)) {
        const chapterId = Number(contextSource.chapterId);
        const matchesShot = (shot: (typeof frameCatalog)[number]) => shot.chapterId === chapterId && shot.moduleId === ownerId;
        const stillCurrent = () => current() && request === pendingMotion.current;
        try {
          let shot = currentFrameCatalog.current.find(matchesShot);
          if (utils && !shot && !source.images.length && bookPictureSlots(rows, ownerId).length) {
            const catalog = await utils.chapters.shotPictures.fetch({storyId,accountId:spine.accountId});
            if (!stillCurrent()) return;
            shot = catalog.find(matchesShot);
          }
          const frames = shotVideoCandidateFrames(rows, ownerId, shot, table, seconds);
          if (frames) {
            if (frames.length > 5) { toast.info("本次最多支持五张连续图，请在对话里选择要制作的图位。"); return; }
            const missing = frames.find(frame => !frame.displayed);
            if (missing) {
              const question = missing.url ? `第 ${missing.number} 张尚未关联到本镜仓库，请核对这张图。`
                : `第 ${missing.number} 张还缺画面。回复「先做画面」即可准备这张图。`;
              const choose = async (text:string) => {
                if (/^(?:先做画面|先出图|生成图片)[。！!]?$/u.test(text))
                  await produceShot(mediaLatest.current.blocks.findIndex(row => row.id === missing.moduleId), "image");
                else ask(question,choose);
                return "";
              };
              ask(question,choose);
              return;
            }
            const limit = frames.length >= 2 ? 16 : 10;
            const min = frames.length > 2 ? frames.length-1 : frames.length;
            if (!Number.isInteger(seconds) || seconds < min || seconds > limit) {
              toast.info(`请在书稿把本镜时长设为 ${min}–${limit} 整秒。`);
              return;
            }
            await mediaLatest.current.prepareMedia?.();
            const target = await bookVideoShotId(chapterId, ownerId);
            if (!stillCurrent()) return;
            const action = chatAction ?? "制作" + title + "的视频";
            const first = frames[0].displayed!;
            const second = frames[1]?.displayed;
            useBookImageCompositionSession.getState().setSession(null);
            if (second) {
              useBookMediaSession.getState().setSession(null);
              const ids = frames.map(frame=>frame.displayed!.id);
              if (utils && frames.length>2 && frames.some(frame=>frame.isCandidate)) {
                const assets=await utils.creationAgent.getProjectAssets.fetch({storyId});
                if (!stillCurrent()) return;
                for (const [index,frame] of frames.entries()) {
                  if (!frame.isCandidate) continue;
                  const revisions=new Set([ids[index]]);
                  for (const asset of [...assets].sort((a,b)=>a.id-b.id)) {
                    if (asset.generationType==="inpaint" && asset.parentImageId && revisions.has(asset.parentImageId) &&
                        asset.availability!=="missing" && asset.status!=="rejected") revisions.add(asset.id);
                  }
                  ids[index]=Math.max(...revisions);
                }
              }
              const description = ids.length === 2 ? `用 #${first.id} 开场，切到 #${second.id}。请核对两段动作和报价。` :
                "按书稿顺序使用 "+frames.map((frame,i)=>"#"+ids[i]+(frame.isCandidate ? "（候选）" : "")).join(" → ")+"。请核对每段动作和报价。";
              recordBookProductionTurn(storyId, action, title+description,
                () => `book-selected-video:${ids.join(":")}:${target}:${crypto.randomUUID()}`);
            } else {
              useBookMediaSession.getState().setSession({key:"candidate-video:"+first.id, accountId:spine.accountId,
                epoch:spine.storyScopeEpoch, storyId, chapterId, moduleId:frames[0].moduleId, shotNo,
                candidateImageId:first.id, imageUrl:first.url, durationSec:seconds, motionPrompt:prompt});
              recordBookProductionTurn(storyId, action, `${title}已用图片 #${first.id} 准备 ${seconds} 秒视频，请核对运镜和报价。`);
            }
            window.dispatchEvent(new CustomEvent("dt:open-creation-chat",{detail:{storyId,focusComposer:true,preserveSelection:true,followLatest:true}}));
            return;
          }
        } catch (error) {
          if (stillCurrent()) toast.error(error instanceof Error ? error.message : "暂时无法读取本镜画面，请再试一次。");
          return;
        }
      }
      if (!Number.isInteger(seconds) || seconds<1 || seconds>10) {toast.info("当前只支持 1–10 整秒，请在原文调整视频时长。");return;}
      // An explicitly opened video block may reuse its own poster. The shot picker lists only placed stills.
      const image = chosen ? source.images.find(b=>b.id===chosen) ?? (chosen===rows[index].id && bookImageUrl(rows[index].text) ? rows[index] : undefined)
        : source.images.length===1 ? source.images[0] : undefined;
      const shotIndex = rows.findIndex(row => row.id === ownerId);
      const priorVideo = !chosen && source.images.length ? previousShotVideo(rows, shotIndex) : undefined;
      if (!image || priorVideo?.endSec) {
        const options = source.images;
        const choices = priorVideo?.endSec ? "join" : options.length > 1 ? "stills" : undefined;
        const frame = options.length ? {shotNo, sourceKey:videoFrameKey(rows, shotIndex), choices} as const : undefined;
        const question = choices === "join"
          ? "建议先用上一镜已确认视频的尾帧接到本镜第一张，再决定是否直接开场。也可以在下面写你的衔接想法。"
          : options.length ? "我建议从正文第一张开始，按现有顺序接后面的画面。你也可以改选第二张，或写自己的想法。"
            : "本镜还缺起始图。回复「先做画面」准备一张，或将已有图片插入本镜。";
        const choose=async(text:string):Promise<string>=>{
          const ordinal = text === "join" || text === "1" || text === "2" ? text : videoFrameOrdinal(text);
          if (frame && ordinal) {
            const receipt = await selectVideoFrame(shotNo, frame.sourceKey, ordinal);
            if (receipt) return receipt;
          }
          const at=mediaLatest.current.blocks.findIndex(b=>b.id===ownerId);
          if (/^(?:先做画面|先出图|生成图片)[。！!]?$/u.test(text)) produceShot(at,"image");
          else ask(question,choose,frame);
          return "";
        };
        ask(question,choose,frame);return;
      }
      void prepareShotVideo(ownerId,prompt,seconds,image).catch(error=>toast.error(error.message));
      return;
    }
    if (kind === "image") {
      const pictures = numberedBookPictureSources(rows, ownerId);
      if (pictures.length > 1 && !pictures.some(picture => picture.moduleId === source.moduleId)) {
        const options = pictures.map(picture => `第 ${picture.number} 张 · ${picture.prompt}`).join("\n");
        const question = "想先做哪张？每张会保留在同一镜。\n" + options;
        const choose = async (text: string): Promise<string> => {
          if (!current()) return "本镜内容已变化，请重新点选。";
          const number = /^(?:先做|先画|选择|选|做)?\s*第?\s*([\d一二三四五六七八九十百零]+)\s*(?:张|幅)?(?:图|画面)?[。！!]?$/u.exec(text.trim())?.[1];
          const picture = pictures.find(item => item.number === Number(number) || chineseBookNumber(item.number) === number);
          if (!picture) { ask(question, choose); return ""; }
          produceShot(mediaLatest.current.blocks.findIndex(row => row.id === picture.moduleId), "image", undefined, fromSavedVersion);
          return "已打开第 " + picture.number + " 张画面的渲染窗口，可以核对描述和参考图。";
        };
        ask(question, choose);
        return;
      }
    }
    if(!source.prompt) {
      const missing={image:"希望这张静帧里能看到什么？",music:"这段希望听到什么配乐？也可以说「不加配乐」。",narration:"这段实际要说哪句话？也可以说「无旁白」。",subtitle:"希望屏幕显示哪些字？",sfx:"本镜需要听到什么现场声音？"};
      collect(kind,missing[kind]);return;
    }
    if(requestsSilentTrack(kind, source.prompt)) {toast.info(_ui("本镜已标明留白，可以直接继续。"));return;}
    if(kind==="subtitle") {
      const children=rows.filter(b=>b.parentId===source.owner.id);
      const duration=children.map(b=>b.text.match(/^(?:时长[：:]\s*)?(\d+(?:\.\d+)?)\s*秒/)).find(Boolean);
      const lastSecond=Number(source.label.match(/第\s*(\d+(?:\.\d+)?)\s*秒(?:前)?\s*(?:收住|结束|停止)/)?.[1]);
      setCaptions({moduleId:source.moduleId,title:source.owner.text,text:source.prompt,heading:source.label,
        seconds:shotSeconds(rows,ownerId)||Number(duration?.[1])||Math.max(lastSecond||0,5)});return;
    }
    const parts=source.parts.map(({id,text})=>({id,text}));
    const linkPicture = kind === "image" && storyboard;
    const slots = linkPicture ? bookPictureSlots(rows,ownerId) : [];
    const slot = slots.find(p=>p.partIds.has(parts[0].id));
    if (slot) useBookPictureFocus.setState({at:{chapterId:Number(contextSource.chapterId), moduleId:slot.moduleId, shotId:ownerId,
      shotNo, number:slot.number, storyId, epoch:spine.storyScopeEpoch, versionId:version, reading}});
    const sceneLink = linkPicture ? (rows === blocks ? shotRelations :
      readEditorShots(rows, Number(contextSource.chapterId), showScenes, precedingShots)).find(s => s.moduleId === ownerId)?.link : undefined;
    if (chatAction && sameScope()) {
      recordBookProductionTurn(storyId, chatAction, title + (slot ? "第 "+slot.number+" 张" : "") + (extraPictures === undefined
        ? "的画面已打开，可以在渲染窗口核对描述、提示词和参考图。" : "的原文已定位。可以核对每张补图的描述，确认后写入本镜。"));
    }
    setConversion({
      ...parts[0], kind, selectionId: rows[index].id, prompt: source.prompt, fromSavedVersion,
      pictureFields: source.pictureFields, initialDescription,
      ...(slot ? {pictureModuleId:slot.moduleId, nextPicture:Math.max(...slots.map(p=>p.number))+1, extraPictures,
        sequence:bookPictureCoverage(slots,slot.moduleId), edition:{version,reading}} : {}),
      heading: _ui(shotOutputLabels[kind].name) + (shotActionHeading(source.label)?.detail ?? ""),
      ...(linkPicture ? { shotOwner: ownerId, precedingShots, sceneLink: sceneLink?.reason === "同一场景" ? sceneLink : undefined } : {}),
      ...(parts.length > 1 ? { parts } : {}),
    });
  }
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedModuleIds, setSelectedModuleIds] = useState<string[]>([]);
  const textRange = useBookTextRange({ blocks, disabled: disabled || Boolean(comparison), scope: formatScope, selection, commit });
  const latestReview = inlineReviews && [...inlineReviews.values()].at(-1);
  const latestReviewId = latestReview?.id;
  const latestReviewBlock = latestReview?.proposal.target.parts[0].id;
  useLayoutEffect(() => {
    if (!latestReviewBlock) return;
    const frame = requestAnimationFrame(() => {
      const preview = textRange.root.current?.querySelector<HTMLElement>(
        `[data-book-sentence-review="${CSS.escape(latestReviewBlock)}"]`
      );
      preview?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [latestReviewId, latestReviewBlock, textRange.root]);
  const [mediaSelection, setMediaSelection] = useState(0);
  function editPictureInChat(source: BookPictureChatSource) {
    if (!contextSource || !prepareMedia || disabled || comparison) return;
    const block = blocks.find(item => item.id === source.blockId && bookImageUrl(item.text) === source.url);
    if (block) {
      motion.current = null;
      setSelectedModuleIds([]);
      setMediaSelection(value => value + 1);
      setActiveId(block.id);
      focusBookPictureChat(contextSource.storyId);
    } else if (source.imageId) {
      setActiveId(null);
      try {
        referenceBookPictureForEdit(contextSource.storyId, { imageId: source.imageId, imageUrl: source.url, label: "#" + source.imageId });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : _ui("这张图片暂时无法加入对话"));
      }
    } else toast.info(_ui("书稿图片已变化，请重新选择。"));
  }
  const module = useMemo(() => contextSource && blockBody(blocks) === value
    ? (selectedModuleIds.length > 1 ? bookSelectionContext(blocks, selectedModuleIds, contextSource) : bookBlockContext(blocks, activeId, contextSource)) : null,
    [blocks, activeId, selectedModuleIds, value, contextSource?.storyId, contextSource?.scope, contextSource?.chapterId]);
  useLayoutEffect(() => { onContextChange?.(module); }, [module, onContextChange]);
  const mediaLatest = useRef({ blocks, disabled, prepareMedia });
  mediaLatest.current = { blocks, disabled, prepareMedia };
  const commitLatest = useRef(commit); commitLatest.current = commit;
  function addShotPictureFields(ownerId: string, descriptions: string[], mode: "split" | "append", beats?:WritingBlock["pictureBeat"][]) {
    const { blocks: rows, disabled: blocked } = mediaLatest.current;
    if (blocked) throw new Error("本镜已变化，请重新选择。");
    const { blocks: next, at, added } = insertShotPictureFields(rows, ownerId, descriptions, mode,beats);
    if (!commitLatest.current(next, writingBlockOffset(next, at) + added[0].text.length, true))
      throw new Error("无法在当前稿件添加画面。");
    return added;
  }
  async function savePictureFields(scope: string, ownerId: string, descriptions: string[], mode: "split" | "append", beats?:WritingBlock["pictureBeat"][]) {
    const added = addShotPictureFields(ownerId, descriptions, mode,beats);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const { blocks: current, prepareMedia: save } = mediaLatest.current;
    if (mountedScope.current !== scope || !added.every(field => current.some(row => row.id === field.id && row.text === field.text)))
      throw new Error("文章已切换，请重新核对。");
    fields.current[current.findIndex(row => row.id === added[0].id)]?.scrollIntoView({ block: "nearest", inline: "nearest" });
    await save?.();
  }
  const compositionSelection = useRef<string[]>([]);
  compositionSelection.current = selectedModuleIds.length ? selectedModuleIds : activeId ? [activeId] : [];
  const mountedScope = useRef(contextSource?.scope);
  mountedScope.current = contextSource?.scope;
  useEffect(() => {
    mountedScope.current = contextSource?.scope;
    return () => { mountedScope.current = undefined; };
  }, [contextSource?.scope]);
  async function composeImage(instruction = '', requestedIds?: string[], resumeOnly = false, openParameters = false) {
    if (!contextSource || !mediaLatest.current.prepareMedia || mediaLatest.current.disabled) throw new Error('请先打开可编辑的文章');
    const scope = contextSource.scope, spine = storySpineStore.getState();
    const sources = compositionSources(mediaLatest.current.blocks, requestedIds ?? compositionSelection.current);
    const articleContext = compositionArticleContext(mediaLatest.current.blocks, sources);
    const assertSource = (context?: typeof sources) => {
      const latest = mediaLatest.current, current = storySpineStore.getState();
      if (mountedScope.current !== scope || current.accountId !== spine.accountId || current.storyScopeEpoch !== spine.storyScopeEpoch)
        throw new Error('书稿页面已重新打开，请从图像记录接续方案');
      if (latest.disabled) throw new Error('书稿正在保存，请稍后再确认');
      if (sources.some(s => latest.blocks.find(b => b.id === s.id)?.text !== s.text))
        throw new Error('文章或所选模块已变化，请重新选择');
      if (context?.length && JSON.stringify(compositionArticleContext(latest.blocks, sources)) !== JSON.stringify(context))
        throw new Error('插画对应的正文已变化，请重新打开方案');
    };
    assertSource();
    await mediaLatest.current.prepareMedia();
    assertSource();
    gatherBookMaterials(sources.map(s => s.id));
    useBookMediaSession.getState().setSession(null);
    useBookVideoSession.getState().setSession(null);
    useBookImageCompositionSession.getState().setSession({
      key: crypto.randomUUID(), scope, accountId: spine.accountId, epoch: spine.storyScopeEpoch,
      createdAt:Date.now(),resumeOnly,openParameters,manuscriptKind,
      illustration:manuscriptKind==='text' ? illustrationContext(mediaLatest.current.blocks,sources) : undefined,
      storyId: contextSource.storyId, chapterId: Number(contextSource.chapterId), sources, articleContext, instruction,
      prepare: async context => { assertSource(context); await mediaLatest.current.prepareMedia!(); assertSource(context); },
      insert: async (url, previousUrl, context) => {
        assertSource(context);
        const latest = mediaLatest.current.blocks;
        if (latest.some(b => bookImageUrl(b.text) === url)) return;
        const previousIndex = previousUrl ? latest.findIndex(b => bookImageUrl(b.text) === previousUrl) : -1;
        const anchor = Math.max(...sources.map(source => latest.findIndex(b => b.id === source.id)));
        const at = previousIndex >= 0 ? previousIndex : isHeading(latest[anchor]) ? blockSubtreeEnd(latest, anchor) : anchor + 1;
        const added = newWritingBlock(bookImageText(url), ['scene','shot'].includes(latest[anchor].format) ? latest[anchor].id : latest[anchor].parentId);
        if (manuscriptKind==='text' && sources.length===1) {
          const source = latest[anchor];
          if (illustrationParagraphs([source]).length) added.pictureTextAnchor = {moduleId:source.id,offset:source.text.length};
          else if (bookImageUrl(source.text)) added.pictureTextAnchor = source.pictureTextAnchor;
        }
        let next = previousIndex >= 0 ? latest.map((b,i) => i === at ? { ...b, text: bookImageText(url) } : b)
          : [...latest.slice(0, at), added, ...latest.slice(at)];
        if (previousIndex < 0 && (latest[anchor].format === 'scene' || latest[anchor].format === 'shot'))
          next = next.map(b => b.id === latest[anchor].id ? {...b, collapsed:false} : b);
        if (blockBody(next).length > 200000) throw new Error('文章已达到长度上限');
        commitLatest.current(next, writingBlockOffset(next, at), false);
        // Wait for the editor's state/save closure to see the inserted block.
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        if (mountedScope.current !== scope) throw new Error('已切换文章');
        await mediaLatest.current.prepareMedia!();
      },
    });
  }
  const composeLatest = useRef(composeImage); composeLatest.current = composeImage;
  const warehouseAnchor=useRef(activeId);warehouseAnchor.current=activeId;
  useLayoutEffect(() => {
    if (!contextSource || disabled || comparison || blockBody(blocks) !== value) return;
    const session = {
      scope: contextSource.scope, storyId: contextSource.storyId,
      chapterId:Number(contextSource.chapterId),
      async linkIllustration(blockId:string,url:string,paragraphId:string) {
        assertCurrent();
        const row = blocks.find(b=>b.id===blockId && bookImageUrl(b.text)===url);
        const host = illustrationParagraphs(blocks).find(b=>b.id===paragraphId);
        if (manuscriptKind!=='text' || !row || (paragraphId && !host) || !mediaLatest.current.prepareMedia)
          throw new Error('请重新打开当前文字稿并选择插图和段落');
        const next = blocks.map(b=>b===row ? {...b,pictureTextAnchor:host?{moduleId:host.id,offset:host.text.length}:undefined} : b);
        if (!commitLatest.current(next,writingBlockOffset(next,blocks.indexOf(row)),false))
          throw new Error('未能保存段落关联，请核对当前书稿。');
        await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
        if(mountedScope.current!==contextSource.scope) throw new Error('已切换文章');
        await mediaLatest.current.prepareMedia!();
        await utils?.bookMedia.compositionHistory.invalidate({storyId:contextSource.storyId});
      },
      chapterDocument: { body: value, blocks, chapterId: contextSource.chapterId },
      selectVideoFrame,
      async preparePreviousTailPlan(shotNo: number, previousShotNo: number) {
        const rows = mediaLatest.current.blocks;
        const numbers = bookBlockNumbers(writingStyleOf(rows), precedingShots);
        const index = rows.findIndex(row => row.format === "shot" && numbers.get(row.id)?.shotNumber === shotNo);
        const previous = rows.slice(0, Math.max(0,index)).findLast(row => row.format === "shot");
        if (index < 0 || !previous || numbers.get(previous.id)?.shotNumber !== previousShotNo)
          return "请打开同时包含这两个相邻镜头的分镜稿，再发这条要求。";
        const video = previousShotVideo(rows,index);
        if (!video?.endSec) return "上一镜还没有已确认的视频。确认后，我才能用它的实际尾帧做这镜的开场。";
        const frames = shotOutputSource(rows,index,"video")?.images ?? [];
        if (frames.length !== 2) return "这个衔接方案需要本镜已有两张按顺序放进书稿的画面。";
        return selectVideoFrame(shotNo,videoFrameKey(rows,index),"1",{
          takeId:video.takeId,endSec:Number(video.endSec.toFixed(3)),
        });
      },
      editPicture(source: BookPictureChatSource) {
        assertCurrent();
        editPictureInChat(source);
      },
      composeImage: (instruction?: string, ids?: string[]) => composeLatest.current(instruction, ids),
      applyPicturePlan: async (descriptions: string[], mode: "split" | "append", target: { moduleId?: string; shotNo?: number }) => {
        assertCurrent();
        if (!mediaLatest.current.prepareMedia) throw new Error("请先打开这篇可保存的书稿。");
        const numbers = bookBlockNumbers(writingStyleOf(blocks), precedingShots);
        const owner = target.shotNo ? blocks.find(row => row.format === "shot" && numbers.get(row.id)?.shotNumber === target.shotNo)?.id
          : target.moduleId && [target.moduleId, ...blockAncestors(blocks, target.moduleId)].find(id => blocks.some(row => row.id === id && row.format === "shot"));
        if (!owner) throw new Error("请指定镜号，或先选中书页里的镜头。");
        await savePictureFields(contextSource.scope, owner, descriptions, mode);
      },
      resumeImageComposition: async (task: import('@shared/bookModuleImageTask').BookModuleImageTask, openParameters = false) => {
        assertCurrent();
        if(task.chapterId!==Number(contextSource.chapterId) || !task.composition) throw new Error('请先打开此方案对应的文章');
        const expected=task.composition.sources;
        const actual=compositionSources(mediaLatest.current.blocks,expected.map(s=>s.id));
        if(JSON.stringify(actual)!==JSON.stringify(expected)) throw new Error('原素材已变化，请重新选择素材开始方案；旧版仍可查看');
        if (task.composition.articleContext?.length && JSON.stringify(compositionArticleContext(mediaLatest.current.blocks, actual)) !== JSON.stringify(task.composition.articleContext))
          throw new Error('原正文已变化，请重新选择素材开始方案；旧版仍可查看');
        await composeLatest.current('',expected.map(s=>s.id),true,openParameters);
      },
      modules: blocks.filter(block => !readBookImage(block.text) && !readBookAudio(block.text))
        .map(block => ({ id: block.id, text: block.text })),
      captureRewrite(module: LayoutModuleContext) {
        assertCurrent();
        if (module.storyId !== contextSource.storyId || module.scope !== contextSource.scope || module.kind !== 'text') return;
        const ids = module.selection?.ids ?? [module.moduleId];
        let range = textRange.getRange();
        if (!range && ids.length === 1 && selection.current && selection.current.end > selection.current.start) {
          const start = writingBlockPosition(blocks, selection.current.start), end = writingBlockPosition(blocks, selection.current.end);
          if (blocks[start.index]?.id === ids[0] && start.index === end.index)
            range = { anchor: { id: ids[0], offset: start.cursor }, focus: { id: ids[0], offset: end.cursor } };
        }
        return captureBookRewrite(blocks, ids, contextSource, range);
      },
      locateSentenceEdit(edit: SentenceEdit) {
        assertCurrent();
        return locateSentenceEdit(blocks, edit, contextSource);
      },
      replaceRewrite(target: BookRewriteTarget, text: string) {
        assertCurrent();
        if (target.storyId !== contextSource.storyId || target.scope !== contextSource.scope)
          throw new Error('请回到这次改写对应的文章。');
        const result = applyBookRewrite(blocks, target, text);
        textRange.clear();
        commitLatest.current(result.blocks, result.position, false);
        setSelectedModuleIds([]);
      },
      convert(id: string, kind: "image" | "music") {
        assertCurrent();
        const block = blocks.find(item => item.id === id);
        if (!block || readBookImage(block.text) || readBookAudio(block.text) || !mediaLatest.current.prepareMedia)
          throw new Error("当前模块无法转换，请重新选择文字模块。");
        setConversion({ id, text: block.text, kind });
      },
      merge(ids: string[]) {
        assertCurrent();
        if (ids.some(id => !session.modules.some(item => item.id === id)))
          throw new Error("模块已变化，请重新选择。");
        const next = mergeBookText(blocks, ids);
        const first = blocks.find(block => ids.includes(block.id));
        if (!first || next === blocks) throw new Error("请选择至少两个文字模块。");
        commitLatest.current(next, writingBlockOffset(next, next.findIndex(block => block.id === first.id)), false);
        setSelectedModuleIds([]); setActiveId(first.id);
      },
    };
    function assertCurrent() {
      if (useBookModuleActions.getState().session !== session || mediaLatest.current.disabled || mediaLatest.current.blocks !== blocks)
        throw new Error("文章已变化，请重新选择模块。");
    }
    useBookModuleActions.getState().setSession(session);
    return () => { if (useBookModuleActions.getState().session === session) useBookModuleActions.getState().setSession(null); };
  }, [contextSource?.scope, contextSource?.storyId, blocks, disabled, comparison, value, precedingShots, manuscriptKind]);

  useEffect(()=>{
    const insert=(event:Event)=>{
      const detail=(event as CustomEvent<WarehouseBookInsert>).detail,latest=mediaLatest.current;
      if(!contextSource || detail.storyId!==contextSource.storyId || detail.accepted || latest.disabled || comparison) return;
      const index=latest.blocks.findIndex(b=>b.id===warehouseAnchor.current),current=latest.blocks[index];
      const at=index<0?latest.blocks.length:isHeading(current)?blockSubtreeEnd(latest.blocks,index):index+1;
      const added=detail.text.split('\n').filter(t=>t.trim()).map(t=>newWritingBlock(t,current?.parentId??null));
      if(!added.length)return;
      const next=[...latest.blocks.slice(0,at),...added,...latest.blocks.slice(at)];
      if(blockBody(next).length>200000)return;
      commitLatest.current(next,writingBlockOffset(next,at),false);setActiveId(added[0].id);detail.accepted=true;
    };
    window.addEventListener(INSERT_WAREHOUSE_BOOK,insert);return ()=>window.removeEventListener(INSERT_WAREHOUSE_BOOK,insert);
  },[contextSource?.storyId,formatScope,comparison]);

  useLayoutEffect(() => {
    const block = blocks.find(item => item.id === activeId);
    const media = block && readBookImage(block.text);
    if (selectedModuleIds.length > 1 || !contextSource || !block || !media || !prepareMedia) {
      const current = useBookMediaSession.getState().session;
      if (current?.key.startsWith(`${formatScope}:`)) useBookMediaSession.getState().setSession(null);
      return;
    }
    const spine = storySpineStore.getState();
    const motionPrompt = motion.current?.id === block.id ? motion.current.prompt : undefined;
    const shotNumbers = bookBlockNumbers(writingStyleOf(blocks),precedingShots);
    const ancestors = blockAncestors(blocks,block.id);
    const owner = ancestors.map(id=>blocks.find(row=>row.id===id)).find(row=>row?.format==="shot");
    const shotNo = owner && shotNumbers.get(owner.id)?.shotNumber;
    const durationSec = owner ? shotSeconds(blocks,owner.id) : undefined;
    const currentPrompt = owner && motionPrompt ? readMotionDraft(blocks,owner.id).values.map(s=>s.trim()).filter(Boolean).join("\n\n") : undefined;
    if (motionPrompt && (currentPrompt!==motionPrompt || durationSec!==motion.current?.durationSec)) {
      motion.current=null; useBookMediaSession.getState().setSession(null); return;
    }
    const key = `${formatScope}:${block.id}:${durationSec??""}${motionPrompt ? ":motion:" + mediaSelection : ""}`;
    useBookMediaSession.getState().setSession({
      key, motionPrompt, durationSec, renderConfirmedCut: Boolean(motionPrompt && motion.current?.renderConfirmedCut),
      startShotVideo: owner && !motionPrompt ? () => produceShot(blocks.indexOf(block),"video",block.id) : undefined, shotNo, accountId: spine.accountId, epoch: spine.storyScopeEpoch,
      storyId: contextSource.storyId, chapterId: Number(contextSource.chapterId), moduleId: block.id, imageUrl: media.url,
      prepare: () => mediaLatest.current.prepareMedia!(),
      ...(owner && !comparison ? { addPicturePlan: async (descriptions: string[], mode: "split" | "append") => {
        const latest = mediaLatest.current;
        const now = storySpineStore.getState();
        if (mountedScope.current !== contextSource.scope || latest.disabled || now.activeStoryId !== contextSource.storyId ||
            now.accountId !== spine.accountId || now.storyScopeEpoch !== spine.storyScopeEpoch ||
            !latest.blocks.some(row => row.id === block.id && row.parentId === owner.id && bookImageUrl(row.text) === media.url))
          throw new Error("本镜已变化，请重新选图。");
        await savePictureFields(contextSource.scope, owner.id, descriptions, mode);
      } } : {}),
      replace: async (sourceUrl, result, options) => {
        const latest = mediaLatest.current;
        const currentSpine = storySpineStore.getState();
        if (latest.disabled || currentSpine.accountId !== spine.accountId || currentSpine.storyScopeEpoch !== spine.storyScopeEpoch ||
            mountedScope.current !== contextSource.scope || currentSpine.activeStoryId !== contextSource.storyId) return false;
        const index = latest.blocks.findIndex(item => item.id === block.id);
        const original = index >= 0 && readBookImage(latest.blocks[index].text);
        if (!original || original.url !== sourceUrl) return false;
        const next = latest.blocks.map((item, i) => {
          const picture = readBookImage(item.text);
          if (!picture || picture.url !== sourceUrl || (i !== index && (options?.onlyThisPlacement || !result.imageUrl))) return item;
          return { ...item,
            ...(result.imageUrl && result.imageUrl !== sourceUrl ? {revisedBookImageFrom: sourceUrl} : {}),
            text: bookImageText(result.imageUrl ?? sourceUrl, result.cropped ? undefined : picture.crop,
              picture.scale, picture.frame, result.videoUrl ?? (options?.onlyThisPlacement ? picture.videoUrl : undefined)),
          };
        });
        if (!commitLatest.current(next, writingBlockOffset(next, index), false)) return false;
        await mediaLatest.current.prepareMedia!();
        return true;
      },
    });
    return () => { if (useBookMediaSession.getState().session?.key === key) useBookMediaSession.getState().setSession(null); };
  }, [activeId, selectedModuleIds, mediaSelection, blocks, contextSource?.scope, formatScope, precedingShots]);
  const fields = useRef<Array<HTMLTextAreaElement | null>>([]);
  const focus = useRef<TextPosition | null>(null);
  const history = useRef<{ past: Snapshot[]; future: Snapshot[] }>({ past: [], future: [] });
  const [cacheError, setCacheError] = useState(false);
  useLayoutEffect(() => {
    if (!shotTarget || disabled || comparison) return;
    const index = blocks.findIndex(block => block.id === shotTarget.moduleId);
    if (shotTarget.editImageUrl) {
      editPictureInChat({ blockId: shotTarget.moduleId, url: shotTarget.editImageUrl });
      onShotFocused?.();
      return;
    }
    const sourceKey = shotTarget.savedSourceKey ?? shotTarget.chatSourceKey;
    if (shotTarget.output && sourceKey && shotCueSourceKey(blocks, index, shotTarget.output) !== sourceKey) {
      const message = _ui("这版的制作要求与工作稿已不同。请先在版本对比中核对要制作的内容。");
      if (shotTarget.chatAction && contextSource) recordBookProductionTurn(contextSource.storyId,shotTarget.chatAction,message);
      else toast.info(message);
      onShotFocused?.();
      return;
    }
    if (index < 0) { onShotFocused?.(); return; }
    if (shotTarget.output) { produceShot(index,shotTarget.output,undefined,Boolean(shotTarget.savedSourceKey),shotTarget.chatAction,shotTarget.initialDescription,shotTarget.extraPictures); onShotFocused?.(); return; }
    const open = new Set([...blockAncestors(blocks, shotTarget.moduleId), shotTarget.moduleId]);
    if (blocks.some(b => open.has(b.id) && b.collapsed)) {
      commit(blocks.map(b => open.has(b.id) ? { ...b, collapsed: false } : b), writingBlockOffset(blocks, index) + shotTarget.offset);
    } else {
      setActiveId(shotTarget.moduleId);
      focusText(index, shotTarget.offset)?.scrollIntoView({ block: "center" });
    }
    onShotFocused?.();
  }, [shotTarget, disabled, comparison]);
  // A different saved version must never inherit unrelated hierarchy by line number.
  const renderedBody = blockBody(blocks);
  useEffect(() => {
    if (renderedBody !== value) {
      setBlocks(writingStyle ? restoreStyledBlocks(value,writingStyle) : restoreWritingBlocks(value, null));
      history.current = { past: [], future: [] };
    }
  }, [value, renderedBody]);
  useEffect(() => {
    if (renderedBody !== value) return;
    try { if (key) localStorage.setItem(key, JSON.stringify({ body: value, blocks })); setCacheError(false); }
    catch { setCacheError(true); }
  }, [key, value, blocks, renderedBody]);
  useLayoutEffect(() => {
    if (focus.current) {
      const start = writingBlockPosition(blocks, focus.current.start), end = writingBlockPosition(blocks, focus.current.end);
      focusText(start.index, start.cursor, end.index === start.index ? end.cursor : start.cursor);
      focus.current = null;
    }
  }, [value, blocks]);
  function focusText(index: number, from: number, to = from) {
    const field = fields.current[index] ?? textRange.root.current?.querySelector<HTMLElement>(`[data-book-motion-editor="${CSS.escape(blocks[index].id)}"]`);
    if (field) { field.focus(); selectBookOffsets(field, from, to); }
    return field;
  }
  function selectText(index: number, from: number, to: number) {
    if (textRange.active()) return;
    if (questionOwner.current && blocks[index].parentId!==questionOwner.current && blocks[index].id!==questionOwner.current) clearProductionQuestion(formatScope);
    setSelectedModuleIds([]);
    setActiveId(blocks[index].id);
    const offset = writingBlockOffset(blocks, index);
    selection.current = { start: offset + from, end: offset + to };
    window.dispatchEvent(new Event('dt:writing-selection-change'));
  }
  function selected(index: number, field: HTMLTextAreaElement) {
    const start = bookFieldStart(field);
    selectText(index, start + field.selectionStart, start + field.selectionEnd);
  }
  function snapshot(): Snapshot { return { blocks, ...(selection.current ?? { start: value.length, end: value.length }) }; }
  function commit(next: WritingBlock[], position: number, restoreFocus = true) {
    if (disabled || next === blocks || blockBody(next).length > 200000) return false;
    next = normalizeWritingColumns(reconcileFrameAnchors(blocks, next, manuscriptKind==='text'));
    history.current.past.push(snapshot()); history.current.past = history.current.past.slice(-50); history.current.future = [];
    selection.current = { start: position, end: position };
    if (restoreFocus) focus.current = selection.current;
    setActiveId(next[writingBlockPosition(next, position).index]?.id ?? null);
    setBlocks(next);
    if (onFormattedChange) onFormattedChange(blockBody(next),writingStyleOf(next));
    else if (blockBody(next) !== value) onChange(blockBody(next));
    return true;
  }
  useLayoutEffect(() => {
    if (!imageInsert) return;
    imageInsert.current = url => {
      if (disabled) return;
      const index = blocks.findIndex(block => block.id === activeId);
      const selected = blocks[index];
      const current = selected && importedChapterIds?.includes(selected.id) ? { ...selected, collapsed: false } : selected;
      const at = index < 0 ? blocks.length : isHeading(current) && current.collapsed ? blockSubtreeEnd(blocks,index) : index + 1;
      const parent = current ? isHeading(current) && !current.collapsed ? current.id : current.parentId : null;
      const image = newWritingBlock(bookImageText(url),parent);
      const next = [...blocks.slice(0,at),image,...blocks.slice(at)];
      commit(next,writingBlockOffset(next,at),false);
      setActiveId(image.id);
    };
    return () => {imageInsert.current = null;};
  });
  function travel(redo: boolean) {
    const source = redo ? history.current.future : history.current.past;
    const target = redo ? history.current.past : history.current.future;
    const previous = source.pop(); if (!previous) return;
    target.push(snapshot()); setBlocks(previous.blocks);
    selection.current = { start: previous.start, end: previous.end }; focus.current = selection.current;
    setActiveId(previous.blocks[writingBlockPosition(previous.blocks, previous.start).index]?.id ?? null);
    if (onFormattedChange) onFormattedChange(blockBody(previous.blocks),writingStyleOf(previous.blocks));
    else onChange(blockBody(previous.blocks));
  }
  function renderField(block: WritingBlock, index: number, style: CSSProperties) {
    const audio = readBookAudio(block.text);
    if (audio) return <div key={block.id} aria-label={_ui("{0}模块 {1}", [_ui(audio.label), index + 1])} onClick={() => setActiveId(block.id)} className="h-full w-full overflow-hidden">
      <p className="truncate text-sm">♫ {audio.title}</p><MediaPlayer kind="audio" aria-label={audio.title} controls preload="none" src={audio.url} className="h-10 w-full" />
    </div>;
    const imageUrl = bookImageUrl(block.text);
    if (imageUrl) return <BookPageOrImage key={block.id} blockId={block.id} url={imageUrl} videoUrl={readBookImage(block.text)?.videoUrl} context={blocks.find(b=>b.id===block.parentId)?.text}><div key={block.id} role="button" tabIndex={disabled ? -1 : 0} aria-label={_ui("图片模块 {0}", [index + 1])} data-book-inline-image={block.id} aria-keyshortcuts="Backspace Delete" aria-disabled={disabled} className="block h-full w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary" onKeyDown={event => {
      if(disabled || event.target !== event.currentTarget) return;
      if (comparison && ['Delete','Backspace'].includes(event.key) && !event.repeat && !event.defaultPrevented && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        const next = deleteBookBlock(blocks, block.id);
        commit(next, writingBlockOffset(next, Math.min(index, next.length - 1)));
        return;
      }
      if (event.key === " " && !comparison && !readBookImage(block.text)?.videoUrl) {
        event.preventDefault();
        editPictureInChat({ blockId: block.id, url: imageUrl });
      } else if(event.key === 'Enter') { event.preventDefault(); const next = [...blocks]; next.splice(index+1,0,newWritingBlock('',block.parentId)); commit(next,writingBlockOffset(next,index+1)); }
    }} onClick={event => {
      if (disabled || (event.target as Element).closest('video')) return;
      event.currentTarget.focus({preventScroll:true});
      motion.current = null;
      setMediaSelection(value => value + 1);
      setActiveId(block.id);
      const start = writingBlockOffset(blocks,index); selection.current = {start,end:start};
      window.dispatchEvent(new Event('dt:writing-selection-change'));
      if (!comparison && !readBookImage(block.text)?.videoUrl && contextSource && prepareMedia) {
        setSelectedModuleIds([]);
        focusBookPictureChat(contextSource.storyId);
      }
    }}><BookInlineImage text={block.text}/></div></BookPageOrImage>;
    const review = inlineReviews?.get(block.id);
    if (review) {
      return <BookSentenceReview style={style} proposal={review.proposal} onResolve={() => sentenceReview?.resolve(review.id)} />;
    }
    const range = textRange.byId.get(block.id);
    const hasShot = block.parentId && blocks.some(b => b.id === block.parentId && b.format === "shot");
    const parsed = !comparison && block.format === "text" && (storyboard || hasShot && contextSource && prepareMedia) && shotActionHeading(block.text);
    const heading = parsed && (block.videoRole !== "dialogue" || parsed.output === "narration") && parsed;
    const headingPrefix = heading && editingHeading !== block.id
      ? storyboard ? heading.prefix : heading.output === "video" ? motionTextPrefix(block.text) : ""
      : "";
    const authoredText = block.text.slice(headingPrefix.length);
    const pageSource = !comparison && storyboardParagraphs?.get(block.id)?.output === "image" && authoredText.includes("页")
      ? pictureSourcePages(authoredText) : undefined;
    const prefix = headingPrefix + authoredText.slice(0, pageSource?.leading ?? 0);
    const nextBlock = blocks[index + 1];
    const joinedHeading = storyboard && heading && continuesShotHeading(blocks[index - 1], block);
    const separateBody = storyboard && heading && !heading.inline && nextBlock?.parentId === block.parentId &&
      nextBlock.format === "text" && nextBlock.text.trim() && (!readShotField(nextBlock.text.split("\n", 1)[0]) || continuesShotHeading(block, nextBlock)) &&
      !readBookImage(nextBlock.text) && !readBookAudio(nextBlock.text) && (!nextBlock.videoRole || heading.output === "narration");
    const visibleText = block.text.slice(prefix.length);
    const field = <textarea ref={element => { fields.current[index] = element; }} rows={1} aria-label={prefix && heading && heading.output === "video" ? _ui("运镜要求") : _ui("文字模块 {0}", [index + 1])} value={visibleText}
              data-book-text-start={prefix ? Math.min(prefix.length,block.text.length) : undefined}
              data-book-text-id={comparison ? undefined : block.id}
              disabled={disabled} maxLength={200000} placeholder={_ui("写下这一段…")} style={{ ...style, overflowWrap: 'anywhere', ...(range ? { color: 'transparent', caretColor: 'transparent' } : {}) }}
              className={comparison ? "col-start-1 row-start-1 block h-full min-h-[1.6em] w-full resize-none overflow-hidden border-0 bg-transparent px-1 py-0 text-transparent caret-foreground outline-none selection:bg-blue-200/50" : "block h-full w-full resize-none overflow-auto border-0 bg-transparent px-1 py-0 outline-none"}
              onBlur={() => setEditingHeading(null)} onFocus={event => selected(index, event.currentTarget)} onSelect={event => {
                // Browsers can deliver a pending selection event after Escape/blank-page blur.
                // Only the focused field may establish a new writing target.
                if (event.currentTarget.ownerDocument.activeElement === event.currentTarget) selected(index, event.currentTarget);
              }}
              onScroll={event => syncBookTextScroll(event.currentTarget)}
              onChange={event => {
                const field = event.currentTarget;
                if (textRange.active()) {
                  const data = (event.nativeEvent as InputEvent).data;
                  let start = 0, end = 0;
                  while (start < visibleText.length && start < field.value.length && visibleText[start] === field.value[start]) start++;
                  while (end < visibleText.length - start && end < field.value.length - start && visibleText[visibleText.length - end - 1] === field.value[field.value.length - end - 1]) end++;
                  textRange.replace(data ?? field.value.slice(start, field.value.length - end));
                  return;
                }
                // Preserve the existing paste-to-modules behavior for ordinary single-line blocks.
                if(!prefix && !block.text.includes('\n') && field.value.includes('\n')) {
                  const result=insertBlockText(editableBlocks(block.id),index,field.value);
                  const pieces=splitBookTextModules(field.value);
                  let offset=field.value.slice(0,field.selectionStart).replace(/\r\n?/g,'\n').length, piece=0;
                  while(piece<pieces.length-1&&offset>pieces[piece].length){offset-=pieces[piece].length+1;piece++;}
                  const cursorIndex=piece?result.insertedIndex+piece-1:index;
                  commit(result.blocks,writingBlockOffset(result.blocks,cursorIndex)+offset,true);
                  return;
                }
                // Existing internal line breaks belong to this module; only Enter splits it.
                const next=blocks.map((item,i)=>i===index?{...item,text:prefix + field.value}:item);
                commit(next,writingBlockOffset(next,index)+prefix.length+field.selectionStart,false);
              }}
              onKeyDown={event => {
                if (textRange.onKeyDown(event)) return;
                if (disabled || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                const field = event.currentTarget; selected(index, field);
                if ((event.metaKey || event.ctrlKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) {
                  event.preventDefault(); travel(event.shiftKey || event.key.toLowerCase() === 'y'); return;
                }
                const adjacent = field.selectionStart !== field.selectionEnd ? undefined
                  : event.key === 'Backspace' && field.selectionStart === 0 ? blocks[index - 1]
                  : event.key === 'Delete' && field.selectionEnd === visibleText.length ? blocks[index + 1] : undefined;
                const image = adjacent && readBookImage(adjacent.text);
                if (adjacent && image) {
                  event.preventDefault();
                  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || image.videoUrl) return;
                  // A shot boundary can sit between two visible neighbours. A collapsed shot's last image cannot.
                  if (adjacent.parentId !== block.parentId && !Array.from(
                    textRange.root.current?.querySelectorAll<HTMLElement>('[data-book-inline-image]') ?? []
                  ).some(node => node.dataset.bookInlineImage === adjacent.id)) return;
                  const next = deleteBookBlock(blocks, adjacent.id);
                  const start = writingBlockOffset(next, next.findIndex(item => item.id === block.id));
                  commit(next, start + prefix.length + field.selectionStart);
                  return;
                }
                if (event.key === 'Enter') {
                  if (prefix) return; // Keep multiline camera instructions in the same cue.
                  event.preventDefault();
                  if (insideBookLatex(block.text,field.selectionStart)) {
                    const text=block.text.slice(0,field.selectionStart)+'\n'+block.text.slice(field.selectionEnd);
                    commit(blocks.map((item,i)=>i===index?{...item,text}:item),writingBlockOffset(blocks,index)+field.selectionStart+1);
                    return;
                  }
                  const result = splitWritingBlock(editableBlocks(block.id),index,field.selectionStart,field.selectionEnd);
                  commit(result.blocks, writingBlockOffset(result.blocks, result.insertedIndex));
                } else if (event.key === 'Backspace' && !field.selectionStart && !field.selectionEnd && index > 0) {
                  event.preventDefault();
                  if (prefix) return;
                  if (bookImageUrl(blocks[index-1].text) || readBookAudio(blocks[index-1].text)) return;
                  const next = mergeWritingBlocks(blocks, index - 1);
                  commit(next, writingBlockOffset(blocks, index) - 1);
                } else if (!prefix && event.key === 'Delete' && field.selectionStart === block.text.length && field.selectionEnd === block.text.length && index < blocks.length - 1) {
                  event.preventDefault();
                  if (bookImageUrl(blocks[index+1].text) || readBookAudio(blocks[index+1].text)) return;
                  commit(mergeWritingBlocks(blocks, index), writingBlockOffset(blocks, index) + block.text.length);
                }
              }} />;
    const editableText = (editor: ReactNode) => storyboard && !comparison
      ? <BookFrameText id={block.id} text={visibleText} start={prefix.length} style={style}
          motionEditing={storyboardParagraphs?.get(block.id)?.output === "video" ? {
            disabled, label: _ui("运镜要求"), range, rangeKey: textRange.onKeyDown,
            replaceRange: textRange.active() ? textRange.replace : undefined,
            select: (from, to) => selectText(index, prefix.length + from, prefix.length + to),
            change: (words, caret) => {
              const next = blocks.map((item,i) => i === index ? { ...item, text: prefix + words } : item);
              return commit(next, writingBlockOffset(next,index) + prefix.length + caret, false);
            },
          } : undefined}>{editor}</BookFrameText>
      : editor;
    if (heading && (block.videoRole!=="dialogue" || heading.kind==="voice") && editingHeading !== block.id) {
      const {name}=shotOutputLabels[heading.output];
      return <div className="h-full overflow-auto"><div data-book-prompt-preview={block.id} className="break-words px-1">
      {!joinedHeading && <ShotCueButton label={name} detail={heading.detail} output={heading.output}
        disabled={disabled || !hasShot || !prepareMedia || !contextSource} onClick={() => produceShot(index,heading.output)}/>}
      {!joinedHeading && storyboard && heading.output === "video" && block.parentId && contextSource &&
        <BookConfirmedShotVideoForShot moduleId={block.parentId} chapterId={Number(contextSource.chapterId)}/>}
      {heading.output==="image" && block.parentId && shotRelations.flatMap((shot,i)=>{
        const outgoing=shot.moduleId===block.parentId ? shot.link : undefined;
        const incoming=shot.link?.sourceId===block.parentId;
        if (!outgoing && !incoming) return [];
        const target=outgoing?.sourceId ?? shot.moduleId, number=outgoing?.sourceNumber ?? (precedingShots ?? 0)+i+1;
        const label = shot.link?.reason === "同一画面素材" ? "与第 {0} 镜共用图"
          : shot.link?.reason === "同一分场" ? "与第 {0} 镜同场" : outgoing ? "承接第 {0} 镜" : "接到第 {0} 镜";
        return [<button key={target} type="button" className="ml-2 text-xs text-muted-foreground underline decoration-dotted underline-offset-2" title={shot.link?.reason} onClick={e=>{e.stopPropagation();goToLinkedShot(target);}}>{_ui(label,[String(number).padStart(2,"0")])}</button>];
      })}
      {contextSource && pageSource && <PictureSourceLinks storyId={contextSource.storyId} pages={pageSource.pages} />}
      {separateBody ? null : prefix ? editableText(<div className="relative" style={style}>
        <div aria-hidden="true" className="invisible whitespace-pre-wrap break-words px-1">{visibleText + "\u200b"}</div>
        <div className="absolute inset-0">
          <BookTextRangeOverlay text={visibleText} range={range && {start:Math.max(0,range.start-prefix.length),end:Math.max(0,range.end-prefix.length)}} style={style}/>
          {field}
        </div>
      </div>) : <>
        <button type="button" disabled={disabled} aria-label={_ui("编辑原文")} className="ml-2 text-xs text-muted-foreground opacity-0 hover:opacity-100 focus:opacity-100" onClick={() => { setEditingHeading(block.id); requestAnimationFrame(() => fields.current[index]?.focus()); }}>✎</button>
        {heading.inline && <div className="whitespace-pre-wrap" style={style} onClick={() => { setEditingHeading(block.id); requestAnimationFrame(() => fields.current[index]?.focus()); }}>{heading.inline}</div>}
      </>}
    </div></div>;
    }
    if (contextSource && pageSource?.pages.length) return <div className="h-full overflow-auto">
      <div data-book-prompt-preview={block.id}><PictureSourceLinks storyId={contextSource.storyId} pages={pageSource.pages}/>
        {editableText(<div className="relative" style={style}><div aria-hidden="true" className="invisible whitespace-pre-wrap break-words px-1">{visibleText + "\u200b"}</div>
          <div className="absolute inset-0"><BookTextRangeOverlay text={visibleText} range={range && {start:Math.max(0,range.start-prefix.length),end:Math.max(0,range.end-prefix.length)}} style={style}/>{field}</div>
        </div>)}</div></div>;
    if (!comparison) return <BookDialogueText dialogue={block.videoRole === 'dialogue'} style={style}>{editableText(<BookMathText text={block.text} id={block.id} style={style} sourceVisible={textRange.dragging||textRange.byId.size>0}><div className="relative h-full w-full" style={style}>
      <BookTextRangeOverlay text={block.text} range={range} style={style} />
      {field}
    </div></BookMathText>)}</BookDialogueText>;
    const start = writingBlockOffset(blocks, index);
    return <BookDialogueText key={block.id} dialogue={block.videoRole === 'dialogue'} style={style}><div className="grid" style={style}>
      <div aria-hidden="true" className="pointer-events-none col-start-1 row-start-1 min-h-[1.6em] whitespace-pre-wrap break-words px-1" style={{ overflowWrap: 'anywhere' }}>
        <ChangedText changes={afterTextSlice(changes, start, start + block.text.length)} side="after" />{!block.text || block.text.endsWith('\n') ? '\u200b' : ''}
      </div>
      {field}
    </div></BookDialogueText>;
  }
  function rememberCutSource(target: EventTarget) {
    if (!cutSelection || !storyboard || table || comparison || !contextSource || !(target instanceof Element)) return;
    const blockId = target.closest<HTMLElement>("[data-book-block]")?.dataset.bookBlock;
    if (!blockId) return;
    const shot = shotRelations.find(row => row.sourceModuleIds.includes(contextSource.chapterId + ":" + blockId));
    if (shot) cutSelection.current = {sourceId:shot.id, pictureBlockId:selectedPictureBlock(target) ?? shot.images.find(img=>img.moduleId===blockId)?.moduleId};
  }
  const content = <section ref={textRange.root} aria-label={_ui("书正文")} onFocusCapture={e=>rememberCutSource(e.target)}
    onPointerDownCapture={e=>{rememberCutSource(e.target); textRange.onPointerDownCapture(e);}} onCopy={textRange.onCopy} onCut={textRange.onCut} onPaste={textRange.onPaste}
    onKeyDown={event => {
    if (event.key === 'Escape') textRange.clear();
    if (disabled || event.target instanceof HTMLTextAreaElement || !(event.metaKey || event.ctrlKey) || event.altKey) return;
    if (['z', 'y'].includes(event.key.toLowerCase())) { event.preventDefault(); travel(event.shiftKey || event.key.toLowerCase() === 'y'); }
  }}>
    {comparison ? <div className="overflow-x-auto" aria-label={_ui("版本文字对比")}>
      <div className="grid min-w-[560px] grid-cols-2 gap-5">
        <article className="min-w-0 select-text border-r pr-4" aria-label={_ui("所选版本原文")}>
          <h3 className="text-sm font-medium">{comparison.label} · {comparison.title}</h3>
          {comparison.editorName && <p className="text-xs text-muted-foreground">{comparison.editorName}</p>}
          {comparison.note && <p className="text-xs text-muted-foreground">{comparison.note}</p>}
          <div className="mt-3 whitespace-pre-wrap break-words text-base leading-[1.6]" aria-label={_ui("旧稿文字")}><ChangedText changes={changes} side="before" />{!comparison.body && _ui("（空白）")}</div>
        </article>
        <article className="min-w-0" aria-label={_ui("当前版本编辑")}>
          <h3 className="mb-3 text-sm font-medium">{_ui("当前稿 · 可直接编辑")}</h3>
          <div className="space-y-0">{blocks.map((block, index) => renderField(block, index, { fontSize: 16, lineHeight: 1.6, overflowWrap: 'anywhere' }))}</div>
        </article>
      </div>
    </div> : table ? <BookStoryboardTable blocks={blocks} chapterId={Number(contextSource?.chapterId)} preceding={precedingShots} disabled={disabled} onFocusBlock={selected}
      soundStoryId={contextSource?.storyId}
      onEditImage={contextSource && prepareMedia ? editPictureInChat : undefined}
      onAddField={(shotId,label,text) => {
        const index = blocks.findIndex(block => block.id === shotId && block.format === "shot");
        if (index < 0) return;
        const at = blockSubtreeEnd(blocks,index);
        const fields = label === "台词" ? [newWritingBlock(label + "：",shotId), {...newWritingBlock(text,shotId),videoRole:"dialogue" as const}]
          : [newWritingBlock(label + "：" + text,shotId)];
        const next = [...blocks.slice(0,at),...fields,...blocks.slice(at)];
        const last = at + fields.length - 1;
        commit(next,writingBlockOffset(next,last)+next[last].text.length,false);
      }}
      onChange={(index,text) => {
        const next = blocks.map((block,i) => i === index ? {...block,text} : block);
        commit(next,writingBlockOffset(next,index),false);
      }} onProduce={contextSource && prepareMedia ? produceShot : undefined}/>
      : <BookBlockCanvas sourceStoryId={storyboard ? contextSource?.storyId : undefined} storyboard={storyboard} shotMenu={storyboard && contextSource && prepareMedia ? produceShot : undefined}
      onEditPicture={contextSource && prepareMedia && !disabled ? editPictureInChat : undefined}
      onGenerateShotPicture={storyboard && contextSource && !comparison && !reviewMedia ? shotId => {
        try {
          const [picture] = addShotPictureFields(shotId, [""], "append");
          const scope = mountedScope.current;
          requestAnimationFrame(() => {
            if (mountedScope.current !== scope) return;
            const index = mediaLatest.current.blocks.findIndex(row => row.id === picture.id);
            if (index >= 0) produceShot(index, "image");
          });
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "暂时无法添加画面。");
        }
      } : undefined}
      onAddShotPicture={storyboard && contextSource && !comparison && !reviewMedia ? shotId => {
        try {
          addShotPictureFields(shotId, [""], "append");
          void bookActionReceipt(contextSource.storyId)("本镜已留出一张新画面。你想让观众在这一张看到什么？可以把描述填进新画面标签。");
        }
        catch (error) { toast.error(error instanceof Error ? error.message : "无法添加画面"); }
      } : undefined}
      inlineReviewKey={inlineReviews && [...inlineReviews.values()].map(review => review.id).join()} showScenes={showScenes} precedingShots={precedingShots} importedChapterIds={importedChapterIds} onConvertSelection={contextSource && prepareMedia ? (ids,kind) => {
      const parts = blocks.filter(block => ids.includes(block.id) && (kind !== 'narration' || (!bookImageUrl(block.text) && !readBookAudio(block.text) && block.text.trim()))).map(({id,text}) => ({id,text}));
      if(parts.length < (kind === 'narration' ? 1 : 2)) return;
      if(parts.some(part => readBookAudio(part.text))) { toast.error('音乐模块暂不支持转换，请选择文字或图片模块'); return; }
      setConversion({ ...parts[0], kind, ...(parts.length > 1 ? { parts } : {}) });
    } : undefined} onComposeImage={contextSource && prepareMedia ? ids => { void composeImage('', ids).catch(e => toast.error(e instanceof Error ? e.message : '未能整理素材')); } : undefined} onConvert={contextSource && prepareMedia ? (id,kind)=>{
      const block=blocks.find(b=>b.id===id);if(block)setConversion({id,text:block.text,kind});
    }:undefined} textSelectionIds={textRange.selectionRequest} onSelectionChange={setSelectedModuleIds} activeId={activeId} onSelect={id => {
      if (questionOwner.current && id!==questionOwner.current && blocks.find(b=>b.id===id)?.parentId!==questionOwner.current) clearProductionQuestion(formatScope);
      motion.current = null;
      if (!id) { selection.current = null; textRange.clear(); setSelectedModuleIds([]); }
      if (id && bookImageUrl(blocks.find(block => block.id === id)?.text ?? "")) setMediaSelection(value => value + 1);
      setActiveId(id);
      const index = blocks.findIndex(block => block.id === id);
      if (index >= 0 && id !== activeId) {
        const start = writingBlockOffset(blocks, index);
        selection.current = { start, end: start };
      }
    }} blocks={blocks} disabled={disabled} onCommit={(next, id, restoreFocus = true, cursorOffset = 0) => {
      commit(next, writingBlockOffset(next, Math.max(0, next.findIndex(block => block.id === id))) + cursorOffset, restoreFocus);
    }}>{renderField}
    </BookBlockCanvas>}
    {joinPreview && contextSource && <BookShotJoinPreview preview={joinPreview} onClose={() => setJoinPreview(undefined)} onContinue={() => {
      setJoinPreview(undefined);
      void selectVideoFrame(joinPreview.shotNo, joinPreview.sourceKey, "1", joinPreview).then(reply => {
        if (reply) void bookActionReceipt(contextSource.storyId)(reply);
      }).catch(error => toast.error(error.message));
    }} />}
    {captions && contextSource && prepareMedia && <ShotSubtitlePreview {...captions} storyId={contextSource.storyId} chapterId={Number(contextSource.chapterId)} prepare={prepareMedia} close={()=>setCaptions(null)}/>}
    {conversion && contextSource && prepareMedia && <BookModuleConvert key={`${formatScope}:${conversion.id}:${conversion.kind}`} source={conversion} reviewMedia={reviewMedia || conversion.fromSavedVersion} storyId={contextSource.storyId} chapterId={Number(contextSource.chapterId)} onClose={()=>setConversion(null)}
      onSaveDescription={!comparison && conversion.pictureFields?.length ? async values => {
        const latest = mediaLatest.current;
        if (mountedScope.current !== contextSource.scope || latest.disabled || !latest.prepareMedia)
          throw new Error("已切换文章，请重新打开。");
        const { rows, selection: updated } = revisePictureDescription(latest.blocks, conversion, conversion.pictureFields!, values);
        if (conversion.shotOwner) {
          const link = readEditorShots(rows, Number(contextSource.chapterId), showScenes, precedingShots).find(s => s.moduleId === conversion.shotOwner)?.link;
          updated.sceneLink = link?.reason === "同一场景" ? link : undefined;
        }
        if (rows.some((row,i) => row !== latest.blocks[i])) {
          const at = rows.findIndex(row => row.id === updated.id);
          if (!commitLatest.current(rows, writingBlockOffset(rows,at), false)) throw new Error("文章过长，无法保存修改。");
        }
        const sequence = conversion.shotOwner && conversion.pictureModuleId
          ? bookPictureCoverage(bookPictureSlots(rows,conversion.shotOwner),conversion.pictureModuleId) : undefined;
        setConversion({ ...conversion, ...updated, sequence });
        await latest.prepareMedia(updated);
        if (conversion.fromSavedVersion && mountedScope.current === contextSource.scope && rows.some((row,i) => row !== latest.blocks[i]))
          openReading(storySpineStore.getState().accountId, contextSource.storyId, "");
      } : undefined}
      onAddPictures={conversion.shotOwner && conversion.nextPicture && !comparison && !disabled ? async (descriptions,beatKeys) => {
        const {storyId,scope} = contextSource;
        const ownerId = conversion.shotOwner!;
        const report = bookActionReceipt(storyId);
        const account = storySpineStore.getState().accountId;
        const sameEdition = () => mountedScope.current === scope && storySpineStore.getState().activeStoryId === storyId &&
          account === storySpineStore.getState().accountId && conversion.edition?.version === selectedBookVersion(account,storyId) &&
          conversion.edition?.reading === selectedReading(account,storyId);
        if (!sameEdition() || mediaLatest.current.disabled) throw new Error("稿件已切换，请重新打开这段。");
        // Flush pending edits first, including a local insertion whose previous save failed.
        await mediaLatest.current.prepareMedia!();
        const latest = mediaLatest.current;
        const slots = bookPictureSlots(latest.blocks,ownerId);
        const source = slots.find(p=>p.moduleId===conversion.pictureModuleId);
        if (!sameEdition() || latest.disabled || !source || (conversion.parts ?? [conversion]).some(p=>
          !source.partIds.has(p.id) || latest.blocks.find(row=>row.id===p.id)?.text!==p.text))
          throw new Error("这段画面已变化，请重新打开。");
        const existing = slots.find((p,i)=>p.number>source.number &&
          descriptions.every((value,j)=>slots[i+j]?.number===p.number+j && slots[i+j]?.prompt===value));
        const first = existing?.number ?? Math.max(...slots.map(p=>p.number))+1;
        if (!existing) {
          if (first!==conversion.nextPicture) throw new Error("本镜的配图数量已变化，请重新打开核对。");
          const sequence=beatKeys && bookPictureCoverage(slots,source.moduleId);
          const beats=beatKeys?.map(key=>{
            if (!key) return;
            if (!sequence?.frames.some(f=>f.key===key && f.number===undefined)) throw new Error("本段的配图已变化，请重新打开核对。");
            return {sourceId:source.moduleId,key};
          });
          await savePictureFields(scope,ownerId,descriptions,"append",beats);
        }
        if (!sameEdition()) return;
        if (conversion.fromSavedVersion) openReading(account,storyId,"");
        void utils?.chapters.shotPictures.invalidate({storyId});
        const numbers = descriptions.map((_,i)=>String(first+i)).join("、");
        void report(`本镜第 ${numbers} 张的补图描述已保存。点相应的画面描述即可出图。`);
        setConversion(null);
      } : undefined}
      onPicturePlan={conversion.shotOwner && !comparison && !reviewMedia && !conversion.fromSavedVersion ? async descriptions => {
        if (mountedScope.current !== contextSource.scope) throw new Error("已切换文章。");
        const report = bookActionReceipt(contextSource.storyId);
        await savePictureFields(contextSource.scope, conversion.shotOwner!, descriptions, "split");
        void report(`本镜的 ${descriptions.length} 张画面描述已保存。可以点想先做的那一张，核对描述和参考图。`);
        setConversion(null);
      } : undefined}
      prepare={async()=>{
      const assertSource=()=>{
        const latest=mediaLatest.current;
        if (conversion.shotOwner && !matchesPictureScene(conversion, {body:blockBody(latest.blocks),writingStyle:writingStyleOf(latest.blocks)}))
          throw new Error("关联镜头已变化，请重新打开画面描述。");
        if(mountedScope.current !== contextSource.scope || latest.disabled || (conversion.parts ?? [conversion]).some(part=>latest.blocks.find(b=>b.id===part.id)?.text!==part.text))throw new Error('原模块已变化，请重新选择');
      };
      assertSource(); await mediaLatest.current.prepareMedia!(conversion.kind === 'image' ? conversion : undefined); assertSource();
    }} onInsert={(text,onlyIfEmpty)=>{
      const latest=mediaLatest.current, parts=conversion.parts ?? [conversion];
      const index=latest.blocks.findLastIndex(b=>parts.some(part=>part.id===b.id));
      const image = readBookImage(text);
      if(latest.disabled || index<0 || parts.some(part=>latest.blocks.find(b=>b.id===part.id)?.text!==part.text))throw new Error('原模块已变化，结果仍保留，请重新选择插入位置');
      const reportPicture = (message: string,blockId:string) => {
        const report = bookActionReceipt(contextSource.storyId);
        const shots = readEditorShots(latest.blocks, Number(contextSource.chapterId), showScenes, precedingShots);
        const index = shots.findIndex(shot => shot.moduleId === conversion.shotOwner);
        const next = index >= 0 ? shots[index + 1] : undefined;
        const advice = next
          ? `接下来可以打开第 ${String(bookBlockNumbers(writingStyleOf(latest.blocks), precedingShots).get(next.moduleId)?.shotNumber ?? (precedingShots ?? 0) + index + 2).padStart(2, "0")} 镜的画面描述。若这一镜的选图改变了人物、机位或动作，可以更新下一镜的描述和提示词。`
          : "接下来可以核对前后画面，以及还有哪些图位待确认。";
        void report(message + advice,undefined,`inserted:${contextSource.chapterId}:${blockId}:${crypto.randomUUID()}`);
      };
      if (image && conversion.pictureModuleId && conversion.shotOwner) {
        const slot = bookPictureSlots(latest.blocks,conversion.shotOwner).find(p=>p.moduleId===conversion.pictureModuleId);
        if (!slot || !slot.partIds.has(conversion.id)) throw new Error('画面描述已变化，请重新选择。');
        if (slot.placed) {
          if (onlyIfEmpty) return;
          const previous = readBookImage(slot.placed.text)!;
          if (previous.url !== image.url) {
            const at = latest.blocks.findIndex(b=>b.id===slot.placed!.id);
            const next = latest.blocks.map((b,i)=>i===at ? {...b,text:bookImageText(image.url,undefined,previous.scale,previous.frame)} : b);
            if (!commitLatest.current(next,writingBlockOffset(next,at),false)) throw new Error("无法插入当前稿件。");
            reportPicture(`已替换本镜第 ${slot.number} 张画面。`,slot.placed.id);
          }
          setActiveId(slot.placed.id); setConversion(null); return;
        }
      } else if (image && latest.blocks.some(block => readBookImage(block.text)?.url === image.url)) { setConversion(null); return; }
      const current=latest.blocks[index], at=isHeading(current)?blockSubtreeEnd(latest.blocks,index):index+1;
      const container=current.format==='scene'||current.format==='shot';
      const added=newWritingBlock(text,container?current.id:current.parentId),next=[...latest.blocks.slice(0,at),added,...latest.blocks.slice(at)].map(b=>container&&b.id===current.id?{...b,collapsed:false}:b);
      if(blockBody(next).length>200000)throw new Error('文章过长，无法插入');
      if (!commitLatest.current(next,writingBlockOffset(next,at),false)) throw new Error("无法插入当前稿件。");
      if (image) reportPicture("图片已插入稿件。",added.id);
      setActiveId(added.id);setConversion(null);
    }}/>}
    {contextSource && !comparison && <div className="flex flex-wrap items-center gap-3"><BookVideoStartButton storyId={contextSource.storyId} disabled={disabled} />{footerActions}<BookMusicInsert key={formatScope} storyId={contextSource.storyId} disabled={disabled} wholeBook={{ chapterId: Number(contextSource.chapterId), kind: blocks.some(block => block.format === "shot") ? "storyboard" : "text" }} prepare={prepareMedia} onInsert={text => {
      const audio=newWritingBlock(text), next=[audio,...blocks];
      commit(next,0,false);setActiveId(audio.id);
    }}/></div>}
    {cacheError && <p role="alert" className="text-xs text-destructive">{_ui("本机无法保存模块格式，请暂时不要关闭页面。")}</p>}
  </section>;
  const readingContent = storyboard && contextSource ? <BookPageCatalog storyId={contextSource.storyId} urls={blocks.flatMap(block=>{const img=readBookImage(block.text);return img && !img.videoUrl ? [img.url] : []})}>{content}</BookPageCatalog> : content;
  return contextSource && !comparison ? <BookImageImportBoundary storyId={contextSource.storyId} scope={contextSource.scope}
    disabled={disabled} blocks={blocks} activeId={activeId} onInsert={(anchor, urls) => {
      const result = insertBookImages(blocks, anchor, urls);
      textRange.clear(); setSelectedModuleIds([]);
      commit(result.blocks, writingBlockOffset(result.blocks, result.blocks.findIndex(block => block.id === result.firstId)), false);
    }}>{readingContent}</BookImageImportBoundary> : readingContent;
}
