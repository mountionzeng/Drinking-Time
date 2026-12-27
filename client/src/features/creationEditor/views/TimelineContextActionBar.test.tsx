import {
  DEFAULT_TIMELINE_TRANSFORM,
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
} from "@shared/storyMaterial";
import type { TimelineSubtitleState } from "@shared/timelineSubtitleModel";
import type { AudioClip, AudioTrack } from "@shared/timelineAudioModel";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  renderTimelineContextActionBar,
  resolveTimelineContextBarDomain,
  type TimelineContextActionBarProps,
} from "./TimelineContextActionBar";
import type { StoryboardEditShot } from "./StoryboardVisualLayerRow";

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
    expect(html).toContain("音乐 1 · 100%");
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

  it("renders 返回 undo button before domain controls when editable and hides it in read-only/multi-select modes", () => {
    const onUndo = vi.fn();

    const disabledTree = renderTimelineContextActionBar(
      baseProps({ canUndo: false, onUndo })
    );
    const disabledBtn = collectNodes(disabledTree).find(
      n => n.type === "button" && n.props["data-testid"] === "context-bar-undo"
    )!;
    expect(disabledBtn).toBeDefined();
    expect(disabledBtn.props.disabled).toBe(true);
    const disabledHtml = renderToStaticMarkup(disabledTree as React.ReactElement);
    expect(disabledHtml).toContain("返回");
    expect(disabledHtml.indexOf("context-bar-undo")).toBeLessThan(
      disabledHtml.indexOf("context-bar-target-badge")
    );

    const enabledTree = renderTimelineContextActionBar(
      baseProps({ canUndo: true, onUndo })
    );
    const enabledBtn = collectNodes(enabledTree).find(
      n => n.type === "button" && n.props["data-testid"] === "context-bar-undo"
    )!;
    expect(enabledBtn.props.disabled).toBe(false);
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
});
