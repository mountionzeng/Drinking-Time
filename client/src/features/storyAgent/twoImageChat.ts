import type { ChatImageRef } from "./chatImageRefs";
import { MAX_CHAT_IMAGE_REFS } from "@shared/chatImageRefs";
import { createChatImageEditPlan } from "@shared/chatImageEditPlan";
import { parseLuminanceGradeIntent } from "@shared/luminanceGradeIntent";
import { bookExposureDirection, type BookExposure } from "@shared/bookExposure";
import type { PictureShot } from "../publishingAlbum/ShotPictureVersions";
import type { BookPortrait } from "@shared/bookCharacters";
import { isVideoImageEditRequest } from "./chatMediaAttachments";

export type BookImageEditPair = {shotNo:number; chapterId:number; moduleIds:[string,string]; instructions:[string,string]};

type ImageEditInput = { refs: ChatImageRef[]; instruction: string };
type BookBackgroundEdit = ImageEditInput & { bookPicture?: {chapterId:number; moduleId:string; expectedVersion?:number}; portraitParentId?:number; editSelectedFrame?:boolean };
export type BookCandidateOptions = { bookEdits: BookImageEditPair; singleOutput?: never } |
  { singleOutput: BookBackgroundEdit; bookEdits?: never };

type ShotSlots = readonly Pick<PictureShot,"chapterId" | "plan" | "choices">[];
export function pictureSlot(imageId:number, shots:ShotSlots) {
  const slots = shots.flatMap(shot => {
    const choice = shot.choices.find(image => image.id === imageId);
    if (!choice) return [];
    return (shot.plan ?? []).filter(slot => slot.url === choice.url || choice.sourceModuleIds?.some(
      id => id === slot.moduleId || slot.partIds?.includes(id)
    )).map(slot => ({chapterId:shot.chapterId,moduleId:slot.moduleId}));
  });
  return slots.length === 1 ? slots[0] : undefined;
}

export function requestsBookStyleMatch(words: string) {
  if (/[？?]|吗[。！!\s]*$|为什么|怎么|如何|是否|只分析|只讨论|只看图|(?:别|不要|不用|先不|暂不|不想)(?:再|重新)?(?:生成|重绘|渲染|改图|改(?:[，。！\s]|$)|(?:改|用|调).{0,8}(?:风格|画风))|(?:作为|设为|更换|停用|删除)全片画风|视频|改写/u.test(words)) return false;
  const style = "(?:美术风格|美术体系|视觉风格|画风|风格)";
  const agreed = "(?:原定|原来|之前|此前|商量|约定|定稿|确认|全片|本片)";
  return new RegExp(agreed + ".{0,16}" + style + ".{0,12}(?:差|偏|不一[致样]|不符|不对|不同)|" +
    style + ".{0,18}" + agreed + ".{0,12}(?:差|偏|不一[致样]|不符|不对|不同)|" +
    "(?:按|照|对齐|恢复|回到|改回|改成|沿用|匹配|用).{0,8}" + agreed + ".{0,12}" + style, "u").test(words);
}

export function bookStyleEdit(base: ChatImageRef, words: string, bookPicture: NonNullable<BookBackgroundEdit["bookPicture"]>,
  basis: {editStyle:{brief?: string; name?: string; reference?: {imageId:number; imageUrl:string | null}}; exposure?:BookExposure;
    continuityPictures?: {imageId:number; imageUrl:string; sourceTitle:string; use:string}[]},
  chosen: ChatImageRef[] = [], revising = false, styleOnly = false): BookBackgroundEdit | undefined {
  const {reference:style, name, brief} = basis.editStyle;
  const reference = style?.imageUrl && style.imageId !== base.imageId
    ? {imageId:style.imageId, imageUrl:style.imageUrl, label:name || "画风参考"} : undefined;
  const earlier = basis.continuityPictures ?? [];
  const refs = [base,...chosen];
  function add(ref:ChatImageRef) {
    if (refs.length < MAX_CHAT_IMAGE_REFS && !refs.some(other=>other.imageId === ref.imageId)) refs.push(ref);
  }
  if (!revising) {
    if (reference) add(reference);
    if (!chosen.length) for (const p of earlier) add({imageId:p.imageId,imageUrl:p.imageUrl,label:p.sourceTitle});
  }
  if (!brief && refs.length === 1) return;
  const directions = [words, `保留底图 #${base.imageId} 的构图、画幅、人物动作、道具位置和局部光源。`,
    styleOnly && "以本次参考图共同的配色、明暗、线条和纸张质感为准。全片美术说明只补充参考图看不清的细节。",
    ...refs.slice(1).map((ref,index) => {
      const role = styleOnly || ref.imageId === reference?.imageId ? "仅参考画风，按它的线条、色块和材质重画底图"
        : "仅参考" + (earlier.find(p=>p.imageId===ref.imageId)?.use ?? "画风和色调");
      return `图 ${index+2}（#${ref.imageId}）${role}，保留底图的场景。`;
    }),
    basis.exposure && bookExposureDirection(basis.exposure), name].filter(Boolean).join("\n");
  return {refs, bookPicture, editSelectedFrame:true,
    instruction:[directions,brief?.slice(0, Math.max(0, 1999 - directions.length))].filter(Boolean).join("\n")};
}

