import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { UiLanguageContext } from "@/features/uiLanguage/UiLanguage";
import { emptyStoryboardFieldVersions } from "@shared/storyboardFieldVersions";
vi.mock("@/lib/trpc", () => ({
  trpc: {
    storyAgent: { chatImageRevisions: { useQuery: () => ({ data: [] }) } },
  },
}));
import { ShotChatInspector } from "./ShotChatInspector";
import type { ShotProgressSummary } from "../shotProgressSummary";
afterEach(() => vi.unstubAllGlobals());
it("shows the selected shot and bound history in English, using the existing composer", () => {
  vi.stubGlobal("React", React);
  const html = renderToStaticMarkup(
    <UiLanguageContext.Provider
      value={{ language: "en", setLanguage: () => {} }}
    >
      <ShotChatInspector
        storyId={1}
        shot={{ shotNo: 2, stableShotId: "a", promptDraft: "colorful pixels" }}
        fields={emptyStoryboardFieldVersions()}
        imageUrl="/current.png"
        archiveImages={[
          { id: 1, imageUrl: "/original.png", shotIdentity: "a" },
          { id: 2, imageUrl: "/rejected.png", parentImageId: 1 },
          { id: 3, imageUrl: "/unassigned.png", assignment: "unassigned" },
          { id: 4, imageUrl: "/other.png", shotIdentity: "b" },
        ]}
        messages={[
          {
            id: "m",
            role: "user",
            content: "brighten the face",
            timestamp: 42,
            selectionQuote: {
              sourceType: "shot",
              sourceId: "a",
              selectedText: "a",
              storyId: 1,
              stableShotId: "a",
            },
          },
        ]}
      />
    </UiLanguageContext.Provider>
  );
  expect(html).toContain("Shot 02 · History");
  expect(html).toContain('src="/current.png"');
  expect(html).toContain("brighten the face");
  expect(html).toContain("Chat request");
  expect(html).toContain("History · 1 records");
  expect(html).not.toMatch(/第|修改|图片|历史/);
  expect(html).not.toContain("max-h-52"); // History uses the conversation scroll surface, not the composer.
  expect(html).not.toContain("textarea");
  expect(html).not.toContain("/original.png");
  expect(html).not.toContain("/rejected.png");
  expect(html).toContain("View this shot&#x27;s images in Warehouse · 2");
  expect(html).toContain("View unassigned images in Warehouse · 1");
  expect(html).not.toContain("/unassigned.png");
  expect(html).not.toContain("/other.png");
});

it("renders a collapse button when onClose is provided", () => {
  vi.stubGlobal("React", React);
  const onClose = vi.fn();
  const html = renderToStaticMarkup(
    <ShotChatInspector
      storyId={1}
      shot={{ shotNo: 5, stableShotId: "shot-5", subject: "新增镜头" }}
      fields={emptyStoryboardFieldVersions()}
      onClose={onClose}
    />
  );
  expect(html).toContain('aria-label="收起"');
  expect(html).toContain(">收起<");
});

it("renders live shot progress and inline warehouse strip with active badge", () => {
  vi.stubGlobal("React", React);
  const progress: ShotProgressSummary = {
    stableShotId: "shot-3",
    displayCode: "03",
    trackLabel: "V2 上层",
    startSec: 18,
    endSec: 27,
    durationSec: 9,
    isImageOnlyShot: false,
    continuityImageId: null,
    trailingGap: null,
    diagnosis: {
      kind: "audio_or_duration_check",
      headline: "本镜成片已上轨，待核对配乐",
      detail: "可展开第 4 步微调台词、旁白或配乐",
      tone: "info",
    },
    keyframes: {
      plannedCount: 2,
      placedCount: 1,
      bridgeableGapCount: 0,
      readyFrames: [],
      firstFrameImageId: null,
      lastFrameImageId: null,
      referenceFrameImageIds: [],
    },
    video: {
      status: "adopted",
      adoptedTakeId: 1761,
      adoptedSegmentTakeIds: [],
      succeededCount: 1,
      renderingCount: 0,
      summary: "成片已上轨 · Take #1761",
    },
    tracks: { hasDialogue: true, hasNarration: true, hasMusic: false },
    warehouseMedia: [
      {
        key: "image:2739",
        kind: "image",
        id: 2739,
        url: "/2739.png",
        inUse: true,
        label: "图 #2739",
      },
      {
        key: "video:1761",
        kind: "video",
        id: 1761,
        url: "/1761.mp4",
        inUse: true,
        label: "Take #1761",
      },
    ],
    totalWarehouseCount: 2,
    nextActionHint: "当前镜头成片已上轨，随时可改图、换图或调台词声音",
  };
  const html = renderToStaticMarkup(
    <ShotChatInspector
      storyId={1226}
      shot={{ shotNo: 3, stableShotId: "shot-3", subject: "黄甫俊部署主攻" }}
      fields={emptyStoryboardFieldVersions()}
      progress={progress}
      hasActiveTodo={false}
      onJumpToShotTime={() => {}}
      onStartKeyframePlan={() => {}}
      onOpenImageProducer={() => {}}
      onPlaceImageOnTimeline={() => {}}
      onStartVideoBridge={() => {}}
      onPrefillChatPrompt={() => {}}
      onClose={() => {}}
    />
  );
  expect(html).toContain('data-testid="shot-live-progress"');
  expect(html).toContain('data-testid="shot-todo-steps"');
  expect(html).toContain('data-testid="shot-todo-step-1"');
  expect(html).toContain('data-testid="shot-todo-step-2"');
  expect(html).toContain('data-testid="shot-todo-step-3"');
  expect(html).toContain('data-testid="shot-todo-step-4"');
  expect(html).toContain("V2 上层");
  expect(html).toContain("18s–27s");
  expect(html).toContain("已规划 2 张关键帧");
  expect(html).toContain("剪辑栏已放 1/2 张关键帧");
  expect(html).toContain("成片已上轨 · Take #1761");
  expect(html).toContain("✓ 台词 · ✓ 旁白 · 缺配乐");
  expect(html).toContain('data-testid="shot-inline-warehouse"');
  expect(html).toContain("使用中");
  expect(html).toContain("改图");
  expect(html).toContain("上轨");
  expect(html).toContain("在仓库展开全部");
});

