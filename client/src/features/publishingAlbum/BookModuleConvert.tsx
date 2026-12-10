import { BookRoundImageReference, type RoundImageReference } from "./BookRoundImageReference";
import { X } from "lucide-react";
import type { BookPortrait } from "@shared/bookCharacters";
import { ShotPictureHistory } from "./ShotPictureHistory";
import { BookPicturePromptLink } from "./BookPicturePromptLink";
import { overridesBookExposure } from "@shared/bookExposure";
import { keepsBookLoadPlacement } from "@shared/bookHandoff";
import { bookMjSketchTones, bookSupportSketch, bookSupportSketchSvg } from "@shared/bookSupportSketch";
import { bookContinuitySelection, changesFramePalette } from "@shared/bookContinuitySelection";
import { BookFrameReviewNote } from "./BookFrameReviewNote";
import { BookMjSecondOrder } from "./BookMjSecondOrder";
import { BookImageNextStep } from "./BookImageNextStep";
import { bookActionReceipt } from "./bookProductionChat";
import { updateBookRenderChat, type BookRenderNotice } from "./bookRenderChat";
import { storySpineStore } from "../storyAgent/spine/storySpine";
import { IMAGE_ORDER_RECEIPT_MISSING, isImageReceiptRecoveryNotice } from "@shared/imageOrderAdmission";
import { imageFailureDescription } from "@shared/imageFailureDescription";
import { bookRoundRatio, squareBookImage, supportsBookGptRatio } from "@shared/bookImageFrame";
import { useSeparateFilmStyle } from "@shared/bookRenderReference";
import { needsProviderImageCopy } from "@shared/providerImageUrl";
import { MAX_CHAT_IMAGE_REFS } from "@shared/chatImageRefs";
import { linkedScenePrompt } from "@shared/bookShotLinks";
import { frameSetting } from "@shared/bookFrameBlocking";
import type { PictureSelection } from "./savedPictureSource";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { awaitMediaTask } from "@/lib/mediaTaskPolling";
import { BookRenderReferencePicker, useBookRenderReference } from "./BookRenderReferencePicker";
import { ShotScenePreparation } from "../bookVideo/ShotScenePreparation";
import { TextSceneIntentReview, useTextSceneIntent } from "../bookVideo/TextSceneIntent";
import { pictureSourcePages } from "@shared/pictureSourcePages";
import { PictureSourceLinks } from "./PictureSourceLinks";
import { stillVisualDescription } from "@shared/stillVisualDescription";
import { extraBookPictureDescriptions, maxExtraBookPictures, suggestBookPictureSequence, type bookPictureCoverage, type PictureDescriptionField } from "@shared/bookShotActions";
import { sceneRenderTotal, type SceneAllowance } from "@shared/shotSceneDirection";
import { MediaPlayer } from "@/components/ui/media-player";
import { GATEWAY_TIMEOUT_MESSAGE, IMAGE_TASK_POLL_LIMIT_MS, IMAGE_TASK_POLL_MS, isGatewayTimeoutError, shouldKeepPolling } from "@/lib/imageTaskPolling";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createStore } from "zustand/vanilla";
import { trpc } from "@/lib/trpc";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { estimateStoryboardImageCost, estimatePublishingCoverFallbackCost } from "@shared/imageRenderCost";
import { formatComputeQuote } from "@shared/computeMoney";
import { bookImageText, MAX_BOOK_IMAGE_BATCH } from "@shared/bookImageBlock";
import { bookAudioText } from "@shared/bookAudioBlock";
import { BOOK_NARRATION_VOICES, type BookNarrationVoiceGender } from "@shared/bookNarrationVoice";
export type ModuleConversion = PictureSelection & {
  initialDescription?:string;
  extraPictures?:number;
  nextPicture?:number;
  sequence?:ReturnType<typeof bookPictureCoverage>;
  pictureModuleId?: string;
  heading?: string;
  pictureFields?: PictureDescriptionField[];
  kind: "text" | "image" | "music" | "sfx" | "narration" | "translate-en" | "translate-zh";
};

// Preserve the original module IDs when one editable description spans multiple paragraphs.
function pictureParagraphs(text: string, count: number) {
  const paragraphs = text.split("\n\n");
  return Array.from({length:count}, (_,i) => i === count - 1 ? paragraphs.slice(i).join("\n\n") : paragraphs[i] ?? "");
}

// A dialog can close before the server has recorded the submission. Keep the
// same module locked across a reopen until that request and its status read finish.
const imageSubmissions = createStore<ReadonlySet<string>>(() => new Set());
function setImageSubmission(key: string, running: boolean) {
  imageSubmissions.setState(state => {
    const pending = new Set(state);
    if (running) pending.add(key);
    else pending.delete(key);
    return pending;
  }, true);
}

