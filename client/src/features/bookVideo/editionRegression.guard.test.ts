import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { editionBoardTimeline } from "./EditionStoryboardPanel";

const src = (p: string) => readFileSync(resolve(__dirname, "..", p), "utf8");

/**
 * Regression guards for the right-click menu, Enter-to-pin, image-card forwarding and image chips the user relies on in the video editor.
 * History: read-only editions once shipped a right-click menu where every item
 * was "暂不可用", and the selected-image card plus the playhead-frame card went
 * missing. Do not delete these without replacing the behavior they protect.
 */
describe("video editor regression guards", () => {
  it("read-only editions give the right-click menu a live way out", () => {
    const timeline = editionBoardTimeline(
      { playheadMs: 0, totalMs: 1000, isPlaying: false, audioClips: [] } as never,
      { subtitleState: { tracks: [] }, cues: [], audioState: {} } as never,
      1226
    );
    const events: string[] = [];
    vi.stubGlobal("window", { dispatchEvent: (e: { type: string; detail: unknown }) => events.push(e.type + JSON.stringify(e.detail)) });
    vi.stubGlobal("CustomEvent", class { constructor(public type: string, public init: { detail: unknown }) {} get detail() { return this.init.detail; } });
    expect(typeof timeline.onOpenInCurrentCut).toBe("function");
    timeline.onOpenInCurrentCut?.();
    expect(events[0]).toContain("dt:creation-flow-focus");
    expect(events[0]).toContain('"target":"editing"');
    vi.unstubAllGlobals();
  });

  it("both context menus render the open-in-current-cut item when provided", () => {
    const row = src("creationEditor/views/StoryboardEditRow.tsx");
    expect(row).toContain("storyboard-edit-menu-open-current-cut");
    expect(row).toContain("storyboard-object-menu-open-current-cut");
    expect(row).toContain("onOpenInCurrentCut={timeline.onOpenInCurrentCut}");
  });

  it("selecting a storyboard image inserts its chip in read-only editions too", () => {
    const chat = src("storyAgent/views/StoryAgentChat.tsx");
    // chat must treat the video editor as video context even when workspaceContext is "book"
    expect(chat).toContain('workspaceContext === "video" || workspaceContext === "book" || videoWorkspace?.view === "editing" ? <InlineChatComposer');
    expect(chat).toContain('const inVideoEditor = workspaceContext === "video" || videoWorkspace?.view === "editing"');
    // editions have no activeStoryId, so the insert event must fall back to the edition's story
    expect(src("creationEditor/views/EditingNleWorkspace.tsx")).toContain("storyId: activeStoryId ?? edition?.storyId ?? null");
  });

  it("clicking an image clip on the timeline routes to the chat chip", () => {
    const edit = src("creationEditor/views/StoryboardEditRow.tsx");
    const layer = src("creationEditor/views/StoryboardVisualLayerRow.tsx");
    const ws = src("creationEditor/views/EditingNleWorkspace.tsx");
    expect(edit).toContain("timeline.onSelectImageClipForChat?.(");
    expect(layer).toContain("timeline.onSelectImageClipForChat?.(");
    expect(ws).toContain("onSelectImageClipForChat: selectTimelineImageClipForChat");
  });

  it("clicking an image chip in the composer seeks the timeline to that image", () => {
    expect(src("storyAgent/views/InlineChatComposer.tsx")).toContain("dt:chat-chip-seek");
    // 监听逻辑已抽到 useChatChipSeek（事件名常量 CHAT_CHIP_SEEK_EVENT = "dt:chat-chip-seek"），工作区必须仍然挂载它。
    expect(src("creationEditor/frameNavigation.ts")).toContain('"dt:chat-chip-seek"');
    expect(src("creationEditor/useChatChipSeek.ts")).toContain("addEventListener(CHAT_CHIP_SEEK_EVENT");
    expect(src("creationEditor/views/EditingNleWorkspace.tsx")).toContain("useChatChipSeek(");
  });

  it("clicking a frame reference card seeks the timeline to that frame", () => {
    expect(src("storyAgent/usePausedFrameChat.tsx")).toContain("seekChatReference");
    expect(src("storyAgent/views/PausedFrameBadge.tsx")).toContain("seekChatReference");
    expect(src("storyAgent/views/ChatFrameReferences.tsx")).toContain("seekChatReference");
    expect(src("creationEditor/useChatChipSeek.ts")).toContain("resolveChatChipSeekMs");
    expect(src("creationEditor/views/EditingNleWorkspace.tsx")).toContain("useChatChipSeek(");
  });

  it("empty composer + Enter pins the playhead frame; text + Enter still sends", () => {
    const chat = src("storyAgent/views/StoryAgentChat.tsx");
    const guard = "!input.trim() && !pendingMedia.length && pausedFrameChat.pinLive()";
    // textarea path and the contentEditable InlineChatComposer path (video/book)
    expect(chat.split(guard).length - 1).toBeGreaterThanOrEqual(2);
  });

  it("the projection panel forwards image selection so the reference card can appear", () => {
    expect(src("bookVideo/EditionStoryboardPanel.tsx")).toContain("onSelectImageForChat={onSelectImageForChat}");
    expect(src("creationEditor/views/EditingNleWorkspace.tsx")).toContain("onSelectImageForChat={selectImageForChat} /> : <EditingStoryboardPanel");
  });
});