it("highlights step 3 with 当前一步 and 进入视频方案 when shot frames are ready", () => {
  vi.stubGlobal("React", React);
  const progress: ShotProgressSummary = {
    stableShotId: "shot-3",
    displayCode: "03",
    trackLabel: "V2 上层",
    startSec: 18,
    endSec: 21,
    durationSec: 3,
    isImageOnlyShot: true,
    continuityImageId: 430,
    trailingGap: null,
    diagnosis: {
      kind: "image_only_ready_for_video",
      headline: "当前是静态图片镜头（已就绪 3 张参考帧），可直接制作视频",
      detail: "点击直接打开视频制作台，生成后将原位替换为动态视频",
      actionLabel: "开始制作视频",
      tone: "action",
    },
    keyframes: {
      plannedCount: 3,
      placedCount: 3,
      bridgeableGapCount: 2,
      readyFrames: [
        { imageId: 428, imageUrl: "/428.png", role: "first", roleLabel: "首帧" },
        { imageId: 429, imageUrl: "/429.png", role: "reference", roleLabel: "中间参考" },
        { imageId: 430, imageUrl: "/430.png", role: "last", roleLabel: "尾帧" },
      ],
      firstFrameImageId: 428,
      referenceFrameImageIds: [429],
      lastFrameImageId: 430,
    },
    video: {
      status: "none",
      adoptedTakeId: null,
      adoptedSegmentTakeIds: [],
      succeededCount: 0,
      renderingCount: 0,
      summary: "尚未生成视频",
    },
    tracks: { hasDialogue: true, hasNarration: true, hasMusic: true },
    warehouseMedia: [],
    totalWarehouseCount: 0,
    nextActionHint: "已就绪 3 张参考帧（首帧 · 中间参考 · 尾帧），直接点第 3 步进入视频方案",
  };
  const html = renderToStaticMarkup(
    <ShotChatInspector
      storyId={1226}
      shot={{ shotNo: 3, stableShotId: "shot-3", subject: "新增镜头" }}
      fields={emptyStoryboardFieldVersions()}
      progress={progress}
      onStartKeyframePlan={() => {}}
      onOpenImageProducer={() => {}}
      onStartVideoBridge={() => {}}
    />
  );
  expect(html).toContain('data-testid="shot-todo-recommended-badge"');
  expect(html).toContain("当前一步");
  expect(html).toContain("已识别 首帧 → 中间参考 → 尾帧");
  expect(html).toContain("进入视频方案");
});

it("shows inline busy feedback on step 1 while planning", () => {
  vi.stubGlobal("React", React);
  const progress: ShotProgressSummary = {
    stableShotId: "shot-10",
    displayCode: "10",
    trackLabel: "V1 主轨",
    startSec: 56.93,
    endSec: 68,
    durationSec: 11.07,
    isImageOnlyShot: false,
    continuityImageId: null,
    trailingGap: null,
    diagnosis: {
      kind: "empty_shot",
      tone: "action",
      headline: "本镜尚无画面素材",
      detail: "先规划关键帧",
      actionLabel: "规划关键帧",
    },
    keyframes: {
      plannedCount: 0,
      placedCount: 0,
      bridgeableGapCount: 0,
      readyFrames: [],
      firstFrameImageId: null,
      lastFrameImageId: null,
      referenceFrameImageIds: [],
    },
    video: {
      status: "none",
      adoptedTakeId: null,
      adoptedSegmentTakeIds: [],
      succeededCount: 0,
      renderingCount: 0,
      summary: "尚未生成视频",
    },
    tracks: { hasDialogue: true, hasNarration: true, hasMusic: true },
    warehouseMedia: [],
    totalWarehouseCount: 0,
    nextActionHint: "先规划关键帧",
  };
  const html = renderToStaticMarkup(
    <ShotChatInspector
      storyId={1226}
      shot={{ shotNo: 10, stableShotId: "shot-10", subject: "白旗举起" }}
      fields={emptyStoryboardFieldVersions()}
      progress={progress}
      busy={true}
      onStartKeyframePlan={() => {}}
      onOpenImageProducer={() => {}}
      onStartVideoBridge={() => {}}
    />
  );
  expect(html).toContain("规划中…");
  expect(html).not.toContain(">进入规划");
});
