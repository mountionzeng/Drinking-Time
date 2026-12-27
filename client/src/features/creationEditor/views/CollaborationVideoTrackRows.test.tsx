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
  it("only makes live shared recordings playable and draggable on the friend's timeline", () => {
    const asset = { id: "asset:audio:9", kind: "audio" as const, label: "旁白", revision: "a".repeat(64) };
    const clip = { ...track.clips[0], mediaKind: "audio" as const, audioAssetId: asset.id };
    const show = (assets: typeof asset[], syncFailed = false, removed = false) =>
      render(<CollaborationVideoTrackRows tracks={[{ ...track, assets, clips: [removed ? { ...clip, change: "removed" } : clip] }]}
        viewport={viewport} columnSpan={2} storyId={134} onStartCopy={() => {}} syncFailed={syncFailed} />);
    expect(show([asset])).toMatch(/<button[^>]*拖到声音轨，保留原时间和裁剪[^>]*draggable="true"/);
    expect(show([])).not.toContain("保留原时间和裁剪");
    expect(show([asset], true)).not.toContain("保留原时间和裁剪");
    expect(show([asset], false, true)).not.toContain("保留原时间和裁剪");
  });

  it("shows the friend name, their clip block and the new material", () => {
    const markup = render(<CollaborationVideoTrackRows tracks={[track]} viewport={viewport} columnSpan={2} storyId={134} />);
    expect(markup).toContain("岱");
    expect(markup).toContain("协作画面");
    expect(markup).toContain("新素材");
    expect(markup).toContain("图片 #45");
    expect(markup).toContain("第 1 镜");
  });

  it("lets a viewer drag live subtitles and the shared music cut without listing it as a new recording", () => {
    const clips: CollaborationVideoTrack["clips"] = [
      { ...track.clips[0], id: "subtitle:sub:1", mediaKind: "subtitle", label: "开场" },
      { ...track.clips[0], id: "audio:1", mediaKind: "audio", ownAudioId: 101,
        audioEdit: { kind: "music", sourceInFrame: 5, sourceOutFrame: 65, gain: 1, muted: false, fadeInFrames: 0, fadeOutFrames: 0 } },
    ];
    const show = (syncFailed: boolean) => render(<CollaborationVideoTrackRows tracks={[{ ...track, clips, assets: [] }]}
      viewport={viewport} columnSpan={2} storyId={134} onStartCopy={() => {}} syncFailed={syncFailed} />);
    const html = show(false);
    expect(html).toContain("字幕 · 开场");
    expect(html).toContain("音乐");
    expect(html).toContain("拖到字幕轨，保留原时间");
    expect(html.match(/draggable="true"/g)).toHaveLength(2);
    expect(html).not.toContain("新素材");
    expect(show(true)).not.toContain('draggable="true"');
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
