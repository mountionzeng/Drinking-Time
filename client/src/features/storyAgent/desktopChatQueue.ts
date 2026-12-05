import type { SelectionState } from "./types";
import type { WritingCompanionSnapshot } from "@/features/writingCompanion/writingCompanionText";

export type DesktopQueuedMessage = {
  id: string;
  text: string;
  createdAt: number;
  status: "queued" | "sending" | "failed";
  writingContext?: WritingCompanionSnapshot;
  selection?: SelectionState;
  productionSelection?: SelectionState | null;
  imageProvider?: "midjourney" | "gpt-image";
  workspaceContext?: "book" | "video";
};
type QueueState = { items: DesktopQueuedMessage[]; paused: boolean };
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const DESKTOP_CHAT_QUEUE_PREFIX = "dt:desktop:chat-queue:";
export const BOOK_VIDEO_SUPPLEMENT_WINDOW_MS = 2600;

function bookVideoPlan(item: DesktopQueuedMessage) {
  return item.workspaceContext === "book" && !item.selection &&
    /首帧|尾帧|第一帧|最后一帧|接上.*镜|镜头顺序|渲染方案/u.test(item.text) &&
    !/确认(?:渲染|生成|下单)|引用图片/u.test(item.text);
}

function isPlanSupplement(text: string) {
  return /^(?:补充|补一句|再补)/u.test(text) ||
    /^(?:另外|还有).{0,24}(?:这镜|首帧|尾帧|画面|切点|运镜|顺序)/u.test(text) ||
    /(?:[重从]新|再)[\s帮我你]*(?:[排拍]|整理|调整|核对).{0,9}(?:顺序|画面)/u.test(text);
}

function compatibleVideoPlanning(first: DesktopQueuedMessage, next: DesktopQueuedMessage) {
  return bookVideoPlan(first) && next.workspaceContext === first.workspaceContext &&
    !first.productionSelection && !next.selection && !next.productionSelection &&
    first.writingContext?.scope === next.writingContext?.scope &&
    first.writingContext?.module?.moduleId === next.writingContext?.module?.moduleId && isPlanSupplement(next.text);
}

function combine(first: DesktopQueuedMessage, next: DesktopQueuedMessage) {
  return `${first.text}\n补充要求：${next.text}`;
}