/** Color feedback on a selected image need not contain “改图”. */
export function isBookImageToneEdit(words: string) {
  if (/[？?]|吗[。！!\s]*$|只分析|只看图|为什么|如何|怎么|是否|要不要|会不会|(?:先不|暂不|不要|不用|别)(?:生成|改图)|视频|旁白|台词|正文/u.test(words)) return false;
  // An explicit brightness match already has its own local reference and targets.
  const grade = parseLuminanceGradeIntent(words);
  if (grade?.kind === "image" && (grade.reference || grade.targets.length)) return false;
  return words.split(/[，,。；;]/u).some(clause =>
    !/(?:不要|不用|不想|不必|别|已经|之前).{0,8}(?:压暗|提亮|调|[深浅淡暗亮冷暖])/u.test(clause) &&
    /压暗|提亮|调[亮暗深浅淡冷暖]|更[亮暗深浅淡冷暖艳]|(?:[亮暗深浅淡冷暖艳]|饱和)(?:一点|一些|点|些)|(?:降低|提高|增加|减少)(?:饱和度|对比度)/u.test(clause));
}

export function bookFrameEdit(refs:ChatImageRef[], words:string, shots:ShotSlots): BookBackgroundEdit | undefined {
  const poseEdit = /(?:改|调|换|改变|调整)(?:一下|一改|一换|成)?(?:.{0,10})(?:朝向|面向|姿势|行进方向)|(?:转身|转向|背对|面朝|面向)(?:门|屋|室内|镜头|画面)/u.test(words);
  const wantsPose = poseEdit && !/(?:别|不要|不想|不用|无需|不需要|不必|先不|不)(?:再)?(?:改|调|换|转)|保持.{0,8}(?:朝向|姿势)|[？?]|吗[。！!\s]*$|视频|台词|正文/u.test(words);
  if (refs.length===2 && wantsPose && !asksForPortraitCorrection(words)) {
    const bookPicture = pictureSlot(refs[0].imageId,shots);
    if (bookPicture) return {refs,bookPicture,editSelectedFrame:true,
      instruction:`${words.trim()}\n以附件 1（#${refs[0].imageId}）为要修改的画面，按要求调整人物和道具方向；附件 2（#${refs[1].imageId}）只提供色调和画风。保留附件 1 的人物身份、道具、环境和画幅。`};
  }
  if (refs.length !== 1 || /[？?]$|只分析|只看图|(?:正文|旁白|台词)(?:里|中)的?|改写(?:正文|旁白|台词)/u.test(words.trim()) ||
      !(wantsPose || isVideoImageEditRequest(words,true) || isBookImageToneEdit(words))) return;
  const bookPicture = pictureSlot(refs[0].imageId,shots);
  return {refs, instruction:words.trim(), bookPicture};
}

function backgroundPair(refs: ChatImageRef[], words: string) {
  if (refs.length !== 2) return;
  const plan = createChatImageEditPlan(refs, words);
  const base = plan.images.find(image => image.role === "target");
  const reference = plan.images.find(image => image.role === "reference");
  if (plan.mode !== "compose" || !base || !reference) return;
  return {base, reference, plan};
}

