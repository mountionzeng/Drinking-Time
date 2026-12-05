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
import { bookRoundRatio, isBookImageRatio, squareBookImage, supportsBookGptRatio, type BookImageRatio } from "../../shared/bookImageFrame";
import { bookProductionChapters } from "../../shared/bookShotFormat";
import { manuscriptRows } from "../repositories/bookWorkflow";
import { listChapters } from "../repositories/chapters";
import { updateStoryBodyIfRevision } from "../repositories/stories";
import { matchBookFrameReferences, precedingBookPictures, relatedBookPictures } from "./bookPictureRelations";
import { bookPictureLookup } from "./bookPictureVersions";
import { openPreviewCoverCopy, preparePreviewCoverCopy } from "./previewCoverCopy";
import { artRecipePrompt, characterReferenceOf, normalizeStoryArtDirection } from "../../shared/artDirection";
import { storyImageAspectRatio } from "../../shared/storyCreativeMemory";
import { withStoryMemory } from "../../shared/storyMemoryDocument";
import { readStoryImageMemory } from "../repositories/storyMemoryDocument";
import { resolveBookRenderReference, reviewBookShotSource } from "./bookRenderReference";
import { bookMjFramePrompt, bookPicturePromptContext } from "./bookPicturePrompt";
import { getStoryImageAssets, materializeImageInput } from "./imageAssets";
import { renderViaGate } from "./renderGate";

type Scope = { storyId: number; userId: number; chapterId: number; moduleId: string };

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

