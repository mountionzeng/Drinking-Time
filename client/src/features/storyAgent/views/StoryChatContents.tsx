import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import React, { useCallback, useRef, useState } from "react";
import { BookOpen, List, ArrowDown } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { openMemoryWarehouse } from "@/features/memoryWarehouse/memoryWarehouseEvents";
import { conversationSections } from "../conversationSections";
import type { ChatMessage } from "../types";
import { stripAssistantReasoning } from "@shared/assistantReplyText";
import { storyMemoryFilePath, storyMemoryMarkdown } from "@shared/storyMemoryDocument";
import { useStorySpine } from "../spine/storySpine";

export type ChatDirectoryTarget = { host: HTMLDivElement; dismiss: () => void };

const visibleMessageText = (message: ChatMessage) => message.role === "assistant" ? stripAssistantReasoning(message.content) : message.content;

const excerpt = (content: string) => {
  const chars = Array.from(content.replace(/\s+/g, " ").trim());
  return chars.slice(0, 44).join("") + (chars.length > 44 ? "…" : "");
};

export function storyChatHistoryEntries(
  messages: readonly ChatMessage[],
  query: string
) {
  const search = query.trim();
  return conversationSections(messages)
    .map(group => ({
      ...group,
      entries: search
        ? group.messages.filter(message => visibleMessageText(message).includes(search))
        : group.messages.some(message => message.role === "user")
          ? group.messages.filter(message => message.role === "user" || /^(?:reading-new:\d+|reading-plan:[^:]+):/u.test(message.id))
          : [group.messages[0]],
    }))
    .filter(group => group.entries.length > 0);
}

export default function StoryChatContents({
  messages,
  onLocate,
  onLatest,
  disabled,
  onVideoHistoryTarget,
}: {
  messages: readonly ChatMessage[];
  onLocate: (id: string) => void;
  onLatest: () => void;
  disabled: boolean;
  onVideoHistoryTarget?: (target: ChatDirectoryTarget | null) => void;
}) {
  const _ui = useDesktopUiText();
  const storyId = useStorySpine(state => state.activeStoryId);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const locating = useRef(false);
  const mountVideoHistory = useCallback((host: HTMLDivElement | null) => {
    onVideoHistoryTarget?.(host ? { host, dismiss: () => {
      locating.current = true;
      setOpen(false);
    }} : null);
  }, [onVideoHistoryTarget]);
  const query = search.trim();
  const visible = storyChatHistoryEntries(messages, query);
  return (
    <nav
      aria-label={_ui("故事对话内容")}
      className="flex shrink-0 items-center gap-1 border-b border-border/50 px-3 py-0.5 text-xs text-muted-foreground"
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={_ui("聊天目录")}
            title={_ui("聊天目录")}
            className="grid size-7 place-items-center rounded hover:bg-muted hover:text-foreground"
          >
            <List size={14} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="flex max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[90vw] flex-col overflow-y-auto p-3"
          onCloseAutoFocus={event => {
            if (locating.current) event.preventDefault();
            locating.current = false;
          }}
        >
          <h2 className="font-serif text-base">{_ui("故事里的对话")}</h2>
          {storyId != null && <a
            className="mt-1 inline-block text-xs underline underline-offset-2"
            href={storyId > 0 ? storyMemoryFilePath(storyId) + "?view=1" :
              "data:text/markdown;charset=utf-8," + encodeURIComponent(storyMemoryMarkdown({ messages }))}
            target={storyId > 0 ? "_blank" : undefined}
            rel="noopener noreferrer"
            download={storyId > 0 ? undefined : "MEMORY.md"}
          >MEMORY.md</a>}
          <p className="mb-3 mt-1 text-xs text-muted-foreground">
            {_ui("点一句原话，回到当时的上下文。")}</p>
          <input
            aria-label={_ui("查找当前故事对话")}
            placeholder={_ui("查找这段对话…")}
            className="mb-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
          <div className="max-h-[45vh] overflow-y-auto">
            <div ref={mountVideoHistory} hidden={Boolean(query)} />
            {visible.map(group => (
              <section
                key={group.id}
                className="border-b border-border/40 py-2 last:border-0"
              >
                <h3 className="mb-1 text-xs text-muted-foreground">
                  {Number.isFinite(group.timestamp) &&
                  group.timestamp > 946684800000
                    ? new Date(group.timestamp).toLocaleString("zh-CN", {
                        month: "long",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : _ui("较早的聊天")}
                </h3>
                {group.entries.map(message => (
                  <button
                    key={message.id}
                    type="button"
                    className="block min-h-11 w-full rounded px-2 py-2 text-left text-sm leading-6 hover:bg-muted focus-visible:outline-primary"
                    onClick={() => {
                      locating.current = true;
                      setOpen(false);
                      onLocate(message.id);
                    }}
                  >
                    {(query || message.role === "assistant") && (
                      <span className="mr-1 text-xs text-muted-foreground">
                        {message.role === "user" ? _ui("我说") : _ui("小忆")} ·
                      </span>
                    )}
                    {excerpt(visibleMessageText(message))}
                  </button>
                ))}
              </section>
            ))}
            {!visible.length && (
              <p className="py-5 text-sm text-muted-foreground">
                {query
                  ? _ui("没有找到这句话，试试其它关键词。")
                  : _ui("从第一句话开始，聊天会留在这里。")}
              </p>
            )}
          </div>
        </PopoverContent>
      </Popover>
      <button
        type="button"
        disabled={disabled}
        aria-label={_ui("记事与文章来源")}
        title={_ui("记事与文章来源")}
        className="grid size-7 place-items-center rounded hover:bg-muted hover:text-foreground disabled:opacity-40"
        onClick={() => openMemoryWarehouse("story")}
      >
        <BookOpen size={14} />
      </button>
      <button
        type="button"
        aria-label={_ui("回到最新对话")}
        title={_ui("回到最新对话")}
        className="grid size-7 place-items-center rounded hover:bg-muted"
        onClick={onLatest}
      >
        <ArrowDown size={14} />
      </button>
    </nav>
  );
}