export function bookBackgroundEdit(refs: ChatImageRef[], words: string, shots: ShotSlots = []): BookBackgroundEdit | undefined {
  if (asksForPortraitCorrection(words)) return;
  const pair = backgroundPair(refs, words);
  if (!pair) return;
  const {base, reference, plan} = pair;
  return {
    bookPicture:pictureSlot(base.imageId, shots),
    refs: [base, reference].map(({imageId, imageUrl, label}) => ({imageId, imageUrl, label})),
    instruction: [plan.changes, base.purpose, reference.purpose, plan.preserve].join("\n"),
  };
}

export function asksForPortraitCorrection(words:string) {
  return /不是(?:同一|一个)人|(?:侧脸|这张脸|五官|长相|人物).{0,24}(?:完全没关系|不像|对不上|不符)|(?:按|按照|用).{0,16}(?:本人原照|本人面部参考图|人物原照).{0,12}(?:校正|纠正|重画|重绘)/u.test(words);
}

export function bookPortraitSources(refs:ChatImageRef[], words:string, shots:ShotSlots) {
  if (refs.length !== 2 || !asksForPortraitCorrection(words)) return;
  const pair = backgroundPair(refs,words);
  const [original,scene] = pair ? [pair.base,pair.reference] : refs;
  const bookPicture = pictureSlot(original.imageId,shots);
  if (bookPicture) return {original,scene,bookPicture};
}

export function bookPortraitEdit(sources:NonNullable<ReturnType<typeof bookPortraitSources>>, words:string,
  names:readonly string[], portraits:readonly BookPortrait[]): BookBackgroundEdit | undefined {
  const named = names.filter(name=>words.includes(name));
  const faces = portraits.filter(p=>p.source==="identity" && (named.length ? named : names).includes(p.name));
  if (faces.length !== 1) return;
  const face = faces[0];
  const look = portraits.find(p=>p.name===face.name && !p.source && p.imageId!==face.imageId);
  const {original,scene,bookPicture} = sources;
  const refs = [scene, {...face,label:face.name+"本人原照"}, ...(look ? [{...look,label:face.name+"采用的造型"}] : [])];
  if (new Set(refs.map(ref=>ref.imageId)).size !== refs.length) return;
  return {refs,bookPicture,portraitParentId:original.imageId,instruction:[
    `原要求（其中的原图指 #${original.imageId}，背景参考指 #${scene.imageId}）：${words}`,
    `实际附件图1（#${scene.imageId}）是场景画布，沿用环境、透视、建筑位置、光色及原画幅。按要求重画近景人物。`,
    `附件图2（#${face.imageId}）是${face.name}本人的面部原照。以原照为准描绘脸型、眉眼间距、颧骨、鼻口、下巴与年龄感。场景中的人不提供脸部特征。`,
    ...(look ? [`附件图3（#${look.imageId}）是已采用的${face.name}造型，用于服装、帽子及绘画风格。`] : []),
  ].join("\n")};
}

export function twoImageRenderInput(draft: ImageEditInput & {bookEdits?: BookImageEditPair; singleOutput?: ImageEditInput}, index: number, book: boolean) {
  if (book && draft.singleOutput) return draft.singleOutput;
  if (book && draft.bookEdits) {
    return {refs:[draft.refs[index]], instruction:draft.bookEdits.instructions[index]};
  }
  const ordered = book ? {refs:draft.refs,lockedBase:false} : orderTwoImageReferences(draft.refs,draft.instruction);
  return {refs:ordered.refs,instruction:twoImageInstruction(draft.instruction,index,ordered.lockedBase)};
}

const SELECTED_SHOT_REFERENCE = "当前镜头已选画面（美术参考）";

export function selectedImageFrameRole(text: string): "first" | "last" | "reference" | null {
  const match = /^(?:把这张(?:图片|图)?|将这张(?:图片|图)?|这张(?:图片|图)?|把它|将它|它)?\s*(?:设为|设置为|作为|用作|变成)\s*(首帧|尾帧|参考帧|中间参考)[。！!\s]*$/.exec(text.trim());
  return match ? match[1] === "首帧" ? "first" : match[1] === "尾帧" ? "last" : "reference" : null;
}

export function rejectsBothImageCandidates(text: string) {
  return /^(?:都不要|两张都不要|都不用|不要这两张|reject both|neither)(?:[，,。.!！\s]|$)/i.test(text.trim());
}

