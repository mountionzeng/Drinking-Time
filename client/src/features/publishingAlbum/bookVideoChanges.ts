import type { ChatMessage } from "../storyAgent/types";
import { mergeBookBeatNotes } from "@shared/warehouseVideoSequence";

type Part = 0 | 1 | 2;
type Notes = [string | null, string | null];

/** One message can request a local colour match followed by a change of motion. */
export function bookToneThenMotion(text: string) {
  const request = text.split(/(?:我们想到|咱们想到|最方便的操作|我希望系统|对话框会识别)/u, 1)[0].trim();
  if (/[?？]|(?:能不能|要不要|先别|先不要|暂不|只讨论|只看报价|(?:别|不用|不要|不想)(?:把|调|改|匹配|统一))/u.test(request)) return;
  const steps = /^([\s\S]+?)(?:然后|接着|第二[步部]|[，,。；;]\s*再(?=让|把|将|改))\s*[，,：:]?\s*([\s\S]+)$/u.exec(request);
  if (!steps) return;
  const [,tone,action] = steps;
  const last = /(?:最后|后面|后段|后半段|第二|第\s*2|这张|这幅)/u;
  const previous = /(?:前面|前段|前半段|前一|上一|第一|第\s*1|开场)/u;
  const instruction = tone.split(/[，,。；;]/u).filter(Boolean).at(-1)?.trim() ?? "";
  const target = last.exec(instruction), reference = previous.exec(instruction);
  const refersBack = /(?:跟|和|向|按|参考|照着|对齐|匹配|调成|调到)(?:照|着)?\s*(?:第\s*1|第一|前面|前段|前半段|前一|上一|开场)/u.test(instruction);
  const targetAfterReference = /(?:按|参考|照着)(?:照|着)?(?:前|上|开场|第一|第\s*1).*(?:调|改|统一).*(?:后|最后|第二|第\s*2|这张)/u.test(instruction);
  if (!reference || !(target && target.index < reference.index && refersBack || targetAfterReference ||
        !target && refersBack && /(?:第一[步部]|先)/u.test(tone)) || !/(?:颜色|色调|配色|色彩|调色)/u.test(tone) ||
      !/(?:一样|一致|相同|统一|对齐|匹配|调成|调到|照着|参考)/u.test(tone) ||
      !/(?:走|进|退|抬|跑|转|移动|镜头|机位|动作|举|落|迈|停|推|拉)/u.test(action)) return;
  let motion = action.replace(/^(?:最后|后半段|后段)[，,\s]*/u,"").trim();
  if (/(?:进|入).{0,8}(?:门|屋|室内)/u.test(motion) &&
      /(?:而不是|不是要|不要|别)(?:从|往|向|再)?.{0,12}(?:退出来|退出|倒退|退回|走出)/u.test(motion)) {
    motion = motion.replace(/[，,]?\s*(?:而不是|不是要|不要|别)[^，,。；;]{0,30}(?:退出来|退出去|退出|倒退|退回|走出来|走出)[^，,。；;]*/u,"")
      .replace(/[。；;\s]+$/u,"") + "，人物面朝屋里向前迈步，背影沿门洞向纵深变小，最后一人跨过门槛消失在屋内，结尾门口空下来";
  }
  return {tone:tone.trim(),motion};
}
export function selectedBookVideoSource(message: ChatMessage) {
  if (message.role !== "assistant") return;
  const match =
    /^book-selected-video:((?:[1-9]\d*:){1,4}[1-9]\d*):(?:(book:[1-9]\d*:[a-f0-9]{32}):|book-production:)/u.exec(
      message.id
    );
  return match ? { imageIds: match[1].split(":").map(Number), stableShotId: match[2] } : undefined;
}
export type BookVideoCard = {
  root: string;
  id: string;
  source: NonNullable<ReturnType<typeof selectedBookVideoSource>>;
  directions: Notes;
  part: Part;
  dirty: Part;
  base?: number;
  turnId?: string;
  tone?: {reference:number;target:number;result:number};
};
const first = /前半段|前段|第一段|第\s*1\s*段|开场段/u;
const second = /后半段|后段|第二段|第\s*2\s*段|结尾段/u;
const unchanged = /(?:不动|不改|不要改|先别改|不变|保留|沿用|保持原样)/u;
const notePrefix =
  /^(?:第?\s*\d+\s*镜[的\s]*)?(?:只|仅)?(?:前半段|后半段|前段|后段|第[一二12]段|两段都|整镜)?(?:的(?:要求|动作))?[：:\s]*(?:请|帮我)?(?:改为|改成|换成|修改为|调整为|改一下)?[：:\s]*/u;
