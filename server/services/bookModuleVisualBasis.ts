import { useSeparateFilmStyle, type BookRenderReference } from "../../shared/bookRenderReference";
import { needsProviderImageCopy } from "../../shared/providerImageUrl";
import { readBookShotChapter, shotDirections, shotMediaDirections } from "../../shared/bookShotDocument";
import { numberedBookPictureSources, resolveShotAction, shotActionHeading, shotOutputSource } from "../../shared/bookShotActions";
import { adoptedBookPortraits, castBasis, characterSuggestions, pictureCastDescription, pictureCastKey, storyCharactersForBook } from "../../shared/bookCharacters";
import { MAX_CHAT_IMAGE_REFS } from "../../shared/chatImageRefs";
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
import { relatedBookPictures } from "./bookPictureRelations";
import { bookPictureLookup } from "./bookPictureVersions";
import { openPreviewCoverCopy, preparePreviewCoverCopy } from "./previewCoverCopy";
import { characterReferenceOf, normalizeStoryArtDirection } from "../../shared/artDirection";
import { storyImageAspectRatio } from "../../shared/storyCreativeMemory";
import { withStoryMemory } from "../../shared/storyMemoryDocument";
import { readStoryImageMemory } from "../repositories/storyMemoryDocument";
import { reviewBookShotSource } from "./bookRenderReference";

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

