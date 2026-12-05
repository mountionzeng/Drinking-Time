import { storySpineStore } from "../storyAgent/spine/storySpine";
import type { ChatMessage } from "../storyAgent/types";

type Scope = { storyId: number; accountId: number; epoch: number; requestId: string; startedAt?: number };
type Phase = NonNullable<ChatMessage["bookRenderPhase"]>;
export type BookRenderNotice = (phase: Phase, text: string) => void;
export const bookRenderChatId = (storyId: number, requestId: string) => "book-render:" + storyId + ":" + requestId;

/** A click creates one chat turn. Only its own submission and receipt may advance it. */
export function updateBookRenderChat(scope: Scope, phase: Phase, notice: string, heading?: string) {
  const state = storySpineStore.getState();
  if (state.activeStoryId !== scope.storyId || state.accountId !== scope.accountId || state.storyScopeEpoch !== scope.epoch) return;
  const id = bookRenderChatId(scope.storyId, scope.requestId);
  const previous = state.messages.find(message => message.id === id);
  if (previous?.bookRenderPhase === "succeeded" || previous?.bookRenderPhase === "failed") return;
  if (previous?.bookRenderPhase === "accepted" && phase === "preparing") return;
  const title = heading ?? previous?.content.split("\n", 1)[0];
  if (!title) return;
  const content = title + "\n" + notice;
  if (previous?.content === content && previous.bookRenderPhase === phase) return;
  const row: ChatMessage = {
    id, role: "assistant", interfaceAction: true, content, bookRenderPhase: phase,
    timestamp: previous?.timestamp ?? scope.startedAt ?? Date.now(),
  };
  state.setMessages(rows => previous ? rows.map(item => item.id === id ? row : item)
    : [...rows, row].sort((a, b) => a.timestamp - b.timestamp));
}