export function bookVideoChange(text: string, following?: Part) {
  const words = text.trim();
  if (
    !words ||
    /[？?]|(?:吗|么)[。！!]?$/u.test(words) ||
    /图像|图片|换图|文稿|正文|书稿|台词|字幕|下一镜|下一张|多少钱|报价|播放|时长|切点|怎么(?:改|做|操作)|如何/u.test(
      words
    )
  )
    return;
  const clauses = words
    .replace(/(保留|不变|不动|不要改|不改)(?=(?:前|后)半段)/gu, "$1，")
    .split(/[，,。；;\n]/u)
    .map(s => s.trim())
    .filter(Boolean);
  const kept = clauses.filter(s => unchanged.test(s) && (first.test(s) || second.test(s)));
  const keptField = kept.find(s => /人物|动作|机位|镜头|结尾|运镜/u.test(s));
  const edits = clauses.filter(s => !kept.includes(s));
  const changed = edits.join("，");
  if (
    !changed ||
    /不要改|先别改|暂不修改/u.test(changed) ||
    /^(?:渲染|确认|采用|支付|报价|取消|不用了)$/u.test(changed)
  )
    return;
  const a = first.test(changed),
    b = second.test(changed);
  const both = (a && b) || /整镜|整段视频|两段都/u.test(changed);
  let part = following;
  if (both) part = 0;
  else if (a) part = 1;
  else if (b) part = 2;
  else if (keptField) part = first.test(keptField) ? 1 : 2;
  else if (kept.some(s => first.test(s))) part = 2;
  else if (kept.some(s => second.test(s))) part = 1;
  if (part === undefined && /最后|结尾|收尾/u.test(changed)) part = 2;
  if (
    part === undefined &&
    /(?:这(?:版|个|段)视频|本镜视频).{0,12}(?:改|调|换)|我(?:改主意|后悔)了/u.test(changed)
  )
    part = 0;
  if (
    part === undefined &&
    /我希望|我想|调整|改成|改为/u.test(changed) &&
    /人物|演员|战士|镜头|机位|摄影机|运镜|动作|朝向/u.test(changed)
  )
    part = 0;
  if (
    part === undefined ||
    (!a &&
      !b &&
      !both &&
      !kept.length &&
      !/改成|改为|改一下|换成|调整|补充|再加|还是|我希望|我想|改主意|后悔|结尾|收尾|镜头|机位|摄影机|最后|停留|停[一二两三四五六七八九十半\d.]+秒/u.test(
        changed
      ))
  )
    return;
  if (a && b && !/两段都/u.test(changed)) {
    const groups: [string[], string[]] = [[], []];
    let index: 0 | 1 | undefined;
    for (const clause of edits) {
      if (first.test(clause) && second.test(clause)) return;
      if (first.test(clause)) index = 0;
      if (second.test(clause)) index = 1;
      const note = clause.replace(notePrefix, "").trim();
      if (index !== undefined && note) groups[index].push(note);
    }
    if (!groups.every(group => group.length)) return;
    return { part, notes: [groups[0].join("，"), groups[1].join("，")] as Notes };
  }
  const note = changed
    .replace(notePrefix, "")
    .replace(/^(?:我(?:后悔|改主意)了|不对)[，,]*/u, "")
    .trim();
  if (
    !note ||
    !/[\p{L}]/u.test(note) ||
    /^(?:渲染|确认|重做|不用了|取消|我?满意了?|可以了|很好|不错)$/u.test(note)
  )
    return;
  return { part, notes: [part === 2 ? null : note, part === 1 ? null : note] as Notes };
}
const editId = /^book-video-edit:([^:]+):([012]):([012]):(\d+):([a-f0-9-]{36})$/u;
const toneEditId = /^book-video-edit:([^:]+):tone:(book:\d+:[0-9a-f]{32}):(\d+):(\d+):(\d+):(\d+):([a-f0-9-]{36})$/u;

