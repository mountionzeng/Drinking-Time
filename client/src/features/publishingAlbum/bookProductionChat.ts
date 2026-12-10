import { storySpineStore } from "@/features/storyAgent/spine/storySpine";
import type { ChatMessage } from "@/features/storyAgent/types";
import { useBookModuleActions } from "./bookModuleActions";

export const prepareBookShotPictureEvent = "dt:prepare-book-shot-picture";

/** Only the mounted editor can resume a production question for its own shot. */
type ProductionQuestion = {
  storyId: number;
  scope: string;
  current(): boolean;
  answer(value: string): Promise<string>;
  frame?: { shotNo: number; sourceKey: string; choices?: "join" | "stills" };
};
let pending: ProductionQuestion | undefined;
let answering = false;
let nextQuestion: ChatMessage | undefined;
let activeFrameProgress: string | undefined;
export function visibleBookProductionMessage(message: ChatMessage) {
  return !message.id.startsWith("book-frame-progress:") || message.id === activeFrameProgress;
}
type RecordedTurn = {storyId:number; user:ChatMessage; reply:ChatMessage; claimed?: boolean};
export function listenForProductionTurns(storyId:number|null, save:(turn:RecordedTurn)=>void) {
  const receive=(event:Event)=>{
    const detail=(event as CustomEvent<RecordedTurn>).detail;
    if (!detail || detail.claimed || detail.storyId!==storyId) return;
    detail.claimed=true;save(detail);
  };
  window.addEventListener("dt:book-production-turn",receive);
  return ()=>window.removeEventListener("dt:book-production-turn",receive);
}
function record(storyId:number,user:ChatMessage,reply:ChatMessage) {
  window.dispatchEvent(new CustomEvent<RecordedTurn>("dt:book-production-turn",{detail:{storyId,user,reply}}));
}

function message(role: ChatMessage["role"], content: string): ChatMessage {
  return { id: "book-production:" + crypto.randomUUID(), role, content, timestamp: Date.now() };
}

/** Capture the workspace before saving. A receipt never consumes the author's next chat message. */
export function bookActionReceipt(storyId: number) {
  const { activeStoryId, accountId, storyScopeEpoch } = storySpineStore.getState();
  const current = () => {
    const now = storySpineStore.getState();
    return accountId && activeStoryId === storyId && now.activeStoryId === storyId &&
      now.accountId === accountId && now.storyScopeEpoch === storyScopeEpoch;
  };
  return async (content: string, review?: () => Promise<{ reply: string } | null>, actionId?: string) => {
    if (!current()) return;
    const row = { ...message("assistant", content), interfaceAction: true as const };
    if (actionId) row.id = "book-action:" + storyId + ":" + actionId;
    const { messages, setMessages } = storySpineStore.getState();
    if (messages.some(item => item.id === row.id && (item.content === content || item.content.startsWith(content + "\n\n")))) return;
    if (pending?.storyId === storyId) clearProductionQuestion();
    setMessages(rows => [...rows.filter(item => item.id !== row.id), row]);
    if (!review) return;
    try {
      const next = await review();
      if (next && current()) setMessages(rows => rows.map(item => item.id === row.id && item.content === content
        ? {...item, content: content + "\n\n" + next.reply} : item));
    } catch { /* The saved action remains visible even when the suggestions are unavailable. */ }
  };
}
export function clearProductionQuestion(scope?: string) {
  if (scope === undefined || pending?.scope === scope) pending = undefined;
}
export function recordBookProductionTurn(storyId: number, action: string, prompt: string, replyId?: string | ((userId:string)=>string), photoUrl?: string) {
  const user = message("user", action);
  const reply = message("assistant", prompt);
  if (photoUrl) reply.photoUrl = photoUrl;
  if (replyId) reply.id = typeof replyId==="string" ? replyId : replyId(user.id);
  storySpineStore.getState().setMessages(rows => [...rows, user, reply]);
  record(storyId, user, reply);
}
export function askProductionQuestion(question: ProductionQuestion, prompt: string, action: string) {
  if (!question.current()) return;
  pending = question;
  const frameId = question.frame && ["book-frame", question.frame.shotNo, question.frame.sourceKey, crypto.randomUUID(), question.frame.choices ?? ""].join("|");
  if (answering) {
    const reply = message("assistant", prompt);
    if (frameId) reply.id = frameId;
    nextQuestion = reply;
    storySpineStore.getState().setMessages(rows => [...rows, reply]);
  } else recordBookProductionTurn(question.storyId, action, prompt, frameId);
}
export function videoFrameOrdinal(text: string) {
  return /^(?:用|选)?第?\s*([\d一二三四五六七八九十百零两]+)\s*(?:张|幅)?[。！!]?$/u.exec(text.trim())?.[1].replace("两","二");
}
const firstFrameChoice = { label: "直接从本镜第一张开始", value: "1" };
const joinFrameChoice = { label: "先看上一镜尾帧接本镜开场（推荐）", value: "join" };