export async function bookModuleVisualBasis(scope: Scope, preview?: {description:string; relatedImageIds?:number[]; reference?:BookRenderReference; useShotSource?:boolean}) {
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
  const manuscript = shotIndex >= 0 && !chapter.blocks.shotTextOrigin
    ? bookProductionChapters(manuscriptRows(await listChapters(scope.storyId, scope.userId, "all"),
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
  // A new numbered picture supplies the framing. The original visual field
  // still describes which actor occupies which position in this shot.
  const originalPictureIndex = picture ? rows.findIndex(row => {
    const heading = shotActionHeading(row.text);
    return row.parentId === bookShot && heading?.output === "image" && !/[｜|]\s*第\s*\d+\s*张$/u.test(heading.label);
  }) : -1;
  const originalPlacement = shotOutputSource(rows, originalPictureIndex, "image")?.prompt;
  const placementPicture = opening && originalPlacement === shotPicture ? opening : originalPlacement;
  const memory = await readStoryImageMemory(story, { shotNo, shotId: stableShotId });
  const styleOverride = storyImageStyleOverride(body, memory.decisions, { shotNo, shotId: stableShotId });
  const aspectRatio = storyImageAspectRatio({ decisions: memory.decisions, shot: { shotNo, shotId: stableShotId },
    shotRatio: preference, shotSource: preview?.description ?? shotPicture, fallback: squareBookImage });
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
  const description = reading?.description ?? preview?.description ?? shotPicture ?? "";
  const suggested = reading?.people ?? characterSuggestions(description, roster, true, removed);
  const names = pictureCastNames(description,savedCast,suggested.map(p=>p.name).filter(name=>!reviewed || reviewed.includes(name)));
  const adjusted = Boolean(savedCast?.excludedNames?.length || savedCast?.names && savedCast.basis===castBasis(description));
  const explicitEmpty = savedCast?.basis === castBasis(description) && savedCast.names?.length === 0 && !savedCast.excludedNames?.length;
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
  const matched=slot && matchBookFrameReferences({frame:opening ?? preview?.description ?? slot.prompt,
    paragraphOpening:bookBeatOpening(slots,slot.moduleId),precedingText:slots.filter(p=>p.number<slot.number).map(p=>p.prompt),
    adopted,assets:ownedImages.filter(i=>i.id!==styleImageId), roster,cast:names,
    fixedCast:adjusted || explicitEmpty,excludedNames:[...removed.filter((n):n is string=>typeof n==="string"),...savedCast?.excludedNames ?? []]});
  const continuityText=[beatContext,matched?.direction].filter(Boolean).join("\n") || undefined;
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
  const automaticMatches=matched?.matches.slice(0,3) ?? [];
  const previousRecommendations=[...content.slice(0,Math.max(0,3-swatches.length)),...swatches.slice(0,3)];
  const relatedPictures = [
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
  const basis = {
    ...(automaticMatches.length && {matchedReferenceIds:automaticMatches.map(p=>p.imageId)}),
    ...(continuityText && {continuityText}),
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
  const result = { ...basis, editStyle, styleImageUrl:ref?.imageUrl, legnextAvailable: Boolean(process.env.LEGNEXT_API_KEY?.trim()), stableShotId, shotNo, shotPicture, opening, placementPicture, separatePicture: Boolean(picture), sceneFacts, confirmedScene, fingerprint,
    previewVersion: picture ? undefined : latest?.version, previewImages: picture ? [] : previewImages };
  if (!preview) return result;
  const reference = preview.reference && await resolveBookRenderReference(scope, preview.reference);
  const matchUses=automaticMatches.filter(p=>!preview.useShotSource && (preview.relatedImageIds ?? result.matchedReferenceIds)?.includes(p.imageId)).map(p=>p.use);
  const context = bookPicturePromptContext(body, memory, {...result,matchUses}, scope.chapterId, opening ?? preview.description, reference, preview.useShotSource);
  const promptPreview = await renderViaGate(context, async (text, compiled) =>
    bookMjFramePrompt(text, Boolean(preview.useShotSource), false, compiled.artNegatives));
  return {...result, promptPreview};
}

export async function bookModuleRenderStyle(scope: Scope, options: { requestId: string; basisHash?: string; copyImageId?: number; allowPublicHosting?: boolean; relatedImageIds?: number[]; continuityImageIds?: number[]; adjustment?: string; gpt?: boolean; naturalFrame?: boolean; reference?: Pick<BookRenderReference, "use" | "imageId">; sourceImageId?: number; sceneReferenceImageId?: number; sceneReferenceImageIds?: number[]; omitFilmStyleImage?: boolean; mjGateways?: "legnext-only" | "302-only" | "legnext-and-302"; useCharacterReference?: boolean; characterImageId?: number; gptCharacterImageIds?: number[] }) {
  const basis = await bookModuleVisualBasis(scope);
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
  const continuity = continuityIds.map(id => basis?.continuityPictures.find(p => p.imageId === id && !reservedIds.has(id)));
  if (continuity.some(p => !p) || new Set(continuityIds).size !== continuityIds.length || (continuityIds.length && !separateFilmStyle))
    throw new Error("已采用的参考图有变化，请重新核对本镜。");
  const people = gptIds.flatMap(id => portraitOptions.find(p => p.imageId === id) ?? []);
  if (gptIds.length && (!options.gpt || !options.basisHash || people.length !== gptIds.length || new Set(people.map(p => p.name)).size !== people.length || options.sourceImageId))
    throw new Error("请重新核对本镜出场人物及其参考图。");
  if (options.gpt && people.length + selected.length + sceneIds.length + continuityIds.length + Number(Boolean(styleImageId && separateFilmStyle)) > MAX_CHAT_IMAGE_REFS)
    throw new Error("GPT Image 2 一次最多接收四张参考图，请减少本轮勾选的参考图。");
  const aspectRatio = bookRoundRatio(options.adjustment) ?? basis?.aspectRatio ?? squareBookImage;
  if (options.gpt && !supportsBookGptRatio(aspectRatio)) throw new Error("GPT 图片支持 1:1、3:2 和 2:3，可在转换要求里指定比例或选择 MJ。");
  if (options.sourceImageId !== undefined) {
    if (options.gpt || basis?.sourceImage?.id !== options.sourceImageId || ids.length || options.reference || sceneIds.length || continuityIds.length)
      throw new Error("请重新确认本镜原图及其用途。本次未提交生成。");
    const sourceImage = await reviewBookShotSource(scope, basis.sourceImage);
    return { aspectRatio, exposure:basis?.exposure, related: [], direction: "", styleImageId: null, styleRef: undefined,
      characterRef: undefined, coverCopy: undefined, sourceImage, sceneFacts: basis.sceneFacts,
      continuityText:basis.continuityText, confirmedScene: basis.confirmedScene, stableShotId: basis.stableShotId, shotNo: basis.shotNo, shotPicture: basis.opening ?? basis.shotPicture,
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
  const sceneReferences = await Promise.all(scenes.map(async scene => ({
    kind: "content" as const,
    use: "参考画面中的场景与构图",
    url: !options.gpt && needsProviderImageCopy(scene.imageUrl)
      ? (await thumbnail(scene.id, scene.imageUrl)).url
      : await materializeImageInput(scene.imageUrl, scope.userId),
  })));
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
  const approvedSwatches = options.gpt ? [] : basis.relatedPictures.filter(p => p.kind === "style" && !p.needsCopy);
  const related = await Promise.all([...new Set([
    ...selected.filter(p => options.gpt || p.kind === "style" || (options.naturalFrame && basis.matchedReferenceIds?.includes(p.imageId))),
    ...approvedSwatches,
    ...continuity.flatMap(p => p ? [{...p,kind:"style" as const}] : []),
  ])].map(async p => {
    const url = p.needsCopy ? (await thumbnail(p.imageId, p.imageUrl)).url : p.imageUrl;
    return { kind: p.kind, use: p.use, url };
  }));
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
  return { aspectRatio, exposure:basis.exposure, related: [...sceneReferences, ...related], direction: basis.direction, styleImageId, styleRef, characterRef, coverCopy, sourceImage: undefined,
    matchUses:selected.filter(p=>basis.matchedReferenceIds?.includes(p.imageId)).map(p=>p.use),
    gptPortraits,
    continuityText:basis.continuityText, sceneFacts: basis.sceneFacts, confirmedScene: basis.confirmedScene, stableShotId: basis.stableShotId, shotNo: basis.shotNo, shotPicture: basis.opening ?? basis.shotPicture,
    separatePicture: basis.separatePicture, placementPicture: basis.placementPicture, confirmedCast: basis.confirmedCast };
}
