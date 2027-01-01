import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockAudioAssets = [
  {
    id: 98,
    displayName: "马蹄声",
    mediaKind: "sfx",
    durationFrames: 90,
    referenced: true,
    audioUrl: "/api/story-audio-asset/1226/98",
  },
  {
    id: 99,
    displayName: "新版整片配乐",
    mediaKind: "music",
    durationFrames: 2970,
    referenced: true,
    audioUrl: "/api/story-audio-asset/1226/99",
  },
  {
    id: 77,
    displayName: "旧版配乐（已替换）",
    mediaKind: "music",
    durationFrames: 600,
    referenced: false,
    audioUrl: "/api/story-audio-asset/1226/77",
  },
  {
    id: 88,
    displayName: "夜风环境声",
    mediaKind: "ambience",
    durationFrames: 300,
    referenced: false,
    audioUrl: "/api/story-audio-asset/1226/88",
  },
  {
    id: 92,
    displayName: "全片旁白",
    mediaKind: "narration",
    durationFrames: 2970,
    referenced: true,
    audioUrl: "/api/story-audio-asset/1226/92",
  },
];

vi.mock("@/features/uiLanguage/UiLanguage", () => ({
  useUiText: () => (text: string) => text,
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    timelineMedia: {
      audioAssetLibrary: {
        useQuery: () => ({
          data: mockAudioAssets,
          isLoading: false,
          error: null,
          refetch: vi.fn(),
        }),
      },
    },
    memoryWarehouse: {
      forStory: {
        useQuery: () => ({
          data: { cards: [], nextOffset: null },
          isLoading: false,
          error: null,
          refetch: vi.fn(),
        }),
      },
    },
  },
}));

vi.mock("./WarehouseFiles", () => ({
  WarehouseFiles: () => null,
}));

import {
  INSERT_WAREHOUSE_TIMELINE_AUDIO,
  WarehouseBookMedia,
  dispatchWarehouseTimelineAudio,
  type WarehouseTimelineAudioInsert,
} from "./WarehouseBookMedia";

describe("WarehouseBookMedia sound recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows all sound categories including SFX, ambience, music, narration, and unreferenced assets", () => {
    const html = renderToStaticMarkup(
      <WarehouseBookMedia storyId={1226} kind="music" inTimelineEditor />
    );
    expect(html).toContain("全部 5");
    expect(html).toContain("音效 1");
    expect(html).toContain("环境声 1");
    expect(html).toContain("配乐 2");
    expect(html).toContain("旁白 1");
    expect(html).toContain("马蹄声");
    expect(html).toContain("夜风环境声");
    expect(html).toContain("旧版配乐（已替换）");
    expect(html).toContain("可找回");
    expect(html).toContain("轨道中");
    expect(html).toContain("放回时间线");
  });

  it("dispatches INSERT_WAREHOUSE_TIMELINE_AUDIO with asset details when clicking 放回时间线", () => {
    const listeners: Array<(event: Event) => void> = [];
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      dispatchEvent: (event: Event) => {
        for (const fn of listeners) fn(event);
        return true;
      },
    };
    const captured: WarehouseTimelineAudioInsert[] = [];
    listeners.push(event => {
      if (event.type === INSERT_WAREHOUSE_TIMELINE_AUDIO) {
        const detail = (event as CustomEvent<WarehouseTimelineAudioInsert>).detail;
        detail.accepted = true;
        captured.push(detail);
      }
    });
    try {
      const detail = dispatchWarehouseTimelineAudio(1226, mockAudioAssets[0]);
      expect(detail.accepted).toBe(true);
      expect(captured).toEqual([
        {
          storyId: 1226,
          assetId: 98,
          mediaKind: "sfx",
          durationFrames: 90,
          displayName: "马蹄声",
          accepted: true,
        },
      ]);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