export async function bookModuleVisualBasis(scope: Scope) {
  const { story, body } = await ownedCreationStory(scope);
  const allShots = Array.isArray(body.shots) ? body.shots.map(creationRecord) : [];
  const linked = (moduleId: string) => allShots.filter(shot => {
    const key = `${scope.chapterId}:${moduleId}`;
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
  const previousChapterShots = shotIndex >= 0 && !chapter.blocks.shotTextOrigin
    ? bookProductionChapters(manuscriptRows(await listChapters(scope.storyId, scope.userId, "all"),
        chapter.blocks.manuscriptKind ?? "storyboard"), chapter.id)
      .filter(row => row.position < chapter.position)
      .reduce((count, row) => count + readBookShotChapter(row).shots.length, 0)
    : 0;
  const shotNo = shotIndex >= 0
    ? previousChapterShots + shotIndex + (chapter.blocks.shotTextOrigin?.shotNo ?? 1)
    : shots.length === 1 && Number(shots[0].shotNo) > 0 ? Number(shots[0].shotNo) : undefined;
  const stableShotId = shots.length === 1 ? String(shots[0].stableShotId || "") : "";
  const rows = chapter.blocks.writingStyle.map((row, index) => ({
    ...row, text: document.texts[index] ?? "",
  }));
  const picture = bookShot && numberedBookPictureSources(rows, bookShot)
    .find(plan => plan.moduleId === scope.moduleId || plan.parts.some(part => part.id === scope.moduleId));
  const shotPicture = picture ? picture.prompt : bookSource && shotMediaDirections(shotDirections(bookSource.notes), "").picture;
  const castByPicture = creationRecord(creationRecord(body.bookWorkflow).pictureCast);
  let confirmedCast: string[] | undefined;
  let confirmedNames: string[] | undefined;
  if (bookShot && Object.keys(castByPicture).length) {
    for (const [index, row] of rows.entries()) {
      if (row.parentId !== bookShot) continue;
      const saved = creationRecord(castByPicture[pictureCastKey(scope.chapterId, row.id)]);
      if (!Array.isArray(saved.names)) continue;
      const cue = resolveShotAction(rows, index);
      if (cue?.output !== "image" || (row.id !== scope.moduleId && !cue.parts.some(p => p.id === scope.moduleId))) continue;
      if (saved.basis !== castBasis(pictureCastDescription(cue.parts, cue.prompt).description)) continue;
      const roster = storyCharactersForBook(body.characters);
      confirmedNames = saved.names.filter((name): name is string => typeof name === "string");
      confirmedCast = saved.names.flatMap(name => {
        const person = roster.find(p => p.name === name);
        return person ? [[...new Set([person.name, person.role, person.oneLiner].filter(Boolean))].join("，")] : [];
      });
      break;
    }
  }
  // A new numbered picture supplies the framing. The original visual field
  // still describes which actor occupies which position in this shot.
  const originalPictureIndex = picture ? rows.findIndex(row => {
    const heading = shotActionHeading(row.text);
    return row.parentId === bookShot && heading?.output === "image" && !/[｜|]\s*第\s*\d+\s*张$/u.test(heading.label);
  }) : -1;
  const placementPicture = shotOutputSource(rows, originalPictureIndex, "image")?.prompt;
  const memory = await readStoryImageMemory(story, { shotNo, shotId: stableShotId });
  const styleOverride = storyImageStyleOverride(body, memory.decisions, { shotNo, shotId: stableShotId });
  const aspectRatio = storyImageAspectRatio({ decisions: memory.decisions, shot: { shotNo, shotId: stableShotId },
    shotRatio: preference, shotSource: shotPicture, fallback: squareBookImage });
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
  const inspection = ref ? await inspectFilmStyleImage({
    storyId: scope.storyId, userId: scope.userId, imageId: styleImageId, imageUrl: ref.imageUrl,
  }) : { needsCopy: false, readable: true as const };
  if (ref && !inspection.readable) throw new Error(inspection.error ?? FILM_STYLE_UNREADABLE);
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
  const names = confirmedNames ?? characterSuggestions(shotPicture || "", storyCharactersForBook(body.characters))
    .map(p => p.name).filter(name => !reviewed || reviewed.includes(name));
  const portraits = adoptedBookPortraits(material,scope.storyId,scope.userId);
  const characterPictures = names.flatMap(name => {
    const portrait = portraits.find(p => p.name === name);
    return portrait && portrait.imageId !== styleImageId && !artImageIds.includes(portrait.imageId) ? [portrait] : [];
  });
  const characterPicture = characterPictures[0] ?? (confirmedNames?.length === 0 ? undefined : legacyPicture);
  const pictures = bookShot && (document.shots.some(s => s.images.length) || artImageIds.length) ? await bookPictureLookup(scope.userId, scope.storyId) : null;
  const pageShots = pictures ? document.shots.map(s => ({ ...s, images: s.images.map(i => ({ ...i, url: pictures.urls.get(i.url) ?? i.url })) })) : document.shots;
  const characters = Array.isArray(body.characters) ? body.characters.map(c => creationRecord(c).name)
    .filter((name): name is string => typeof name === "string" && name.trim().length > 0) : [];
  const content = relatedBookPictures(pageShots, bookShot, ownedImages, linked, styleImageId, characters);
  const swatches = [...new Set(artImageIds.map(id => pictures?.byId.get(id)?.id ?? id))].flatMap(id => {
    const image = ownedImages.find(a => a.id === id && a.status !== "rejected" && a.availability !== "missing");
    if (!image || id === styleImageId || content.some(p => p.imageId === id)) return [];
    return [{ kind: "style" as const, imageId: id, imageUrl: image.imageUrl, sourceTitle: "全片美术参考",
      use: "笔触、材质和色块，不沿用内容、文字或边框", needsCopy: needsProviderImageCopy(image.imageUrl) }];
  });
  const relatedPictures = [...content.slice(0, Math.max(0, 3 - swatches.length)), ...swatches.slice(0, 3)];
  const shotLink = shots.length === 1 ? creationRecord(shots[0].publishingVideo) : {};
  const sourceId = typeof shotLink.referenceImageId === "number" ? shotLink.referenceImageId
    : Array.isArray(shotLink.referenceImageIds) && shotLink.referenceImageIds.length === 1 ? shotLink.referenceImageIds[0] : undefined;
  const sourceImage = ownedImages.find(image => image.id === sourceId && image.status !== "rejected" && image.availability !== "missing");
  const basis = {
    ...(characterPictures.length ? {characterPictures} : {}),
    ...(characterPicture ? { characterPicture } : {}),
    ...(confirmedCast && {confirmedCast}),
    shotNumbers: shots.map(s => Number(s.shotNo)),
    aspectRatio, relatedPictures,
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
    basis, memory, ...(picture ? { shotPicture, placementPicture } : {}), ...(sceneFacts ? { sceneFacts, confirmedScene } : {}), shotIds: shots.map(s => s.stableShotId), styleUrl: ref?.imageUrl ?? null });
  const latest = shots.length === 1 ? readPreviewResults(body).reverse().flatMap(batch =>
    batch.shots.filter(s => s.stableShotId === shots[0].stableShotId && s.status === "succeeded" && s.candidates.length)
      .map(s => ({ version: batch.version, candidates: s.candidates }))).at(0) : undefined;
  const previewImages = latest?.candidates.flatMap(c => {
    const image = ownedImages.find(i => i.id === c.imageId && i.availability !== "missing" && i.status !== "rejected");
    return image ? [{ imageId: image.id, imageUrl: image.imageUrl }] : [];
  }) ?? [];
  return { ...basis, legnextAvailable: Boolean(process.env.LEGNEXT_API_KEY?.trim()), stableShotId, shotNo, shotPicture, placementPicture, separatePicture: Boolean(picture), sceneFacts, confirmedScene, fingerprint,
    previewVersion: picture ? undefined : latest?.version, previewImages: picture ? [] : previewImages };
}

export async function bookModuleRenderStyle(scope: Scope, options: { requestId: string; basisHash?: string; copyImageId?: number; allowPublicHosting?: boolean; relatedImageIds?: number[]; adjustment?: string; gpt?: boolean; reference?: Pick<BookRenderReference, "use" | "imageId">; sourceImageId?: number; mjGateways?: "legnext-only" | "302-only" | "legnext-and-302"; useCharacterReference?: boolean; characterImageId?: number; gptCharacterImageIds?: number[] }) {
  const basis = await bookModuleVisualBasis(scope);
  if ((basis?.fingerprint ?? undefined) !== options.basisHash)
    throw new Error("本镜画幅或画风已变化，请重新打开窗口确认后再生成。");
  const pinned = options.mjGateways === "legnext-only";
  if (pinned && (options.sourceImageId || options.gpt)) throw new Error("所选生成方式与 Legnext 不一致。本次未提交生成。");
  const autoMj = options.mjGateways === "legnext-and-302";
  if (options.useCharacterReference && ((!pinned && !autoMj) || options.gpt || options.sourceImageId || !basis?.characterPicture || !options.basisHash))
    throw new Error("本镜人物参考已变化，请重新核对。本次未提交生成。");
  const selectedPerson = options.characterImageId === undefined ? basis?.characterPicture :
    basis?.characterPictures?.find(p => p.imageId === options.characterImageId);
  if (options.characterImageId !== undefined && (!options.useCharacterReference || !selectedPerson))
    throw new Error("请选择本镜出场人物已采用的造型。本次未提交生成。");
  const ids = options.relatedImageIds ?? [];
  const selected = basis?.relatedPictures.filter(p => ids.includes(p.imageId) && p.imageId !== options.reference?.imageId &&
    (!options.gpt || p.kind !== "style" || useSeparateFilmStyle(options.reference, basis.styleImageId))) ?? [];
  if (selected.length !== ids.length) throw new Error("镜头参考图已变化，请重新核对。");
  const gptIds = options.gptCharacterImageIds ?? [];
  const people = basis?.characterPictures?.filter(p => gptIds.includes(p.imageId)) ?? [];
  if (gptIds.length && (!options.gpt || !options.basisHash || people.length !== gptIds.length || options.sourceImageId))
    throw new Error("请重新核对本镜出场人物及其已采用的造型。");
  if (people.length && people.length + selected.length + Number(Boolean(basis?.styleImageId && useSeparateFilmStyle(options.reference,basis.styleImageId))) > MAX_CHAT_IMAGE_REFS)
    throw new Error("GPT Image 2 一次最多接收四张参考图，请减少本轮勾选的参考图。");
  const aspectRatio = bookRoundRatio(options.adjustment) ?? basis?.aspectRatio ?? squareBookImage;
  if (options.gpt && !supportsBookGptRatio(aspectRatio)) throw new Error("GPT 图片支持 1:1、3:2 和 2:3，可在转换要求里指定比例或选择 MJ。");
  if (options.sourceImageId !== undefined) {
    if (options.gpt || basis?.sourceImage?.id !== options.sourceImageId || ids.length || options.reference)
      throw new Error("请重新确认本镜原图及其用途。本次未提交生成。");
    const sourceImage = await reviewBookShotSource(scope, basis.sourceImage);
    return { aspectRatio, related: [], direction: "", styleImageId: null, styleRef: undefined,
      characterRef: undefined, coverCopy: undefined, sourceImage, sceneFacts: basis.sceneFacts,
      confirmedScene: basis.confirmedScene, stableShotId: basis.stableShotId, shotNo: basis.shotNo, shotPicture: basis.shotPicture,
      separatePicture: basis.separatePicture, placementPicture: basis.placementPicture, confirmedCast: basis.confirmedCast };
  }
  if (!basis) return null;
  let styleRef: string | undefined;
  let coverCopy: { source: string; url: string } | undefined;
  async function thumbnail(imageId: number, sourceUrl: string, allowPublicHosting?: boolean) {
    const request = { ...scope, imageId, roundId: options.requestId, allowPublicHosting, reuseHostedThumbnail: true };
    return openPreviewCoverCopy(await preparePreviewCoverCopy(request, sourceUrl), request);
  }
  if (basis.styleImageId && (!options.gpt || useSeparateFilmStyle(options.reference, basis.styleImageId))) {
    const image = await getGeneratedImageById(basis.styleImageId);
    if (!image || image.userId !== scope.userId || image.storyId !== scope.storyId || !image.imageUrl) throw new Error("画风参考已失效");
    if (basis.needsCopy) {
      if (options.copyImageId !== basis.styleImageId) throw new Error("请先确认本轮发送画风参考的缩图");
      coverCopy = await thumbnail(image.id, image.imageUrl, options.allowPublicHosting);
    }
    styleRef = await hostFilmStyleImageUrl({ sourceUrl: image.imageUrl, userId: scope.userId, coverCopy });
  }
  const approvedSwatches = options.gpt ? [] : basis.relatedPictures.filter(p => p.kind === "style" && !p.needsCopy);
  const related = await Promise.all([...new Set([
    ...selected.filter(p => options.gpt || p.kind === "style"),
    ...approvedSwatches,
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
  } else {
    const { body } = await ownedCreationStory(scope);
    characterRef = characterReferenceOf(normalizeStoryArtDirection(body.artDirection));
  }
  const gptPortraits = await Promise.all(people.map(async person => ({
    name:person.name, imageId:person.imageId, url:needsProviderImageCopy(person.imageUrl)
      ? (await thumbnail(person.imageId,person.imageUrl)).url : person.imageUrl,
  })));
  return { aspectRatio, related, direction: basis.direction, styleImageId: basis.styleImageId, styleRef, characterRef, coverCopy, sourceImage: undefined,
    gptPortraits,
    sceneFacts: basis.sceneFacts, confirmedScene: basis.confirmedScene, stableShotId: basis.stableShotId, shotNo: basis.shotNo, shotPicture: basis.shotPicture,
    separatePicture: basis.separatePicture, placementPicture: basis.placementPicture, confirmedCast: basis.confirmedCast };
}
