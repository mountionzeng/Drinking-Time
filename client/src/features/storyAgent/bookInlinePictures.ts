import { inlineChatParts } from "@shared/inlineChatImages";
import { MAX_CHAT_IMAGE_REFS, type ChatImageRef } from "@shared/chatImageRefs";
import { parseColorTransferIntent } from "@shared/colorTransferIntent";
import { displayedBookFrame } from "../publishingAlbum/bookVideoFrames";
import { locateBookImage } from "../publishingAlbum/bookPictureNavigation";
import { matchesBookOrdinal } from "../publishingAlbum/bookPictureChatCue";
import type { PictureShot } from "../publishingAlbum/ShotPictureVersions";

const number = "[0-9零一二两三四五六七八九十百]+";
const tag = "(?:(?:图片\\s*)?#\\s*[1-9]\\d*|第\\s*" + number + "\\s*[张幅]|图\\s*" + number + ")";
const shotName = new RegExp("(?:第\\s*)?(" + number + ")\\s*镜(?:头)?", "u");
const action = "(?:修改|调整|重绘|重画|统一|对齐|改|调)";
const style = /画风|风格|笔触|画法|美术/u;
const targetBefore = new RegExp(action + "(?:一下|一改)?\\s*(?:图片|图像)?\\s*(" + tag + ")", "u");
const targetAfter = new RegExp("(" + tag + ")\\s*(?:图片|图像|图)?\\s*(?:(?:是|作为|用作|作)?(?:待改图|底图)|(?:要|需要|重新|的画风|的风格)\\s*" + action + "|(?:的?(?:风格|画风)|(?:和|跟)(?:其他|另外|其余)).{0,15}(?:不匹配|不一致|不搭|偏|不同)|(?:改成|换成))", "u");
const object = new RegExp("(?:把|将)\\s*(" + tag + ")\\s*(?:图|的)?[^#，,。；;]{0,12}" + action, "u");
const peerCount = /(?:其他|其它|其余|另外|剩下|剩余)(?:的)?\s*([一二两三四1-4]?)\s*[张幅图]/u;
const placeVerb = "(?:放(?:入|进|回|在|到)|插入|采用到|用在)";
const place = new RegExp(placeVerb + "\\s*(?:咱们的|我们的|当前|这篇|这份|本镜|这张|到|的|\\s)*(?:书稿|正文|文章|文中|这篇书)|确认采用|采用这张|就用这张", "u");
const destination = new RegExp(placeVerb + "\\s*(?:第\\s*)?(" + number + ")\\s*镜(?:头)?\\s*的?\\s*第\\s*(" + number + ")\\s*[张幅]", "u");
const indirect = /怎么|如何|是否|要不要|为什么|[？?]|吗\s*$/u;
const negatedAction = /(?:先不|暂不|不想|别|不要|不用|无需|不需要)\s*(?:再|重新)?\s*(?:改|调|重画|重绘|放|采用|插入|生成)/u;
const approved = /满意|认可|喜欢|确认用/u;

type Plan = {
  adopt?: { ref: ChatImageRef; shot: string; picture: string; inferredSlot?: {chapterId:number; moduleId:string} };
  edit?: { refs: ChatImageRef[]; slot: {chapterId: number; moduleId: string}; style: boolean; keepDrawing?: boolean; words: string };
  error?: string;
};

export function bookInlineWords(text: string) {
  return inlineChatParts(text).map(p => p.imageId ? "" : p.text).join("").trim();
}

export function bookMentionText(raw: string) {
  return inlineChatParts(raw).map(p => p.imageId ? " #" + p.imageId + " " : p.text).join("").trim();
}

function keepBookDrawing(text: string) {
  if (!style.test(text) || indirect.test(text) || /只(?:分析|讨论|看看)|先不做|暂不(?:做|改)|(?:不要|不用|先不|别)(?:再)?(?:改|调|统一|对齐).{0,8}(?:风格|画风)|(?:调用|使用|用)\s*(?:GPT|MJ|AI)|重新渲染/iu.test(text)) return false;
  if (!/(?:靠齐|看齐|对齐|匹配|统一|只改|只调|调成|改成|跟.{0,12}一致|参考.{0,16}(?:笔触|风格|画风))/u.test(text)) return false;
  const keep=/(?:内容|构图|画面元素)[^，。；]{0,9}(?:满意|认可|不变|不动)|(?:保留|锁定|保持|不要改动?)[^，。；]{0,18}(?:原图|构图|位置|内容)|只(?:改|调|统一)[^，。；]{0,16}(?:画风|绘画风格|风格|笔触)/u;
  const changes=text.replace(/(?:不(?:要|用|再)?|别)(?:再)?(?:移动|增加|添加|改变|更换|修改|改动)/gu,"保留");
  return keep.test(text) && !/(?:不满意|不认可|增加|添加|去掉|去除|删掉|移走|移到|换掉|转身|换背景|(?:将|把)[^，。；]{1,12}(?:移|换成|替换|缩小|放大)|(?:移动|改变|修改|调整).{0,6}(?:站位|姿势|朝向|动作|构图|道具位置))/u.test(changes);
}

