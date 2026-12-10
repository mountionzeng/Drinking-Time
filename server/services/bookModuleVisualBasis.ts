import { ENV } from "../_core/env";
import { useSeparateFilmStyle, type BookRenderReference } from "../../shared/bookRenderReference";
import { inheritedBookExposure } from "../../shared/bookExposure";
import { needsProviderImageCopy } from "../../shared/providerImageUrl";
import { readBookShotChapter, shotDirections, shotMediaDirections } from "../../shared/bookShotDocument";
import { bookBeatContinuity, bookBeatOpening, bookPictureCoverage, bookPictureSlots, numberedBookPictureSources, resolveShotAction, shotActionHeading, shotOutputSource, suggestBookPictureSequence } from "../../shared/bookShotActions";
import { bookCastPortraits, castBasis, characterSuggestions, pictureCastNames, readChapterCast, pictureCastKey, storyCharactersForBook, type PictureCast } from "../../shared/bookCharacters";
import { MAX_CHAT_IMAGE_REFS } from "../../shared/chatImageRefs";
import { MAX_BOOK_IMAGE_BATCH } from "../../shared/bookImageBlock";
import { readPreviewResults } from "./artPreview";
import { confirmedShotScene, shotSceneFacts } from "../../shared/shotSceneDirection";
import { activeArtSystemRecipe, storyImageStyleOverride } from "../../shared/artSystem";
import { creationFingerprint, creationRecord, ownedCreationStory } from "../repositories/textSourceLineage";
import { getChapter } from "../repositories/chapters";
import { getGeneratedImageById } from "../repositories/images";
import { getStoryMaterialState } from "./storyMaterials";
import { previewArtBasis } from "./previewArtBasis";
import { FILM_STYLE_UNREADABLE, hostFilmStyleImageUrl, inspectFilmStyleImage } from "./filmStyleReference";
import { bookImageRatios, bookRoundRatio, isBookImageRatio, squareBookImage, supportsBookGptRatio, type BookImageRatio } from "../../shared/bookImageFrame";
import { bookProductionChapters } from "../../shared/bookShotFormat";
import { manuscriptRows } from "../repositories/bookWorkflow";
import { adoptedVisualContext, readBookAdoptedExamples } from "./bookAdoptedExamples";
import { adoptedBookFrameParameters, bookFrameParameters, recordedBookFrameParameters } from "../../shared/bookFrameParameters";
import { adoptedPictureOrder } from "../../shared/bookAdoptedOrder";
import { changesFramePalette } from "../../shared/bookContinuitySelection";
import { prepareBookGrades } from "./bookInheritedGrades";
import { overridesBookExposure } from "../../shared/bookExposure";
import { isLegnextReceipt } from "./legnextImage";
import type { BookMjRecipe } from "../../shared/bookModuleImageTask";
import { getImageTaskStore } from "../repositories/imageGenerationTasks";
import { moduleImageTasks } from "../repositories/bookModuleImageTasks";
import { listChapters } from "../repositories/chapters";
import { updateStoryBodyIfRevision } from "../repositories/stories";
import { bookObjectName, matchBookFrameReferences, precedingBookPictures, relatedBookPictures } from "./bookPictureRelations";
import { hasUnscopedBookPropRule, shotPropFeedback } from "./bookShotPropFeedback";
import { bookFrameComposition, bookCompositionDirection, compositionRatioDecisions } from "../../shared/bookFrameComposition";
import { handoffAppearanceRole } from "./bookAppearanceCrop";
import { keepsBookLoadPlacement } from "../../shared/bookHandoff";
import { bookPictureLookup } from "./bookPictureVersions";
import { openPreviewCoverCopy, preparePreviewCoverCopy, prepareBookSupportSketchUrl } from "./previewCoverCopy";
import { bookMjSketchTones, bookSupportSketch, bookSupportSketchSvg } from "../../shared/bookSupportSketch";
import { artRecipePrompt, characterReferenceOf, normalizeStoryArtDirection } from "../../shared/artDirection";
import { colorDesignSummary } from "../../shared/colorHarmony";
import { storyImageAspectRatio } from "../../shared/storyCreativeMemory";
import { withStoryMemory } from "../../shared/storyMemoryDocument";
import { readStoryImageMemory } from "../repositories/storyMemoryDocument";
import { resolveBookRenderReference, reviewBookShotSource } from "./bookRenderReference";
import { bookMjFramePrompt, bookPicturePromptContext } from "./bookPicturePrompt";
import { getStoryImageAssets, localImagePathForUrl, materializeImageInput } from "./imageAssets";
import sharp from "sharp";
import { readOwnedImageBytes } from "./ownedImageBytes";
import { imageBytesForAsset } from "./editingTransitionWorkflow";
import { renderViaGate } from "./renderGate";

type Scope = { storyId: number; userId: number; chapterId: number; moduleId: string };