/** An established scene is the composition base unless the user names another base. */
export function orderTwoImageReferences(refs: readonly ChatImageRef[], instruction: string) {
  const explicitBase = /(?:第\s*[一二三123]\s*张(?:图)?|图\s*[123]).{0,12}(?:底图|基底|作为基础)|(?:use|make)\s+(?:the\s+)?(?:first|second|third)\s+(?:image|picture)\s+as\s+(?:the\s+)?base/i.test(instruction);
  const index = explicitBase ? -1 : refs.findIndex(ref => ref.label === SELECTED_SHOT_REFERENCE);
  if (index < 0) return { refs: [...refs], lockedBase: false };
  return { refs: [refs[index], ...refs.filter((_, i) => i !== index)], lockedBase: true };
}

/** Explicit replies only: ordinary conversation must never approve a purchase or adopt media. */
export function twoImageReply(text: string, state: "confirming" | "done") {
  const value = text.trim().replace(/[。.!！]+$/u, "");
  if (state === "confirming") {
    if (/^(确认|确认生成|生成|好的|可以|yes|confirm|generate)$/i.test(value))
      return { kind: "confirm" as const };
    if (/^(取消|先不|不生成|cancel|no)$/i.test(value))
      return { kind: "cancel" as const };
    return null;
  }
  if (rejectsBothImageCandidates(value) && /^(?:都不要|两张都不要|都不用|不要这两张|reject both|neither)$/i.test(value))
    return { kind: "cancel" as const };
  if (
    /^(ok|好的|可以|都要|两张都用|两张都放入|两张都加入|use both|add both)$/i.test(
      value
    )
  )
    return { kind: "adopt" as const, indices: [0, 1] };
  const english = value.match(/^(?:use|adopt|add)\s+(?:image\s*)?([12])$/i);
  if (english)
    return { kind: "adopt" as const, indices: [Number(english[1]) - 1] };
  const match = value.match(
    /^(?:(?:用|采用|选择|加入|放入|use|adopt|add)\s*)?(?:第\s*)?([12一二])\s*(?:张|幅|image)?\s*(?:放入|加入|采用|就好|即可|到镜头)?$/i
  );
  if (
    match &&
    (/(?:用|采用|选择|加入|放入|use|adopt|add|就好|即可)/i.test(value) || /^第\s*[12一二]\s*[张幅]$/.test(value))
  )
    return {
      kind: "adopt" as const,
      indices: [/[1一]/.test(match[1]) ? 0 : 1],
    };
  return null;
}

/** Each request is submitted once; failed or uncertain results are never retried automatically. */
export async function generateImageCandidates<T>(
  generate: (index: number) => Promise<T>, count: 1 | 2
) {
  const results = await Promise.allSettled(Array.from({length: count}, (_, index) => generate(index)));
  return {
    candidates: results.flatMap(result =>
      result.status === "fulfilled" ? [result.value] : []
    ),
    failures: results.filter(result => result.status === "rejected").length,
  };
}

export function twoImageInstruction(instruction: string, index: number, lockedBase = false) {
  const placement = lockedBase
    ? "图1是当前镜头的完整画面。保留画幅、主体、界面和物件之间的相对位置、比例与构图；不要擅自裁切、平移、缩放或重新布局。其他参考图用于用户指定的造型和表情；用户明确要求的动作和位置变化优先。"
    : "按用户指定的底图和参考顺序处理；未要求的主体位置和构图保持一致。";
  return `${instruction}\n\n本次只输出第 ${index + 1} 张独立成图。两张成图沿用用户指定的人物、动作和构图。如果用户分别描述了两张成图，本张采用对应的描述；如果描述了前后变化，第1张呈现开端，第2张呈现后续状态。${placement}不要拼贴或分格。`;
}

/** Count requested outputs, not the number of reference images in the sentence. */
export function asksForTwoImageOutputs(text: string) {
  return !/(?:不要|不想|先别|不用|暂不|别)\s*(?:再|重新)?(?:生成|出|画|渲染|做)|(?:do not|don't)\s+(?:generate|draw|make)/iu.test(text)
    && /(?:生成|重出|再出|出图|出|画|重绘|渲染|制作|做|给我)\s*(?:新的?|另外|独立的?|出|成|这|那|各)?\s*[两二2]\s*[张幅]|(?:generate|render|make|draw)\s+(?:two|2)\s+(?:new\s+)?(?:images?|pictures?|variants?)/iu.test(text);
}
