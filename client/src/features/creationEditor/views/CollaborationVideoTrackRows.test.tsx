import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CollaborationVideoTrackRows } from "./CollaborationVideoTrackRows";
import { UiLanguageContext } from "@/features/uiLanguage/UiLanguage";
import type { CollaborationVideoTrack } from "@shared/collaborationVideoTrack";

vi.stubGlobal("React", React);

const seenStore = new Map<string, string>();

beforeEach(() => {
  seenStore.clear();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => seenStore.get(key) ?? null,
      setItem: (key: string, value: string) => { seenStore.set(key, value); },
    },
  });
});

const track: CollaborationVideoTrack = {
  id: "thread-1",
  authorName: "岱",
  clips: [{ id: "clip:1", startFrame: 30, durationFrames: 60, shotNo: 1, change: "updated", revision: "a".repeat(64) }],
  assets: [{ id: "asset:image:45", kind: "image", label: "#45", revision: "b".repeat(64) }],
};

const viewport = { totalMs: 8000, scale: 30, paddingFrames: 0, frameWidth: 1 } as never;

const render = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <UiLanguageContext.Provider value={{ language: "zh", setLanguage: () => {} }}>{node}</UiLanguageContext.Provider>
  );

describe("CollaborationVideoTrackRows", () => {
  it("shows the friend name, their clip block and the new material", () => {
    const markup = render(<CollaborationVideoTrackRows tracks={[track]} viewport={viewport} columnSpan={2} storyId={134} />);
    expect(markup).toContain("岱");
    expect(markup).toContain("协作画面");
    expect(markup).toContain("新素材");
    expect(markup).toContain("图片 #45");
    expect(markup).toContain("第 1 镜");
  });

  it("offers an eye toggle with a readable label", () => {
    const markup = render(<CollaborationVideoTrackRows tracks={[track]} viewport={viewport} columnSpan={2} storyId={134} />);
    expect(markup).toContain('data-testid="collaboration-track-visibility"');
    expect(markup).toContain("隐藏 岱 的协作画面");
  });

  it("falls back to the friend's first character instead of a broken avatar image", () => {
    const markup = render(<CollaborationVideoTrackRows tracks={[track]} viewport={viewport} columnSpan={2} storyId={134} />);
    expect(markup).not.toContain('alt="岱的头像"');
    expect(markup).toContain(">岱</span>");
  });

  it("keeps a hidden track as a labelled empty row that can be reopened", () => {
    seenStore.set("dt:collab-track-hidden:134", JSON.stringify({ "thread-1": true }));
    const markup = render(<CollaborationVideoTrackRows tracks={[track]} viewport={viewport} columnSpan={2} storyId={134} />);
    expect(markup).toContain("这条协作画面已隐藏，点右侧眼睛可以重新打开");
    expect(markup).toContain("显示 岱 的协作画面");
    expect(markup).not.toContain("新素材");
  });
});
