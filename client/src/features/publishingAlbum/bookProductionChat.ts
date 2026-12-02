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
  frame?: { shotNo: number; sourceKey: string };
};
let pending: ProductionQuestion | undefined;
let answering = false;
let nextQuestion: ChatMessage | undefined;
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
export function recordBookProductionTurn(storyId: number, action: string, prompt: string, replyId?: string | ((userId:string)=>string)) {
  const user = message("user", action);
  const reply = message("assistant", prompt);
  if (replyId) reply.id = typeof replyId==="string" ? replyId : replyId(user.id);
  storySpineStore.getState().setMessages(rows => [...rows, user, reply]);
  record(storyId, user, reply);
}
export function askProductionQuestion(question: ProductionQuestion, prompt: string, action: string) {
  if (!question.current()) return;
  pending = question;
  const frameId = question.frame && ["book-frame", question.frame.shotNo, question.frame.sourceKey, crypto.randomUUID()].join("|");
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
export async function answerProductionQuestion(storyId: number | null, text: string) {
  const spine = storySpineStore.getState();
  let question = pending;
  // The conversation keeps its client message IDs across reloads. Only resume the latest unanswered frame picker.
  const latest = spine.messages.at(-1);
  if (answering && spine.activeStoryId === storyId && latest?.role === "user" &&
      latest.id.startsWith("book-production:") && latest.content === text) return true;
  const frame = latest?.role === "assistant" && latest.id.startsWith("book-frame|") ? latest.id.split("|") : undefined;
  const ordinal = frame && videoFrameOrdinal(text);
  if (!question && frame && ordinal && storyId && spine.activeStoryId === storyId) {
    const editor = useBookModuleActions.getState().session;
    question = { storyId, scope: editor?.scope ?? "", current: () => useBookModuleActions.getState().session === editor, answer: async () => {
      if (editor?.storyId !== storyId || !editor.selectVideoFrame) return "请回到原分镜，重新点视频标签选择起始图。";
      return await editor.selectVideoFrame(Number(frame[1]), frame[2], ordinal) ?? "本镜没有这一张，请重新点视频标签选择起始图。";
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
  spine.setMessages(rows => [...rows,user]);
  answering = true;
  nextQuestion = undefined;
  try {
    const reply = /^(?:取消|算了|稍后|先不做)[。！!\s]*$/u.test(text.trim())
      ? "已收起本次制作。" : await question.answer(text.trim());
    if (sameStory()) {
      const receipt=nextQuestion ?? message("assistant",reply || "已记录本镜要求。");
      if (!nextQuestion) spine.setMessages(rows=>[...rows,receipt]);
      record(question.storyId,user,receipt);
    }
  } catch (cause) {
    if (sameStory()) spine.setMessages(rows => [...rows,message("assistant",cause instanceof Error ? cause.message : "未能准备本镜，请重新点选。")]);
  } finally { answering = false; nextQuestion=undefined; }
  return true;
}