export function BookModuleConvert({
  source,
  reviewMedia = false,
  storyId,
  chapterId,
  prepare,
  onInsert,
  onClose,
  onPicturePlan,
  onAddPictures,
  onSaveDescription,
}: {
  source: ModuleConversion;
  reviewMedia?: boolean;
  storyId: number;
  chapterId: number;
  prepare(): Promise<void>;
  onInsert(text: string, onlyIfEmpty?: boolean): void;
  onClose(): void;
  onPicturePlan?(descriptions: string[]): Promise<void>;
  onAddPictures?(descriptions: string[], beatKeys?:(string|undefined)[]): Promise<void>;
  onSaveDescription?(values: string[]): Promise<void>;
}) {
  const _ui = useDesktopUiText();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [intent, setIntent] = useState(source.kind === "sfx" || source.kind === "music" ? source.prompt ?? "" : "");
  const sourcePrompt = source.prompt ?? source.text;
  const simplePicture = source.kind === "image" && Boolean(source.shotOwner && source.heading);
  const currentPrompt = source.kind === "image" ? stillVisualDescription(source.sequence?.frames[0]?.text ?? sourcePrompt) : sourcePrompt;
  const [result, setResult] = useState(""),
    [images, setImages] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [quote, setQuote] = useState<{
    quoteToken: string;
    estimatedCny: number;
    subtitleCueId?: string;
  } | null>(null);
  const [chosenProvider, setImageProvider] = useState<"midjourney" | "gpt-image">();
  // Must stay after the existing useState calls (tests rely on hook order).
  const [offerGpt, setOfferGpt] = useState(false);
  const [narrationSubmitted, setNarrationSubmitted] = useState(false);
  const [voiceGender, setVoiceGender] = useState<BookNarrationVoiceGender>("female");
  const translate = trpc.bookMedia.translate.useMutation({ retry: false });
  const translating = source.kind === "translate-en" || source.kind === "translate-zh";
  const describe = trpc.bookMedia.describe.useMutation(),
    image = trpc.storyAgent.generateForMobile.useMutation();
  const price = trpc.timelineMedia.quoteSceneAudio.useMutation(),
    music = trpc.timelineMedia.generateSceneAudio.useMutation();
  const narrationPrice=trpc.bookMedia.quoteNarration.useMutation();
  const narration=trpc.timelineMedia.generateNarrationCandidate.useMutation();
  const utils = trpc.useUtils();
  const taskScope = { storyId, chapterId, moduleId: source.id };
  const submissionKey = JSON.stringify([storyId, chapterId, source.id]);
  const imageSubmissionPending = useSyncExternalStore(imageSubmissions.subscribe,
    () => source.kind === "image" && imageSubmissions.getState().has(submissionKey));
  // Follow a running task (also after reopening the dialog) every few seconds, for up to ~10 min.
  const pollStartedAt = useRef<number | null>(null);
  const imageTask = trpc.storyAgent.bookModuleImageTask.useQuery(taskScope, {
    enabled: source.kind === "image" && chapterId > 0, retry: false, refetchOnWindowFocus: "always", refetchIntervalInBackground: false,
    refetchOnMount: "always",
    refetchInterval: query => {
      const status = query.state.data?.status;
      if (status !== "accepted" && status !== "preparing") {
        pollStartedAt.current = null;
        // Another window may submit or complete a round while this dialog stays visible.
        return 30_000;
      }
      pollStartedAt.current ??= Date.now();
      return shouldKeepPolling(status, pollStartedAt.current) ? IMAGE_TASK_POLL_MS : 30_000;
    },
  });
  const inspectShot = source.kind === "image" && chapterId > 0;
  const visualBasis = trpc.storyAgent.bookModuleVisualBasis.useQuery(taskScope, { enabled: inspectShot, retry: false, refetchOnMount: "always" });
  const basis = inspectShot ? visualBasis.data : null;
  const prior = simplePicture ? basis?.priorOrder : undefined;
  const imageProvider = chosenProvider ?? prior?.provider ?? "midjourney";
  const inheritReferenceSelection = Boolean(prior?.hasReceipt && prior.sameShot && prior.provider === imageProvider);
  const canPickShotReference = inspectShot && imageProvider === "midjourney";
  const standalone = source.kind === "image" && !simplePicture && !basis?.stableShotId;
  const textReview = useTextSceneIntent(JSON.stringify([storyId, chapterId, source.id]), standalone ? currentPrompt : "", intent, undefined, intent);
  const [allowStyleCopy, setAllowStyleCopy] = useState(true);
  const [shotSourceConsent, setShotSourceConsent] = useState<string>();
  const [reading, setReading] = useState<SceneAllowance>();
  const sceneReady = useCallback((_id: string, _ready: boolean, allowance?: SceneAllowance) => {
    setReading(allowance);
  }, []);
  const basisLoading = inspectShot && (visualBasis.isFetching || visualBasis.isError || visualBasis.isLoading);
  const recoverImage = trpc.storyAgent.recoverBookModuleImage.useMutation({ retry: false });
  const savedTask = imageTask.data;
  const scopeState = storySpineStore.getState();
  const accountId = scopeState.activeStoryId === storyId ? scopeState.accountId : null;
  const checkingTask = source.kind === "image" && (imageTask.isLoading || imageTask.isFetching);
  const protectedTask = source.kind === "image" && savedTask && savedTask.status !== "failed" && (savedTask.status !== "succeeded" || !savedTask.inserted);
  const blockNewImage = source.kind === "image" && (imageSubmissionPending || (checkingTask && !imageTask.isFetchedAfterMount) || Boolean(imageTask.error) || Boolean(protectedTask && !(basis && savedTask?.status === "succeeded")));
  const operation = useRef({
    editorSessionEpoch: crypto.randomUUID(),
    operationId: crypto.randomUUID(),
  });
  const lock = useRef(false);
  const submittingImage = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const recoveryInFlight = useRef(false);
  const followedTask = useRef<string | null>(null);
  const observedTask = useRef<string | null | undefined>(undefined);
  const insertedImage = useRef<string | null>(null);
  const lastRecoveryRead = useRef<number | null>(null);
  const [effectSeconds, setEffectSeconds] = useState(() => {
    const explicit = Number(/^\s*(?:时长\s*)?(\d+)\s*秒(?:[。；，.,;\s]|$)/u.exec(currentPrompt)?.[1]);
    return String(explicit >= 1 && explicit <= 30 ? explicit : 10);
  });
  const [chosenScenes, setRoundReferences] = useState<RoundImageReference[]>();
  const roundReferences = chosenScenes ?? prior?.scenes ?? [];
  const sceneReferenceImageIds = roundReferences.map(ref => ref.imageId);
  const sceneDetailImageId = chosenScenes === undefined && roundReferences.length === 1 && keepsBookLoadPlacement(intent)
    ? basis?.inheritedWallDetailId : undefined;
  const hasRoundReferences = roundReferences.length > 0;
  const tooManyScenes = roundReferences.length > MAX_BOOK_IMAGE_BATCH;
  function removeRoundReference(id: number) {
    setRoundReferences(current => (current ?? prior?.scenes ?? []).filter(ref => ref.imageId !== id));
  }
  const [importingReference, setImportingReference] = useState(false);
  const localSetting = simplePicture && frameSetting(currentPrompt);
  const shotReference = useBookRenderReference(taskScope, canPickShotReference && !hasRoundReferences, [!localSetting && basis?.sceneFacts, currentPrompt, intent].filter(Boolean).join("\n"),localSetting ? undefined : source.sceneLink?.sourceNumber, basis?.styleImageId,prior?.reference);
  const ratio = bookRoundRatio(intent) ?? basis?.aspectRatio ?? squareBookImage;
  const canvasLabel = basis?.canvas && basis.canvasSourceImageId && ratio===basis.aspectRatio
    ? ` · ${basis.canvas.width} × ${basis.canvas.height} px · ` + _ui("沿用已采用图 #{0}", [basis.canvasSourceImageId]) : "";
  const unsupportedRatio = inspectShot && imageProvider === "gpt-image" && !supportsBookGptRatio(ratio);
  const [relatedConsent, setRelatedConsent] = useState<string[]>([]);
  const [continuityChoices, setContinuityChoices] = useState<Record<string,boolean>>({});
  const [omittedFilmStyleId, setOmittedFilmStyleId] = useState<number>();
  const reviewedShotSource = canPickShotReference && !hasRoundReferences && basis?.sourceImage &&
    (shotSourceConsent === undefined ? prior?.sourceImageId === basis.sourceImage.id : shotSourceConsent === basis.fingerprint) ? basis.sourceImage : undefined;
  const paletteSample=basis?.adoptedExamples?.find(example=>example.palette);
  const frameParameters = imageProvider === "midjourney" && !reviewedShotSource ? basis?.frameParameters : undefined;
  const candidateRelation = savedTask?.reviewSuspended;
  const separateFilmStyle = !reviewedShotSource && (imageProvider === "midjourney" || useSeparateFilmStyle(shotReference.reference, basis?.styleImageId));
  const omitFilmStyleImage = simplePicture && (omittedFilmStyleId === undefined ? Boolean(prior?.omitFilmStyleImage) : omittedFilmStyleId === basis?.styleImageId);
  const useFilmStyleImage = separateFilmStyle && !omitFilmStyleImage;
  const related = (reviewedShotSource ? [] : basis?.relatedPictures ?? []).filter(p => p.imageId !== shotReference.reference?.imageId && !sceneReferenceImageIds.includes(p.imageId) &&
    (imageProvider === "midjourney" ? p.kind === "style" && p.needsCopy || basis?.matchedReferenceIds?.includes(p.imageId) ||
      prior?.relatedImageIds.includes(p.imageId) : p.kind !== "style" || separateFilmStyle));
  const relatedKey = (id: number) => [basis?.fingerprint, imageProvider, id].join(":");
  function chooseRelated(id:number,on:boolean) {
    const key=relatedKey(id);
    setRelatedConsent(old=>[...old.filter(k=>k!==key && k!=="-"+key),on ? key : "-"+key]);
  }
  const prompt = source.kind === "image" && (!canPickShotReference || hasRoundReferences || shotReference.keepLinkedScene)
    ? linkedScenePrompt(currentPrompt, source.sceneLink) : currentPrompt;
  const needsStyleCopy = Boolean(useFilmStyleImage && basis?.needsCopy);
  const styleBlocked = importingReference || tooManyScenes || unsupportedRatio || basisLoading || !reviewedShotSource && shotReference.blocked || (needsStyleCopy && !allowStyleCopy);
  const validSeconds = Number.isInteger(Number(effectSeconds)) && Number(effectSeconds) >= 1 && Number(effectSeconds) <= 30;
  const mediaPreview = reviewMedia && ["image", "sfx", "music", "narration"].includes(source.kind);
  const readyImages = savedTask?.candidates?.map(c => c.imageUrl) ?? [];
  const partialCount = savedTask?.status === "accepted" ? readyImages.length : 0;
  const visibleImages = readyImages.length > 0 || (simplePicture && savedTask) ? readyImages : images;
  const previewImages = basis?.previewImages ?? [];
  const textPicturePlan = !simplePicture && onPicturePlan && !basis?.stableShotId && !basis?.separatePicture
    ? suggestBookPictureSequence([source.parts?.map(part => part.text).join("\n") || source.text, intent].filter(Boolean).join("\n")) : null;
  const waitingSince = savedTask?.createdAt ?? pollStartedAt.current;
  const waitSeconds = waitingSince ? Math.max(0, Math.floor((Date.now() - waitingSince) / 1000)) : 0;
  const [sceneNotice, setSceneNotice] = useState("");
  const [descriptionDraft, setDescriptionDraft] = useState<string[] | null>(()=>source.initialDescription && source.initialDescription!==source.prompt ? [source.initialDescription] : null);
  const [savingDescription, setSavingDescription] = useState(false);
  const [descriptionSaved, setDescriptionSaved] = useState(false);
  const [mjGateway, setMjGateway] = useState<"automatic" | "legnext" | "302">();
  const [omittedCharacterBasis, setOmittedCharacterBasis] = useState<string>();
  const [portraitChoice,setPortraitChoice]=useState<{basis:string;imageId:number}>();
  const preferredPortraits = basis?.characterPictures ?? [];
  const portraitOptions = [...preferredPortraits, ...(simplePicture ? basis?.characterVersions ?? [] : [])];
  const selectedPortrait = portraitOptions.find(p => portraitChoice?.basis === basis?.fingerprint && p.imageId === portraitChoice?.imageId)
    ?? portraitOptions.find(p => p.imageId === prior?.characterImageId) ?? preferredPortraits[0];
  const characterPicture = selectedPortrait ?? basis?.characterPicture;
  const use302 = mjGateway === "302" || (mjGateway === undefined && chosenProvider === undefined && prior?.gateway === "302");
  const legnextOnly = imageProvider === "midjourney" && basis?.legnextAvailable && !use302 && mjGateway !== "automatic" && !reviewedShotSource;
  const showMjPortrait = imageProvider === "midjourney" && !reviewedShotSource && Boolean(legnextOnly ? characterPicture : selectedPortrait);
  const useCharacterReference = Boolean(showMjPortrait && (omittedCharacterBasis === undefined && prior?.hasReceipt && prior.sameShot
    ? prior.characterImageId && characterPicture?.imageId === prior.characterImageId : omittedCharacterBasis !== basis?.fingerprint));
  const [omittedGptPortraits,setOmittedGptPortraits] = useState<string[]>([]);
  const [gptChoices, setGptChoices] = useState<Record<string, number>>({});
  const gptPortraits = imageProvider === "gpt-image" ? [...new Set(portraitOptions.map(p => p.name))].flatMap(name => {
    const preferred = preferredPortraits.find(p => p.name === name);
    const id = gptChoices[[basis?.fingerprint, name].join(":")];
    const chosen = portraitOptions.find(p => p.name === name && p.imageId === id) ??
      portraitOptions.find(p => p.name === name && prior?.gptCharacterImageIds?.includes(p.imageId));
    return chosen ?? preferred ?? portraitOptions.find(p => p.name === name) ?? [];
  }) : [];
  const gptCharacterImageIds = gptPortraits.filter(p =>
    !omittedGptPortraits.includes(relatedKey(p.imageId)) && ((prior?.sameShot && prior.provider === "gpt-image"
      ? prior.gptCharacterImageIds?.includes(p.imageId) : preferredPortraits.some(item => item.name === p.name)) ||
      gptChoices[[basis?.fingerprint, p.name].join(":")] === p.imageId)
  ).map(p => p.imageId);
  const selectedPeople=imageProvider==="gpt-image" ? gptCharacterImageIds : useCharacterReference ? [characterPicture?.imageId] : [];
  const restoredRelated=(prior?.relatedImageIds ?? []).flatMap(id=>related.find(p=>p.imageId===id) ?? [])
    .filter(p=>!relatedConsent.includes("-"+relatedKey(p.imageId)));
  const manualRelated=[...restoredRelated,...related.filter(p=>!restoredRelated.includes(p) && relatedConsent.includes(relatedKey(p.imageId)))];
  const expectedSketch = simplePicture && !reviewedShotSource
    ? bookSupportSketch(basis?.composition?.receiving, ratio, {adjustment:intent, framing:basis?.composition?.blocking, source:basis?.opening ?? basis?.shotPicture ?? undefined, masonry:!!sceneDetailImageId,
      explicitLayout:Boolean((roundReferences.length && !sceneDetailImageId) || (shotReference.reference && shotReference.reference.use !== "style"))})
    : undefined;
  const hasShotProp = related.some(p=>p.imageId===basis?.shotPropImageId && !relatedConsent.includes("-"+relatedKey(p.imageId)));
  // When GPT's four slots fill up, keep actual prop, costume and style references.
  // The pose is still described in the text and the sketch fits when space remains.
  const sketchSlot = Number(imageProvider === "gpt-image" && !!expectedSketch && !hasShotProp);
  const capacity=imageProvider==="gpt-image" ? MAX_CHAT_IMAGE_REFS-sketchSlot-gptCharacterImageIds.length-roundReferences.length-Number(Boolean(useFilmStyleImage && basis?.styleImageId)) : 3;
  const manualScene = Boolean(chosenScenes?.length || (imageProvider === "gpt-image" && sceneDetailImageId)) || Boolean(shotReference.reference && shotReference.reference.use !== "style");
  const matchedPictures = (simplePicture ? basis?.matchedReferenceIds ?? [] : [])
    .flatMap(id => related.find(p => p.imageId === id) ?? []);
  // A changing object match must not reassign the shot's adopted palette or confirmed exposure.
  const adoptedStyleId = simplePicture && !changesFramePalette(intent) && shotReference.reference?.use !== "style"
    ? basis?.adoptedStyleImageId : undefined;
  const fixedStyleIds = new Set((imageProvider === "midjourney" && separateFilmStyle ? basis?.continuityPictures ?? [] : [])
    .filter(p => p.imageId === paletteSample?.imageId || p.imageId === basis?.exposure?.imageId)
    .map(p => p.imageId));
  const styleNeedsSlot = adoptedStyleId !== undefined && separateFilmStyle && !reviewedShotSource &&
    continuityChoices[relatedKey(adoptedStyleId)] !== false && !sceneReferenceImageIds.includes(adoptedStyleId) &&
    !selectedPeople.includes(adoptedStyleId) && !manualRelated.some(p=>p.imageId===adoptedStyleId) &&
    (!useFilmStyleImage || basis?.styleImageId !== adoptedStyleId);
  const automaticRelated=matchedPictures.filter(p=>(!inheritReferenceSelection || p.imageId===basis?.shotPropImageId) && !fixedStyleIds.has(p.imageId) && p.imageId!==adoptedStyleId && !selectedPeople.includes(p.imageId) && !manualRelated.includes(p) &&
    !relatedConsent.includes("-"+relatedKey(p.imageId)) && (!manualScene || !("autoUse" in p) || p.autoUse!=="scene"))
    .slice(0,Math.max(0,Math.min(3,capacity-Number(imageProvider==="gpt-image" && styleNeedsSlot))-manualRelated.length));
  const relatedImageIds=[...manualRelated,...automaticRelated].map(p=>p.imageId);
  function relatedLabel(p:(typeof related)[number]) {
    if (!automaticRelated.includes(p)) return p.sourceTitle;
    const label="autoUse" in p && p.autoUse==="outfit" ? _ui("自动服饰") : "autoUse" in p && p.autoUse==="object" ? _ui("自动物件") : _ui("自动场景");
    return label+" · "+p.sourceTitle;
  }
  const reservedIds = new Set([...selectedPeople,
    ...relatedImageIds, ...sceneReferenceImageIds, shotReference.reference?.imageId, useFilmStyleImage ? basis?.styleImageId : undefined]);
  const earlier = simplePicture && !reviewedShotSource && separateFilmStyle
    ? (basis?.continuityPictures ?? []).filter(p=>!reservedIds.has(p.imageId) ||
      (imageProvider==="midjourney" && p.imageId===adoptedStyleId && sceneReferenceImageIds.includes(p.imageId))) : [];
  const otherCount = gptCharacterImageIds.length + relatedImageIds.length + roundReferences.length + Number(Boolean(useFilmStyleImage && basis?.styleImageId));
  const suggested = earlier.filter(p=>!inheritReferenceSelection && (fixedStyleIds.has(p.imageId) || !basis?.matchedReferenceIds?.includes(p.imageId)))
    .filter(p=>!(p.imageId===basis?.adoptedStyleImageId && adoptedStyleId===undefined))
    .sort((a,b)=>Number(fixedStyleIds.has(b.imageId))-Number(fixedStyleIds.has(a.imageId))).slice(0,2);
  const eligible = earlier.map(p=>p.imageId);
  const continuityImageIds = bookContinuitySelection({
    eligible, inherited:prior?.continuityImageIds ?? [],
    choice:id=>continuityChoices[relatedKey(id)],
    adoptedStyleId, suggestions:suggested.map(p=>p.imageId),
    capacity:imageProvider==="gpt-image" ? Math.min(MAX_CHAT_IMAGE_REFS-otherCount, Math.max(Number(styleNeedsSlot),MAX_CHAT_IMAGE_REFS-otherCount-sketchSlot)) : 6,
  });
  const sketchSample = basis?.adoptedExamples?.find(p=>p.imageId===adoptedStyleId && continuityImageIds.includes(p.imageId));
  const supportSketch = imageProvider === "midjourney" ? bookMjSketchTones(expectedSketch, sketchSample?.palette)
    : otherCount + continuityImageIds.length >= MAX_CHAT_IMAGE_REFS ? undefined : expectedSketch;
  const selectedEarlier = continuityImageIds.map(id=>earlier.find(p=>p.imageId===id)!);
  const chooseEarlier = (id:number, selected:boolean) => setContinuityChoices(old=>({...old,[relatedKey(id)]:selected}));
  const tooManyGptRefs = imageProvider === "gpt-image" && otherCount + selectedEarlier.length > MAX_CHAT_IMAGE_REFS;
  function portraitLabel(p: BookPortrait) {
    const source = p.source === "identity" ? _ui("本人原照") : p.source === "version"
      ? _ui("造型版本 {0}", [p.version ?? ""]) : _ui("已采用造型");
    return `${p.name} · ${source} #${p.imageId}`;
  }
  const referenceDisabled = busy || submitted || (!simplePicture && blockNewImage);
  const selectedShotReference = shotReference.reference && !reviewedShotSource ? shotReference.selected : undefined;
  const selectedReferencePictures = simplePicture ? [
    ...roundReferences.map(ref => ({ key: `round:${ref.imageId}`, url: ref.imageUrl, label: `${ref.label} #${ref.imageId}` +
      (sceneDetailImageId === ref.imageId ? _ui(" · 优先取墙面局部") : ""),
      remove: () => removeRoundReference(ref.imageId) })),
    reviewedShotSource && { key: "source", url: reviewedShotSource.url, label: `${_ui("本镜原图")} #${reviewedShotSource.id}`,
      remove: () => { setShotSourceConsent(""); shotReference.chooseSource("none"); } },
    selectedShotReference && { key: "shot", url: selectedShotReference.imageUrl, label: `${_ui("按镜号参考")} #${selectedShotReference.imageId}`,
      remove: () => shotReference.chooseSource("none") },
    useFilmStyleImage && (!needsStyleCopy || allowStyleCopy) && basis?.styleImageUrl && basis.styleImageId &&
      { key: "style", url: basis.styleImageUrl, label: `${_ui("画风参考")} #${basis.styleImageId}`,
        remove: () => setOmittedFilmStyleId(basis.styleImageId ?? undefined) },
    useCharacterReference && characterPicture &&
      { key: "character", url: characterPicture.imageUrl, label: selectedPortrait ? portraitLabel(selectedPortrait) : _ui("人物参考"),
        remove: () => setOmittedCharacterBasis(basis?.fingerprint ?? "") },
    ...gptPortraits.filter(p => gptCharacterImageIds.includes(p.imageId)).map(p =>
      ({ key: `person:${p.name}`, url: p.imageUrl, label: portraitLabel(p),
        remove: () => setOmittedGptPortraits([...omittedGptPortraits, relatedKey(p.imageId)]) })),
    ...related.filter(p => relatedImageIds.includes(p.imageId)).map(p =>
      ({ key: `related:${p.imageId}`, url: p.imageUrl, label: `${relatedLabel(p)} #${p.imageId}`,
        remove: () => chooseRelated(p.imageId,false) })),
    ...selectedEarlier.map(p => ({key:`earlier:${p.imageId}`,url:p.imageUrl,label:`${p.imageId===basis?.adoptedStyleImageId ? _ui("已采用图 · 画风参考") : p.sourceTitle} #${p.imageId}`,
      remove:()=>chooseEarlier(p.imageId,false)})),
  ] : [];

  function insertFirstImage(url: string) {
    if (mediaPreview || !active.current || insertedImage.current === url) return;
    insertedImage.current = url;
    try {
      const text = bookImageText(url);
      if (source.pictureModuleId) onInsert(text, true);
      else onInsert(text);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "图片已保存在仓库。"); }
  }
  async function checkReceipt(manual: boolean) {
    if (recoveryInFlight.current || lock.current) return;
    recoveryInFlight.current = true;
    if (manual && savedTask) followedTask.current = savedTask.id;
    try {
      const data = await recoverImage.mutateAsync(taskScope);
      if (!active.current) return;
      if (data.status === "ok" || !data.pending || manual) await imageTask.refetch();
      if (data.status === "error" && !data.pending) setError(data.error);
      else if (manual) setError("");
    } catch {
      if (manual && active.current) setError("暂时无法查询任务，请稍后再试。");
    } finally {
      recoveryInFlight.current = false;
    }
  }
  useEffect(() => {
    if (source.kind !== "image" || !imageTask.isFetchedAfterMount || checkingTask || imageTask.error) return;
    if (typeof document !== "undefined" && document.hidden) return;
    const firstRead = observedTask.current === undefined;
    observedTask.current = savedTask?.id ?? null;
    if (!savedTask) return;
    if (savedTask.status === "accepted" || savedTask.status === "preparing") {
      if (firstRead || savedTask.requestId === operation.current.operationId) followedTask.current = savedTask.id;
      if (savedTask.status === "accepted" && savedTask.providerTaskId && !busy &&
          shouldKeepPolling(savedTask.status, pollStartedAt.current) && lastRecoveryRead.current !== imageTask.dataUpdatedAt) {
        lastRecoveryRead.current = imageTask.dataUpdatedAt;
        void checkReceipt(false);
      }
    } else if (savedTask.status === "succeeded" && followedTask.current === savedTask.id && !busy && !descriptionDraft && !savingDescription) {
      followedTask.current = null;
      setError("");
      void utils.storyAgent.storyMaterialState.invalidate({ storyId });
      if (!simplePicture && !basis && !styleBlocked && !savedTask.inserted && !savedTask.sourceChanged && readyImages[0]) insertFirstImage(readyImages[0]);
    }
  }, [savedTask, checkingTask, imageTask.error, imageTask.isFetchedAfterMount, imageTask.dataUpdatedAt, busy, descriptionDraft, savingDescription]); // eslint-disable-line react-hooks/exhaustive-deps
  function insertGenerated(text: string) {
    if (active.current && !mediaPreview) onInsert(text);
  }
  const cost = (imageProvider === "gpt-image" ? estimatePublishingCoverFallbackCost() : estimateStoryboardImageCost(useCharacterReference)).estimatedCny;
  const sceneAllowance = !reviewedShotSource && basis?.stableShotId && reading?.stableShotId === basis.stableShotId ? reading : undefined;
  const total = sceneRenderTotal(cost, sceneAllowance?.estimatedCny);
  const title = translating ? (source.kind === "translate-en" ? "翻译成英文" : "翻译成中文") :
    source.kind === "text"
      ? source.parts ? "所选模块合并为文字" : "图片写成文字"
      : source.kind === "image"
        ? "文字生成图片"
        : source.kind === "narration" ? (source.heading ? "生成配音" : "文字生成有声书") : source.kind === "sfx" ? "生成音效" : source.parts ? "所选模块合并为音乐" : "模块生成音乐";
  async function run(work: (notify: BookRenderNotice) => Promise<void>, imageSubmission = false) {
    if (lock.current || (imageSubmission && imageSubmissions.getState().has(submissionKey))) return;
    lock.current = true;
    if (imageSubmission) {
      submittingImage.current = true;
      setImageSubmission(submissionKey, true);
    }
    setBusy(true);
    setError("");
    const background = imageSubmission && simplePicture;
    const renderScope = background && accountId ? {
      storyId, accountId, epoch:scopeState.storyScopeEpoch, requestId:operation.current.operationId,
    } : null;
    const notify: BookRenderNotice = (phase, text) => {
      if (renderScope) updateBookRenderChat(renderScope, phase, text);
    };
    if (background) {
      const shot = basis?.shotNo && `第 ${String(basis.shotNo).padStart(2, "0")} 镜`;
      const scene = hasRoundReferences && `场景参考 ${sceneReferenceImageIds.map(id => "#" + id).join("、")}`;
      const earlierRefs = continuityImageIds.length ? "已确认参考 " + continuityImageIds.map(id=>"#"+id).join("、") : "";
      const heading = [shot, source.heading, scene, earlierRefs].filter(Boolean).join(" · ");
      if (renderScope) updateBookRenderChat(renderScope, "preparing", "正在准备参考图，等待模型接单。", heading);
      onClose();
    }
    try {
      await work(notify);
    } catch (e) {
      const message = e instanceof Error ? e.message : "转换失败";
      const gateway = isGatewayTimeoutError(message);
      const uncertain = !gateway && /outcome unknown|reconciliation|Failed to fetch|timeout/i.test(message);
      const unsubmitted = /本次(?:未|没有)提交(?:生成|图片任务)|尚未提交生图|图片尚未提交生成|未提交图片生成|画幅或画风已变化|请先确认本轮发送画风参考|请先确认预计算力|费用预估已变化|请先核对本镜|本次分析未完成|手动填写/.test(message);
      if (source.kind === "image" && unsubmitted) {
        setSubmitted(false);
        operation.current.operationId = crypto.randomUUID();
      }
      const notice = unsubmitted ? message : gateway
          ? GATEWAY_TIMEOUT_MESSAGE
          : uncertain
            ? "生成服务暂时没有返回结果，原模块已保留。请稍后查看仓库，暂勿重复提交。"
            : message;
      setError(notice);
      const awaitingReceipt = gateway || uncertain || /结果(?:暂未确认|待核对)|勿重复(?:生成|提交)/u.test(message);
      notify(!unsubmitted && awaitingReceipt ? "unknown" : "failed", notice);
    } finally {
      if (imageSubmission) {
        await imageTask.refetch().catch(() => undefined);
        submittingImage.current = false;
        setImageSubmission(submissionKey, false);
      } else if (source.kind === "image") void imageTask.refetch();
      lock.current = false;
      setBusy(false);
      if (sceneAllowance) void utils.artSystems.sceneQuote.invalidate({ storyId, stableShotId: sceneAllowance.stableShotId });
    }
  }
  const fields = source.pictureFields ?? [];
  const description = fields.length ? fields.map(f => f.value).join("\n\n") : simplePicture ? sourcePrompt : currentPrompt;
  const previewDescription = descriptionDraft?.join("\n\n") ?? description;
  const sequence = simplePicture && !descriptionDraft ? source.sequence : undefined;
  const missing = sequence?.frames.filter(frame=>frame.number===undefined);
  function extraPlan(requested=0) {
    if (!missing) return extraBookPictureDescriptions(description,requested);
    return Array.from({length:requested || missing.length || 1},(_,i)=>missing[i]?.text ?? "");
  }
  const [extraDraft, setExtraDraft] = useState<string[] | null>(() => onAddPictures && source.extraPictures !== undefined
    ? extraPlan(source.extraPictures) : null);
  async function saveExtraPictures() {
    if (!onAddPictures || !extraDraft || lock.current || extraDraft.some(value=>!value.trim())) return;
    lock.current = true;
    setSavingDescription(true);
    setError("");
    try {
      const values=extraDraft.map(value=>value.trim());
      if (missing?.length) await onAddPictures(values,values.map((_,i)=>missing[i]?.key));
      else await onAddPictures(values);
    }
    catch (cause) { if (active.current) setError(cause instanceof Error ? cause.message : _ui("保存失败")); }
    finally { lock.current = false; if (active.current) setSavingDescription(false); }
  }
  const References = simplePicture ? "section" : "div";
  async function saveDescription(close: boolean) {
    if (!descriptionDraft || !onSaveDescription || lock.current) return;
    lock.current = true;
    setSavingDescription(true);
    setError("");
    const report = bookActionReceipt(storyId);
    const values = simplePicture ? pictureParagraphs(previewDescription, fields.length) : descriptionDraft;
    const changed = values.some((value, i) => value !== fields[i]?.value);
    try {
      await onSaveDescription(values);
      if (changed) {
        if (simplePicture) {
          const shot = basis?.shotNo && `第 ${String(basis.shotNo).padStart(2, "0")} 镜`;
          const label = [shot, source.heading].filter(Boolean).join(" · ");
          void report(`已保存「${label}」的修改。接下来可以查看生成提示词，核对本轮参考图和人物，或先打开相邻画面检查衔接。`,
            () => utils.client.bookWorkflow.nextStep.query({storyId}));
        } else {
          void report(`已保存「${source.heading || "画面描述"}」的修改。`, () => utils.client.bookWorkflow.nextStep.query({storyId}));
        }
      }
      if (!active.current) return;
      if (close) { onClose(); return; }
      setDescriptionDraft(null);
      setDescriptionSaved(changed);
      // The saved picture text is part of the render fingerprint and the receipt's source check.
      await Promise.all([visualBasis.refetch({throwOnError:true}), imageTask.refetch({throwOnError:true})]);
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : _ui("保存失败"));
    } finally {
      lock.current = false;
      if (active.current) setSavingDescription(false);
    }
  }
  const candidateGrid = visibleImages.length > 0 && (
    <div className="grid grid-cols-2 gap-2">
      {visibleImages.map((url, index) => {
        const candidate = savedTask?.candidates?.[index];
        const saved = candidate?.imageUrl === url ? candidate : undefined;
        const imageId = saved?.imageId;
        const number = imageId ? " · #" + imageId : "";
        const label = _ui("插入这张图片") + number;
        const preview = <img src={url} alt={_ui("候选 {0}", [(saved?.candidateIndex ?? index) + 1]) + number}
          className={simplePicture ? "h-28 w-full rounded object-contain" : "w-full rounded"} />;
        return savedTask?.sourceChanged ? <figure key={imageId ?? url}>{preview}
          {imageId && <figcaption className="text-xs">#{imageId}</figcaption>}
        </figure> : <button key={imageId ?? url} type="button" disabled={busy || savingDescription} aria-label={label}
          onClick={() => void run(async () => onInsert(bookImageText(url)))}>
          {preview}<span className="text-xs">{label}</span>
        </button>;
      })}
    </div>
  );
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (open) return;
        if (descriptionDraft) void saveDescription(true);
        else if (!savingDescription && (!busy || submittingImage.current)) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto" {...(simplePicture ? {"aria-describedby":undefined} : {})}>
        <DialogHeader>
          <DialogTitle>{simplePicture ? source.heading || _ui("画面描述") : _ui(title)}</DialogTitle>
          {!simplePicture && <DialogDescription>
            {mediaPreview ? _ui("先预览，选中后可插入原段落下方。") : basis ? _ui("四张候选保存到仓库，选中一张即可插入原模块下方。") : _ui("生成后自动在原模块下方新增模块，同时保存到仓库。原内容保留。")}</DialogDescription>}
          {!simplePicture && source.parts && <p className="text-xs text-muted-foreground">{_ui("已选")}{" "}{source.parts.length} {_ui("个模块")}</p>}
        </DialogHeader>
        {simplePicture && !descriptionDraft && !extraDraft && candidateGrid && <section aria-label={_ui("书页已取回 {0} 张候选", [visibleImages.length])}>
          <h3 className="mb-1 text-sm font-medium">{_ui("书页已取回 {0} 张候选", [visibleImages.length])}</h3>
          {candidateGrid}
        </section>}
        {!simplePicture && source.heading && <p className="text-xs text-muted-foreground">{source.heading}</p>}
        {source.heading && source.kind === "image" && (onSaveDescription && fields.length ? <div className="space-y-2">
          {simplePicture ? <textarea aria-label={_ui("画面描述")} rows={4} className="block min-h-28 w-full resize-y rounded-md border border-input bg-transparent px-3 py-2.5 text-base leading-relaxed focus-visible:outline-ring"
            value={previewDescription} disabled={busy || savingDescription || Boolean(extraDraft)} onChange={e=>{
              const value = e.currentTarget.value;
              setDescriptionDraft(value === description ? null : [value]); setDescriptionSaved(false); setError("");
            }}/> : fields.map((field,i) => <textarea key={field.id + ":" + i} aria-label={_ui("画面描述") + (fields.length > 1 ? " " + (i + 1) : "")}
            rows={2} className="field-sizing-content block min-h-14 w-full resize-y rounded border border-input bg-transparent px-2 py-1 text-sm leading-relaxed focus-visible:outline-ring"
            value={descriptionDraft?.[i] ?? field.value} disabled={busy || savingDescription}
            onChange={event => {
              const values = [...(descriptionDraft ?? fields.map(f => f.value))];
              values[i] = event.currentTarget.value;
              setDescriptionDraft(values.every((v,n) => v === fields[n].value) ? null : values);
              setError("");
            }}/>)}
          {descriptionDraft && <div className="flex items-center gap-3 text-sm">
            <button type="button" className="rounded border px-2 py-1" disabled={savingDescription} onClick={() => void saveDescription(false)}>{_ui(savingDescription ? "正在保存…" : "保存修改")}</button>
            {descriptionDraft.some((v,i) => v !== fields[i]?.value)
              ? <button type="button" disabled={savingDescription} onClick={() => { setDescriptionDraft(null); setError(""); }}>{_ui("取消")}</button>
              : <button type="button" disabled={savingDescription} onClick={onClose}>{_ui("关闭")}</button>}
          </div>}
        </div> : <p className="whitespace-pre-wrap text-sm">{simplePicture ? description : prompt}</p>)}
        {sequence && !extraDraft && <section aria-label={_ui("配图顺序")} className="space-y-1.5 rounded-md border p-3 text-sm">
          <h3 className="font-medium">{_ui(missing?.length ? "这段建议用 {0} 张图" : "这段已安排 {0} 张图",[sequence.frames.length])}</h3>
          <ol className="space-y-1">{sequence.frames.map((frame,i)=><li key={i}>
            <span className="mr-2 text-muted-foreground">{i===0 ? _ui("本张 · 第 {0} 张",[frame.number!]) : frame.number ? _ui("第 {0} 张",[frame.number]) : _ui("待补")}</span>{frame.text}
          </li>)}</ol>
        </section>}
        {simplePicture && onAddPictures && source.nextPicture && (extraDraft
          ? <section aria-label={_ui("增加图片")} className="space-y-3 rounded-md border p-3 text-sm">
              <h3 className="font-medium">{_ui("给这段增加图片")}</h3>
              <p className="text-muted-foreground">{_ui("补图排在本镜已有画面之后。先保存描述，之后可以逐张出图。")}</p>
              {extraDraft.map((value,i)=><label className="block" key={i}>{_ui("第 {0} 张画面描述",[source.nextPicture!+i])}
                <textarea rows={2} maxLength={2000} disabled={savingDescription} value={value}
                  className="mt-1 block w-full rounded border bg-transparent px-2 py-1.5"
                  onChange={e=>setExtraDraft(extraDraft.map((old,j)=>j===i ? e.target.value : old))}/>
              </label>)}
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className="rounded border px-2 py-1" disabled={savingDescription || extraDraft.some(s=>!s.trim() || s.length>2000)}
                  onClick={()=>void saveExtraPictures()}>{_ui(savingDescription ? "正在保存…" : "保存 {0} 张补图描述",[extraDraft.length])}</button>
                {extraDraft.length<maxExtraBookPictures && <button type="button" disabled={savingDescription} onClick={()=>setExtraDraft([...extraDraft,""])}>{_ui("再加一张")}</button>}
                {extraDraft.length>1 && <button type="button" disabled={savingDescription} onClick={()=>setExtraDraft(extraDraft.slice(0,-1))}>{_ui("移除末张")}</button>}
                <button type="button" disabled={savingDescription} onClick={()=>{setExtraDraft(null);setError("");}}>{_ui("取消")}</button>
              </div>
            </section>
          : <button type="button" className="justify-self-start rounded border px-3 py-1.5 text-sm"
              disabled={busy || savingDescription || Boolean(descriptionDraft)}
              onClick={()=>setExtraDraft(extraPlan())}>{_ui("增加图片")}</button>)}
        {simplePicture && descriptionSaved && <p role="status" className="text-sm">{_ui("画面描述已保存。接下来可以查看生成提示词，核对本轮参考图和人物。")}</p>}
        {simplePicture && !reviewedShotSource && !extraDraft && !descriptionDraft && basis?.composition && <section aria-label={_ui("画面关系与取景")} className="space-y-1 rounded-md border p-3 text-sm">
          <h3 className="font-medium">{_ui("画面关系与取景")}</h3>
          {supportSketch && <figure className="flex items-center gap-3">
            <img className="h-24 w-28 rounded object-contain" alt={_ui("本轮双手承托构图参考")}
              src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(bookSupportSketchSvg(supportSketch))}/>
            <figcaption className="text-xs text-muted-foreground">{_ui("本轮会发送这张草图，参考双手与物件的位置。")}</figcaption>
          </figure>}
          <p>{_ui(basis.composition.receiving?.optionalPerson ? "接应动作涉及" : "本张必须画清")} · {basis.composition.visible.join("、")}</p>
          {basis.composition.relations.map(line=><p key={line}>{line}</p>)}
          <p>{_ui("出图画幅")} {ratio}{canvasLabel} · {basis.composition.shotSize} · {_ui("全画幅等效")} {basis.composition.focalLength}</p>
          <p>{basis.composition.blocking}</p>
          <p>{_ui("可变化")} · {_ui("笔触疏密、表面细纹和局部留白")}</p>
          {basis.composition.evidence.length>1 && <p className="text-xs text-muted-foreground">{_ui("本镜原文")} · {basis.composition.evidence.slice(1).join("。")}</p>}
        </section>}
        {simplePicture && !reviewedShotSource && !extraDraft && !descriptionDraft && !basis?.composition && canvasLabel && <p className="text-sm">{_ui("出图画幅")} {ratio}{canvasLabel}</p>}
        {simplePicture && !extraDraft && !descriptionDraft && frameParameters && <p className="text-xs text-muted-foreground" aria-label={_ui("生成参数")}>
          {frameParameters.sourceImageId ? _ui("参考已采用图 #{0} 的参数", [frameParameters.sourceImageId]) : _ui("按本张取景设定")}
          {" · "}{[frameParameters.stylize === undefined && frameParameters.chaos === undefined ? "原单未指定风格化和变化度" :
            _ui("风格化 {0}/1000，变化度 {1}/100", [frameParameters.stylize ?? "默认",frameParameters.chaos ?? "默认"]),
            frameParameters.raw && "Raw",frameParameters.seed !== undefined ? "Seed "+frameParameters.seed : prior?.hasReceipt && "原单未记录种子",
            frameParameters.weird !== undefined && "Weird "+frameParameters.weird,frameParameters.stop !== undefined && "Stop "+frameParameters.stop,
            frameParameters.tile && "Tile",frameParameters.styleWeight !== undefined && "SW "+frameParameters.styleWeight,
            frameParameters.imageWeight !== undefined && "IW "+frameParameters.imageWeight,
            frameParameters.characterWeight !== undefined && "OW "+frameParameters.characterWeight].filter(Boolean).join(" · ")}
          {prior?.grades?.length ? " · 本地后处理 "+prior.grades.map(step=>step.refs.map(id=>"#"+id).join("、")).join(" → ") : ""}
          {prior?.missingReferenceIds?.length ? " · 未能恢复的原单参考 "+prior.missingReferenceIds.map(id=>"#"+id).join("、") : ""}
        </p>}
        {simplePicture && !extraDraft && !descriptionDraft && !reviewedShotSource && paletteSample &&
          <p className="text-xs text-muted-foreground" aria-label={_ui("已采用的配色依据")}>{_ui("配色取自已采用的图")} #{paletteSample.imageId} · {paletteSample.title} · {paletteSample.caption}
            {basis?.adoptedStyleImageId===paletteSample.imageId && continuityImageIds.includes(paletteSample.imageId) &&
              <> · {_ui("本轮发送该图作画风参考，沿用线条、纸面质感和配色")}</>}</p>}
        {simplePicture && !extraDraft && <BookPicturePromptLink {...taskScope} basisHash={basis?.fingerprint} description={previewDescription} adjustment={intent.trim() || undefined} relatedImageIds={relatedImageIds}
          reference={reviewedShotSource ? undefined : shotReference.reference} useShotSource={Boolean(reviewedShotSource)}/>}
        <fieldset className={extraDraft ? "hidden" : "contents"} disabled={Boolean(descriptionDraft || extraDraft) || savingDescription}>
        {savedTask?.status === "unknown" && !savedTask.providerTaskId && <p role="status">{_ui(IMAGE_ORDER_RECEIPT_MISSING)}</p>}
        {sceneNotice && <p role="status">{_ui(sceneNotice)}</p>}
        {source.kind === "image" && source.shotOwner && accountId && <ShotPictureHistory currentOnly={simplePicture} storyId={storyId} accountId={accountId} chapterId={chapterId} moduleId={source.shotOwner} pictureModuleId={source.pictureModuleId} resultVersion={[savedTask?.id,savedTask?.status,readyImages.length,savedTask?.secondOrder?.status].join("/")} onChoose={url=>void run(async()=>onInsert(bookImageText(url)))} disabled={busy}/>}
        {simplePicture && savedTask?.status === "succeeded" && !savedTask.sourceChanged && candidateRelation && <p className="text-sm" aria-label={_ui("选图时核对")}>{_ui("选图时核对")} · {_ui("{0}应从画面上缘延伸到{1}，能看清相接处和物件下方的空隙。", [candidateRelation.instrument, candidateRelation.cargo])}</p>}
        {simplePicture && savedTask?.status === "succeeded" && savedTask.hasBlockingReview && !savedTask.sourceChanged && <BookFrameReviewNote scope={taskScope} task={savedTask} />}
        {savedTask?.secondOrder && <BookMjSecondOrder task={savedTask} scope={taskScope} onInsert={url=>void run(async()=>onInsert(bookImageText(url)))}/>}
        {source.kind === "image" && <PictureSourceLinks storyId={storyId} pages={pictureSourcePages(source.parts?.map(p => p.text).join("\n") ?? source.text).pages} />}
        {source.kind === "sfx" && <div className="space-y-2">
          <p className="whitespace-pre-wrap text-sm">{prompt}</p>
          <label className="block text-sm">{_ui("音效时长（秒）")}
            <input type="number" min={1} max={30} step={1} className="ml-2 w-16 rounded border p-1"
              value={effectSeconds} disabled={busy || submitted || Boolean(result)}
              onChange={event => { setEffectSeconds(event.target.value); setQuote(null); }} />
          </label>
        </div>}
        {source.kind === 'narration' && <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{_ui("按文章顺序朗读所选文字，图片和音乐不参与。每次最多5000字。")}</p>
          <div aria-label={_ui("朗读原文")} className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded border p-3 text-sm">{source.prompt ?? (source.parts ? source.parts.map(part=>part.text).join('\n\n') : source.text)}</div>
          <label className="block text-sm">
            {_ui("朗读声音")}
            <select aria-label={_ui("朗读声音")} className="mt-1 w-full rounded border bg-transparent p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={voiceGender} disabled={busy || narrationSubmitted || Boolean(result)}
              onChange={event => {
                if (lock.current || narrationSubmitted || result) return;
                const value = event.target.value;
                if (value !== "female" && value !== "male") return;
                setVoiceGender(value);
                setQuote(null);
                setError("");
              }}>
              <option value="female">{_ui(BOOK_NARRATION_VOICES.female.label)}</option>
              <option value="male">{_ui(BOOK_NARRATION_VOICES.male.label)}</option>
            </select>
          </label>
        </div>}
        {source.kind === "image" && (!simplePicture || savedTask?.status === "failed") && <label className="text-sm">
          {_ui("生成方式")}<select aria-label={_ui("图片生成方式")} className="mt-1 w-full rounded border bg-transparent p-2" value={imageProvider === "midjourney" && use302 ? "302" : legnextOnly ? "legnext" : imageProvider} disabled={busy || submitted || images.length > 0 || blockNewImage}
            onChange={event => {
              const value = event.target.value;
              const provider = value === "gpt-image" ? "gpt-image" : "midjourney";
              if (value !== "302") setShotSourceConsent("");
              if (provider !== imageProvider) setRelatedConsent([]);
              setMjGateway(value === "legnext" || value === "302" ? value : "automatic");
              setImageProvider(provider); setError("");
            }}>
            {basis?.legnextAvailable && <option value="legnext">{_ui("Legnext · Midjourney V7 · 4 张候选")}</option>}
            {(basis?.mj302Available || use302) && <option value="302">{_ui("302 · Midjourney V7 · 4 张候选")}</option>}
            <option value="midjourney">{_ui("Midjourney V7 · 自动选择供应商 · 4 张候选")}</option>
            <option value="gpt-image">{_ui("GPT Image 2 备用 · 1张图片")}</option>
          </select>
        </label>}
        {standalone && !visualBasis.isLoading && !visualBasis.isError && !blockNewImage &&
          <TextSceneIntentReview review={textReview} disabled={busy || submitted} />}
        {!simplePicture && basis?.stableShotId && !basis.separatePicture && !(savedTask?.status === "unknown" && !savedTask.providerTaskId) && <ShotScenePreparation key={basis.stableShotId} storyId={storyId} stableShotId={basis.stableShotId}
          shotNo={basis.shotNumbers[0]} adjustment={intent} disabled={busy} onReady={sceneReady} onPicturePlan={onPicturePlan} />}
        {textPicturePlan && <div className="text-xs">
          <p>{_ui("建议用 {0} 张图交代本镜", [textPicturePlan.descriptions.length])} · {_ui(textPicturePlan.reason)}</p>
          {textPicturePlan.descriptions.length > 1 && <>
            <ol className="list-decimal pl-5">{textPicturePlan.descriptions.map((text, i) => <li key={i}>{text}</li>)}</ol>
            <button type="button" className="underline" disabled={busy}
              onClick={() => void run(() => onPicturePlan!(textPicturePlan.descriptions))}>{_ui("把这几张加入本镜画面描述")}</button>
          </>}
        </div>}
        {inspectShot && <References aria-label={simplePicture ? _ui("镜头参考图") : undefined} className={simplePicture ? "space-y-2 rounded-md border p-3 text-sm" : "contents"}>
        {simplePicture && <>
          <h3 className="font-medium">{_ui("镜头参考图")}</h3>
          <div className="flex flex-wrap gap-2">
            {selectedReferencePictures.map(picture => picture && <figure key={picture.key} className="relative m-0 w-24">
              <img src={picture.url} alt={picture.label} title={picture.label} className="h-20 w-full rounded border object-contain" />
              <button type="button" aria-label={`${_ui("移除参考图")} · ${picture.label}`} disabled={referenceDisabled}
                onClick={picture.remove} className="absolute right-0 top-0 grid size-6 place-items-center rounded-bl rounded-tr bg-background/95 text-foreground shadow-sm hover:bg-muted focus-visible:ring-2 disabled:opacity-50">
                <X className="size-3.5" aria-hidden="true" />
              </button>
              <figcaption className="mt-1 break-words text-xs text-muted-foreground">{picture.label}</figcaption>
            </figure>)}
          </div>
          {basis && <BookRoundImageReference storyId={storyId} selected={roundReferences} onRemove={removeRoundReference}
            onSelect={reference => {
              setRoundReferences(current => {
                const selected = current ?? prior?.scenes ?? [];
                return selected.some(ref=>ref.imageId===reference.imageId) ? selected : [...selected,reference];
              });
              setShotSourceConsent("");
              shotReference.chooseSource("none");
            }} onImporting={setImportingReference} disabled={referenceDisabled} />}
          {tooManyScenes && <p role="status">{_ui("一轮最多使用 {0} 张场景参考图，请移除多出的图片。", [MAX_BOOK_IMAGE_BATCH])}</p>}
          {imageProvider === "midjourney" && roundReferences.some(ref => needsProviderImageCopy(ref.imageUrl)) &&
            <p className="text-xs text-muted-foreground">{_ui("生成时会把所选场景图的缩图发至 302。持有链接的人可查看缩图。")}</p>}
        </>}
        {canPickShotReference && !hasRoundReferences && basis?.sourceImage && <label className="flex items-center gap-2 rounded border p-2 text-sm">
          <input type="checkbox" checked={Boolean(reviewedShotSource)} disabled={referenceDisabled}
            onChange={e => { if (e.target.checked) setMjGateway("automatic"); setShotSourceConsent(e.target.checked ? basis.fingerprint : ""); }} />
          {(!simplePicture || !reviewedShotSource) && <img className="h-14 w-16 rounded object-contain" src={basis.sourceImage.url} alt={_ui("本镜原图")} />}
          <span>{_ui("确认参考图 #{0}，作为本镜画面依据发送给 302。提交前会核对绑定和可读性。", [basis.sourceImage.id])}</span>
        </label>}
        {canPickShotReference && !reviewedShotSource && !hasRoundReferences && (simplePicture
          ? <details><summary className="cursor-pointer text-xs text-muted-foreground">{_ui("按镜号参考")}</summary>
              <BookRenderReferencePicker model={shotReference} disabled={referenceDisabled} />
            </details>
          : <BookRenderReferencePicker model={shotReference} disabled={referenceDisabled} />)}
        {inspectShot && !basis && !basisLoading && <p className="text-sm">{_ui("图片画幅")} · {ratio}</p>}
        {unsupportedRatio && <p role="status">{_ui("GPT 图片支持 1:1、3:2 和 2:3，可在转换要求里指定比例或选择 MJ。")}</p>}
        {basis && <div className="space-y-1 text-sm">
          {basis.exposure && <p>{overridesBookExposure(previewDescription)
            ? "整体明暗按本镜的新要求"
            : `整体明暗沿用第 ${String(basis.exposure.shotNo).padStart(2,"0")} 镜 · 图片 #${basis.exposure.imageId}`}</p>}
          <p>{basis.shotNumbers.length ? _ui("视频第 {0} 镜 · {1}", [basis.shotNumbers.join("、"), ratio]) : _ui("图片画幅") + " · " + ratio}
            {basis.styleName && ` · ${basis.styleName}`}{useFilmStyleImage && basis.styleImageId && ` · ${_ui("画风参考")} #${basis.styleImageId}`}</p>
          {separateFilmStyle && omitFilmStyleImage && <button type="button" className="underline underline-offset-4"
            disabled={referenceDisabled} onClick={() => { setAllowStyleCopy(true); setOmittedFilmStyleId(0); }}>
            {_ui("重新选用画风参考")}
          </button>}
          {related.map(p => <label key={p.imageId} className="flex items-center gap-2">
            <input type="checkbox" checked={relatedImageIds.includes(p.imageId)} disabled={busy || submitted || !relatedImageIds.includes(p.imageId) && relatedImageIds.length>=3}
              onChange={e => chooseRelated(p.imageId,e.target.checked)} />
            {(!simplePicture || !relatedImageIds.includes(p.imageId)) && <img src={p.imageUrl} alt="" className="h-9 w-9 rounded object-contain" />}
            <span>{relatedLabel(p)} · #{p.imageId} · {_ui(p.needsCopy ? "本轮将缩图发至 302，持有链接的人也可查看。仅参考{0}" : "本轮仅参考{0}", [p.use.replace(/^只取/u,"")])}</span>
          </label>)}
          {earlier.length > 0 && <details><summary className="cursor-pointer">已确认画面 · 已选 {selectedEarlier.length} 张</summary>
            {earlier.map(p=><label key={p.imageId} className="flex items-center gap-2 py-1">
              <input type="checkbox" checked={continuityImageIds.includes(p.imageId)} disabled={referenceDisabled || !continuityImageIds.includes(p.imageId) && continuityImageIds.length>=6}
                onChange={e=>chooseEarlier(p.imageId,e.target.checked)} />
              <img src={p.imageUrl} alt="" className="size-9 rounded object-cover" />
              {p.sourceTitle} · #{p.imageId} · {p.use}
            </label>)}
          </details>}
          {selectedEarlier.some(p=>p.needsCopy) && <p className="text-xs text-muted-foreground">生成时会将所选已确认画面的缩图发送给服务商，持有链接的人可查看。</p>}
          {imageProvider === "midjourney" && !reviewedShotSource && portraitOptions.length > 0 &&
            (simplePicture || portraitOptions.length > 1) && <label className="flex flex-wrap items-center gap-2">
            <span>{_ui("人物参考")}</span>
            <select aria-label={_ui("选择人物参考")} className="max-w-full rounded border bg-background p-1" value={selectedPortrait?.imageId ?? ""}
              disabled={referenceDisabled} onChange={e => {
                const id = Number(e.target.value);
                if (!id) return;
                setPortraitChoice({basis:basis.fingerprint,imageId:id});
                setOmittedCharacterBasis("");
              }}>
              {!selectedPortrait && <option value="">{_ui("请选择本轮人物参考")}</option>}
              {portraitOptions.map(p => <option key={p.name + ":" + p.imageId} value={p.imageId}>{portraitLabel(p)}</option>)}
            </select>
          </label>}
          {showMjPortrait && characterPicture && <label className="flex items-center gap-2">
            <input type="checkbox" checked={useCharacterReference} disabled={referenceDisabled}
              onChange={e => setOmittedCharacterBasis(e.target.checked ? "" : basis.fingerprint)} />
            {(!simplePicture || !useCharacterReference) && <img src={characterPicture.imageUrl} alt={_ui("人物参考")} className="h-9 w-9 rounded object-contain" />}
            <span>{_ui("使用人物参考锁定形象")}{selectedPortrait ? " · " + portraitLabel(selectedPortrait) : ""}。{_ui("按人物参考报价。私有图使用本轮授权的 302 缩图，持有链接的人可查看。")}</span>
          </label>}
          {gptPortraits.map(person => <div key={person.name} className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={gptCharacterImageIds.includes(person.imageId)} disabled={referenceDisabled}
                onChange={e => {
                  const key = relatedKey(person.imageId);
                  if (e.target.checked) setGptChoices({...gptChoices, [[basis.fingerprint, person.name].join(":")]: person.imageId});
                  setOmittedGptPortraits(e.target.checked ? omittedGptPortraits.filter(v => v !== key) : [...omittedGptPortraits, key]);
                }} />
              {(!simplePicture || !gptCharacterImageIds.includes(person.imageId)) && <img src={person.imageUrl} alt="" className="size-9 rounded object-contain"/>}
              <span>{_ui("人物参考")} · {portraitLabel(person)}</span>
            </label>
            {portraitOptions.filter(p => p.name === person.name).length > 1 &&
              <select aria-label={_ui("选择人物参考") + " · " + person.name} value={person.imageId}
                className="max-w-full rounded border bg-background p-1" disabled={referenceDisabled} onChange={e => {
                  const id = Number(e.target.value);
                  setGptChoices({...gptChoices, [[basis.fingerprint, person.name].join(":")]: id});
                  setOmittedGptPortraits(omittedGptPortraits.filter(v => v !== relatedKey(id)));
                }}>
                {portraitOptions.filter(p => p.name === person.name).map(p => <option key={p.imageId} value={p.imageId}>{portraitLabel(p)}</option>)}
              </select>}
          </div>)}
          {gptPortraits.length>0 && <p className="text-xs">{_ui("勾选的人物参考随本轮发送给 GPT Image 2。私有图使用 302 缩图，持有链接的人可查看。")}</p>}
          {tooManyGptRefs && <p role="status">{_ui("GPT Image 2 一次最多接收四张参考图，请减少本轮勾选的参考图。")}</p>}
          {needsStyleCopy && <label><input type="checkbox" checked={allowStyleCopy} disabled={busy || submitted}
            onChange={e => {
              const allow = e.target.checked;
              setAllowStyleCopy(allow);
              void bookActionReceipt(storyId)(allow ? "本轮已选用画风缩图。核对画面描述后，可以点生成图片。" : "本轮已取消缩图授权。可以先改画面描述，或换一张画风参考图。",
                undefined, "style-copy:" + operation.current.editorSessionEpoch);
            }} /> {_ui("允许本轮将缩图上传至 OSS 或 302，供图片服务读取。持有链接的人也可查看缩图。")}</label>}
        </div>}
        </References>}
        {inspectShot && visualBasis.isError && <p role="alert">{visualBasis.error?.message || _ui("无法核对本镜画幅和画风，请重新打开窗口。")}</p>}
        {!simplePicture && !translating && source.kind !== "text" && source.kind !== "narration" && (
          <textarea
            aria-label={_ui("转换要求")}
            className="rounded border bg-transparent p-2"
            placeholder={_ui(source.heading && source.kind === "music" && !source.prompt ? "想用什么音乐？可以写何时进入、何时停下。" : "补充风格或氛围（可不填）")}
            value={intent}
            maxLength={800}
            disabled={busy || submitted}
            onChange={e => {
              setIntent(e.target.value);
              setQuote(null);
            }}
          />
        )}
        {source.kind === "image" && (savedTask?.status === "accepted" || savedTask?.status === "preparing") && !busy && !images.length &&
          <p role="status">{savedTask.status === "preparing" && !savedTask.providerTaskId
            ? waitSeconds * 1000 >= IMAGE_TASK_POLL_LIMIT_MS
              ? _ui("尚未取得供应商任务号，受理结果待核对。请稍后查询本次记录。")
              : _ui("正在准备图片任务，尚未取得供应商任务号。")
            : partialCount ? _ui("已取回 {0}/4 张，可以先选图。其余候选按原单继续取回。", [partialCount])
            : savedTask.error && isImageReceiptRecoveryNotice(savedTask.error) ? _ui(savedTask.error)
            : waitSeconds * 1000 < IMAGE_TASK_POLL_LIMIT_MS && shouldKeepPolling(savedTask.status, pollStartedAt.current)
            ? waitSeconds >= 30 ? _ui("已等待 {0} 秒，正在查询原任务。候选入库后会显示在这里。", [waitSeconds])
              : _ui("已受理，正在按原任务取图。可以关闭窗口，重开后会继续查询。")
            : _ui("可点击「恢复上次生成」再次查询原任务。")}</p>}
        {checkingTask && !savedTask && <p role="status">{_ui("正在核对已有图片任务…")}</p>}
        {imageSubmissionPending && (busy || !savedTask) && <p role="status">{_ui(savedTask?.providerTaskId
          ? "已收到原任务回执，可以关闭窗口，后台会继续取图。"
          : "正在提交图片任务，等待供应商回执。关闭窗口后会继续处理。")}</p>}
        {source.kind === "image" && imageTask.error && <p role="alert">{_ui("暂时无法读取图片任务，请重新打开窗口核对，避免重复生成。")}</p>}
        {protectedTask && savedTask.sourceChanged && <p>{_ui("原模块已变化；恢复的图片会保留在仓库。")}</p>}
        {protectedTask && !busy && (!visibleImages.length || partialCount > 0) && savedTask.providerTaskId && <div>
          <button onClick={() => void checkReceipt(true)}>{_ui("恢复上次生成")}</button>
        </div>}
        {savedTask?.status === "failed" && savedTask.error && !error && !busy && <p role="status">{_ui("上次生成记录")} · {_ui(
          savedTask.error === "识图服务账号鉴权失败，请联系管理员更新供应商配置。未提交图片生成。"
            ? "上次识图请求被供应商拒绝。请联系站点管理员检查供应商令牌权限和额度。" : imageFailureDescription(savedTask.error, { referenceImageIds: savedTask.referenceImageIds }) ?? savedTask.error)}</p>}
        {sceneAllowance && !result && !images.length && !submitted && !blockNewImage && <p className="text-sm">
          {_ui("分析最多 {0}，生图 {1}。", [formatComputeQuote(sceneAllowance.estimatedCny), formatComputeQuote(cost)])}</p>}
        {!simplePicture && source.kind === "image" && imageProvider === "midjourney" && !submitted && !blockNewImage && <p className="text-xs">{_ui(reviewedShotSource ? "本轮由 302 按已确认的本镜原图出图。" : use302 ? "本轮由 302 出图。" : legnextOnly ? "本轮由 Legnext 出图。" : "本轮可由 Legnext 或 302 出图。确认后按照上方所选参考图和本轮报价提交。")}</p>}
        {!result && !images.length && !submitted && !blockNewImage && (
          <button
            className={simplePicture ? "justify-self-end rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50" : undefined}
            disabled={busy || Boolean(descriptionDraft) || (standalone && !prompt && !textReview.direction) || (source.kind === "sfx" && !validSeconds) || Boolean(source.heading && source.kind === "music" && !source.prompt && !intent.trim()) || styleBlocked || tooManyGptRefs || (source.kind === "narration" && narrationSubmitted)}
            onClick={() =>
              void run(async notify => {
                await prepare();
                if (translating) {
                  setSubmitted(true);
                  const data = await translate.mutateAsync({ storyId, chapterId, moduleId: source.id,
                    targetLanguage: source.kind === "translate-en" ? "en" : "zh", expectedText: source.text });
                  setResult(data.text);
                  void utils.memoryWarehouse.forStory.invalidate({ storyId });
                  insertGenerated(data.text);
                } else if (source.kind === "text") {
                  const data = await describe.mutateAsync({
                    storyId,
                    chapterId,
                    moduleId: source.id,
                    ...(source.parts ? { moduleIds: source.parts.map(part => part.id) } : {}),
                  });
                  setResult(data.text);
                  void utils.memoryWarehouse.forStory.invalidate({ storyId });
                  insertGenerated(data.text);
                } else if (source.kind === "image") {
                  setSubmitted(true);
                  setRelatedConsent([]);
                  const previousTaskId = basis && savedTask?.status === "succeeded" ? savedTask.id : undefined;
                  const data = await image.mutateAsync({
                    storyId,
                    moduleTarget: { chapterId, moduleId: source.id, expectedText: source.text, requestId: operation.current.operationId, followReceipt: true, ...(imageProvider === "midjourney" ? {mjGateways: reviewedShotSource || use302 ? "302-only" as const : legnextOnly ? "legnext-only" as const : "legnext-and-302" as const} : {}), ...(source.prompt ? {shotPicture:true} : {}), ...(simplePicture ? {naturalFrame:true as const} : {}),
                      ...(useCharacterReference ? { useCharacterReference:true } : (showMjPortrait || inheritReferenceSelection) && !legnextOnly ? {useCharacterReference:false} : {}),
                      ...(useCharacterReference && selectedPortrait ? {characterImageId:selectedPortrait.imageId} : {}),
                      ...(gptPortraits.length ? {gptCharacterImageIds} : {}),
                      ...(reviewedShotSource ? { sourceImageId: reviewedShotSource.id } : shotReference.reference ? { reference: shotReference.reference } : {}),
                      ...(hasRoundReferences ? { sceneReferenceImageIds } : {}),
                      ...(sceneDetailImageId ? { sceneDetailImageId } : {}),
                      ...(imageProvider === "gpt-image" && supportSketch ? {gptSupportSketch:true as const} : {}),
                      ...(omitFilmStyleImage ? { omitFilmStyleImage: true as const } : {}),
                      ...(relatedImageIds.length ? {relatedImageIds} : {}),
                      ...(continuityImageIds.length ? {continuityImageIds} : {}),
                      ...(sceneAllowance ? { sceneAllowance } : {}),
                      ...(standalone && textReview.direction ? { frameDirection: textReview.direction } : {}),
                      adjustment: intent.trim() || undefined,
                      ...(basis ? { basisHash: basis.fingerprint, previousTaskId, ...(needsStyleCopy && allowStyleCopy ? { allowPublicHosting: true, copyImageId: basis.styleImageId! } : {}) } : {}) },
                    prompt: [prompt, !source.prompt && intent.trim(), !prompt && textReview.direction].filter(Boolean).join("\n"),
                    mode: "final",
                    imageProvider,
                    ...(imageProvider === "gpt-image" ? {
                      gptImageModel: "gpt-image-2" as const,
                      explicitInstruction: `根据引用的原文创作一张插图，保留原文主体。用户风格要求：${intent}`,
                    } : {}),
                    autoSelect: false,
                    costConfirmation: { accepted: true, estimatedCny: total },
                  });
                  if ("sceneFallbackNotice" in data && typeof data.sceneFallbackNotice === "string") setSceneNotice(data.sceneFallbackNotice);
                  if (data.status === "error" && (("recoveryPending" in data && data.recoveryPending) ||
                      ("pending" in data && data.pending))) {
                    if ("providerTaskId" in data && data.providerTaskId) notify("accepted", "模型已接单，正在生成候选图。");
                    else notify("unknown", "正在核对提交回执，请勿重复生成。");
                    return;
                  }
                  await utils.storyAgent.storyMaterialState.invalidate({ storyId });
                  if (data.status === "error") {
                    // A definite submit rejection is different from an accepted/unknown task.
                    const definite = !("providerTaskId" in data && data.providerTaskId) && !("submissionUncertain" in data && data.submissionUncertain);
                    const errorCode = "errorCode" in data ? data.errorCode : undefined;
                    const legacyRateLimit = data.error === "302 Midjourney submit HTTP 429";
                    const overloaded = errorCode === "overloaded" || errorCode === "cooling_down" || legacyRateLimit || /过载|拥挤/.test(data.error);
                    if (definite && overloaded) {
                      // Nothing was accepted and nothing was charged: allow retry, and offer
                      // GPT-image as an explicit (never automatic) alternative.
                      setSubmitted(false);
                      operation.current.operationId = crypto.randomUUID();
                      if (imageProvider === "midjourney") setOfferGpt(true);
                      throw new Error(legacyRateLimit
                        ? "图片生成服务当前限流，本次未取得任务号，未扣出图算力。请稍后再试，原文字已保留。"
                        : `${data.error}原文字已保留。`);
                    }
                    if (definite) {
                      setSubmitted(false);
                      operation.current.operationId = crypto.randomUUID();
                    }
                    throw new Error(data.error);
                  }
                  if (data.status === "ok") {
                    const urls =
                      "candidates" in data
                        ? data.candidates.map(c => c.imageUrl)
                        : data.imageUrl
                          ? [data.imageUrl]
                          : [];
                    setImages(urls);
                    if (urls.length && simplePicture) notify("succeeded", `${urls.length} 张候选图已生成。`);
                    if (!simplePicture && !basis && urls[0]) insertFirstImage(urls[0]);
                  } else
                    setError("任务已提交，结果可在仓库查看。请勿重复提交。");
                } else if(source.kind === "narration") {
                  setQuote(await narrationPrice.mutateAsync({storyId,chapterId,moduleId:source.id,voiceGender,...(source.heading ? {shotSpeech:true} : {}),...(source.parts ? {moduleIds:source.parts.map(part=>part.id)} : {})}));
                } else {
                  setQuote(
                    await price.mutateAsync({
                      storyId,
                      kind: source.kind === "sfx" ? "sfx" : "music",
                      ...(source.kind === "sfx" ? { soundEffectSeconds: Number(effectSeconds) } : {}),
                      targetFrame: 0,
                      scope: "book",
                      bookTarget: { chapterId, moduleId: source.id, ...(source.parts ? { moduleIds: source.parts.map(part => part.id) } : {}) },
                      intent,
                    })
                  );
                }
              }, source.kind === "image")
            }
          >
            {translating ? _ui("开始翻译并插入下方") : source.kind === "image"
              ? simplePicture ? _ui("生成 {0} 张 · {1}", [imageProvider === "gpt-image" ? 1 : 4, formatComputeQuote(total)]) : sceneAllowance ? _ui("确认生成 {0} 张 · 合计最多 {1}", [imageProvider === "gpt-image" ? 1 : 4, formatComputeQuote(total)]) :
                imageProvider === "midjourney" && basis && savedTask?.status === "succeeded" ? _ui(shotReference.reference?.use === "continuity" ? "按同一场景再生成四张（{0}）" : "按本镜画风再生成四张（{0}）", [formatComputeQuote(cost)]) : _ui("生成图片（{0}{1}）", [imageProvider === "gpt-image" ? _ui("GPT · 1张 · 预估 ") : "", formatComputeQuote(cost).replace(/算力$/, _ui("算力"))])
              : source.kind === "text"
                ? _ui("生成文字")
                : source.kind === "narration" ? _ui("查看朗读费用") : source.kind === "sfx" ? _ui("查看音效费用") : _ui("查看音乐生成费用")}
          </button>
        )}
        {!simplePicture && offerGpt && source.kind === "image" && imageProvider === "midjourney" && !busy && !submitted && images.length === 0 && (
          <div className="rounded border p-2 text-xs">
            <p>{_ui("Midjourney 当前拥挤。可改用 GPT-image 出 1 张图（预估")}{" "}{formatComputeQuote(estimatePublishingCoverFallbackCost().estimatedCny).replace(/算力$/, _ui("算力"))}{_ui("），不会自动切换。")}</p>
            <button type="button" className="mt-1 rounded border px-2 py-1"
              onClick={() => { setRelatedConsent([]); setImageProvider("gpt-image"); setOfferGpt(false); setError(""); }}>
              {_ui("改用 GPT-image")}</button>
          </div>
        )}
        {quote && !result && !submitted && (
          <button
            disabled={busy || (source.kind === "narration" && narrationSubmitted)}
            onClick={() =>
              void run(async () => {
                await prepare();
                if(source.kind === "narration") {
                  setNarrationSubmitted(true);
                  let data;
                  try {
                    data=await awaitMediaTask(await narration.mutateAsync({storyId,operation:operation.current,subtitleCueId:quote.subtitleCueId!,quoteToken:quote.quoteToken}),id=>utils.timelineMedia.mediaTaskStatus.fetch({mediaTaskId:id},{staleTime:0}));
                  } catch {
                    throw new Error(_ui("有声书生成结果尚未确认，原文已保留。请先核对任务和费用，暂勿重复提交。"));
                  }
                  if(data.status === "submission-unknown" || data.status === "pending") throw new Error(_ui("有声书生成结果尚未确认，原文已保留。请先核对任务和费用，暂勿重复提交。"));
                  if(data.status!=="candidate-ready")throw new Error(data.message);
                  const text=bookAudioText(storyId,data.candidate.assetId,"有声书","narration");
                  setResult(text);void utils.timelineMedia.audioAssetLibrary.invalidate({storyId});insertGenerated(text);return;
                }
                if (source.kind === "sfx") setSubmitted(true);
                const data = await awaitMediaTask(
                  await music.mutateAsync({
                    storyId,
                    operation: operation.current,
                    quoteToken: quote.quoteToken,
                  }),
                  id => utils.timelineMedia.mediaTaskStatus.fetch({ mediaTaskId: id }, { staleTime: 0 })
                );
                if (data.status !== "ready") throw new Error(data.message);
                const text = source.kind === "sfx" ? bookAudioText(storyId, data.assetId, "模块音效", "sfx") : bookAudioText(storyId, data.assetId, "模块配乐");
                setResult(text);
                void utils.timelineMedia.audioAssetLibrary.invalidate({
                  storyId,
                });
                insertGenerated(text);
              })
            }
          >
            {source.kind === "narration" ? _ui("确认按原文朗读") : source.kind === "sfx" ? _ui("确认生成 {0} 秒音效", [effectSeconds]) : _ui("确认生成约30秒音乐")}（{formatComputeQuote(quote.estimatedCny).replace(/算力$/, _ui("算力"))}）
          </button>
        )}
        {quote && source.kind === "narration" && ((quote as { renderContext?: string[] }).renderContext?.length ?? 0) > 0 && (
          <ul aria-label={_ui("渲染依据")} className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
            {_ui("渲染依据")}：
            {((quote as { renderContext?: string[] }).renderContext ?? []).filter(Boolean).map((line, index) => (
              <li key={`render-context-${index}`}>{line}</li>
            ))}
          </ul>
        )}
        {result &&
          (source.kind === "text" || translating ? (
            <textarea
              aria-label={_ui("生成的文字")}
              className="min-h-32 rounded border p-2"
              value={result}
              onChange={e => setResult(e.target.value)}
            />
          ) : (
            <MediaPlayer kind="audio" controls src={/\]\(([^)]+)\)/.exec(result)?.[1]} />
          ))}
        {result && (
          <button
            disabled={!result.trim() || busy}
            onClick={() =>
              void run(async () => onInsert(translating ? result : result.replace(/\s*\n\s*/g, " ")))
            }
          >
            {_ui("插入原模块后")}</button>
        )}
        {!simplePicture && basis && visibleImages.length > 0 && <p role="status" className="text-sm font-medium">{_ui("书页已取回 {0} 张候选", [visibleImages.length])}</p>}
        {source.kind==="image" && visibleImages.length>0 && !savedTask?.sourceChanged && <BookImageNextStep storyId={storyId}
          images={visibleImages.map(imageUrl=>({imageUrl,imageId:savedTask?.candidates.find(c=>c.imageUrl===imageUrl)?.imageId}))} />}
        {!simplePicture && savedTask?.status === "succeeded" && savedTask.hasBlockingReview && !savedTask.sourceChanged &&
          <BookFrameReviewNote scope={taskScope} task={savedTask} />}
        {!simplePicture && candidateGrid}
        {!simplePicture && previewImages.length > 0 && <section>
          <h3 className="text-sm font-medium">{_ui("本镜视频试图 V{0}", [basis?.previewVersion])}</h3>
          <div className="grid grid-cols-2 gap-2">{previewImages.map((candidate, index) => (
            <button key={candidate.imageId} type="button" disabled={busy}
              aria-label={_ui("插入视频候选 {0}", [index + 1])}
              onClick={() => void run(async () => onInsert(bookImageText(candidate.imageUrl)))}>
              <img src={candidate.imageUrl} alt={_ui("生成的插图")} className="w-full rounded" />
              <span>{_ui("候选 {0}", [index + 1])} · #{candidate.imageId}</span>
            </button>
          ))}</div>
        </section>}
        </fieldset>
        {busy && !submittingImage.current && <p role="status">{protectedTask ? _ui("正在查询已有图片任务，请稍候…") : _ui("正在生成，请稍候…")}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {_ui(error)}
            {submitted && !error.includes("暂勿重复提交") ? _ui(" 请先查看仓库或核实任务状态，暂勿重复提交。") : ""}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
