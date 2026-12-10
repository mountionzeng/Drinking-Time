import { needsProviderImageCopy } from "../../shared/providerImageUrl";
import type { ImageAsset } from "../../shared/imageAsset";
import type { BookFrameComposition } from "../../shared/bookFrameComposition";
import type { Task } from "./storyboardImageTask";
import { bookPropStop } from "../../shared/bookPropStop";

type Asset = Pick<ImageAsset, "id" | "imageUrl" | "parentImageId" | "status" | "availability">;

const otherPictures = /(?:本镜(?:头)?|这(?:一|个)?镜头|这个镜|同一镜头)(?:中|里|内|的|上|其他|其它|其余|后续|余下|剩余|所有|每|各|每一|几|张|幅|个|配){0,15}(?:画面|图像|图片|插图|图位|张图)|(?:其他|其它|其余|后续|余下)(?:的|几|所有|每一|张|幅|个){0,6}(?:图片|画面|图像|图位|图(?=也|都|里|中|上|沿用))/u;
const keep = /沿用|用同一|同一[捆组套批件个只把支本根辆]|同款|保持.{0,12}一致|保持不变/u;
const stop = /(?:不要|不必|不再|不用|无需|别再)(?:也|都|再|继续)?(?:沿用|使用|用|保留|参考|保持|跟随|继承|同步)/u;
const bareReference = /(?:同一|这|那)(?:捆|批|组|件|套)(?:即可|就好|就行)?[，,\s]*$/u;

function namesProp(text: string, prop: string) {
  return text.includes(prop) || (prop === "步枪" && /(?:同一捆|这捆|那捆|几支|去掉|移除|不要|[一二两三四五六七八九十\d]+[杆支把])枪/u.test(text));
}

/** Carry the explicit cross-picture clause, leaving framing and pose on the edited picture. */
function shotPropInstruction(instruction: string, prop?: string): string | false | undefined {
  const clauses = (instruction.match(/[^。！？?；;\n]+[？?]?/gu) ?? []).map(clause => clause.trim()).filter(Boolean);
  const tentative = /如果|假如|要不要|要是|试试看|试用|试着|怎么样|也许|是否|能否|[？?]|吗$/u;
  for (let index = clauses.length - 1; index >= 0; index--) {
    const sentence = clauses[index];
    const at = sentence.search(otherPictures);
    if (at < 0 || tentative.test(sentence)) continue;
    const start = Math.max(sentence.lastIndexOf("，", at), sentence.lastIndexOf(",", at)) + 1;
    const clause = sentence.slice(start).trim();
    const next = clauses[index + 1];
    const text = !keep.test(clause) && !stop.test(clause) && next && !tentative.test(next) && (keep.test(next) || stop.test(next))
      ? clause + "。" + next : clause;
    const prior = clauses[index - 1];
    if (prop) {
      const implied = bareReference.test(text) && prior && !tentative.test(prior) && namesProp(prior, prop);
      if (!namesProp(text, prop) && !implied) continue;
    } else if (/画风|风格|构图/u.test(text) && !/道具/u.test(text)) continue;
    if (stop.test(text)) {
      if (prop) return false;
      continue;
    }
    if (keep.test(text)) return text;
  }
}

function bookEditCandidate(task: Task) {
  if (task.status === "succeeded" && task.meta?.detached && task.meta.parentImageId &&
      task.shotIdentity === "book-chat:" + task.requestId && task.result?.status === "ok" && task.result.candidates?.length === 1)
    return task.result.candidates[0].imageId;
}

export function hasUnscopedBookPropRule(tasks: readonly Task[]) {
  return tasks.some(task => !task.meta?.bookChatPicture && bookEditCandidate(task) &&
    otherPictures.test(task.meta?.instruction ?? ""));
}

export function withdrawBookProp(tasks: Task[], imageId: number, instruction: string, userId: number) {
  const stop = bookPropStop(instruction);
  if (!stop || (stop.imageId !== undefined && stop.imageId !== imageId)) throw Error("请明确要撤销哪张候选图的道具沿用。");
  const matches = tasks.filter(task => bookEditCandidate(task) === imageId);
  const task = matches.length === 1 ? matches[0] : undefined;
  if (!task || !shotPropInstruction(task.meta?.instruction ?? "", stop.subject))
    throw Error("这张候选图没有对应的同镜道具沿用要求，请核对图片和道具。");
  const stops = task.bookPropStops ??= [];
  if (!stops.some(entry => !entry.subject || entry.subject === stop.subject))
    stops.push({ subject: stop.subject, instruction, userId, at: Date.now() });
  return { imageId, subject: stop.subject };
}

function available(image: Asset | undefined): image is Asset {
  return Boolean(image && image.status !== "rejected" && image.availability !== "missing" && image.imageUrl);
}

type FrameSubjects = Pick<BookFrameComposition, "receiving" | "suspended" | "props">;

export function shotPropFeedback(
  frame: FrameSubjects | undefined,
  roots: ReadonlySet<number>, tasks: readonly Task[], images: readonly Asset[], adjustment: string,
  source?: { chapterId: number; modules: ReadonlySet<string>; otherRoots: ReadonlySet<number> },
) {
  const cargo = frame?.receiving?.cargo ?? frame?.suspended?.cargo;
  const subjects = cargo ? [cargo] : frame?.props ?? [];
  if (!subjects.length || !roots.size) return;
  const byId = new Map(images.map(image => [image.id, image]));
  function belongsToShot(id: number, otherRoots?: ReadonlySet<number>) {
    const visited = new Set<number>();
    let image = byId.get(id);
    while (available(image) && !visited.has(image.id)) {
      if (otherRoots?.has(image.id)) return false;
      if (roots.has(image.id)) return true;
      visited.add(image.id);
      image = image.parentImageId ? byId.get(image.parentImageId) : undefined;
    }
    return false;
  }

  for (let index = tasks.length - 1; index >= 0; index--) {
    const task = tasks[index];
    const id = bookEditCandidate(task);
    const target = task.meta?.bookChatPicture;
    if (!id || !task.meta?.parentImageId || (source && target &&
        (target.chapterId !== source.chapterId || !source.modules.has(target.moduleId)))) continue;
    if (!belongsToShot(task.meta.parentImageId, !target ? source?.otherRoots : undefined)) continue;
    const image = byId.get(id);
    if (!available(image) || image.parentImageId !== task.meta.parentImageId) continue;
    const instruction = task.meta.instruction ?? "";
    const matches = subjects.map(prop => ({ prop, rule: shotPropInstruction(instruction, prop) }))
      .filter(match => match.rule !== undefined);
    if (!matches.length) continue;
    if (matches.length !== 1) return;
    const { prop, rule } = matches[0];
    if (!rule || task.bookPropStops?.some(entry => !entry.subject || namesProp(entry.subject, prop) || prop.includes(entry.subject)) || adjustment.split(/[，,。；;\n]/u).some(clause =>
      namesProp(clause, prop) && /换成|改为|改成|移除|去掉|不要|更换|取消|不用再|不再沿用/u.test(clause))) return;
    return {
      prop, kind: "content" as const, autoUse: "object" as const, imageId: image.id, imageUrl: image.imageUrl,
      sourceTitle: "本镜对话指定的道具", use: `只取${prop}的数量、外形和配色。${rule}。姿态与构图按当前图位`,
      needsCopy: needsProviderImageCopy(image.imageUrl),
    };
  }
}