export function bookInlinePicturePlan(raw: string, selected: readonly ChatImageRef[], shots: readonly PictureShot[], focused?: ChatImageRef): Plan | undefined {
  const text = bookMentionText(raw);
  const clauses = text.split(/[。，,；;！!\n]/u).map(c => c.trim()).filter(Boolean);
  const actionable = clauses.filter(c => !indirect.test(c) && !negatedAction.test(c));
  const placement = actionable.find(c => place.test(c) || destination.test(c));
  const keepDrawing=keepBookDrawing(text);
  const editText = actionable.filter(c => c !== placement && (keepDrawing || !approved.test(c))).join("，");
  const peers = peerCount.exec(editText);
  const namedTarget = targetBefore.exec(editText)?.[1] ?? object.exec(editText)?.[1] ?? targetAfter.exec(editText)?.[1];
  const hasEdit = keepDrawing || !!namedTarget || /改图|重新改|调整|修改|重绘|重画|改成|改一下|统一.*(?:画风|风格)/u.test(editText);
  const wantsEdit = hasEdit && (keepDrawing || !parseColorTransferIntent(editText)) && (/参考|根据|按照/u.test(editText) || !!peers || style.test(editText));
  if (!placement && !wantsEdit) return;
  const result: Plan = {};
  const shotTag = shotName.exec(editText)?.[1] ?? (!placement ? shotName.exec(text)?.[1] : undefined);
  const numberAt = (index:number) => shots[index].sourceShotNo ?? index+1;
  const index = shotTag ? shots.findIndex((_, i) => matchesBookOrdinal(shotTag, numberAt(i))) : -1;
  if (shotTag && index < 0) return {error:"当前书稿找不到指定的镜头。"};
  const shot = shots[index];
  const slots = shot?.plan ?? [];
  const located = selected.map(ref => ({ref, at:locateBookImage(shots, ref.imageId)}));

  function forSlot(owner: PictureShot, slot: typeof slots[number], requested = located): ChatImageRef | undefined {
    const choices = requested.filter(({at}) => at?.moduleId === slot.moduleId && at.chapterId === owner.chapterId);
    if (choices.length) return choices.length === 1 ? choices[0].ref : undefined;
    const {displayed} = displayedBookFrame(owner, slot.partIds ?? [slot.moduleId], slot.url);
    if (displayed) return {imageId:displayed.id, imageUrl:displayed.url, label:"第 " + slot.number + " 张"};
  }
  function resolve(label?: string, useShot = true) {
    if (!label) return selected.length === 1 ? selected[0] : undefined;
    if (label.includes("#")) {
      const imageId=Number(label.split("#")[1].trim());
      const chosen=selected.find(ref=>ref.imageId===imageId);
      if (chosen || !keepDrawing) return chosen;
      const image=shots.flatMap(row=>row.choices).find(row=>row.id===imageId);
      return image && {imageId,imageUrl:image.url,label:"#"+imageId};
    }
    const n = label.match(new RegExp(number, "u"))?.[0];
    if (!n) return;
    if (shot && useShot) {
      const matches = slots.filter(p => matchesBookOrdinal(n, p.number));
      return matches.length === 1 ? forSlot(shot,matches[0]) : undefined;
    }
    return selected.find((_, i) => matchesBookOrdinal(n, i + 1));
  }

  if (placement) {
    const dest = destination.exec(placement);
    const words = dest ? placement.replace(dest[0], "") : placement;
    const direct = words.match(new RegExp(tag, "gu"));
    const mentions = direct?.length ? direct : actionable.filter(c => approved.test(c)).flatMap(c => c.match(new RegExp(tag, "gu")) ?? []);
    if (new Set(mentions).size > 1) return {error:"请指定这次要放进文章的一张图。"};
    const source = mentions[0];
    const ref = resolve(source, false);
    if (!ref) return {error:"请在“放进文章”旁点选要采用的那张图片。"};
    const at = locateBookImage(shots, ref.imageId);
    if (!dest && !at) return {error:"请指定要放入的镜头和图位，例如“放进第 07 镜第 3 张”。"};
    result.adopt = {ref, shot:dest?.[1] ?? String(numberAt(at!.shotNo-1)), picture:dest?.[2] ?? String(at!.number),
      ...(!dest && at && {inferredSlot:{chapterId:at.chapterId,moduleId:at.moduleId}})};
  }

  if (wantsEdit) {
    if (!keepDrawing && (!selected.length && !shot || !namedTarget && selected.length <= 1 && !peers)) return placement ? result : undefined;
    const acceptedIds = keepDrawing ? clauses.filter(c=>/(?:内容|构图)/u.test(c) && approved.test(c)).flatMap(c=>c.match(/#\s*\d+/gu) ?? []) : [];
    const base = resolve(namedTarget ?? (acceptedIds.length===1 ? acceptedIds[0] : undefined)) ??
      (keepDrawing && !namedTarget && !acceptedIds.length ? focused : undefined);
    if (!base) return {error:"请写明要改哪一张。可以在“只改”后面点选待改图。"};
    const at = locateBookImage(shots, base.imageId);
    if (!at || shot && at.shotNo !== index + 1) return {error:"待改图未定位到这个镜头，请重新点选。"};
    let refs = selected.filter(ref => ref.imageId !== base.imageId);
    if (keepDrawing) {
      for (const label of editText.match(/#\s*\d+/gu) ?? []) {
        const ref=resolve(label);
        if (!ref) return {error:"当前书稿找不到图片 "+label+"，请重新点选。"};
        if (ref.imageId!==base.imageId && !refs.some(r=>r.imageId===ref.imageId)) refs.push(ref);
      }
    }
    const peerShot = shot ?? (keepDrawing && (!refs.length || peers?.[1] && !matchesBookOrdinal(peers[1],refs.length)) ? shots[at.shotNo-1] : undefined);
    if (peers && peerShot) {
      const other = (peerShot.plan ?? []).filter(slot => slot.moduleId !== at.moduleId);
      const requested=keepDrawing ? refs.map(ref=>({ref,at:locateBookImage(shots,ref.imageId)})) : located;
      const matched = other.map(slot=>forSlot(peerShot,slot,requested));
      if (matched.some(p => !p) || peers[1] && !matchesBookOrdinal(peers[1], other.length))
        return {error:"同镜参考图的数量或版本还不明确，请点选要参考的缩略图。"};
      if (keepDrawing && refs.some(ref=>!matched.some(otherRef=>otherRef?.imageId===ref.imageId)))
        return {error:"指定的参考图和同镜其余图位有冲突，请核对参考图。"};
      refs = matched.filter((p): p is ChatImageRef => !!p);
    }
    if (peers?.[1] && !matchesBookOrdinal(peers[1], refs.length))
      return {error:"请补齐提到的参考图，或指定镜头。"};
    if (!refs.length) return peers ? {error:"请点选参考图。"} : placement ? result : undefined;
    const distinct = [base, ...new Map(refs.map(ref => [ref.imageId, ref])).values()];
    if (distinct.length > MAX_CHAT_IMAGE_REFS) return {error:"一次可用一张待改图和最多三张参考图。"};
    // Book slots and the clicked order can both differ from the supplier's base-first
    // attachment order. Resolve picture mentions before composing its instruction.
    const editWords = clauses.filter(c => c !== placement && !approved.test(c)).join("，");
    const ordinal = new RegExp("(?:第\\s*" + number + "\\s*[张幅]|(?<!构)图\\s*" + number + ")(?=\\s*(?:$|[，。、,；;！!]|图片|图像|图(?!\\d)|画面|的|作|用|为|和|跟|与|仅|只|来|要|需|改|重|保留|方形|构图|画风|风格|色|光|笔触))", "gu");
    const words = editWords.replace(ordinal, label => {
      const ref = resolve(label);
      return ref && distinct.some(item => item.imageId === ref.imageId) ? "图片 #" + ref.imageId : label;
    });
    result.edit = {refs:distinct, slot:{chapterId:at.chapterId,moduleId:at.moduleId}, style:style.test(editText), ...(keepDrawing && {keepDrawing:true}), words};
  }
  return result;
}