export function bookToneEditReplyId(root:string, shot:string, reference:number, target:number, result:number, base:number|undefined, userId:string) {
  return ["book-video-edit",root,"tone",shot,reference,target,result,base ?? 0,userId.split(":").at(-1)].join(":");
}
export function bookVideoCards(messages: readonly ChatMessage[]) {
  const byId = new Map<string, BookVideoCard>(),
    latest = new Map<string, BookVideoCard>();
  const rootsBySelection = new Map<string, string>();
  const latestMessage = new Map<string, string>();
  const users = new Map(messages.filter(row => row.role === "user").map(row => [row.id, row.content]));
  for (const message of messages) {
    const source = selectedBookVideoSource(message);
    if (source) {
      const root = message.id.split(":").at(-1)!;
      const key =
        source.stableShotId && [source.stableShotId, ...[...source.imageIds].sort((a, b) => a - b)].join(":");
      const previousRoot = key && rootsBySelection.get(key);
      const previous = previousRoot ? latest.get(previousRoot) : undefined;
      if (previous?.turnId) {
        byId.set(message.id, previous);
        latestMessage.set(previous.root, message.id);
        continue;
      }
      if (key) rootsBySelection.set(key, root);
      const card: BookVideoCard = {
        root,
        source,
        id: message.id,
        directions: [null, null],
        part: 0,
        dirty: 0,
      };
      latest.set(root, card);
      byId.set(card.id, card);
      latestMessage.set(root, message.id);
      continue;
    }
    const toneMatch = message.role === "assistant" && toneEditId.exec(message.id);
    if (toneMatch) {
      const [,root,stableShotId,ref,target,result,base,turnId] = toneMatch;
      const change = bookToneThenMotion(users.get("book-production:"+turnId) ?? "");
      if (!change) continue;
      const prior = latest.get(root);
      const reference = Number(ref), graded = Number(result);
      const source = {stableShotId,imageIds:[reference,graded]};
      const directions:Notes = [prior?.directions[0] ?? null,mergeBookBeatNotes(prior?.directions[1] ?? null,change.motion)];
      const card:BookVideoCard = {id:message.id,root,source,directions,part:2,dirty:prior?.turnId && !Number(base) && prior.dirty!==2 ? 0 : 2,
        base:Number(base) || undefined, turnId, tone:{reference,target:Number(target),result:graded}};
      rootsBySelection.set([stableShotId,...[reference,graded].sort((a,b)=>a-b)].join(":"),root);
      byId.set(card.id,card);
      latest.set(root,card);
      latestMessage.set(root,card.id);
      continue;
    }
    const match = message.role === "assistant" && editId.exec(message.id);
    if (!match) continue;
    const [, root, partString, dirtyString, base, turnId] = match;
    const prior = latest.get(root),
      text = users.get("book-production:" + turnId);
    if (!prior || !text) continue;
    const part = Number(partString) as Part,
      dirty = Number(dirtyString) as Part;
    const change = bookVideoChange(text, part);
    if (!change) continue;
    const directions: Notes = [...prior.directions];
    for (const index of [0, 1] as const) {
      const note = change.notes[index];
      if (note) directions[index] = mergeBookBeatNotes(directions[index], note);
    }
    const card = {
      root,
      id: message.id,
      source: prior.source,
      tone: prior.tone,
      part,
      dirty,
      base: Number(base) || undefined,
      turnId,
      directions,
    };
    latest.set(root, card);
    byId.set(card.id, card);
    latestMessage.set(root, message.id);
  }
  return { byId, latest, latestMessage };
}

export function bookChangeReplyId(
  card: BookVideoCard,
  part: Part,
  completedId: number | undefined,
  userId: string
) {
  const dirty = card.turnId && !completedId && card.dirty !== part ? 0 : part;
  return [
    "book-video-edit",
    card.root,
    part,
    dirty,
    completedId ?? card.base ?? 0,
    userId.split(":").at(-1),
  ].join(":");
}