export function bookVideoFrameChoices(messageId?: string) {
  const mode = messageId?.startsWith("book-frame|") && messageId.split("|")[4];
  return mode === "join" ? [joinFrameChoice, firstFrameChoice] : mode === "stills"
    ? [firstFrameChoice, { label: "从本镜第二张开始", value: "2" }] : [];
}

export async function answerProductionQuestion(storyId: number | null, text: string) {
  const spine = storySpineStore.getState();
  let question = pending;
  // The conversation keeps its client message IDs across reloads. Only resume the latest unanswered frame picker.
  const latest = spine.messages.findLast(visibleBookProductionMessage);
  const lastAction = latest?.id.startsWith("book-frame-progress:") ? spine.messages.at(-2) : latest;
  if (answering && spine.activeStoryId === storyId && lastAction?.role === "user" &&
      lastAction.id.startsWith("book-production:") && lastAction.content === text) return true;
  const frame = latest?.role === "assistant" && latest.id.startsWith("book-frame|") ? latest.id.split("|") : undefined;
  const choices = bookVideoFrameChoices(latest?.id);
  const choice = choices.find(option => option.label === text.trim())?.value;
  const ordinal = frame && (choice ?? videoFrameOrdinal(text));
  if (choices.length && question?.frame?.choices && !ordinal && !/^(?:取消|算了|稍后|先不做)[。！!\s]*$/u.test(text.trim())) {
    pending = undefined;
    return false;
  }
  if (!question && frame && ordinal && storyId && spine.activeStoryId === storyId) {
    const editor = useBookModuleActions.getState().session;
    question = { storyId, scope: editor?.scope ?? "", current: () => useBookModuleActions.getState().session === editor, answer: async () => {
      if (editor?.storyId !== storyId || !editor.selectVideoFrame) return "请回到原分镜，重新点视频标签选择起始图。";
      return await editor.selectVideoFrame(Number(frame[1]), frame[2], ordinal) ?? "这项方案已不可用，请重新点本镜的视频入口。";
    }};
  }
  if (!question || question.storyId !== storyId || !text.trim()) return false;
  if (answering) return true;
  pending = undefined;
  const sameStory = () => {
    const now = storySpineStore.getState();
    return now.activeStoryId === spine.activeStoryId && now.accountId === spine.accountId && now.storyScopeEpoch === spine.storyScopeEpoch;
  };
  if (!question.current()) {
    if (sameStory()) spine.setMessages(rows => [...rows, message("assistant","本镜内容已变化，请重新点要制作的栏目。")]);
    return true;
  }
  const user = message("user",text);
  const progress = ordinal && frame
    ? message("assistant", `第 ${frame[1].padStart(2,"0")} 镜 · ${ordinal === "join" ? "正在读取衔接画面…" : "正在核对起始图和视频方案…"}`)
    : undefined;
  if (progress) progress.id = "book-frame-progress:" + user.id;
  activeFrameProgress = progress?.id;
  spine.setMessages(rows => progress ? [...rows,user,progress] : [...rows,user]);
  answering = true;
  nextQuestion = undefined;
  try {
    const reply = /^(?:取消|算了|稍后|先不做)[。！!\s]*$/u.test(text.trim())
      ? "已收起本次制作。" : await question.answer(choice ?? text.trim());
    if (sameStory()) {
      const receipt=nextQuestion ?? message("assistant",reply || "已记录本镜要求。");
      spine.setMessages(rows => {
        const settled = progress ? rows.filter(row => row.id !== progress.id) : rows;
        return nextQuestion ? settled : [...settled,receipt];
      });
      record(question.storyId,user,receipt);
    }
  } catch (cause) {
    if (sameStory()) spine.setMessages(rows => [
      ...rows.filter(row => row.id !== progress?.id),
      message("assistant",cause instanceof Error ? cause.message : "未能准备本镜，请重新点选。"),
    ]);
  } finally { answering = false; nextQuestion=undefined; activeFrameProgress=undefined; }
  return true;
}

