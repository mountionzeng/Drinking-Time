import {
  DEFAULT_TIMELINE_TRANSFORM,
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
} from "@shared/storyMaterial";
import {
  SCREEN_TEXT_TRACK_ID,
  type TimelineSubtitleState,
} from "@shared/timelineSubtitleModel";
import type { AudioClip, AudioTrack } from "@shared/timelineAudioModel";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearContextBarActionRankingForTesting,
  recordContextBarActionUsage,
} from "../contextBarActionRanking";
import {
  findTimelineContextGap,
  renderTimelineContextActionBar,
  resolveTimelineContextBarDomain,
  type TimelineContextActionBarProps,
} from "./TimelineContextActionBar";
import type { StoryboardEditShot } from "./StoryboardVisualLayerRow";
import {
  defaultTransitionSeamSide,
  formatTransitionButtonLabel,
  resolveShotTransitionSeams,
} from "./TimelineTransitionControl";

const ui = (
  key: string,
  values: readonly (string | number | null | undefined)[] = []
) =>
  key.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)] ?? ""));

const shot1: StoryboardEditShot = {
  shotNo: 1,
  shotLabel: "01",
  stableShotId: "shot-1",
  posterUrl: null,
  extractedFrames: [],
  timing: {
    stableShotId: "shot-1",
    shotNo: 1,
    position: 0,
    startMs: 0,
    endMs: 4000,
    durationMs: 4000,
    startFrame: 0,
    durationFrames: 120,
    visualLayer: 0,
    stackOrder: 0,
    anchorFrames: [],
  },
  timelineItem: {
    stableShotId: "shot-1",
    position: 0,
    timelineStartFrame: 0,
    durationFrames: 120,
    included: true,
    plannedDurationMs: 4000,
    transform: DEFAULT_TIMELINE_TRANSFORM,
    visualLayer: 0,
    imageClips: [],
  },
};

function baseProps(
  overrides: Partial<TimelineContextActionBarProps> = {}
): TimelineContextActionBarProps {
  return {
    ui,
    multiSelect: false,
    batchPending: false,
    writePending: false,
    pendingAction: null,
    visualCommandPending: false,
    subtitlePending: false,
    audioPending: false,
    gapPending: false,
    pastePending: false,
    selectableVisuals: [],
    visualLayerCount: 2,
    batchSelection: null,
    lastSelectedDomain: "visual",
    selectedVisualObject: null,
    selectedSingleLayer: null,
    activeShot: shot1,
    selectedVisualShot: null,
    playheadMs: 1500,
    playheadFrame: 45,
    canDeleteSelectedVisualObjects: true,
    canEditVisuals: true,
    subtitleState: null,
    selectedSubtitleCue: null,
    selectedAudio: null,
    gapAtPlayhead: null,
    ...overrides,
  };
}

function collectNodes(node: unknown): Array<Record<string, any>> {
  if (!node || typeof node !== "object") return [];
  const el = node as { props?: Record<string, any> };
  const children = el.props?.children;
  return [
    el as Record<string, any>,
    ...React.Children.toArray(children).flatMap(collectNodes),
  ];
}

describe("resolveTimelineContextBarDomain", () => {
  it("prioritizes multi-select and read-only editions over normal domains", () => {
    expect(
      resolveTimelineContextBarDomain({
        multiSelect: true,
        isReadOnlyEdition: true,
        lastSelectedDomain: "subtitle",
        selectedVisualObject: null,
        hasActiveShot: true,
        hasSelectedSubtitle: true,
        hasSelectedAudio: true,
        hasGapAtPlayhead: true,
      })
    ).toBe("multi-select");

    expect(
      resolveTimelineContextBarDomain({
        multiSelect: false,
        isReadOnlyEdition: true,
        lastSelectedDomain: "subtitle",
        selectedVisualObject: { type: "story-shot", stableShotId: "shot-1", shotNo: 1 },
        hasActiveShot: true,
        hasSelectedSubtitle: true,
        hasSelectedAudio: false,
        hasGapAtPlayhead: false,
      })
    ).toBe("read-only");
  });

  it("follows the most recently clicked domain across visual, subtitle, audio, and gap", () => {
    expect(
      resolveTimelineContextBarDomain({
        multiSelect: false,
        isReadOnlyEdition: false,
        lastSelectedDomain: "subtitle",
        selectedVisualObject: { type: "story-shot", stableShotId: "shot-1", shotNo: 1 },
        hasActiveShot: true,
        hasSelectedSubtitle: true,
        hasSelectedAudio: false,
        hasGapAtPlayhead: false,
      })
    ).toBe("subtitle");

    expect(
      resolveTimelineContextBarDomain({
        multiSelect: false,
        isReadOnlyEdition: false,
        lastSelectedDomain: "audio",
        selectedVisualObject: null,
        hasActiveShot: true,
        hasSelectedSubtitle: false,
        hasSelectedAudio: true,
        hasGapAtPlayhead: false,
      })
    ).toBe("audio");

    expect(
      resolveTimelineContextBarDomain({
        multiSelect: false,
        isReadOnlyEdition: false,
        lastSelectedDomain: "visual",
        selectedVisualObject: null,
        hasActiveShot: false,
        hasSelectedSubtitle: false,
        hasSelectedAudio: false,
        hasGapAtPlayhead: true,
      })
    ).toBe("gap");
  });
});