async function readAdoptedCanvas(url: string, userId: number) {
  const local = localImagePathForUrl(url);
  const source = local || (await readOwnedImageBytes(url, userId))?.bytes ||
    (/^https?:\/\//i.test(url) && (await imageBytesForAsset(url)).bytes);
  if (!source) return;
  const { autoOrient, pages } = await sharp(source).metadata();
  if (!autoOrient || (pages ?? 1) !== 1) return;
  const { width, height } = autoOrient;
  const ratio = bookImageRatios.find(value => {
    const [w, h] = value.split(":").map(Number);
    return width * h === height * w;
  });
  if (ratio) return { width, height, ratio };
}

export async function setBookImageFrame(input: Pick<Scope,"storyId"|"userId"> & {
  ratio: BookImageRatio; shotNo?: number; chapterId?: number; moduleId?: string;
}) {
  let key = "default";
  if (input.shotNo || input.moduleId) {
    const chapters = await listChapters(input.storyId, input.userId, "all");
    const active = chapters.find(c => c.id === input.chapterId);
    if (!active || active.blocks.manuscriptArchived) throw new Error("请打开要改画幅的分镜版，再指定镜号。");
    const rows = manuscriptRows(chapters, active.blocks.manuscriptKind ?? "storyboard");
    const ordered = bookProductionChapters(rows, active.id).flatMap(c => readBookShotChapter(c).shots);
    const target = input.shotNo ? ordered[input.shotNo - (active.blocks.shotTextOrigin?.shotNo ?? 1)] :
      ordered.find(s => s.sourceModuleIds.includes(active.id + ":" + input.moduleId));
    if (!target) throw new Error("请指定当前分镜版中已有的镜号。");
    key = target.chapterId + ":" + target.moduleId;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const { body, revision } = await ownedCreationStory(input);
    const previous = creationRecord(body.bookImageFrames);
    if (previous[key] === input.ratio) return input.ratio;
    if (await updateStoryBodyIfRevision({ id: input.storyId, userId: input.userId, expectedRevision: revision,
      body: withStoryMemory({ ...body, bookImageFrames: { ...previous, [key]: input.ratio }, _revision: revision + 1 }) })) return input.ratio;
  }
  throw new Error("书稿正在同步，请稍后再改画幅。");
}


function matchedReferenceUses(basis: {
  relatedPictures: {imageId:number; use:string}[];
  matchedReferenceIds?: number[];
}, selection: readonly number[]) {
  const matches = basis.relatedPictures.filter(picture => basis.matchedReferenceIds?.includes(picture.imageId));
  return selection.flatMap(id => {
    const picture = matches.find(candidate => candidate.imageId === id);
    return picture ? [picture.use] : [];
  });
}

function frameArt(art: string | undefined, instruction: string) {
  if (!art || !changesFramePalette(instruction)) return art;
  return art.split(/\n|(?<=\.)\s+/u).filter(line =>
    !/^(?:色彩：|配色方法〔)|暖色|暖金色|暖光|橙暖|赭土色|青灰色|暖黄|warm orange|ochre|color palette/iu.test(line)
  ).join("\n");
}

export async function bookModuleVisualBasis(scope: Scope, preview?: {description:string; adjustment?:string; relatedImageIds?:number[]; reference?:BookRenderReference; useShotSource?:boolean}, roundAdjustment?: string) {
  const { story, body } = await ownedCreationStory(scope);
  const allShots = Array.isArray(body.shots) ? body.shots.map(creationRecord) : [];
  const linked = (moduleId: string, chapterId = scope.chapterId) => allShots.filter(shot => {
    const key = `${chapterId}:${moduleId}`;
    const ids = creationRecord(shot.publishingVideo).sourceModuleIds;
    return Array.isArray(ids) && ids.includes(key);
  });
  const chapter = await getChapter(scope.chapterId, scope.userId);
  if (chapter?.storyId !== scope.storyId || !chapter.blocks.writingStyle?.some(b => b.id === scope.moduleId))
    throw new Error("书稿模块已变化，请重新选择");
  const document = readBookShotChapter(chapter);
  const bookShot = document.nodes.get(scope.moduleId)?.shot;
  const settings = creationRecord(body.bookImageFrames);
  const preference = bookShot && settings[scope.chapterId + ":" + bookShot];
  let shots = linked(scope.moduleId);
  if (!shots.length && bookShot) shots = linked(bookShot);
  const film = activeArtSystemRecipe(body);
  const bookSource = document.shots.find(shot => shot.moduleId === bookShot);
  const shotIndex = bookSource ? document.shots.indexOf(bookSource) : -1;
  const storyChapters = shotIndex >= 0 && !chapter.blocks.shotTextOrigin ? await listChapters(scope.storyId, scope.userId, "all") : undefined;
  const manuscript = storyChapters
    ? bookProductionChapters(manuscriptRows(storyChapters,
        chapter.blocks.manuscriptKind ?? "storyboard"), chapter.id)
    : [chapter];
  const priorShots=manuscript.filter(row=>row.position<chapter.position).flatMap(row=>readBookShotChapter(row).shots);
  const previousChapterShots=priorShots.length;
  const exposure=shotIndex<0 ? undefined : inheritedBookExposure(body.bookExposureReferences,[...priorShots,...document.shots],
    previousChapterShots+shotIndex,chapter.blocks.shotTextOrigin?.shotNo ?? 1);
  const shotNo = shotIndex >= 0
    ? previousChapterShots + shotIndex + (chapter.blocks.shotTextOrigin?.shotNo ?? 1)
    : shots.length === 1 && Number(shots[0].shotNo) > 0 ? Number(shots[0].shotNo) : undefined;
  const stableShotId = shots.length === 1 ? String(shots[0].stableShotId || "") : "";
  const rows = chapter.blocks.writingStyle.map((row, index) => ({
    ...row, text: document.texts[index] ?? "",
  }));
  const numbered = bookShot ? numberedBookPictureSources(rows,bookShot) : [];
  const slots = bookShot ? bookPictureSlots(rows,bookShot,numbered) : [];
  const slot = slots.find(p=>p.partIds.has(scope.moduleId));
  const picture = slot && numbered.find(p=>p.moduleId===slot.moduleId);
  const shotPicture = picture ? picture.prompt : bookSource && shotMediaDirections(shotDirections(bookSource.notes), "").picture;
  const sequence = slot && bookPictureCoverage(slots,slot.moduleId,preview?.description);
  const opening = sequence?.frames[0].text;
  const beatContext = slot && bookBeatContinuity(slots,slot.moduleId);
  const characterState = creationRecord(body.bookWorkflow);
  const castByPicture = creationRecord(characterState.pictureCast);
  const removed = Array.isArray(characterState.removedCharacterNames) ? characterState.removedCharacterNames : [];
  const roster = storyCharactersForBook(body.characters);
  const savedFor = (id:string)=>castByPicture[pictureCastKey(scope.chapterId,id)] as PictureCast | undefined;
  const castDescription=opening && slot && !savedFor(slot.moduleId)?.names ? opening : preview?.description;
  const sceneCast = readChapterCast(rows, roster, savedFor, castDescription ? {moduleId:scope.moduleId, description:castDescription} : undefined, removed);
  // The render menu may point at the picture heading or one of its continuation paragraphs.
  const castRow = picture?.moduleId ?? (sceneCast.has(scope.moduleId) ? scope.moduleId :
    rows.find((row,i)=>row.parentId===bookShot && sceneCast.has(row.id) &&
      resolveShotAction(rows,i)?.parts.some(part=>part.id===scope.moduleId))?.id);
  const reading = castRow ? sceneCast.get(castRow) : undefined;
  const savedCast = castRow ? savedFor(castRow) : undefined;
  const description = reading?.description ?? preview?.description ?? shotPicture ?? "";
  const explicitEmpty = savedCast?.basis === castBasis(description) && savedCast.names?.length === 0 && !savedCast.excludedNames?.length;
  // A new numbered picture supplies the framing. The original visual field
  // still describes which actor occupies which position in this shot.
  const originalPictureIndex = picture ? rows.findIndex(row => {
    const heading = shotActionHeading(row.text);
    return row.parentId === bookShot && heading?.output === "image" && !/[｜|]\s*第\s*\d+\s*张$/u.test(heading.label);
  }) : -1;
  const originalPlacement = shotOutputSource(rows, originalPictureIndex, "image")?.prompt;
  const placementPicture = opening && originalPlacement === shotPicture ? opening : originalPlacement;
  const memory = await readStoryImageMemory(story, { shotNo, shotId: stableShotId });
  const frame=slot && (opening ?? preview?.description ?? slot.prompt);
  const composition=frame && bookSource && !explicitEmpty ? bookFrameComposition({frame, paragraph:preview?.description ?? slot?.authored ?? slot?.prompt,
    otherCastVisible:Boolean(savedCast && savedCast.basis === castBasis(description) && (savedCast.names?.length ?? 0) > 1),
    dialogue:bookSource.dialogueText, motion:shotDirections(bookSource.notes).motion.join("\n")}) : undefined;
  const styleOverride = storyImageStyleOverride(body, memory.decisions, { shotNo, shotId: stableShotId });
  const shotRef={shotNo,shotId:stableShotId};
  // Linkage supplies video-only staging. The manuscript already belongs to the film before import.
  if (!bookShot && !shots.length && !film && !isBookImageRatio(preference) && !memory.decisions.length &&
      !normalizeStoryArtDirection(body.artDirection).recipe) return null;
  const material = await getStoryMaterialState(scope.storyId, scope.userId);
  if (!material) throw new Error("无法读取本片画幅，请稍后重试");
  const art = previewArtBasis(body, material, story.title);
  const styleImageId = styleOverride ? null : film?.system?.filmStyleImageId ?? art.coverImageId;
  const ref = styleImageId ? await getGeneratedImageById(styleImageId) : null;
  if (styleImageId && (!ref || ref.storyId !== scope.storyId || ref.userId !== scope.userId || !ref.imageUrl))
    throw new Error("本片的画风参考已失效，请重新选择");
  if (ref && !preview) {
    const inspection = await inspectFilmStyleImage({
      storyId: scope.storyId, userId: scope.userId, imageId: styleImageId, imageUrl: ref.imageUrl,
    });
    if (!inspection.readable) throw new Error(inspection.error ?? FILM_STYLE_UNREADABLE);
  }
  const notes = shots.length === 1 ? [shots[0].colorPalette, shots[0].materialTexture, shots[0].lighting].filter(v => typeof v === "string" && v).join("；") : "";
  const ownedImages = (material.warehouseImages ?? []).filter(i => i.storyId === scope.storyId && i.userId === scope.userId);
  const artImageIds = styleOverride ? [] : film?.system?.referenceImageIds ?? [];
  const artDirection = normalizeStoryArtDirection(body.artDirection);
  const identityUrl = characterReferenceOf({ ...artDirection, references: artDirection.references.filter(ref => ref.selected) });
  const character = ownedImages.find(i => i.imageUrl === identityUrl);
  // Older confirmed anchors store a public URL on the story without a warehouse row.
  const legacyPicture = identityUrl && identityUrl !== ref?.imageUrl && (character
    ? character.id !== styleImageId && !artImageIds.includes(character.id) && character.status !== "rejected" && character.availability !== "missing"
    : !needsProviderImageCopy(identityUrl))
    ? { imageId: character?.id, imageUrl: identityUrl } : undefined;
  const workflow = creationRecord(body.bookWorkflow);
  const review = creationRecord(creationRecord(workflow.characterReviewedVersions).storyboard);
  const reviewed = review.versionId && review.versionId === creationRecord(workflow.current).storyboard && Array.isArray(review.names) ? review.names : undefined;
  const suggested = reading?.people ?? characterSuggestions(description, roster, true, removed);
  const names = pictureCastNames(description,savedCast,suggested.map(p=>p.name).filter(name=>!reviewed || reviewed.includes(name)));
  const adjusted = Boolean(savedCast?.excludedNames?.length || savedCast?.names && savedCast.basis===castBasis(description));
  const portraits = bookCastPortraits(material, scope.storyId, scope.userId, roster, true);
  const preferredPortraits = portraits.filter(p => p.source !== "version");
  const isPortrait = (id: number) => id !== styleImageId && !artImageIds.includes(id);
  const characterPictures = names.flatMap(name => {
    const portrait = preferredPortraits.find(p => p.name === name);
    return portrait && isPortrait(portrait.imageId) ? [portrait] : [];
  });
  const characterVersions = portraits
    .filter(p => names.includes(p.name) && isPortrait(p.imageId) &&
      !characterPictures.some(current => current.name === p.name && current.imageId === p.imageId));
  const characterPicture = characterPictures[0] ?? (adjusted ? undefined : legacyPicture);
  const pictures = bookShot && ([...priorShots,...document.shots].some(s => s.images.length) || artImageIds.length) ? await bookPictureLookup(scope.userId, scope.storyId) : null;
  const resolvePictures = (s:typeof document.shots[number]) => pictures
    ? {...s, images:s.images.map(i => ({...i,url:pictures.urls.get(i.url) ?? i.url}))} : s;
  const pageShots = document.shots.map(resolvePictures);
  const firstShotNo=chapter.blocks.shotTextOrigin?.shotNo ?? 1;
  const shotNumbers=new Map([...priorShots,...document.shots].map((s,i)=>[s.id,firstShotNo+i]));
  const adopted = slot ? [...manuscript.filter(c=>c.position<chapter.position),chapter].flatMap(c=>{
    const doc=c.id===chapter.id ? document : readBookShotChapter(c);
    const allRows=c.id===chapter.id ? rows : (c.blocks.writingStyle ?? []).map((r,i)=>({...r,text:doc.texts[i]}));
    const earlier=c.id===chapter.id ? doc.shots.slice(0,shotIndex+1) : doc.shots;
    return earlier.flatMap(s=>{
      const currentShot=c.id===chapter.id && s.moduleId===bookShot;
      const title="第 "+String(shotNumbers.get(s.id)).padStart(2,"0")+" 镜 · "+s.title;
      const sameScene=c.id===chapter.id && s.moduleId===bookSource?.link?.sourceId && bookSource.link.reason==="同一场景";
      if (!s.images.length) {
        if (currentShot) return [];
        const ids=linked(s.moduleId,c.id).map(row=>row.stableShotId);
        const picks=ownedImages.filter(i=>i.isPrimary && i.selectionSource==="explicit" && i.shotIdentity && ids.includes(i.shotIdentity));
        if (picks.length!==1) return [];
        const text=shotMediaDirections(shotDirections(s.notes),s.title).picture;
        return [{text,url:picks[0].imageUrl,title,sameScene}];
      }
      const frames=currentShot ? slots.filter(p=>p.number<slot.number)
        : bookPictureSlots(allRows.filter(r=>r.id===s.moduleId || r.parentId===s.moduleId),s.moduleId);
      return frames.flatMap(p=>{
        const image=p.placed && s.images.find(i=>i.moduleId===p.placed!.id && !i.videoUrl);
        if (!image) return [];
        const caption=suggestBookPictureSequence(p.authored ?? p.prompt)?.descriptions[0] ?? p.prompt;
        return [{text:caption,url:pictures?.urls.get(image.url) ?? image.url,title,sameScene}];
      });
    });
  }) : [];
  const matched=slot && matchBookFrameReferences({frame:frame ?? slot.prompt, composition,
    paragraphOpening:bookBeatOpening(slots,slot.moduleId),precedingText:slots.filter(p=>p.number<slot.number).map(p=>p.prompt),
    adopted,assets:ownedImages.filter(i=>i.id!==styleImageId), roster,cast:names,
    fixedCast:adjusted || explicitEmpty,excludedNames:[...removed.filter((n):n is string=>typeof n==="string"),...savedCast?.excludedNames ?? []]});
  const adoptedExamples=slot ? await readBookAdoptedExamples({...scope,preferShotPalette:true,referenceImageIds:matched?.matches.map(p=>p.imageId)},frame ?? slot.prompt,
    {chapters:manuscript,assets:ownedImages,urls:pictures?.urls}) : [];
  let priorParameters;
  let order: ReturnType<typeof adoptedPictureOrder> | undefined;
  let propRef:ReturnType<typeof shotPropFeedback>;
  const chatEdits = Array.isArray(body.storyboardImageTasks) ? body.storyboardImageTasks : [];
  const checkProps = Boolean(!chapter.blocks.manuscriptArchived && chatEdits.length &&
    (composition?.props?.length || composition?.receiving || composition?.suspended));
  if(adoptedExamples.length || checkProps) {
    const store=await getImageTaskStore();
    const chapters=new Set(adoptedExamples.map(s=>s.chapterId));
    if (checkProps) chapters.add(scope.chapterId);
    const rows=await Promise.all([...chapters].map(id=>store.listBookChapter(scope.userId,scope.storyId,id)));
    const saved = rows.flat().filter(row => row.status === "succeeded").map(row => ({
      chapterId: row.chapterId ?? 0, moduleId:row.moduleId ?? "", status: "succeeded" as const, candidates: row.candidates ?? [],
      provider:row.provider === "gpt-image" ? "gpt-image" as const : "midjourney" as const, providerTaskId:row.providerTaskId ?? undefined,
      creation:row.resultPayload?.creation as import("../../shared/bookModuleImageTask").BookModuleImageTask["creation"],
      mjRecipe: row.resultPayload?.mjRecipe as BookMjRecipe | undefined,
    }));
    const receipts=[...saved,...moduleImageTasks(body)];
    if (checkProps) {
      const modules=new Set(slots.flatMap(p=>[...p.partIds]));
      const roots=new Set(receipts.filter(r=>r.status==="succeeded" && r.chapterId===scope.chapterId && modules.has(r.moduleId))
        .flatMap(r=>r.candidates.map(c=>c.imageId)));
      for (const image of bookSource?.images ?? []) {
        const placed=ownedImages.find(i=>i.imageUrl===(pictures?.urls.get(image.url) ?? image.url));
        if (placed) roots.add(placed.id);
      }
      const otherRoots = new Set<number>();
      if (roots.size && hasUnscopedBookPropRule(chatEdits)) {
        // An old edit has only its parent image. A shared parent cannot identify which manuscript the author meant.
        const [bookResults, chapters] = await Promise.all([store.listBookResults(scope.userId, scope.storyId),
          storyChapters ?? listChapters(scope.storyId, scope.userId, "all")]);
        for (const r of [...bookResults, ...receipts]) {
          if (r.chapterId !== scope.chapterId || !r.moduleId || !modules.has(r.moduleId))
            for (const c of r.candidates ?? []) otherRoots.add(c.imageId);
        }
        const idsByUrl = new Map(ownedImages.map(i => [i.imageUrl, i.id]));
        for (const c of chapters) {
          for (const shot of (c.id === chapter.id ? document : readBookShotChapter(c)).shots) {
            if (c.id === chapter.id && shot.moduleId === bookShot) continue;
            for (const image of shot.images) {
              const id = idsByUrl.get(pictures?.urls.get(image.url) ?? image.url);
              if (id) otherRoots.add(id);
            }
          }
        }
      }
      propRef=shotPropFeedback(composition,roots,chatEdits,ownedImages,preview?.adjustment ?? roundAdjustment ?? "",
        {chapterId:scope.chapterId, modules, otherRoots});
    }
    if (adoptedExamples.length) {
      const anchor = adoptedExamples[0];
      order = adoptedPictureOrder(anchor.imageId, ownedImages, receipts);
      const receipt = order.task?.mjRecipe;
      // An omitted native switch on a known order means the provider chose its default.
      priorParameters = receipt ? {id:anchor.imageId, values:{
        ...recordedBookFrameParameters(receipt.prompt), ...receipt.frameParameters,
        ...(receipt.imageWeight !== undefined && { imageWeight:receipt.imageWeight }),
        ...(receipt.characterWeight !== undefined && { characterWeight:receipt.characterWeight }),
        ...(receipt.styleWeight !== undefined && { styleWeight:receipt.styleWeight }),
      }} : adoptedBookFrameParameters([anchor], ownedImages, receipts) ?? {id:anchor.imageId, values:{}};
    }
  }
  // Manuscript order determines canvas continuity. An open gallery is not an adoption.
  const placed = slot?.placed && bookSource?.images.find(i=>i.moduleId===slot.placed!.id && !i.videoUrl);
  const placedUrl = placed && (pictures?.urls.get(placed.url) ?? placed.url);
  const canvasSources = new Set([placedUrl, ...adopted.map(p=>p.url).reverse()]);
  const assetsByUrl = new Map(ownedImages.filter(i=>i.status!=="rejected" && i.availability!=="missing").map(i=>[i.imageUrl,i]));
  let inheritedCanvas;
  for (const url of canvasSources) {
    const asset = url && assetsByUrl.get(url);
    if (!asset) continue;
    const size = await readAdoptedCanvas(asset.imageUrl, scope.userId).catch(()=>undefined);
    if (size) { inheritedCanvas = {...size, imageId:asset.id}; break; }
  }
  const aspectRatio = storyImageAspectRatio({ decisions: slot ? compositionRatioDecisions(memory.decisions,shotRef) : memory.decisions, shot:shotRef,
    shotRatio:preference, shotSource:preview?.description ?? shotPicture,
    fallback:isBookImageRatio(settings.default) ? settings.default : inheritedCanvas?.ratio ?? composition?.suggestedRatio ?? squareBookImage });
  const canvas = inheritedCanvas?.ratio === aspectRatio ? inheritedCanvas : undefined;
  const frozen = order?.task?.mjRecipe ?? order?.task?.creation?.rendering;
  const framing = frozen?.framing;
  if (composition && framing && order?.task?.moduleId === slot?.moduleId) {
    const instruction = preview?.description ?? slot?.authored ?? slot?.prompt ?? "";
    if (!/特写|近景|全景|中景|远景/u.test(instruction)) composition.shotSize = framing.shotSize;
    if (!/\d\s*(?:mm|毫米)/iu.test(instruction)) composition.focalLength = framing.focalLength;
    // An old contact recipe may have staged the sender in frame. It supplies the lens
    // and shot size, but its generated blocking cannot overrule the still's support action.
    if (!composition.receiving?.support && order?.task?.creation?.description === instruction) composition.blocking = framing.blocking;
  }
  const frameParameters=composition || priorParameters || adoptedExamples.length ? bookFrameParameters(composition,priorParameters,Boolean(adoptedExamples.length)) : undefined;
  const continuityText=[composition ? bookCompositionDirection(composition) : beatContext,matched?.direction,
    !styleOverride && !changesFramePalette(frame || "") && adoptedVisualContext(adoptedExamples)].filter(Boolean).join("\n") || undefined;
  const profiles = (matched?.cast ?? names).flatMap(name=>{
    const person=roster.find(p=>p.name===name);
    const useProfile=person && (adjusted || person.confirmedAt || person.outfitReference || matched?.differentOutfits.has(name));
    if (useProfile) return [[...new Set([person.name,person.role,!matched?.differentOutfits.has(name) && person.oneLiner].filter(Boolean))].join("，")];
    return adjusted ? [name] : [];
  });
  const confirmedCast = explicitEmpty ? ["空镜，无人入画"] : profiles.length || adjusted ? profiles : undefined;
  const characters = Array.isArray(body.characters) ? body.characters.map(c => creationRecord(c).name)
    .filter((name): name is string => typeof name === "string" && name.trim().length > 0) : [];
  const content = relatedBookPictures(pageShots, bookShot, ownedImages, linked, styleImageId, characters);
  const swatches = [...new Set(artImageIds.map(id => pictures?.byId.get(id)?.id ?? id))].flatMap(id => {
    const image = ownedImages.find(a => a.id === id && a.status !== "rejected" && a.availability !== "missing");
    if (!image || id === styleImageId || content.some(p => p.imageId === id)) return [];
    return [{ kind: "style" as const, imageId: id, imageUrl: image.imageUrl, sourceTitle: "全片美术参考",
      use: "笔触、材质和色块，不沿用内容、文字或边框", needsCopy: needsProviderImageCopy(image.imageUrl) }];
  });
  const automaticMatches=[...(propRef ? [propRef] : []),...(matched?.matches ?? []).filter(m=>m.imageId!==propRef?.imageId)].slice(0,3);
  const previousRecommendations=[...content.slice(0,Math.max(0,3-swatches.length)),...swatches.slice(0,3)];
  const relatedPictures: {imageId:number; imageUrl:string; kind:"content"|"style"; sourceTitle:string; use:string;
    needsCopy:boolean; autoUse?:"scene"|"outfit"|"object"}[] = [
    ...previousRecommendations.map(p => automaticMatches.find(m => m.imageId === p.imageId) ?? p),
    ...automaticMatches.filter(m => !previousRecommendations.some(p => p.imageId === m.imageId)),
  ];
  const previous = [...priorShots.map(resolvePictures), ...pageShots.slice(0,Math.max(0,shotIndex))];
  if (bookSource && picture) {
    const earlier = new Set(slots.filter(slot=>slot.number < picture.number).map(slot=>slot.placed?.id));
    previous.push({...pageShots[shotIndex], images:pageShots[shotIndex].images.filter(i=>earlier.has(i.moduleId))});
  }
  const continuityPictures = bookSource && !styleOverride ? precedingBookPictures(previous,chapter.blocks.shotTextOrigin?.shotNo ?? 1,
    ownedImages,linked,new Set([styleImageId ?? 0,...artImageIds,...swatches.map(p=>p.imageId)]),exposure,bookSource.id) : [];
  const shotLink = shots.length === 1 ? creationRecord(shots[0].publishingVideo) : {};
  const sourceId = typeof shotLink.referenceImageId === "number" ? shotLink.referenceImageId
    : Array.isArray(shotLink.referenceImageIds) && shotLink.referenceImageIds.length === 1 ? shotLink.referenceImageIds[0] : undefined;
  const sourceImage = ownedImages.find(image => image.id === sourceId && image.status !== "rejected" && image.availability !== "missing");
  const sourceRecipe = order?.task?.mjRecipe;
  const sameShot = adoptedExamples[0]?.shotNo === shotNo && adoptedExamples[0]?.chapterId === scope.chapterId;
  const sourceRefs = order?.task?.creation?.references;
  const sceneIds = sourceRefs?.sceneReferenceImageIds ?? sourceRecipe?.sceneReferenceImageIds ??
    (sourceRecipe?.sceneReferenceImageId ? [sourceRecipe.sceneReferenceImageId] : []);
  const instruction = frame || "";
  const gradeSteps = styleOverride || overridesBookExposure(instruction) || changesFramePalette(instruction) ? [] : order?.grades ?? [];
  const relatedIds = sameShot ? (sourceRefs?.relatedImageIds ?? sourceRecipe?.relatedImageIds ?? [])
    .filter(id=>!frozen?.relatedRoles?.some(r=>r.imageId===id && r.shotProp) || id===propRef?.imageId) : [];
  const usable = (id:number) => ownedImages.find(p=>p.id===id && p.status!=="rejected" && p.availability!=="missing");
  const recipeArt = film ?? (artDirection.phase === "locked" ? artDirection.recipe : undefined);
  const artChanged = frozen?.artVersion !== undefined && recipeArt && frozen.artVersion !== recipeArt.version;
  const sample = adoptedExamples[0];
  const earlierSample = sample && (sample.chapterId !== scope.chapterId || sample.moduleId !== slot?.moduleId);
  const adoptedStyle = earlierSample && !artChanged && !styleOverride && !changesFramePalette(instruction) ? usable(sample.imageId) : undefined;
  if (adoptedStyle && !continuityPictures.some(p=>p.imageId===adoptedStyle.id)) {
    continuityPictures.push({imageId:adoptedStyle.id,imageUrl:adoptedStyle.imageUrl,sourceTitle:"书稿已采用的画面",
      use:"笔触、纸面质感和配色，人物动作与构图按本张原文",needsCopy:needsProviderImageCopy(adoptedStyle.imageUrl)});
  }
  const continuityIds = (sourceRefs?.continuityImageIds ?? sourceRecipe?.continuityImageIds ?? [])
    .filter(id => id !== frozen?.adoptedStyleImageId || id === adoptedStyle?.id);
  for (const id of relatedIds) {
    const saved = frozen?.relatedRoles?.find(p=>p.imageId===id);
    const role = saved ?? [...swatches,...content].find(p=>p.imageId===id);
    const image = usable(id);
    if (!role || !image) continue;
    const restored = {...role, imageId:id, imageUrl:image.imageUrl, needsCopy:needsProviderImageCopy(image.imageUrl), sourceTitle:"原单参考图"};
    const index = relatedPictures.findIndex(p=>p.imageId===id);
    if (index < 0) relatedPictures.push(restored);
    else if (saved) relatedPictures[index]=restored;
  }
  for (const id of continuityIds) {
    const image = usable(id);
    if (!styleOverride && image && !continuityPictures.some(p=>p.imageId===id))
      continuityPictures.push({imageId:id,imageUrl:image.imageUrl,sourceTitle:"原单连续性参考",use:"笔触、材质和色调",needsCopy:needsProviderImageCopy(image.imageUrl)});
  }
  const priorOrder = order && {
    imageId:order.imageId, generationImageId:order.generationImageId, provider:order.task?.provider,
    omitFilmStyleImage:!styleOverride && (sourceRefs?.omitFilmStyleImage ?? (sourceRecipe && !sourceRecipe.styleImageId)),
    characterImageId:sameShot ? sourceRefs?.characterImageId ?? sourceRecipe?.characterImageId : undefined,
    gptCharacterImageIds:sameShot ? sourceRefs?.gptCharacterImageIds : undefined,
    hasReceipt:Boolean(order.task), sameShot, grades:gradeSteps,
    gateway:order.task?.provider === "midjourney" && order.task.providerTaskId
      ? isLegnextReceipt(order.task.providerTaskId) ? "legnext" as const : "302" as const : undefined,
    missingReferenceIds:[...new Set([...(sameShot ? sceneIds : []).filter(id=>!usable(id)),
      ...relatedIds.filter(id=>!relatedPictures.some(p=>p.imageId===id)),...continuityIds.filter(id=>!usable(id))])],
    reference:sameShot ? sourceRefs?.reference ?? sourceRecipe?.reference : undefined,
    sourceImageId:sameShot && slot?.moduleId === order.task?.moduleId ? sourceRefs?.sourceImageId ?? sourceRecipe?.sourceImageId : undefined,
    scenes:(sameShot ? sceneIds : []).flatMap(id => {
      const image = ownedImages.find(p=>p.id===id && p.status!=="rejected" && p.availability!=="missing");
      return image ? [{imageId:id,imageUrl:image.imageUrl,label:"原单场景"}] : [];
    }),
    relatedImageIds:relatedIds, continuityImageIds:continuityIds,
  };

  // Legacy compact receipts put the approved time and lighting in separate semicolon fields.
  // Only recover whole lighting fields. Adjacent sentences describe the previous picture's action.
  const oldLight = sameShot ? sourceRecipe?.prompt.split(/[；;\n]/u).map(v=>v.trim()).filter(v =>
    /^(?:清晨|黎明|正午|午后|黄昏|傍晚|夜晚|深夜|(?:暖金色|暖色|冷色|柔和|昏暗|明亮|自然|漫射|微弱)(?:的)?(?:光线|侧光|逆光|灯光))$/u.test(v)) : [];
  const localLight = /清晨|黎明|正午|午后|黄昏|傍晚|夜晚|深夜|光线|逆光|侧光|黑白|单色/u.test(frame || "");
  const restoreFrozenArt = frozen?.artDirection && (!recipeArt || frozen.artVersion === recipeArt.version);
  const approvedArt = styleOverride || (restoreFrozenArt ? frozen.artDirection : undefined) || [...new Set([recipeArt && artRecipePrompt(recipeArt),
    colorDesignSummary(recipeArt?.colorDesign),recipeArt?.system?.englishPrompt,
    ...recipeArt?.system?.objectRules ?? [],...recipeArt?.system?.continuityRules ?? [],
    ...(localLight ? [] : oldLight ?? [])].filter(Boolean))].join("\n") || frozen?.artDirection;
  // Parsing hints alone do not change a quote. Fingerprint the selected prop and its role below.
  const quotedComposition = composition && { ...composition };
  if (quotedComposition) delete quotedComposition.props;
  const basis = {
    inheritedWallDetailId: composition?.receiving?.support?.singleReceiver && composition.receiving.atWallFoot
      && priorOrder?.provider === "midjourney" && priorOrder.scenes.length === 1 &&
      (order?.task?.moduleId !== slot?.moduleId || (sourceRefs?.sceneDetailImageId ?? sourceRecipe?.sceneDetailImageId) === priorOrder.scenes[0].imageId)
      && matched?.matches.some(ref => handoffAppearanceRole(ref) === "masonry") ? priorOrder.scenes[0].imageId : undefined,
    adoptedStyleImageId:adoptedStyle?.id,
    ...(priorOrder && {priorOrder}), approvedArt:frameArt(approvedArt,instruction), artVersion:recipeArt?.version ?? frozen?.artVersion,
    ...(canvas && {canvas:{width:canvas.width,height:canvas.height},canvasSourceImageId:canvas.imageId}),
    ...(frameParameters && {frameParameters}),
    ...(adoptedExamples.length ? {adoptedExamples} : {}),
    ...(quotedComposition && {composition:quotedComposition}),
    ...(automaticMatches.length && {matchedReferenceIds:automaticMatches.map(p=>p.imageId)}),
    ...(propRef && {shotPropImageId:propRef.imageId, shotPropName:propRef.prop}),
    ...(continuityText && {continuityText}),
    ...(matched?.frameNegatives.length && {frameNegatives:matched.frameNegatives}),
    ...(exposure && {exposure}),
    ...(characterPictures.length ? {characterPictures} : {}),
    ...(characterVersions.length ? { characterVersions } : {}),
    ...(characterPicture ? { characterPicture } : {}),
    ...(confirmedCast && {confirmedCast}),
    shotNumbers: shots.map(s => Number(s.shotNo)),
    aspectRatio, relatedPictures, continuityPictures,
    styleName: styleOverride ?? art.styleName, styleImageId, coverImageId: art.coverImageId,
    direction: [...new Set([!styleOverride && art.direction, !styleOverride && art.rules, notes].flatMap(value =>
      typeof value === "string" ? value.split("\n").map(line => line.trim()).filter(Boolean) : []))].join("\n"),
    needsCopy: Boolean(ref && needsProviderImageCopy(ref.imageUrl)),
    ...(sourceImage ? { sourceImage: { id: sourceImage.id, url: sourceImage.imageUrl } } : {}),
  };
  const one = shots.length === 1 ? shots[0] : null;
  const sceneFacts = one && !picture ? shotSceneFacts(body, one) : "";
  const confirmedScene = !!one && !picture && Boolean(confirmedShotScene(body, one));
  const fingerprint = creationFingerprint({ storyId: scope.storyId, userId: scope.userId, chapterId: scope.chapterId, moduleId: scope.moduleId,
    basis, memory, ...(picture ? { shotPicture, placementPicture } : {}), ...(opening && {opening}), ...(sceneFacts ? { sceneFacts, confirmedScene } : {}), shotIds: shots.map(s => s.stableShotId), styleUrl: ref?.imageUrl ?? null });
  const latest = shots.length === 1 ? readPreviewResults(body).reverse().flatMap(batch =>
    batch.shots.filter(s => s.stableShotId === shots[0].stableShotId && s.status === "succeeded" && s.candidates.length)
      .map(s => ({ version: batch.version, candidates: s.candidates }))).at(0) : undefined;
  const previewImages = latest?.candidates.flatMap(c => {
    const image = ownedImages.find(i => i.id === c.imageId && i.availability !== "missing" && i.status !== "rejected");
    return image ? [{ imageId: image.id, imageUrl: image.imageUrl }] : [];
  }) ?? [];
  const recipe = film ?? (artDirection.phase === "locked" ? artDirection.recipe : undefined);
  const styleEditBrief = styleOverride ?? (recipe && artRecipePrompt({...recipe, composition:[], light:[]}));
  const editStyle = {brief:styleEditBrief, name:basis.styleName, reference:ref && ref.id === film?.system?.filmStyleImageId
    ? {imageId:ref.id, imageUrl:ref.imageUrl} : undefined};
  const adjustment = preview?.adjustment ?? roundAdjustment ?? "";
  const load = composition?.receiving;
  const reviseLoad = load?.support && !keepsBookLoadPlacement(adjustment) && (
    /(?:加|添|去掉|移除|取消|只留|只画|换成|改成).{0,8}(?:人|手|队伍)|(?:换成|改成|改为|改由|变成|不要).{0,8}(?:握手|递给|传递|托住|接住|接应|悬挂|单手|双手)/u.test(adjustment) ||
    (/去掉|移除|撤下|替换|不要|只画|只拍|只留/u.test(adjustment) && [load.instrument,load.cargo].some(name => adjustment.includes(name)))
  );
  const result = { ...basis, ...(reviseLoad && {
    frameNegatives: undefined, inheritedWallDetailId: undefined,
    continuityText: !styleOverride && adoptedExamples.length ? adoptedVisualContext(adoptedExamples) : undefined,
  }), editStyle, styleImageUrl:ref?.imageUrl, legnextAvailable: Boolean(process.env.LEGNEXT_API_KEY?.trim()), mj302Available:Boolean(ENV.api302Key.trim()), stableShotId, shotNo, shotPicture, opening, placementPicture, separatePicture: Boolean(picture), sceneFacts, confirmedScene, fingerprint,
    previewVersion: picture ? undefined : latest?.version, previewImages: picture ? [] : previewImages };
  if (!preview) return result;
  const reference = preview.reference && await resolveBookRenderReference(scope, preview.reference);
  const previewIds = preview.relatedImageIds ?? result.matchedReferenceIds ?? [];
  const matchUses = matchedReferenceUses(result, preview.useShotSource ? [] : previewIds);
  const context = bookPicturePromptContext(body, memory, {...result,matchUses,
    continuityText:preview.useShotSource && composition ? undefined : result.continuityText}, scope.chapterId, opening ?? preview.description, reference, preview.useShotSource);
  const promptPreview = await renderViaGate(context, async (text, compiled) =>
    bookMjFramePrompt(text, Boolean(preview.useShotSource), false, compiled.artNegatives, result.frameNegatives,
      result.frameParameters && {...result.frameParameters,...recordedBookFrameParameters(preview.adjustment ?? "")},
      frameArt(result.approvedArt,preview.adjustment ?? ""),preview.adjustment));
  return {...result, aspectRatio:bookRoundRatio(preview.adjustment) ?? result.aspectRatio, promptPreview};
}

export async function bookModuleRenderStyle(scope: Scope, options: { requestId: string; basisHash?: string; copyImageId?: number; allowPublicHosting?: boolean; relatedImageIds?: number[]; continuityImageIds?: number[]; adjustment?: string; gpt?: boolean; naturalFrame?: boolean; gptSupportSketch?: true; reference?: Pick<BookRenderReference, "use" | "imageId">; sourceImageId?: number; sceneReferenceImageId?: number; sceneReferenceImageIds?: number[]; sceneDetailImageId?: number; omitFilmStyleImage?: boolean; mjGateways?: "legnext-only" | "302-only" | "legnext-and-302"; useCharacterReference?: boolean; characterImageId?: number; gptCharacterImageIds?: number[] }) {
  const basis = await bookModuleVisualBasis(scope,undefined,options.adjustment);
  if ((basis?.fingerprint ?? undefined) !== options.basisHash)
    throw new Error("本镜画幅或画风已变化，请重新打开窗口确认后再生成。");
  const pinned = options.mjGateways === "legnext-only";
  if (pinned && (options.sourceImageId || options.gpt)) throw new Error("所选生成方式与 Legnext 不一致。本次未提交生成。");
  const portraitOptions = [...basis?.characterPictures ?? [], ...basis?.characterVersions ?? []];
  if (options.useCharacterReference && (!options.mjGateways || options.gpt || options.sourceImageId || (!basis?.characterPicture && !options.characterImageId) || !options.basisHash))
    throw new Error("本镜人物参考已变化，请重新核对。本次未提交生成。");
  const selectedPerson = options.characterImageId === undefined ? basis?.characterPicture :
    portraitOptions.find(p => p.imageId === options.characterImageId);
  if (options.characterImageId !== undefined && (!options.useCharacterReference || !selectedPerson))
    throw new Error("请选择本镜出场人物已保存的参考图。本次未提交生成。");
  const ids = options.relatedImageIds ?? [];
  const continuityIds = options.continuityImageIds ?? [];
  const sceneIds = options.sceneReferenceImageIds ?? (options.sceneReferenceImageId ? [options.sceneReferenceImageId] : []);
  if (sceneIds.length > MAX_BOOK_IMAGE_BATCH || new Set(sceneIds).size !== sceneIds.length ||
      (options.sceneReferenceImageId !== undefined && sceneIds[0] !== options.sceneReferenceImageId))
    throw new Error("请重新选择本故事仓库中的画面参考图。");
  const separateFilmStyle = !options.gpt || useSeparateFilmStyle(options.reference, basis?.styleImageId);
  const styleImageId = options.omitFilmStyleImage ? null : basis?.styleImageId;
  const selected = basis?.relatedPictures.filter(p => ids.includes(p.imageId) && p.imageId !== options.reference?.imageId &&
    (!options.gpt || p.kind !== "style" || useSeparateFilmStyle(options.reference, basis.styleImageId))) ?? [];
  if (selected.length !== ids.length) throw new Error("镜头参考图已变化，请重新核对。");
  if (options.naturalFrame) selected.sort((a,b) => ids.indexOf(a.imageId) - ids.indexOf(b.imageId));
  const gptIds = options.gptCharacterImageIds ?? [];
  const reservedIds = new Set([styleImageId, options.reference?.imageId, options.characterImageId, ...sceneIds, ...gptIds, ...ids]);
  const continuity = continuityIds.map(id => basis?.continuityPictures.find(p => p.imageId === id &&
    (!reservedIds.has(id) || (!options.gpt && id === basis?.adoptedStyleImageId && sceneIds.includes(id)))));
  if (continuity.some(p => !p) || new Set(continuityIds).size !== continuityIds.length || (continuityIds.length && !separateFilmStyle))
    throw new Error("已采用的参考图有变化，请重新核对本镜。");
  const people = gptIds.flatMap(id => portraitOptions.find(p => p.imageId === id) ?? []);
  if (gptIds.length && (!options.gpt || !options.basisHash || people.length !== gptIds.length || new Set(people.map(p => p.name)).size !== people.length || options.sourceImageId))
    throw new Error("请重新核对本镜出场人物及其参考图。");
  if (options.gpt && Number(Boolean(options.gptSupportSketch)) + people.length + selected.length + sceneIds.length + continuityIds.length + Number(Boolean(styleImageId && separateFilmStyle)) > MAX_CHAT_IMAGE_REFS)
    throw new Error("GPT Image 2 一次最多接收四张参考图，请减少本轮勾选的参考图。");
  const aspectRatio = bookRoundRatio(options.adjustment) ?? basis?.aspectRatio ?? squareBookImage;
  if (options.gpt && !supportsBookGptRatio(aspectRatio)) throw new Error("GPT 图片支持 1:1、3:2 和 2:3，可在转换要求里指定比例或选择 MJ。");
  if (options.sourceImageId !== undefined) {
    if (options.gpt || basis?.sourceImage?.id !== options.sourceImageId || ids.length || options.reference || sceneIds.length || continuityIds.length)
      throw new Error("请重新确认本镜原图及其用途。本次未提交生成。");
    const sourceImage = await reviewBookShotSource(scope, basis.sourceImage);
    return { aspectRatio, exposure:basis?.exposure, related: [], direction: "", styleImageId: null, styleRef: undefined,
      characterRef: undefined, coverCopy: undefined, sourceImage, sceneFacts: basis.sceneFacts,
      continuityText:basis.composition ? undefined : basis.continuityText, confirmedScene: basis.confirmedScene, stableShotId: basis.stableShotId, shotNo: basis.shotNo, shotPicture: basis.opening ?? basis.shotPicture,
      separatePicture: basis.separatePicture, placementPicture: basis.placementPicture, confirmedCast: basis.confirmedCast };
  }
  if (!basis) {
    if (sceneIds.length) throw new Error("请重新打开本镜确认参考图。");
    return null;
  }
  const warehouse = sceneIds.length ? await getStoryImageAssets(scope.storyId, scope.userId) : [];
  const scenes = sceneIds.map(id => {
    const scene = warehouse.find(image => image.id === id && image.storyId === scope.storyId && image.userId === scope.userId &&
      image.status !== "rejected" && image.availability !== "missing" && image.imageUrl);
    if (!scene || options.reference || ids.includes(id))
      throw new Error("请重新选择本故事仓库中的画面参考图。");
    return scene;
  });
  if (options.sceneDetailImageId !== undefined && (!options.naturalFrame ||
      options.sceneDetailImageId !== basis.inheritedWallDetailId || scenes.length !== 1 || scenes[0].id !== options.sceneDetailImageId))
    throw new Error("本张的场景取样依据已变化，请重新打开图位。");
  const sceneReferences = await Promise.all(scenes.map(async scene => {
    if (options.sceneDetailImageId === scene.id) {
      const request = { ...scope, imageId:scene.id, roundId:options.requestId, reuseHostedThumbnail:true, appearance:"masonry" as const };
      const receipt = await preparePreviewCoverCopy(request,scene.imageUrl);
      if (receipt) return {kind:"content" as const,use:"原单场景的墙面局部",url:(await openPreviewCoverCopy(receipt,request)).url};
    }
    return {kind:"content" as const, use:"参考画面中的场景与构图", url: !options.gpt && needsProviderImageCopy(scene.imageUrl)
      ? (await thumbnail(scene.id, scene.imageUrl)).url : await materializeImageInput(scene.imageUrl, scope.userId)};
  }));
  let styleRef: string | undefined;
  let coverCopy: { source: string; url: string } | undefined;
  async function thumbnail(imageId: number, sourceUrl: string, allowPublicHosting?: boolean) {
    const request = { ...scope, imageId, roundId: options.requestId, allowPublicHosting, reuseHostedThumbnail: true };
    return openPreviewCoverCopy(await preparePreviewCoverCopy(request, sourceUrl), request);
  }
  if (styleImageId && separateFilmStyle) {
    const image = await getGeneratedImageById(styleImageId);
    if (!image || image.userId !== scope.userId || image.storyId !== scope.storyId || !image.imageUrl) throw new Error("画风参考已失效");
    if (basis.needsCopy) {
      if (options.copyImageId !== styleImageId) throw new Error("请先确认本轮发送画风参考的缩图");
      coverCopy = await thumbnail(image.id, image.imageUrl, options.allowPublicHosting);
    }
    styleRef = await hostFilmStyleImageUrl({ sourceUrl: image.imageUrl, userId: scope.userId, coverCopy });
  }
  const approvedSwatches = options.gpt || (options.naturalFrame && basis.priorOrder?.sameShot && basis.priorOrder.hasReceipt)
    ? [] : basis.relatedPictures.filter(p => p.kind === "style" && !p.needsCopy);
  const useAppearanceSamples = options.naturalFrame && !options.gpt &&
    (basis.composition?.receiving || basis.composition?.vacantRegions?.length);
  const prepared = await Promise.all([...new Set([
    ...selected.filter(p => options.gpt || p.kind === "style" || (options.naturalFrame &&
      (basis.matchedReferenceIds?.includes(p.imageId) || basis.priorOrder?.relatedImageIds.includes(p.imageId)))),
    ...approvedSwatches,
    ...continuity.flatMap(p => p ? [{...p,kind:"style" as const,
      use:p.imageId === basis.adoptedStyleImageId ? "已采用画面的线条、纸面质感与配色，人物动作与构图按本张原文" : p.use}] : []),
  ])].map(async p => {
    if (p.imageId === basis.shotPropImageId && basis.shotPropName) {
      const request = { ...scope, imageId: p.imageId, roundId: options.requestId,
        reuseHostedThumbnail: true, appearance: { prop: bookObjectName(basis.shotPropName) } };
      const cropped = await preparePreviewCoverCopy(request, p.imageUrl);
      if (!cropped) return;
      return { kind: "content" as const, use: p.use, url: (await openPreviewCoverCopy(cropped, request)).url };
    }
    const appearance = useAppearanceSamples && "autoUse" in p && p.autoUse ? handoffAppearanceRole({...p,autoUse:p.autoUse}) : undefined;
    if (appearance) {
      // MJ shares one image-prompt weight across all content. Preserve the author's composition.
      if (sceneReferences.length || (options.reference && options.reference.use !== "style")) return;
      const request = { ...scope, imageId: p.imageId, roundId: options.requestId, reuseHostedThumbnail: true, appearance };
      const receipt = await preparePreviewCoverCopy(request, p.imageUrl);
      if (!receipt) return;
      const copy = await openPreviewCoverCopy(receipt, request);
      return { kind: "material" as const, use: p.use, url: copy.url };
    }
    const url = p.needsCopy ? (await thumbnail(p.imageId, p.imageUrl)).url : p.imageUrl;
    return { kind: p.kind, use: p.use, url };
  }));
  const related = prepared.filter(ref => ref !== undefined);
  let characterRef: string | undefined;
  if (pinned || options.useCharacterReference !== undefined || options.gptCharacterImageIds !== undefined) {
    const person = selectedPerson;
    if (options.useCharacterReference && person) {
      if (needsProviderImageCopy(person.imageUrl)) {
        if (!person.imageId) throw new Error("请重新绑定本故事的人物参考。本次未提交生成。");
        characterRef = (await thumbnail(person.imageId, person.imageUrl)).url;
      } else characterRef = person.imageUrl;
    }
  } else if (basis.confirmedCast === undefined) {
    const { body } = await ownedCreationStory(scope);
    characterRef = characterReferenceOf(normalizeStoryArtDirection(body.artDirection));
  }
  const gptPortraits = await Promise.all(people.map(async person => ({
    name:person.name, imageId:person.imageId, url:needsProviderImageCopy(person.imageUrl)
      ? (await thumbnail(person.imageId,person.imageUrl)).url : person.imageUrl,
  })));
  const layoutSketch = options.naturalFrame && (!options.gpt || options.gptSupportSketch) ? bookSupportSketch(basis.composition?.receiving,aspectRatio,{
    adjustment:options.adjustment, framing:basis.composition?.blocking, source:basis.opening ?? basis.shotPicture ?? undefined,
    masonry:!!options.sceneDetailImageId,
    explicitLayout:Boolean((scenes.length && !options.sceneDetailImageId) || (options.reference && options.reference.use !== "style")),
  }) : undefined;
  const sketchSample = basis.adoptedExamples?.find(p=>p.imageId===basis.adoptedStyleImageId && continuityIds.includes(p.imageId));
  const supportSketch = options.gpt ? layoutSketch : bookMjSketchTones(layoutSketch, sketchSample?.palette);
  if (options.gptSupportSketch && (!options.gpt || !supportSketch)) throw new Error("本轮构图依据已变化，请重新打开图位核对。");
  const sketchInput = options.gpt && supportSketch
    ? [{kind:"content" as const, use:"同一人物的双手、承托物和垂线的位置关系。服饰、物件外观与画风按原文和已采用画面",
        url:"data:image/jpeg;base64," + (await sharp(Buffer.from(bookSupportSketchSvg(supportSketch))).jpeg({quality:88}).toBuffer()).toString("base64")}] : [];
  const supportSketchUrl = !options.gpt && supportSketch ? await prepareBookSupportSketchUrl(scope,supportSketch) : undefined;
  return { aspectRatio, exposure:basis.exposure, related: [...sketchInput, ...sceneReferences, ...related], direction: basis.direction, styleImageId, styleRef, characterRef, coverCopy, sourceImage: undefined,
    supportSketch, supportSketchUrl,
    frameParameters:options.naturalFrame && !options.gpt && basis.frameParameters ? {...basis.frameParameters,
      ...recordedBookFrameParameters(options.adjustment ?? "")} : undefined,
    approvedArt:frameArt(basis.approvedArt,options.adjustment ?? ""), artVersion:basis.artVersion, framing:basis.composition && {shotSize:basis.composition.shotSize,
      focalLength:basis.composition.focalLength,blocking:basis.composition.blocking},
    grades:options.naturalFrame && !changesFramePalette(options.adjustment ?? "") && !overridesBookExposure(options.adjustment ?? "") &&
      !/(?:改为|改成|换成|使用|采用|调整为).{0,8}(?:黑白|单色|色调|配色|色板|冷色|暖色)/u.test(options.adjustment ?? "")
      ? await prepareBookGrades(scope,basis.priorOrder?.grades ?? []) : undefined,
    suspended:options.naturalFrame && !options.adjustment ? basis.composition?.suspended : undefined,
    receiving:options.naturalFrame && keepsBookLoadPlacement(options.adjustment) ? basis.composition?.receiving : undefined,
    canvas:aspectRatio===basis.aspectRatio ? basis.canvas : undefined,
    imageWeight:options.naturalFrame && basis.composition?.coverage==="descent" && !sceneReferences.length && !options.reference &&
      !options.useCharacterReference && selected.filter(p=>p.kind==="content").length===1 &&
      selected.some(p=>"autoUse" in p && p.autoUse==="scene") ? 0.25 : undefined,
    adoptedStyleImageId:continuity.find(p=>p?.imageId===basis.adoptedStyleImageId)?.imageId,
    relatedRoles:selected.map(({imageId,kind,use,autoUse})=>({imageId,kind,use,autoUse,
      ...(imageId===basis.shotPropImageId && {shotProp:true as const})})),
    frameNegatives:basis.frameNegatives,
    matchUses:matchedReferenceUses(basis, selected.map(p=>p.imageId)),
    gptPortraits,
    continuityText:basis.continuityText, sceneFacts: basis.sceneFacts, confirmedScene: basis.confirmedScene, stableShotId: basis.stableShotId, shotNo: basis.shotNo, shotPicture: basis.opening ?? basis.shotPicture,
    separatePicture: basis.separatePicture, placementPicture: basis.placementPicture, confirmedCast: basis.confirmedCast };
}