/** One request at a time; only explicit user action resumes a restored/failed queue. */
export class DesktopChatQueue {
  private state: QueueState = { items: [], paused: false };
  private listeners = new Set<() => void>();
  private running = false;
  private suspended = false;
  constructor(
    private key: string,
    private storage: StorageLike | null
  ) {
    try {
      const items: unknown = JSON.parse(storage?.getItem(key) ?? "[]");
      if (Array.isArray(items)) {
        const restored = items.filter((item): item is DesktopQueuedMessage =>
          Boolean(
            item &&
              typeof item.id === "string" &&
              typeof item.text === "string" &&
              item.text.trim() &&
              typeof item.createdAt === "number" &&
              ["queued", "sending", "failed"].includes(item.status) &&
              (!item.writingContext ||
                (typeof item.writingContext.draft === "string" &&
                  typeof item.writingContext.cursor === "number" &&
                  typeof item.writingContext.scope === "string"))
          )
        );
        this.state = {
          items: restored.map(item => ({
            ...item,
            status: item.status === "sending" ? "failed" : item.status,
          })),
          paused: restored.length > 0,
        };
      }
    } catch {
      /* Unreadable recovery must never trigger a request. */
    }
  }
  snapshot = () => this.state;
  setSuspended(value: boolean) {
    this.suspended = value;
  }
  moveTo(key: string) {
    if (this.key === key) return;
    if (this.state.items.length)
      this.storage?.setItem(key, JSON.stringify(this.state.items));
    this.storage?.removeItem(this.key);
    this.key = key;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private update(next: QueueState) {
    // Fail before accepting input if durable recovery is unavailable.
    if (!this.suspended) {
      if (next.items.length)
        this.storage?.setItem(this.key, JSON.stringify(next.items));
      else this.storage?.removeItem(this.key);
    }
    this.state = next;
    this.listeners.forEach(listener => listener());
  }
  enqueue(text: string, writingContext?: WritingCompanionSnapshot, workspaceContext?: "book" | "video", selection?: SelectionState, imageProvider?: "midjourney" | "gpt-image", productionSelection?: SelectionState | null) {
    const item: DesktopQueuedMessage = {
      id: `desktop-chat-${crypto.randomUUID()}`,
      text: text.trim(),
      createdAt: Date.now(),
      status: "queued",
      workspaceContext,
      selection: selection ? structuredClone(selection) : undefined,
      productionSelection: productionSelection ? structuredClone(productionSelection) : null,
      imageProvider,
      writingContext: writingContext
        ? structuredClone(writingContext)
        : undefined,
    };
    if (!item.text) return;
    const previous = this.state.items.at(-1);
    if (previous && compatibleVideoPlanning(previous, item)) {
      if (previous.status === "sending") {
        // A dispatched request stays immutable. Carry both instructions into the revision.
        this.update({ ...this.state, items: [...this.state.items, {...item,text:combine(previous,item)}] });
        return;
      }
      const merged = {...previous,text:combine(previous,item),status:"queued" as const};
      this.update({ ...this.state, items: [...this.state.items.slice(0,-1),merged] });
      return;
    }
    this.update({ ...this.state, items: [...this.state.items, item] });
  }
  mergeWithPrevious(id: string) {
    const index = this.state.items.findIndex(item => item.id === id);
    const previous = this.state.items[index-1], item = this.state.items[index];
    if (!previous || !item || !this.canMerge(id)) return false;
    const text = item.text.startsWith(previous.text + "\n补充要求：") ? item.text : combine(previous,item);
    this.update({ ...this.state, items: [
      ...this.state.items.slice(0,index-1), {...previous,text,status:"queued"}, ...this.state.items.slice(index+1),
    ] });
    return true;
  }
  canMerge(id: string) {
    const index = this.state.items.findIndex(item => item.id === id);
    const previous = this.state.items[index-1], item = this.state.items[index];
    if (!previous || item?.status !== "queued" || previous.status === "sending") return false;
    const prefix = previous.text + "\n补充要求：";
    return compatibleVideoPlanning(previous,item.text.startsWith(prefix) ? {...item,text:item.text.slice(prefix.length)} : item);
  }
  planningDelay() {
    const first = this.state.items[0];
    return first?.status === "queued" && bookVideoPlan(first)
      ? Math.max(0, first.createdAt + BOOK_VIDEO_SUPPLEMENT_WINDOW_MS - Date.now()) : 0;
  }
  clearCompletedVideoSupplements(completed: readonly {text:string; timestamp:number}[], writingScope?: string) {
    const items = this.state.items.filter(item => item.status !== "queued" ||
      item.workspaceContext !== "book" || item.selection || item.productionSelection ||
      !isPlanSupplement(item.text) || (item.writingContext && item.writingContext.scope !== writingScope) ||
      !completed.some(reply => reply.text === item.text && reply.timestamp >= item.createdAt));
    if (items.length !== this.state.items.length) this.update({items,paused:this.state.paused && items.length > 0});
  }
  takeBack(id: string) {
    const item = this.state.items.find(item => item.id === id);
    if (!item || item.status === "sending") return null;
    const items = this.state.items.filter(item => item.id !== id);
    this.update({ items, paused: this.state.paused && items.length > 0 });
    return item;
  }
  resume() {
    if (this.state.items.some(item => item.status === "failed")) return;
    this.update({ ...this.state, paused: false });
  }
  async drain(
    run: (item: DesktopQueuedMessage) => Promise<boolean>,
    isCurrent: () => boolean
  ) {
    if (this.running || this.suspended || this.state.paused || !isCurrent())
      return;
    this.running = true;
    try {
      while (
        this.state.items.length &&
        !this.suspended &&
        !this.state.paused &&
        isCurrent()
      ) {
        const item = this.state.items[0];
        if (item.status !== "queued") break;
        this.update({
          ...this.state,
          items: this.state.items.map(value =>
            value.id === item.id ? { ...value, status: "sending" } : value
          ),
        });
        let succeeded = false;
        try {
          succeeded = await run(item);
        } catch {
          /* Pause; never auto-replay an uncertain call. */
        }
        this.update({
          items: succeeded
            ? this.state.items.filter(value => value.id !== item.id)
            : this.state.items.map(value =>
                value.id === item.id ? { ...value, status: "failed" } : value
              ),
          paused: !succeeded || this.state.paused,
        });
      }
    } catch (error) {
      // A failed recovery write must not strand a disabled "sending" item.
      this.state = {
        items: this.state.items.map(item =>
          item.status === "sending" ? { ...item, status: "failed" } : item
        ),
        paused: true,
      };
      this.listeners.forEach(listener => listener());
      throw error;
    } finally {
      this.running = false;
    }
  }
}