describe("renderTimelineContextActionBar", () => {
  beforeEach(() => {
    clearContextBarActionRankingForTesting();
  });

  it("prefers gap over the active shot when the playhead sits in a blank area", () => {
    expect(
      resolveTimelineContextBarDomain({
        multiSelect: false,
        isReadOnlyEdition: false,
        lastSelectedDomain: "visual",
        selectedVisualObject: null,
        hasActiveShot: true,
        hasSelectedSubtitle: false,
        hasSelectedAudio: false,
        hasGapAtPlayhead: true,
      })
    ).toBe("gap");

    expect(
      resolveTimelineContextBarDomain({
        multiSelect: false,
        isReadOnlyEdition: false,
        lastSelectedDomain: "visual",
        selectedVisualObject: { type: "story-shot", stableShotId: "shot-1", shotNo: 1 },
        selectedShotContainsPlayhead: false,
        hasActiveShot: true,
        hasSelectedSubtitle: false,
        hasSelectedAudio: false,
        hasGapAtPlayhead: true,
      })
    ).toBe("gap");
  });

  it("detects leading, between, and tail gaps via findTimelineContextGap", () => {
    const timings = [
      { stableShotId: "s1", startMs: 3300, endMs: 10000, startFrame: 99, durationFrames: 201 },
      { stableShotId: "s2", startMs: 12000, endMs: 16000, startFrame: 360, durationFrames: 120 },
    ];
    expect(findTimelineContextGap(timings, 1200, true, 20000)?.kind).toBe("leading");
    expect(findTimelineContextGap(timings, 11000, true, 20000)?.kind).toBe("between");
    expect(findTimelineContextGap(timings, 18000, true, 20000)?.kind).toBe("tail");
    expect(findTimelineContextGap(timings, 5000, true, 20000)).toBeNull();
  });

  it("shows only 新建镜头 on leading/tail gaps and calls onFillGapWithShot", () => {
    const onFillGapWithShot = vi.fn();
    const onCreateGapTransition = vi.fn();
    const tree = renderTimelineContextActionBar(
      baseProps({
        selectedVisualObject: { type: "story-shot", stableShotId: "shot-1", shotNo: 1 },
        selectedVisualShot: {
          ...shot1,
          timing: { ...shot1.timing, startMs: 3300, endMs: 10000, startFrame: 99, durationFrames: 201 },
        },
        playheadMs: 1500,
        playheadFrame: 45,
        gapAtPlayhead: {
          kind: "leading",
          startFrame: 0,
          endFrame: 99,
          durationFrames: 99,
          beforeStableShotId: null,
          afterStableShotId: "shot-1",
        },
        onFillGapWithShot,
        onCreateGapTransition,
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    expect(html).toContain("空白处 · 3.3s");
    expect(html).toContain("新建镜头");
    expect(html).not.toContain("空白补齐");
    collectNodes(tree)
      .filter(n => n.type === "button")
      .find(b => b.props["data-testid"] === "context-bar-gap-new-shot")!
      .props.onClick();
    expect(onFillGapWithShot).toHaveBeenCalledWith({
      kind: "leading",
      startFrame: 0,
      endFrame: 99,
      durationFrames: 99,
      beforeStableShotId: null,
      afterStableShotId: "shot-1",
    });
  });

  it("hides unusable shot buttons and removes layer-nudge and anchor controls", () => {
    const tree = renderTimelineContextActionBar(
      baseProps({
        canSplitAt: () => false,
        canExtractAt: () => false,
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    // 切一刀和抽帧在这一处不可用，直接不显示；上移/下移/锚点已移除。
    expect(html).not.toContain("切一刀");
    expect(html).not.toContain("抽帧");
    expect(html).not.toContain("上移");
    expect(html).not.toContain("下移");
    expect(html).not.toContain("锚点");

    const shotLayer1 = {
      ...shot1,
      timing: { ...shot1.timing, visualLayer: 1 },
      timelineItem: { ...shot1.timelineItem!, visualLayer: 1 },
    };
    const upper = renderTimelineContextActionBar(
      baseProps({
        activeShot: shotLayer1,
        onRunShotAction: vi.fn(),
        canSplitAt: () => true,
        canExtractAt: () => true,
      })
    );
    const upperHtml = renderToStaticMarkup(upper as React.ReactElement);
    expect(upperHtml).toContain("切一刀");
    expect(upperHtml).toContain("抽帧");
    expect(upperHtml).not.toContain("上移");
    expect(upperHtml).not.toContain("下移");
    expect(upperHtml).not.toContain("锚点");
  });

  it("sends the playhead frame to chat first and falls back to selecting the shot", () => {
    const onRunShotAction = vi.fn();
    const tree = renderTimelineContextActionBar(baseProps({ onRunShotAction }));
    const chat = collectNodes(tree).find(
      n => n.type === "button" && n.props["data-testid"] === "context-bar-shot-chat"
    )!;

    // 测试环境没有 DOM，用 EventTarget 搭一个最小的 window。
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    vi.stubGlobal(
      "CustomEvent",
      class<T> extends Event {
        detail: T;
        constructor(type: string, init?: { detail: T }) {
          super(type);
          this.detail = init!.detail;
        }
      }
    );
    try {
      // 对话框接住了：只引用这一帧，不再走选中镜头。
      const accept = (event: Event) => {
        (event as CustomEvent<{ handled: boolean }>).detail.handled = true;
      };
      target.addEventListener("dt:playhead-frame-to-chat", accept);
      chat.props.onClick();
      target.removeEventListener("dt:playhead-frame-to-chat", accept);
      expect(onRunShotAction).not.toHaveBeenCalled();

      // 没人接住：退回原来的选中镜头。
      chat.props.onClick();
      expect(onRunShotAction).toHaveBeenCalledWith("selectShot", shot1, 1500);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders shot actions and dispatches split/add-music buttons without removed controls", () => {
    const onRunShotAction = vi.fn();
    const onAddMusicTrack = vi.fn();
    const tree = renderTimelineContextActionBar(
      baseProps({
        onRunShotAction,
        canSplitAt: () => true,
        canExtractAt: () => true,
        canInsertShot: true,
        canDeleteShot: true,
        canAddMusicTrack: true,
        onAddMusicTrack,
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    expect(html).not.toContain("多选画面");
    expect(html).not.toContain("Select clips");
    expect(html).toContain("第 01 镜 · V1");
    expect(html).toContain("切一刀");
    expect(html).toContain("抽帧");
    expect(html).toContain("引用到对话");
    expect(html).not.toContain("上移");
    expect(html).not.toContain("下移");
    expect(html).not.toContain("锚点");
    expect(html).toContain("加镜");
    expect(html).toContain("删除");
    expect(html).toContain("+ 音乐轨");

    const buttons = collectNodes(tree).filter(n => n.type === "button");
    buttons.find(b => b.props["data-testid"] === "context-bar-shot-split")!.props.onClick();
    expect(onRunShotAction).toHaveBeenCalledWith("split", shot1, 1500);
    buttons.find(b => b.props["data-testid"] === "context-bar-add-music-track")!.props.onClick();
    expect(onAddMusicTrack).toHaveBeenCalledTimes(1);
  });

  it("keeps delete-selected-visual-object and renders clip commands for image and owned video clips", () => {
    const onRunVisualCommand = vi.fn();
    const onRequestSingleDelete = vi.fn();
    const imageObj = {
      type: "image-clip" as const,
      clipId: "img-1",
      ownerStableShotId: "shot-1",
    };
    const imgTree = renderTimelineContextActionBar(
      baseProps({
        selectedVisualObject: imageObj,
        selectedSingleLayer: 1,
        onRunVisualCommand,
        onRequestSingleDelete,
        isVisualCommandAvailable: () => true,
      })
    );
    const imgHtml = renderToStaticMarkup(imgTree as React.ReactElement);
    expect(imgHtml).toContain("V2 · 图片");
    expect(imgHtml).toContain("delete-selected-visual-object");
    expect(imgHtml).not.toContain("下移");
    expect(imgHtml).not.toContain("上移");
    expect(imgHtml).not.toContain("锚点");
    expect(imgHtml).not.toContain("context-bar-visual-split");

    const videoObj = {
      type: "owned-video-clip" as const,
      clipId: "vid-1",
      ownerStableShotId: "shot-1",
    };
    const vidTree = renderTimelineContextActionBar(
      baseProps({
        selectedVisualObject: videoObj,
        selectedSingleLayer: 1,
        onRunVisualCommand,
        onRequestSingleDelete,
        isVisualCommandAvailable: () => true,
      })
    );
    expect(renderToStaticMarkup(vidTree as React.ReactElement)).toContain(
      "context-bar-visual-split"
    );
  });

  it("renders subtitle split/merge/delete actions and computes proportional caret split", () => {
    const subtitleState: TimelineSubtitleState = {
      tracks: [
        {
          id: "subtitle",
          cues: [
            {
              id: "cue-1",
              startFrame: 0,
              durationFrames: 60,
              text: "第一句字幕",
              provenance: { kind: "manual" },
              textRevision: 1,
              sourceTextRevision: 1,
              textEdited: false,
              timingEdited: false,
            },
            {
              id: "cue-2",
              startFrame: 60,
              durationFrames: 60,
              text: "第二句字幕台词",
              provenance: { kind: "manual" },
              textRevision: 2,
              sourceTextRevision: 1,
              textEdited: false,
              timingEdited: false,
            },
          ],
        },
      ],
    };
    const onSplitSubtitle = vi.fn();
    const onMergeSubtitle = vi.fn();
    const tree = renderTimelineContextActionBar(
      baseProps({
        lastSelectedDomain: "subtitle",
        subtitleState,
        selectedSubtitleCue: subtitleState.tracks[0].cues[1],
        playheadFrame: 90,
        onSplitSubtitle,
        onMergeSubtitle,
        onDeleteSubtitle: vi.fn(),
        onClearSubtitleSelection: vi.fn(),
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    expect(html).toContain("字幕 · 「第二句字幕台词」");
    expect(html).toContain("拆分");
    expect(html).toContain("合并上一条");
    expect(html).toContain("删除字幕");

    const buttons = collectNodes(tree).filter(n => n.type === "button");
    buttons.find(b => b.props["data-testid"] === "context-bar-subtitle-split")!.props.onClick();
    expect(onSplitSubtitle).toHaveBeenCalledWith({
      cueId: "cue-2",
      splitFrame: 90,
      caretIndex: 4,
      expectedTextRevision: 2,
    });
    buttons.find(b => b.props["data-testid"] === "context-bar-subtitle-merge-prev")!.props.onClick();
    expect(onMergeSubtitle).toHaveBeenCalledWith({
      cueId: "cue-2",
      direction: "previous",
    });
  });

  it("renders audio split/mute/gain/delete actions when an audio clip is active", () => {
    const clip: AudioClip = {
      id: "aud-1",
      assetId: 50,
      timelineStartFrame: 0,
      sourceInFrame: 0,
      sourceOutFrame: 120,
      durationFrames: 120,
      gain: 1,
      muted: false,
      fadeInFrames: 0,
      fadeOutFrames: 0,
    };
    const track: AudioTrack = {
      id: "music",
      label: "音乐 1",
      kind: "music",
      muted: false,
      defaultGain: 1,
      clips: [clip],
    };
    const onSplitAudio = vi.fn();
    const onSetAudioGain = vi.fn();
    const onSetAudioMuted = vi.fn();
    const tree = renderTimelineContextActionBar(
      baseProps({
        lastSelectedDomain: "audio",
        selectedAudio: { track, clip },
        playheadFrame: 45,
        onSplitAudio,
        onSetAudioGain,
        onSetAudioMuted,
        onDeleteAudio: vi.fn(),
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    expect(html).toContain("音乐 1 · 00:01 · 100%");
    const buttons = collectNodes(tree).filter(n => n.type === "button");
    buttons.find(b => b.props["data-testid"] === "context-bar-audio-split")!.props.onClick();
    expect(onSplitAudio).toHaveBeenCalledWith({ clipId: "aud-1", atFrame: 45 });
    buttons.find(b => b.props["data-testid"] === "context-bar-audio-gain-up")!.props.onClick();
    expect(onSetAudioGain).toHaveBeenCalledWith({ clipId: "aud-1", gain: 1.1 });
    buttons.find(b => b.props["data-testid"] === "context-bar-audio-mute")!.props.onClick();
    expect(onSetAudioMuted).toHaveBeenCalledWith({ clipId: "aud-1", muted: true });
  });

  it("renders gap-fill and read-only edition switch actions when applicable", () => {
    const onCreateGapTransition = vi.fn();
    const gapTree = renderTimelineContextActionBar(
      baseProps({
        activeShot: null,
        gapAtPlayhead: { beforeStableShotId: "s1", afterStableShotId: "s2" },
        onCreateGapTransition,
      })
    );
    expect(renderToStaticMarkup(gapTree as React.ReactElement)).toContain(
      "空白补齐"
    );
    collectNodes(gapTree)
      .filter(n => n.type === "button")
      .find(b => b.props["data-testid"] === "context-bar-gap-fill")!
      .props.onClick();
    expect(onCreateGapTransition).toHaveBeenCalledWith({
      beforeStableShotId: "s1",
      afterStableShotId: "s2",
    });

    const onOpenInCurrentCut = vi.fn();
    const roTree = renderTimelineContextActionBar(
      baseProps({
        canDeleteSelectedVisualObjects: false,
        canEditVisuals: false,
        onOpenInCurrentCut,
        onRunShotAction: vi.fn(),
      })
    );
    const roHtml = renderToStaticMarkup(roTree as React.ReactElement);
    expect(roHtml).toContain("预览版");
    expect(roHtml).toContain("在当前剪辑中编辑");
  });

  it("renders compact pure-Chinese controls only when multi-select mode is active", () => {
    const onDeleteBatch = vi.fn();
    const onCancelMultiSelect = vi.fn();
    const img1 = { type: "image-clip" as const, clipId: "i1", ownerStableShotId: "shot-1" };
    const img2 = { type: "image-clip" as const, clipId: "i2", ownerStableShotId: "shot-1" };
    const tree = renderTimelineContextActionBar(
      baseProps({
        multiSelect: true,
        selectableVisuals: [
          { object: img1, layer: 1 },
          { object: img2, layer: 1 },
        ],
        batchSelection: { layer: 1, objects: [img1, img2] },
        onDeleteBatch,
        onCancelMultiSelect,
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    expect(html).toContain("V2 · 已选 2 项");
    expect(html).toContain("全选 V2");
    expect(html).toContain("批量删除 (2)");
    expect(html).toContain("取消");
    expect(html).not.toContain("Select all");
    expect(html).not.toContain("Cancel selection");

    const buttons = collectNodes(tree).filter(n => n.type === "button");
    buttons.find(b => b.props["data-testid"] === "context-bar-cancel-multi-select")!.props.onClick();
    expect(onCancelMultiSelect).toHaveBeenCalledTimes(1);
    buttons.find(b => String(collectNodes(b).map(x => x.props?.children)).includes("批量删除"))?.props.onClick();
    expect(onDeleteBatch).toHaveBeenCalledTimes(1);
  });

  it("shows the contextual speed pill only for video-backed shots and owned video clips", () => {
    const onSetVideoPlaybackRate = vi.fn();
    const videoShot: StoryboardEditShot = {
      ...shot1,
      timelineItem: {
        stableShotId: "shot-1",
        position: 0,
        timelineStartFrame: 0,
        durationFrames: 120,
        included: true,
        plannedDurationMs: 4000,
        transform: DEFAULT_TIMELINE_TRANSFORM,
        primaryVideoEdit: {
          takeId: 77,
          sourceStartSec: 0,
          sourceEndSec: 4,
          effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, playbackRate: 1.5 },
        },
      },
    };
    const shotTree = renderTimelineContextActionBar(
      baseProps({
        shots: [videoShot],
        activeShot: videoShot,
        selectedVisualShot: videoShot,
        onSetVideoPlaybackRate,
      })
    );
    const speedNode = collectNodes(shotTree).find(
      node => node.props?.testId === undefined && node.props?.playbackRate === 1.5
    );
    expect(speedNode).toBeDefined();

    const staticShot: StoryboardEditShot = {
      ...shot1,
      primaryFrameSource: null,
      timelineItem: {
        stableShotId: "shot-1",
        position: 0,
        timelineStartFrame: 0,
        durationFrames: 120,
        included: true,
        plannedDurationMs: 4000,
        transform: DEFAULT_TIMELINE_TRANSFORM,
      },
    };
    const staticTree = renderTimelineContextActionBar(
      baseProps({
        shots: [staticShot],
        activeShot: staticShot,
        selectedVisualShot: staticShot,
        onSetVideoPlaybackRate,
      })
    );
    expect(
      collectNodes(staticTree).find(node => node.props?.playbackRate != null)
    ).toBeUndefined();

    const imageClipTree = renderTimelineContextActionBar(
      baseProps({
        shots: [videoShot],
        selectedVisualObject: {
          type: "image-clip",
          clipId: "img-1",
          ownerStableShotId: "shot-1",
        },
        selectedSingleLayer: 1,
        onSetVideoPlaybackRate,
      })
    );
    expect(
      collectNodes(imageClipTree).find(node => node.props?.playbackRate != null)
    ).toBeUndefined();
  });

  it("renders 倒放 right after 倍速 for video shots, toggles active state, and hides it for image clips", () => {
    const onSetVideoPlaybackRate = vi.fn();
    const onToggleVideoReverse = vi.fn();
    const videoShot: StoryboardEditShot = {
      ...shot1,
      timelineItem: {
        stableShotId: "shot-1",
        position: 0,
        timelineStartFrame: 0,
        durationFrames: 120,
        included: true,
        plannedDurationMs: 4000,
        transform: DEFAULT_TIMELINE_TRANSFORM,
        primaryVideoEdit: {
          takeId: 77,
          sourceStartSec: 0,
          sourceEndSec: 4,
          effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, playbackRate: 1, reverse: false },
        },
      },
    };
    const tree = renderTimelineContextActionBar(
      baseProps({
        shots: [videoShot],
        activeShot: videoShot,
        selectedVisualShot: videoShot,
        onSetVideoPlaybackRate,
        onToggleVideoReverse,
      })
    );
    const allNodes = collectNodes(tree);
    const speedIdx = allNodes.findIndex(n => n.props?.playbackRate === 1);
    const reverseIdx = allNodes.findIndex(
      n => n.type === "button" && n.props?.["data-testid"] === "context-bar-shot-reverse"
    );
    expect(speedIdx).toBeGreaterThan(-1);
    expect(reverseIdx).toBeGreaterThan(speedIdx);
    const reverseBtn = allNodes[reverseIdx]!;
    expect(reverseBtn.props["aria-pressed"]).toBe(false);
    expect(reverseBtn.props.children).toBe("倒放");
    reverseBtn.props.onClick();
    expect(onToggleVideoReverse).toHaveBeenCalledWith(
      { type: "story-shot", stableShotId: "shot-1", shotNo: 1 },
      true
    );

    const reversedShot: StoryboardEditShot = {
      ...videoShot,
      timelineItem: {
        ...videoShot.timelineItem!,
        primaryVideoEdit: {
          ...videoShot.timelineItem!.primaryVideoEdit!,
          effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, playbackRate: 1, reverse: true },
        },
      },
    };
    const reversedTree = renderTimelineContextActionBar(
      baseProps({
        shots: [reversedShot],
        activeShot: reversedShot,
        selectedVisualShot: reversedShot,
        onSetVideoPlaybackRate,
        onToggleVideoReverse,
      })
    );
    const reversedBtn = collectNodes(reversedTree).find(
      n => n.type === "button" && n.props?.["data-testid"] === "context-bar-shot-reverse"
    )!;
    expect(reversedBtn.props["aria-pressed"]).toBe(true);
    expect(reversedBtn.props.children).toBe("已倒放");

    const imageClipTree = renderTimelineContextActionBar(
      baseProps({
        shots: [videoShot],
        selectedVisualObject: {
          type: "image-clip",
          clipId: "img-1",
          ownerStableShotId: "shot-1",
        },
        selectedSingleLayer: 1,
        onSetVideoPlaybackRate,
        onToggleVideoReverse,
      })
    );
    expect(
      collectNodes(imageClipTree).find(
        n => n.props?.["data-testid"] === "context-bar-visual-reverse"
      )
    ).toBeUndefined();
  });

  it("hides 撤销 when nothing was modified, shows it before domain controls once modified, and hides it in read-only/multi-select modes", () => {
    const onUndo = vi.fn();

    const cleanTree = renderTimelineContextActionBar(
      baseProps({ canUndo: false, onUndo })
    );
    expect(renderToStaticMarkup(cleanTree as React.ReactElement)).not.toContain(
      "context-bar-undo"
    );

    const enabledTree = renderTimelineContextActionBar(
      baseProps({ canUndo: true, onUndo })
    );
    const enabledBtn = collectNodes(enabledTree).find(
      n => n.type === "button" && n.props["data-testid"] === "context-bar-undo"
    )!;
    expect(enabledBtn).toBeDefined();
    expect(enabledBtn.props.disabled).toBe(false);
    const enabledHtml = renderToStaticMarkup(enabledTree as React.ReactElement);
    expect(enabledHtml).toContain("撤销");
    expect(enabledHtml.indexOf("context-bar-undo")).toBeLessThan(
      enabledHtml.indexOf("context-bar-target-badge")
    );
    enabledBtn.props.onClick();
    expect(onUndo).toHaveBeenCalledTimes(1);

    const readOnlyTree = renderTimelineContextActionBar(
      baseProps({ canUndo: true, onUndo, onOpenInCurrentCut: vi.fn() })
    );
    expect(renderToStaticMarkup(readOnlyTree as React.ReactElement)).not.toContain(
      "context-bar-undo"
    );

    const multiTree = renderTimelineContextActionBar(
      baseProps({ canUndo: true, onUndo, multiSelect: true })
    );
    expect(renderToStaticMarkup(multiTree as React.ReactElement)).not.toContain(
      "context-bar-undo"
    );
  });

  it("hides unavailable subtitle, audio, and visual-clip buttons instead of rendering disabled controls", () => {
    const subtitleState: TimelineSubtitleState = {
      tracks: [
        {
          id: "subtitle",
          cues: [
            {
              id: "cue-only",
              startFrame: 0,
              durationFrames: 30,
              text: "唯一字幕",
              provenance: { kind: "manual" },
              textRevision: 1,
              sourceTextRevision: 1,
              textEdited: false,
              timingEdited: false,
            },
          ],
        },
      ],
    };
    const subHtml = renderToStaticMarkup(
      renderTimelineContextActionBar(
        baseProps({
          lastSelectedDomain: "subtitle",
          subtitleState,
          selectedSubtitleCue: subtitleState.tracks[0].cues[0],
          playheadFrame: 0, // outside split range
          onSplitSubtitle: vi.fn(),
          onMergeSubtitle: vi.fn(),
          onDeleteSubtitle: vi.fn(),
        })
      ) as React.ReactElement
    );
    expect(subHtml).not.toContain("context-bar-subtitle-split");
    expect(subHtml).not.toContain("context-bar-subtitle-merge-prev");
    expect(subHtml).not.toContain("context-bar-subtitle-merge-next");
    expect(subHtml).toContain("context-bar-subtitle-delete");

    const clip: AudioClip = {
      id: "aud-max",
      assetId: 51,
      timelineStartFrame: 10,
      sourceInFrame: 0,
      sourceOutFrame: 120,
      durationFrames: 120,
      gain: 2,
      muted: false,
      fadeInFrames: 0,
      fadeOutFrames: 0,
    };
    const track: AudioTrack = {
      id: "sfx",
      label: "音效",
      kind: "sfx",
      muted: false,
      defaultGain: 1,
      clips: [clip],
    };
    const audHtml = renderToStaticMarkup(
      renderTimelineContextActionBar(
        baseProps({
          lastSelectedDomain: "audio",
          selectedAudio: { track, clip },
          playheadFrame: 10, // at clip start -> cannot split
          onSplitAudio: vi.fn(),
          onSetAudioMuted: vi.fn(),
          onSetAudioGain: vi.fn(),
          onDeleteAudio: vi.fn(),
        })
      ) as React.ReactElement
    );
    expect(audHtml).not.toContain("context-bar-audio-split");
    expect(audHtml).not.toContain("context-bar-audio-gain-up");
    expect(audHtml).toContain("context-bar-audio-gain-down");
    expect(audHtml).toContain("context-bar-audio-mute");

    const clipHtml = renderToStaticMarkup(
      renderTimelineContextActionBar(
        baseProps({
          selectedVisualObject: {
            type: "owned-video-clip",
            clipId: "vid-1",
            ownerStableShotId: "shot-1",
          },
          selectedSingleLayer: 0,
          onRunVisualCommand: vi.fn(),
          isVisualCommandAvailable: (_obj, cmd) => cmd === "copy",
          canDeleteSelectedVisualObjects: true,
        })
      ) as React.ReactElement
    );
    expect(clipHtml).not.toContain("context-bar-visual-split");
    expect(clipHtml).not.toContain("context-bar-visual-extract");
    expect(clipHtml).not.toContain("context-bar-visual-chat");
    expect(clipHtml).toContain("context-bar-visual-copy");
  });

  it("floats the user's most frequently used shot buttons to the front", () => {
    const props = baseProps({
      onRunShotAction: vi.fn(),
      onRunVisualCommand: vi.fn(),
      isVisualCommandAvailable: () => true,
      canSplitAt: () => true,
      canExtractAt: () => true,
      canInsertShot: true,
      canDeleteShot: true,
    });
    const clickButton = (testId: string) => {
      const tree = renderTimelineContextActionBar(props);
      collectNodes(tree)
        .find(n => n.type === "button" && n.props["data-testid"] === testId)!
        .props.onClick();
    };
    clickButton("context-bar-shot-delete");
    clickButton("context-bar-shot-copy");
    clickButton("context-bar-shot-delete");

    const rankedHtml = renderToStaticMarkup(
      renderTimelineContextActionBar(props) as React.ReactElement
    );
    const deleteIdx = rankedHtml.indexOf("context-bar-shot-delete");
    const copyIdx = rankedHtml.indexOf("context-bar-shot-copy");
    const splitIdx = rankedHtml.indexOf("context-bar-shot-split");
    const extractIdx = rankedHtml.indexOf("context-bar-shot-extract");
    expect(deleteIdx).toBeGreaterThan(-1);
    expect(deleteIdx).toBeLessThan(copyIdx);
    expect(copyIdx).toBeLessThan(splitIdx);
    expect(splitIdx).toBeLessThan(extractIdx);
  });

  it("renders 第 XX 镜 · 01段 · V1 badge for owned video segment clips", () => {
    const segShot: StoryboardEditShot = {
      ...shot1,
      shotNo: 3,
      shotLabel: "03",
      stableShotId: "sh-03",
      timelineItem: {
        ...shot1.timelineItem!,
        stableShotId: "sh-03",
        visualClipsReplacePrimary: true,
        visualClips: [
          {
            id: "seg-1",
            takeId: 1707,
            rangeId: 0,
            sourceStableShotId: "sh-03",
            videoUrl: "/api/videos/take-1700.mp4",
            visualLayer: 0,
            label: "01段",
            sourceStartSec: 0,
            sourceEndSec: 3.167,
            offsetMs: 0,
            durationMs: 3167,
          },
        ],
      },
    };
    const tree = renderTimelineContextActionBar(
      baseProps({
        shots: [segShot],
        activeShot: segShot,
        selectedVisualObject: {
          type: "owned-video-clip",
          clipId: "seg-1",
          ownerStableShotId: "sh-03",
        },
        selectedSingleLayer: 0,
      })
    );
    expect(renderToStaticMarkup(tree as React.ReactElement)).toContain(
      "第 03 镜 · 01段 · V1"
    );
  });
});

describe("shot transition control in context action bar", () => {
  const shot2: StoryboardEditShot = {
    ...shot1,
    shotNo: 2,
    shotLabel: "02",
    stableShotId: "shot-2",
    timing: {
      ...shot1.timing,
      stableShotId: "shot-2",
      shotNo: 2,
      position: 1,
      startMs: 4000,
      endMs: 8000,
      startFrame: 120,
    },
  };
  const shot3: StoryboardEditShot = {
    ...shot1,
    shotNo: 3,
    shotLabel: "03",
    stableShotId: "shot-3",
    timing: {
      ...shot1.timing,
      stableShotId: "shot-3",
      shotNo: 3,
      position: 2,
      startMs: 8000,
      endMs: 12000,
      startFrame: 240,
    },
  };

  it("resolves incoming/outgoing seams, nearest default side, and labels", () => {
    const incoming = {
      leftStableShotId: "shot-1",
      rightStableShotId: "shot-2",
      boundaryFrame: 120,
      kind: "dipBlack" as const,
      disabledReason: null,
    };
    const outgoing = {
      leftStableShotId: "shot-2",
      rightStableShotId: "shot-3",
      boundaryFrame: 240,
      disabledReason: null,
    };
    const seams = resolveShotTransitionSeams(shot2, [shot1, shot2, shot3], [incoming, outgoing]);
    expect(seams.incoming?.leftLabel).toBe("01");
    expect(seams.incoming?.rightLabel).toBe("02");
    expect(seams.outgoing?.leftLabel).toBe("02");
    expect(seams.outgoing?.rightLabel).toBe("03");
    expect(defaultTransitionSeamSide(seams, shot2.timing, 4500)).toBe("incoming");
    expect(defaultTransitionSeamSide(seams, shot2.timing, 7600)).toBe("outgoing");
    expect(formatTransitionButtonLabel({ incoming: null, outgoing: seams.outgoing! })).toBe("转场");
    expect(formatTransitionButtonLabel(seams)).toBe("转场·闪黑");
    expect(
      formatTransitionButtonLabel({
        incoming: { ...seams.incoming!, seam: { ...incoming, kind: "dipBlack" } },
        outgoing: { ...seams.outgoing!, seam: { ...outgoing, kind: "dipBlack" } },
      })
    ).toBe("转场·闪黑");
    expect(
      formatTransitionButtonLabel({
        incoming: { ...seams.incoming!, seam: { ...incoming, kind: "dipBlack" } },
        outgoing: { ...seams.outgoing!, seam: { ...outgoing, kind: "slide" } },
      })
    ).toBe("转场(2)");
  });

  it("renders 转场 button only when the selected shot has an adjacent seam", () => {
    const withoutSeam = renderTimelineContextActionBar(
      baseProps({
        shots: [shot1, shot2],
        activeShot: shot2,
        playheadMs: 5000,
        transitionSeams: [],
        onSetTransition: vi.fn(),
      })
    );
    expect(renderToStaticMarkup(withoutSeam as React.ReactElement)).not.toContain(
      "context-bar-shot-transition"
    );

    const withSeam = renderTimelineContextActionBar(
      baseProps({
        shots: [shot1, shot2],
        activeShot: shot2,
        playheadMs: 5000,
        transitionSeams: [
          {
            leftStableShotId: "shot-1",
            rightStableShotId: "shot-2",
            boundaryFrame: 120,
            kind: "dipBlack",
            disabledReason: null,
          },
        ],
        onSetTransition: vi.fn(),
      })
    );
    const html = renderToStaticMarkup(withSeam as React.ReactElement);
    expect(html).toContain("context-bar-shot-transition");
    expect(html).toContain("转场·闪黑");
  });

  it("renders inline subtitle editor when onEditSubtitleText is provided and hides voice update button until text changes", () => {
    const subtitleState: TimelineSubtitleState = {
      tracks: [
        {
          id: "subtitle",
          cues: [
            {
              id: "cue-edit-1",
              startFrame: 0,
              durationFrames: 60,
              text: "这张合影里，最左是父亲，最右是母亲。",
              provenance: { kind: "manual" },
              textRevision: 3,
              sourceTextRevision: 1,
              textEdited: false,
              timingEdited: false,
            },
          ],
        },
      ],
    };
    const cue = subtitleState.tracks[0].cues[0];
    const onEditSubtitleText = vi.fn();
    const onUpdateSubtitleVoice = vi.fn();
    const tree = renderTimelineContextActionBar(
      baseProps({
        lastSelectedDomain: "subtitle",
        subtitleState,
        selectedSubtitleCue: cue,
        onEditSubtitleText,
        onUpdateSubtitleVoice,
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    expect(html).toContain("字幕 ·");
    expect(html).toContain('data-testid="context-bar-subtitle-input"');
    expect(html).toContain('data-timeline-media-keyboard="true"');
    expect(html).toContain("这张合影里，最左是父亲，最右是母亲。");
    expect(html).not.toContain("context-bar-subtitle-update-voice");
  });

  it("shows 更新对应声音？ right after editing input and calls onUpdateSubtitleVoice with cue id", () => {
    const subtitleState: TimelineSubtitleState = {
      tracks: [
        {
          id: "subtitle",
          cues: [
            {
              id: "cue-edit-2",
              startFrame: 0,
              durationFrames: 60,
              text: "修改后的字幕文字",
              provenance: { kind: "manual" },
              textRevision: 4,
              sourceTextRevision: 1,
              textEdited: true,
              timingEdited: false,
            },
          ],
        },
      ],
    };
    const cue = subtitleState.tracks[0].cues[0];
    const onUpdateSubtitleVoice = vi.fn();
    const tree = renderTimelineContextActionBar(
      baseProps({
        lastSelectedDomain: "subtitle",
        subtitleState,
        selectedSubtitleCue: cue,
        onEditSubtitleText: vi.fn(),
        subtitleNeedsVoiceUpdate: true,
        onUpdateSubtitleVoice,
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    expect(html).toContain("context-bar-subtitle-input");
    expect(html).toContain("context-bar-subtitle-update-voice");
    expect(html).toContain("更新对应声音？");
    const buttons = collectNodes(tree).filter(n => n.type === "button");
    buttons
      .find(b => b.props["data-testid"] === "context-bar-subtitle-update-voice")!
      .props.onClick();
    expect(onUpdateSubtitleVoice).toHaveBeenCalledWith("cue-edit-2");
  });

  it("labels screen-text cues as 屏幕文字 and never shows 更新对应声音？", () => {
    const subtitleState: TimelineSubtitleState = {
      tracks: [
        {
          id: SCREEN_TEXT_TRACK_ID,
          cues: [
            {
              id: "screen-cue-1",
              startFrame: 0,
              durationFrames: 60,
              text: "一九四五年秋",
              provenance: { kind: "manual" },
              textRevision: 1,
              sourceTextRevision: 1,
              textEdited: false,
              timingEdited: false,
            },
          ],
        },
      ],
    };
    const tree = renderTimelineContextActionBar(
      baseProps({
        lastSelectedDomain: "subtitle",
        subtitleState,
        selectedSubtitleCue: subtitleState.tracks[0].cues[0],
        onEditSubtitleText: vi.fn(),
        subtitleNeedsVoiceUpdate: true,
        onUpdateSubtitleVoice: vi.fn(),
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    expect(html).toContain("屏幕文字 ·");
    expect(html).not.toContain("context-bar-subtitle-update-voice");
  });

  it("renders 转场 button for owned-video-clip selections but not image-clip selections", () => {
    const seams = [
      {
        leftStableShotId: "shot-1",
        rightStableShotId: "shot-2",
        boundaryFrame: 120,
        kind: "dipBlack" as const,
        disabledReason: null,
      },
    ];
    const ownedTree = renderTimelineContextActionBar(
      baseProps({
        shots: [shot1, shot2],
        selectedVisualObject: {
          type: "owned-video-clip",
          clipId: "vc-1",
          ownerStableShotId: "shot-2",
        },
        selectedSingleLayer: 1,
        playheadMs: 4500,
        playheadFrame: 135,
        transitionSeams: seams,
        onSetTransition: vi.fn(),
        onRunVisualCommand: vi.fn(),
      })
    );
    const ownedHtml = renderToStaticMarkup(ownedTree as React.ReactElement);
    expect(ownedHtml).toContain("context-bar-visual-transition");
    expect(ownedHtml).toContain("转场·闪黑");

    const imageTree = renderTimelineContextActionBar(
      baseProps({
        shots: [shot1, shot2],
        selectedVisualObject: {
          type: "image-clip",
          clipId: "img-1",
          ownerStableShotId: "shot-2",
        },
        selectedSingleLayer: 1,
        playheadMs: 4500,
        playheadFrame: 135,
        transitionSeams: seams,
        onSetTransition: vi.fn(),
        onRunVisualCommand: vi.fn(),
      })
    );
    expect(renderToStaticMarkup(imageTree as React.ReactElement)).not.toContain(
      "context-bar-visual-transition"
    );
  });

  it("shows cross-domain multi-select summary and hides same-layer batch delete", () => {
    const tree = renderTimelineContextActionBar(
      baseProps({
        multiSelect: true,
        batchSelection: null,
        multiSelectionSummary: {
          visualCount: 2,
          subtitleCount: 2,
          audioCount: 0,
          linkedCount: 2,
        },
        onCancelMultiSelect: vi.fn(),
      })
    );
    const html = renderToStaticMarkup(tree as React.ReactElement);
    expect(html).toContain("已选 4 项（2 画面 · 2 字幕） · +2 关联 · 拖动任一项一起移动");
    expect(html).not.toContain("批量删除");
    expect(html).not.toContain("全选 V");
    expect(html).toContain("取消");
  });

  it("pins 转场 immediately before usage-ranked actions in both shot and visual-clip domains", () => {
    clearContextBarActionRankingForTesting();
    for (let i = 0; i < 4; i += 1) {
      for (const action of ["delete", "split", "extract", "chat", "reverse", "speed"]) {
        recordContextBarActionUsage("shot", action);
        recordContextBarActionUsage("visual-clip", action);
      }
    }
    const seams = [
      {
        leftStableShotId: "shot-1",
        rightStableShotId: "shot-2",
        boundaryFrame: 120,
        kind: "crossfade" as const,
        disabledReason: null,
      },
    ];

    const shotTree = renderTimelineContextActionBar(
      baseProps({
        shots: [shot1, shot2],
        activeShot: shot2,
        playheadMs: 4500,
        playheadFrame: 135,
        canSplitAt: () => true,
        canExtractAt: () => true,
        canDeleteShot: true,
        onRunShotAction: vi.fn(),
        transitionSeams: seams,
        onSetTransition: vi.fn(),
      })
    );
    const shotHtml = renderToStaticMarkup(shotTree as React.ReactElement);
    const shotTransitionIdx = shotHtml.indexOf("context-bar-shot-transition");
    expect(shotTransitionIdx).toBeGreaterThan(-1);
    for (const testId of [
      "context-bar-shot-delete",
      "context-bar-shot-split",
      "context-bar-shot-extract",
      "context-bar-shot-chat",
    ]) {
      const idx = shotHtml.indexOf(testId);
      expect(idx).toBeGreaterThan(shotTransitionIdx);
    }

    const clipTree = renderTimelineContextActionBar(
      baseProps({
        shots: [shot1, shot2],
        selectedVisualObject: {
          type: "owned-video-clip",
          clipId: "vc-1",
          ownerStableShotId: "shot-2",
        },
        selectedSingleLayer: 1,
        playheadMs: 4500,
        playheadFrame: 135,
        transitionSeams: seams,
        onSetTransition: vi.fn(),
        onRunVisualCommand: vi.fn(),
        canDeleteSelectedVisualObjects: true,
      })
    );
    const clipHtml = renderToStaticMarkup(clipTree as React.ReactElement);
    const clipTransitionIdx = clipHtml.indexOf("context-bar-visual-transition");
    expect(clipTransitionIdx).toBeGreaterThan(-1);
    for (const testId of [
      "delete-selected-visual-object",
      "context-bar-visual-chat",
    ]) {
      const idx = clipHtml.indexOf(testId);
      expect(idx).toBeGreaterThan(clipTransitionIdx);
    }
    clearContextBarActionRankingForTesting();
  });

  it("distinguishes 画面 / 文字 / 声音 domains and renders inline audio input with auto-inferred scope", () => {
    const onOpenAudioCreation = vi.fn();
    const idleTree = renderTimelineContextActionBar(
      baseProps({
        shots: [],
        activeShot: null,
        canAddMusicTrack: true,
        onAddMusicTrack: vi.fn(),
        onOpenAudioCreation,
      })
    );
    const idleHtml = renderToStaticMarkup(idleTree as React.ReactElement);
    expect(idleHtml).toContain("+ 配乐");
    expect(idleHtml).not.toContain("+ 音乐轨");
    collectNodes(idleTree)
      .filter(n => n.type === "button")
      .find(b => b.props["data-testid"] === "context-bar-add-music-track")!
      .props.onClick();
    expect(onOpenAudioCreation).toHaveBeenCalledWith("music", { scope: "story" });

    // 1. Visual domain badge
    const visualHtml = renderToStaticMarkup(
      renderTimelineContextActionBar(baseProps()) as React.ReactElement
    );
    expect(visualHtml).toContain('data-context-domain="shot"');
    expect(visualHtml).toContain('data-context-badge-category="visual"');
    expect(visualHtml).toContain(">画面<");

    // 2. Text domain badge
    const subtitleState: TimelineSubtitleState = {
      tracks: [
        {
          id: "subtitle",
          cues: [
            {
              id: "cue-1",
              startFrame: 0,
              durationFrames: 90,
              text: "你好世界",
              provenance: { kind: "manual" },
              textRevision: 1,
              sourceTextRevision: 1,
              textEdited: false,
              timingEdited: false,
            },
          ],
        },
      ],
    };
    const textHtml = renderToStaticMarkup(
      renderTimelineContextActionBar(
        baseProps({
          lastSelectedDomain: "subtitle",
          subtitleState,
          selectedSubtitleCue: subtitleState.tracks[0].cues[0],
          onEditSubtitleText: vi.fn(),
        })
      ) as React.ReactElement
    );
    expect(textHtml).toContain('data-context-domain="subtitle"');
    expect(textHtml).toContain('data-context-badge-category="text"');
    expect(textHtml).toContain(">文字<");
    expect(textHtml).toContain("context-bar-subtitle-input");

    // 3. Audio domain badge (music) + inline input
    onOpenAudioCreation.mockClear();
    const musicTrack: AudioTrack = {
      id: "music",
      label: "音乐 1",
      kind: "music",
      muted: false,
      defaultGain: 1,
      clips: [],
    };
    const musicClip: AudioClip = {
      id: "music-clip-1",
      assetId: 47,
      timelineStartFrame: 0,
      sourceInFrame: 0,
      sourceOutFrame: 300,
      durationFrames: 300,
      gain: 1,
      muted: false,
      fadeInFrames: 0,
      fadeOutFrames: 0,
    };
    const audioTree = renderTimelineContextActionBar(
      baseProps({
        lastSelectedDomain: "audio",
        playheadMs: 69_000,
        playheadFrame: 2070,
        selectedAudio: { track: musicTrack, clip: musicClip },
        onSetAudioMuted: vi.fn(),
        onSetAudioGain: vi.fn(),
        onDeleteAudio: vi.fn(),
        onOpenAudioCreation,
      })
    );
    const audioHtml = renderToStaticMarkup(audioTree as React.ReactElement);
    expect(audioHtml).toContain('data-context-domain="audio"');
    expect(audioHtml).toContain('data-context-badge-category="audio"');
    expect(audioHtml).toContain(">声音<");
    expect(audioHtml).toContain("01:09");
    expect(audioHtml).toContain("context-bar-audio-input");
    const genIdx = audioHtml.indexOf("context-bar-audio-generate");
    expect(genIdx).toBeGreaterThan(-1);
    expect(audioHtml).toContain("重做配乐");
    expect(audioHtml.indexOf("context-bar-audio-mute")).toBeGreaterThan(genIdx);

    // 4. Audio domain badge (sfx) + 1-second placeholder
    const sfxTrack: AudioTrack = {
      id: "sfx",
      label: "音效",
      kind: "sfx",
      muted: false,
      defaultGain: 1,
      clips: [],
    };
    const sfxClip: AudioClip = {
      id: "sfx-clip-1",
      assetId: 98,
      timelineStartFrame: 2070,
      sourceInFrame: 0,
      sourceOutFrame: 90,
      durationFrames: 90,
      gain: 1,
      muted: false,
      fadeInFrames: 0,
      fadeOutFrames: 0,
    };
    const sfxHtml = renderToStaticMarkup(
      renderTimelineContextActionBar(
        baseProps({
          lastSelectedDomain: "audio",
          playheadMs: 69_000,
          playheadFrame: 2070,
          selectedAudio: { track: sfxTrack, clip: sfxClip },
          onSetAudioMuted: vi.fn(),
          onSetAudioGain: vi.fn(),
          onDeleteAudio: vi.fn(),
          onOpenAudioCreation,
        })
      ) as React.ReactElement
    );
    expect(sfxHtml).toContain("音效 · 01:09 · 100%");
    expect(sfxHtml).toContain("这1秒要改什么音效");
    expect(sfxHtml).toContain("改音效");

    // 5. Narration track also accepts inline free mix edits when onAdjustAudioRange is wired
    const narrationTrack: AudioTrack = {
      id: "narration",
      label: "旁白",
      kind: "narration",
      muted: false,
      defaultGain: 1,
      clips: [],
    };
    const narrationClip: AudioClip = {
      id: "nar-clip-1",
      assetId: 92,
      timelineStartFrame: 0,
      sourceInFrame: 0,
      sourceOutFrame: 2970,
      durationFrames: 2970,
      gain: 1,
      muted: false,
      fadeInFrames: 0,
      fadeOutFrames: 0,
    };
    const narHtml = renderToStaticMarkup(
      renderTimelineContextActionBar(
        baseProps({
          lastSelectedDomain: "audio",
          playheadMs: 67_000,
          playheadFrame: 2010,
          selectedAudio: { track: narrationTrack, clip: narrationClip },
          onAdjustAudioRange: vi.fn(async () => true),
        })
      ) as React.ReactElement
    );
    expect(narHtml).toContain("旁白 · 01:07 · 100%");
    expect(narHtml).toContain("context-bar-audio-input");
    expect(narHtml).not.toContain("context-bar-audio-generate");
  });
});