const tailShot = /(?:第\s*)?(\d+)\s*镜(?:头)?(?:的|已确认视频的)?\s*(?:尾帧|最后(?:一|1)帧|最后(?:一|1)个(?:镜头|画面))/u;
const numberedShot = /(?:第\s*)?(\d+)\s*镜(?:头)?/gu;
const firstFrame = /首帧|第一帧|第\s*1\s*帧|开场|开头|开始/u;

function previousTailRequest(text: string) {
  if (/不(?:要|用|接)|别接|确认(?:渲染|生成|下单)|取消/u.test(text)) return;
  const source = tailShot.exec(text);
  if (!source || (!firstFrame.test(text) && !/^(?:用|接|从|衔接)/u.test(text.trim()))) return;
  const previousShotNo = Number(source[1]);
  const targets = [...new Set([...text.matchAll(numberedShot)].map(match => Number(match[1])))]
    .filter(shotNo => shotNo !== previousShotNo);
  if (!previousShotNo || targets.length > 1) return;
  return { previousShotNo, shotNo:targets[0] ?? previousShotNo + 1 };
}

export function bookTailPlanRequest(text: string, lastUserText?: string) {
  const direct = previousTailRequest(text);
  if (direct) return {...direct, supplement:false};
  const reorder = /^(?:你|请|帮我|你帮我)?\s*(?:重新|从新|再)\s*(?:排|拍|整理|梳理|核对)\s*(?:一下)?\s*(?:(?:这个|这镜|视频|镜头)的?)?\s*顺序[。！!\s]*$/u;
  const previous = lastUserText && reorder.test(text.trim()) && previousTailRequest(lastUserText);
  if (previous) return {...previous, supplement:true};
}

type TailPlanRequest = NonNullable<ReturnType<typeof bookTailPlanRequest>>;
let pendingTailPlan: {
  storyId: number; accountId: number | null; epoch: number;
  request: TailPlanRequest; user: ChatMessage;
} | undefined;

export async function sendBookTailPlan(storyId: number, text: string, request: TailPlanRequest) {
  const spine = storySpineStore.getState();
  if (spine.activeStoryId !== storyId) return;
  const current = () => {
    const now = storySpineStore.getState();
    return now.accountId === spine.accountId && now.activeStoryId === storyId && now.storyScopeEpoch === spine.storyScopeEpoch;
  };
  const pending = pendingTailPlan;
  if (request.supplement && pending?.storyId === storyId && pending.accountId === spine.accountId &&
      pending.epoch === spine.storyScopeEpoch && pending.request.shotNo === request.shotNo &&
      pending.request.previousShotNo === request.previousShotNo) {
    pending.user = {...pending.user, content:pending.user.content + "\n补充要求：" + text};
    spine.setMessages(rows => rows.map(row => row.id === pending.user.id ? pending.user : row));
    return;
  }
  const user = message("user",text);
  const shot = String(request.shotNo).padStart(2,"0");
  const progress = message("assistant",`第 ${shot} 镜 · 正在核对上一镜实际尾帧、画面顺序和报价…`);
  const turn = {storyId, accountId:spine.accountId, epoch:spine.storyScopeEpoch, request, user};
  pendingTailPlan = turn;
  clearProductionQuestion();
  spine.setMessages(rows => [...rows,user,progress]);
  const editor = useBookModuleActions.getState().session;
  let content: string | undefined;
  try {
    content = editor?.storyId === storyId && editor.preparePreviousTailPlan
      ? await editor.preparePreviousTailPlan(request.shotNo,request.previousShotNo)
      : "请打开当前故事的分镜稿，我需要从书稿核对这两镜的画面和视频。";
  } catch (error) {
    content = error instanceof Error ? error.message : "暂时无法准备衔接方案，可以重新发送这条要求。";
  } finally {
    if (pendingTailPlan === turn) pendingTailPlan = undefined;
  }
  if (!current()) return;
  const receipt = message("assistant",content || "本镜的画面或时长还没准备齐，请核对书稿。");
  spine.setMessages(rows => rows.map(row => row.id === progress.id ? receipt : row));
  record(storyId,turn.user,receipt);
}
