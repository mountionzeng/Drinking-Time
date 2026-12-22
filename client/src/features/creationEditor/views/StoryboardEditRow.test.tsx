import React from "react";
import { DEFAULT_TIMELINE_TRANSFORM } from "@shared/storyMaterial";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  STORYBOARD_TRACK_HEADER_WIDTH,
  commitVisualClipDrag,
  createStoryboardAsyncSessionGuard,
  StoryboardEditRow,
  StoryboardEditTransport,
  storyboardVisualLayerAtPoint,
  storyboardVisualObjectMenuTimelineFrame,
  type StoryboardBoardTimeline,
  type StoryboardEditShot,
} from "./StoryboardEditRow";
import { StoryboardVisualLayerHeader } from "./StoryboardVisualLayerRow";
import { TrackHeaderRailProvider } from "./StoryboardHeaderRailContext";
import { createTimelineViewport } from "@shared/timelineViewport";
import { emptyAudioState } from "@shared/timelineAudioModel";

vi.stubGlobal("React", React);

// SSR renders the emotion track without a mounted query provider.
vi.mock("@/lib/trpc", () => ({
  trpc: { storyAgent: { storyGet: { useQuery: () => ({ data: undefined }) } } },
}));

// SSR does not mount portal content. Inspect the expanded track menu here;
// opening/closing the real Radix popover is also checked in the browser.
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

function boardTimeline(
  overrides: Partial<StoryboardBoardTimeline> = {}
): StoryboardBoardTimeline {
  return {
    playheadMs: 0,
    isPlaying: false,
    totalMs: 8_000,
    audioClips: [],
    selectedRange: null,
    canSplitAt: () => true,
    canExtractAt: () => true,
    onSeek: vi.fn(),
    onTogglePlay: vi.fn(),
    onSelectRange: vi.fn(),
    onTrimShotDuration: vi.fn(),
    onSplitAt: vi.fn(),
    onExtractFrameAt: vi.fn(),
    onReorderShot: vi.fn(),
    ...overrides,
  };
}

/** 两个镜头：0101 占前 2 秒，0102 占后 6 秒。 */
const shots: StoryboardEditShot[] = [
  {
    timing: {
      stableShotId: "sh-01",
      shotNo: 1,
      position: 0,
      startMs: 0,
      endMs: 2_000,
      durationMs: 2_000,
      startFrame: 0,
      durationFrames: 60,
      stackOrder: 0,
      visualLayer: 0,
      anchorFrames: [],
    },
    shotLabel: "0101",
    shotNo: 1,
    stableShotId: "sh-01",
    timelineItem: null,
    posterUrl: null,
  },
  {
    timing: {
      stableShotId: "sh-02",
      shotNo: 2,
      position: 1,
      startMs: 2_000,
      endMs: 8_000,
      durationMs: 6_000,
      startFrame: 60,
      durationFrames: 180,
      stackOrder: 1,
      visualLayer: 0,
      anchorFrames: [],
    },
    shotLabel: "0102",
    shotNo: 2,
    stableShotId: "sh-02",
    timelineItem: null,
    posterUrl: null,
  },
];

function renderRow(
  timeline: StoryboardBoardTimeline,
  selectedShotNo: number | null = null
) {
  return renderToStaticMarkup(
    <StoryboardEditRow
      timeline={timeline}
      shots={shots}
      selectedShotNo={selectedShotNo}
      onSelectShot={vi.fn()}
      columnSpan={2}
    />
  );
}

describe("StoryboardEditRow", () => {
  it("shows a peer’s changed video on an avatar row aligned to the editor frames", () => {
    const viewport = createTimelineViewport({ totalMs: 8_000, scale: 30 });
    const html = renderToStaticMarkup(
      <StoryboardEditRow timeline={boardTimeline()} shots={shots} viewport={viewport} collaborationSyncFailed collaborationStoryId={121}
        collaborationTracks={[{ id: "friend", authorName: "林岚", avatarUrl: "data:image/jpeg;base64,AAAA", clips: [{
          id: "saved-edit", shotNo: 2, startFrame: 60, durationFrames: 90, change: "updated",
        }] }]} selectedShotNo={null} onSelectShot={vi.fn()} columnSpan={2} />
    );
    expect(html).toContain('role="row" aria-label="林岚的协作画面"');
    expect(html).toContain('src="data:image/jpeg;base64,AAAA" alt="林岚的头像"');
    expect(html).toContain("协作画面暂时无法同步");
    expect(html).toMatch(/<button[^>]*aria-label="第 2 镜 · 修改 · 2.00–5.00s"/);
    expect(html).toMatch(/aria-label="第 2 镜 · 修改 · 2.00–5.00s"[^>]*style="left:60px;width:90px;top:4px"/);
    expect(html).not.toContain("第 1 镜 · 修改");
    expect(html).toContain(">V1<");
    expect(html).toContain(">V2<");
  });

  it("lets the recipient preview and drag the author's new media from the author row", () => {
    const html = renderToStaticMarkup(<StoryboardEditRow timeline={boardTimeline({ version: 4, onAdoptPeerClip: vi.fn() })}
      shots={shots} viewport={createTimelineViewport({ totalMs: 8000, scale: 30 })} collaborationStoryId={121}
      collaborationTracks={[{ id: "joined", authorName: "林", isStoryAuthor: true, avatarUrl: "/photo.jpg", clips: [], assets: [
        { id: "asset:image:71", kind: "image", label: "01 · #71", revision: "a".repeat(64) },
        { id: "asset:audio:72", kind: "audio", label: "窗外", revision: "b".repeat(64) },
      ] }]} selectedShotNo={null} onSelectShot={vi.fn()} columnSpan={2} />);
    expect(html).toContain("作者的剪辑");
    expect(html).toContain("林的头像");
    expect(html).toContain("新素材");
    expect(html).toMatch(/<button[^>]+draggable="true"[^>]+title="拖到自己的声音轨"/);
    expect(html).toContain("/api/collaboration-clips/121/joined?clip=asset%3Aimage%3A71");
  });

  it("keeps subtitle above formal audio lanes and mounts one explicit Add menu", () => {
    const audioState = emptyAudioState();
    audioState.tracks
      .find(track => track.kind === "music")!
      .clips.push({
        id: "music-1",
        assetId: 41,
        timelineStartFrame: 0,
        sourceInFrame: 0,
        sourceOutFrame: 90,
        durationFrames: 90,
        gain: 1,
        muted: false,
        fadeInFrames: 0,
        fadeOutFrames: 0,
      });
    audioState.tracks
      .find(track => track.kind === "ambience")!
      .clips.push({
        id: "ambience-1",
        assetId: 42,
        timelineStartFrame: 30,
        sourceInFrame: 0,
        sourceOutFrame: 60,
        durationFrames: 60,
        gain: 1,
        muted: false,
        fadeInFrames: 0,
        fadeOutFrames: 0,
      });
    const html = renderRow(
      boardTimeline({
        subtitle: {
          cues: [],
          selectedCueId: null,
          onSelectCue: vi.fn(),
          pending: false,
          error: null,
          candidates: [],
          onGenerateFromText: vi.fn(),
          onEditText: vi.fn(),
          onMove: vi.fn(),
          onTrim: vi.fn(),
          onSplit: vi.fn(),
          onMerge: vi.fn(),
          onDelete: vi.fn(),
        },
        audio: {
          storyId: 12,
          audioState,
          selectedClipId: null,
          pending: false,
          error: null,
          onSelectClip: vi.fn(),
          onMove: vi.fn(),
          onTrim: vi.fn(),
          onDelete: vi.fn(),
          onSetGain: vi.fn(),
          onSetMuted: vi.fn(),
          onSetFade: vi.fn(),
          onReclassify: vi.fn(),
        },
        addMedia: {
          availableActions: ["import-music", "import-ambience", "import-sfx"],
          onPick: vi.fn(),
        },
      })
    );
    const subtitle = html.indexOf('data-testid="storyboard-subtitle-track"');
    const music = html.indexOf('data-testid="storyboard-audio-track-music"');
    const ambience = html.indexOf(
      'data-testid="storyboard-audio-track-ambience"'
    );
    expect(subtitle).toBeGreaterThan(-1);
    expect(music).toBeGreaterThan(subtitle);
    expect(ambience).toBeGreaterThan(music);
    expect(html).toContain('data-testid="add-timeline-media-trigger"');
  });

  it("ignores an old Story completion after a new Story starts work", async () => {
    const storyAToken = Symbol("story-a");
    const guard = createStoryboardAsyncSessionGuard(storyAToken);
    let finishStoryA!: () => void;
    const storyA = new Promise<void>(resolve => {
      finishStoryA = resolve;
    });
    const visibleState: string[] = [];
    const lateStoryACompletion = storyA.then(() => {
      if (guard.isCurrent(storyAToken)) visibleState.push("story-a-finished");
    });

    const storyBToken = Symbol("story-b");
    // Merely rendering B creates a candidate token; it must not affect the
    // committed A session until B's layout commit advances the guard.
    expect(guard.isCurrent(storyAToken)).toBe(true);
    expect(guard.isCurrent(storyBToken)).toBe(false);
    guard.commit(storyBToken);
    expect(guard.isCurrent(storyAToken)).toBe(false);
    expect(guard.isCurrent(storyBToken)).toBe(true);
    if (guard.isCurrent(storyBToken)) visibleState.push("story-b-finished");

    finishStoryA();
    await lateStoryACompletion;
    expect(visibleState).toEqual(["story-b-finished"]);

    // Returning to A is a new session; it must not revive A's original token.
    const nextStoryAToken = Symbol("story-a-again");
    guard.commit(nextStoryAToken);
    expect(guard.isCurrent(storyAToken)).toBe(false);
    expect(guard.isCurrent(nextStoryAToken)).toBe(true);
  });

  it("keeps a one-frame image menu on its canonical frame across the enlarged thumbnail", () => {
    const viewport = createTimelineViewport({ totalMs: 8_000, scale: 16 });

    for (const clientX of [80, 100, 120]) {
      expect(
        storyboardVisualObjectMenuTimelineFrame({
          explicitTimelineFrame: 90,
          clientX,
          trackLeft: 80,
          viewport,
          playheadMs: 0,
        })
      ).toBe(90);
    }
  });

  it("exposes canonical type, stable selection state, and independent focus targets", () => {
    const richShots: StoryboardEditShot[] = [
      {
        ...shots[0],
        timelineItem: {
          stableShotId: "sh-01",
          included: true,
          position: 0,
          plannedDurationMs: 2_000,
          timelineStartFrame: 0,
          durationFrames: 60,
          visualLayer: 0,
          transform: {
            cropX: 0,
            cropY: 0,
            cropWidth: 1,
            cropHeight: 1,
            zoom: 1,
            panX: 0,
            panY: 0,
          },
          imageClips: [
            {
              id: "img-one",
              imageId: 11,
              imageUrl: "/one.png",
              label: "关键帧",
              offsetFrames: 10,
              durationFrames: 1,
              visualLayer: 0,
            },
          ],
          visualClips: [
            {
              id: "vid-one",
              takeId: 5,
              rangeId: 6,
              sourceStableShotId: "source",
              videoUrl: "/one.mp4",
              label: "内部片段",
              sourceStartSec: 0,
              sourceEndSec: 1,
              offsetMs: 500,
              durationMs: 500,
              visualLayer: 0,
            },
          ],
        },
      },
      shots[1],
    ];
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline({ onMoveVisualClip: vi.fn() })}
        shots={richShots}
        selectedShotNo={1}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(html).toContain('data-visual-object-type="story-shot"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('data-visual-object-type="owned-video-clip"');
    expect(html).toContain('data-visual-object-type="image-clip"');
    expect(html).toContain('aria-label="内部片段，视频片段"');
    expect(html).toContain('data-visual-object-id="vid-one"');
    expect(html).toContain('draggable="true"');
    expect(html).toContain("Shift+F10 ContextMenu");
    expect(html).toContain('aria-label="关键帧，图片"');
  });

  it("keeps drag completion pending until the persisted move finishes", async () => {
    let finishMove!: () => void;
    const onMoveVisualClip = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finishMove = resolve;
        })
    );
    let settled = false;
    const completion = commitVisualClipDrag({
      clipId: "shot:sh-01",
      startLeftPx: 0,
      startRectLeft: 100,
      startClientX: 120,
      releaseClientX: 152,
      releaseClientY: 80,
      viewport: createTimelineViewport({ totalMs: 8_000, scale: 16 }),
      onMoveVisualClip,
      resolveTrack: () => ({
        visualLayer: 0,
        rect: {
          left: 100,
          right: 500,
          top: 40,
          bottom: 100,
          width: 400,
        },
      }),
    }).then(() => {
      settled = true;
    });

    await Promise.resolve();
    expect(onMoveVisualClip).toHaveBeenCalledOnce();
    expect(settled).toBe(false);
    finishMove();
    await completion;
    expect(settled).toBe(true);
  });

  it("projects an owned clip only onto its own third visual track", () => {
    const layeredShots: StoryboardEditShot[] = [
      {
        ...shots[0],
        timelineItem: {
          stableShotId: "sh-01",
          included: true,
          position: 0,
          plannedDurationMs: 2_000,
          timelineStartFrame: 0,
          durationFrames: 60,
          visualLayer: 0,
          transform: {
            cropX: 0,
            cropY: 0,
            cropWidth: 1,
            cropHeight: 1,
            zoom: 1,
            panX: 0,
            panY: 0,
          },
          visualClips: [
            {
              id: "owned-layer-two",
              takeId: 5,
              rangeId: 6,
              sourceStableShotId: "source",
              videoUrl: "/owned.mp4",
              label: "三层片段",
              sourceStartSec: 0,
              sourceEndSec: 1,
              offsetMs: 500,
              durationMs: 500,
              visualLayer: 2,
            },
          ],
        },
      },
      shots[1],
    ];
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline({ onMoveVisualClip: vi.fn() })}
        shots={layeredShots}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(html).toContain(
      'data-testid="storyboard-owned-video-clip-3-owned-layer-two"'
    );
    expect(html).not.toContain(
      'data-testid="storyboard-owned-video-clip-1-owned-layer-two"'
    );
  });

  it("resolves the release layer from track geometry instead of the dragged child", () => {
    expect(
      storyboardVisualLayerAtPoint({
        clientX: 350,
        clientY: 125,
        tracks: [
          {
            visualLayer: 1,
            rect: { left: 100, right: 500, top: 40, bottom: 88, width: 400 },
          },
          {
            visualLayer: 2,
            rect: { left: 100, right: 500, top: 100, bottom: 148, width: 400 },
          },
        ],
      })
    ).toEqual({
      visualLayer: 2,
      rect: { left: 100, right: 500, top: 100, bottom: 148, width: 400 },
    });
  });

  it("does not reuse the source layer when the dragged child covers the pointer", () => {
    expect(
      storyboardVisualLayerAtPoint({
        clientX: 350,
        clientY: 125,
        tracks: [
          {
            visualLayer: 1,
            rect: { left: 100, right: 500, top: 40, bottom: 88, width: 400 },
          },
          {
            visualLayer: 2,
            rect: { left: 100, right: 500, top: 100, bottom: 148, width: 400 },
          },
        ],
      })?.visualLayer
    ).not.toBe(1);
  });

  it("advertises arrow movement on ordinary video clips", () => {
    const html = renderRow(boardTimeline({ onMoveVisualClip: vi.fn() }));
    expect(html).toContain('data-visual-clip-move-target="true"');
    expect(html).toContain(
      'aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+F10 ContextMenu"'
    );
    expect(html).toContain("方向键左右移动、上下换层");
  });

  it("sizes each shot block by its duration, not by the storyboard column width", () => {
    const html = renderRow(boardTimeline());
    expect(html).toContain("left:0;width:32px");
    expect(html).toContain("left:32px;width:96px");
  });

  it("spans every shot column so the track is one continuous row", () => {
    expect(renderRow(boardTimeline())).toContain("grid-column:span 2");
  });

  it("labels each block with its shot code so it ties back to the column above", () => {
    const html = renderRow(boardTimeline());
    expect(html).toContain(">0101<");
    expect(html).toContain(">0102<");
  });

  it("shows time-sampled video frames inside each edit block", () => {
    const filmstripShots = shots.map((shot, index) =>
      index === 0
        ? {
            ...shot,
            posterUrl: "/fallback.webp",
            primaryFrameSource: {
              takeId: 55,
              sourceStartSec: 0,
              sourceEndSec: 2,
            },
          }
        : shot
    );
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline()}
        shots={filmstripShots}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(html).toContain(
      'data-testid="storyboard-edit-filmstrip-sh-01-primary"'
    );
    expect(html).toContain("/api/video-frames/55?atSec=0.500");
    expect(html).toContain("/api/video-frames/55?atSec=1.500");
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('src="/fallback.webp"');
  });

  it("shows time-sampled video frames inside ordinary upper-layer shots", () => {
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline()}
        shots={[
          {
            ...shots[0],
            timelineItem: {
              stableShotId: "sh-01",
              included: true,
              position: 0,
              plannedDurationMs: 2_000,
              timelineStartFrame: 0,
              durationFrames: 60,
              visualLayer: 1,
              transform: {
                cropX: 0,
                cropY: 0,
                cropWidth: 1,
                cropHeight: 1,
                zoom: 1,
                panX: 0,
                panY: 0,
              },
            },
            posterUrl: "/upper-fallback.webp",
            primaryFrameSource: {
              takeId: 56,
              sourceStartSec: 0,
              sourceEndSec: 2,
            },
          },
          shots[1],
        ]}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    const upperShotStart = html.indexOf(
      'data-testid="storyboard-visual-layer-shot-2-sh-01"'
    );
    expect(upperShotStart).toBeGreaterThanOrEqual(0);
    const upperShotMarkup = html.slice(
      Math.max(0, upperShotStart - 1_000),
      upperShotStart + 2_000
    );
    expect(upperShotMarkup).toContain(
      'data-testid="storyboard-upper-shot-filmstrip-sh-01"'
    );
    expect(upperShotMarkup).toContain("/api/video-frames/56?atSec=0.500");
    expect(upperShotMarkup).toContain("/api/video-frames/56?atSec=1.500");
    expect(upperShotMarkup).toContain('data-pointer-clip-move="true"');
    // 上层镜头与主轨 V1 统一样式：方角 2px、带底色与底部标签条、无多余青色边框。
    expect(upperShotMarkup).toContain("rounded-[2px]");
    expect(upperShotMarkup).toContain("bg-emerald-500/25");
    expect(upperShotMarkup).toContain("bg-gradient-to-t from-black/70");
    expect(upperShotMarkup).not.toContain("border-cyan-400");
  });

  it("reveals trim handles and grip on selected upper-layer shots just like V1", () => {
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline({
          onTrimTimelineEdge: vi.fn(),
          onMoveVisualClip: vi.fn(),
          previewGroupMove: () => ({
            kind: "ok",
            stableShotIds: ["sh-01"],
            boundaryStableShotId: null,
          }),
          onMoveTimelineGroup: vi.fn(),
        })}
        shots={[
          {
            ...shots[0],
            timelineItem: {
              stableShotId: "sh-01",
              included: true,
              position: 0,
              plannedDurationMs: 2_000,
              timelineStartFrame: 0,
              durationFrames: 60,
              visualLayer: 1,
              transform: DEFAULT_TIMELINE_TRANSFORM,
            },
          },
          shots[1],
        ]}
        selectedShotNo={1}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(html).toContain('data-testid="storyboard-edit-trim-start-sh-01"');
    expect(html).toContain('data-testid="storyboard-edit-trim-sh-01"');
    expect(html).toContain('data-testid="storyboard-edit-group-grip-sh-01"');
  });

  it("keeps the row header clean without duplicate split and extract icons", () => {
    const html = renderRow(boardTimeline({ playheadMs: 3_500 }));
    expect(html).not.toContain('data-testid="storyboard-edit-split"');
    expect(html).not.toContain('data-testid="storyboard-edit-extract"');
    expect(html).toContain('data-testid="storyboard-visual-header-1"');
  });

  it("adds an aligned audio waveform row below the edit track", () => {
    const html = renderRow(
      boardTimeline({
        playheadMs: 2_000,
        audioClips: [
          {
            id: "voice-1",
            name: "VO-0101.mp3",
            kind: "voice",
            audioUrl: "/voice.mp3",
            startMs: 1_000,
            endMs: 3_000,
            sourceInMs: 0,
            sourceOutMs: 2_000,
          },
        ],
      })
    );
    expect(html).toContain('data-testid="storyboard-audio-track"');
    expect(html).toContain('data-testid="storyboard-audio-clip-voice-1"');
    expect(html).toContain('data-testid="storyboard-audio-playhead"');
    expect(html).toContain("left:16px;width:32px");
    expect(html).toContain("left:32px");
    expect(html).toContain("强弱 · 停顿");
  });

  it("places one-frame image clips on a normal movable visual layer", () => {
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline({ playheadMs: 1_000 })}
        shots={[
          {
            ...shots[0],
            timelineItem: {
              ...shots[0].timelineItem!,
              imageClips: [
                {
                  id: "image-clip-99",
                  imageId: 99,
                  imageUrl: "/frame-99.webp",
                  label: "抽帧 00:01.000",
                  offsetFrames: 30,
                  durationFrames: 1,
                  visualLayer: 1,
                },
              ],
            },
            extractedFrames: [
              {
                id: "image-99",
                imageId: 99,
                imageUrl: "/frame-99.webp",
                atMs: 1_000,
              },
            ],
          },
          shots[1],
        ]}
        selectedShotNo={1}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(html).not.toContain(
      'data-testid="storyboard-extracted-frame-track"'
    );
    expect(html).toContain('data-testid="storyboard-visual-layer-track-2"');
    expect(html).toContain("视觉层 2");
    expect(html).not.toContain("抽帧 · 上层");
    expect(html).toContain('data-testid="storyboard-top-playhead"');
    expect(html.indexOf('data-testid="storyboard-top-playhead"')).toBeLessThan(
      html.indexOf('data-testid="storyboard-edit-playhead"')
    );
    expect(html).toContain('aria-label="拖动顶层播放头"');
    expect(html).toContain('data-testid="storyboard-extracted-frame-99"');
    expect(html).toContain('data-pointer-clip-move="true"');
    expect(html).toContain("cursor-grab");
    const movableFrame = html.match(
      /<div(?=[^>]*data-testid="storyboard-extracted-frame-99")[^>]*>/
    )?.[0];
    expect(movableFrame).toContain('data-pointer-clip-move="true"');
    expect(movableFrame).toContain("touch-none");
    expect(movableFrame).toContain("cursor-grab");
    expect(movableFrame).toContain("h-8");
    expect(html).toContain('src="/frame-99.webp"');
    expect(html).toContain("left:16px");
    expect(html.indexOf('data-testid="storyboard-visual-header-2"')).toBeLessThan(html.indexOf('data-testid="storyboard-visual-header-1"'));
  });

  it("keeps visual track height fixed at 2.75rem even when frame thumbnails overlap", () => {
    const imageClips = [30, 30, 60, 150].map((offsetFrames, index) => ({
      id: `clip-${index}`, imageId: index + 1, imageUrl: "/frame.webp",
      label: "frame", offsetFrames, durationFrames: 1, visualLayer: 1,
    }));
    const renderAtScale = (scale: number) => renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline()}
        viewport={createTimelineViewport({ totalMs: 8_000, scale })}
        shots={[{ ...shots[0], timelineItem: { ...shots[0].timelineItem!, imageClips } }]}
        selectedShotNo={null} onSelectShot={vi.fn()} columnSpan={1}
      />
    );
    const element = (html: string, testId: string) =>
      html.match(new RegExp(`<div(?=[^>]*data-testid="${testId}")[^>]*>`))?.[0];
    const compact = renderAtScale(16);
    expect(element(compact, "storyboard-extracted-frame-1")).toContain("top:0.25rem");
    expect(element(compact, "storyboard-extracted-frame-1")).toContain("rounded-[2px]");
    expect(element(compact, "storyboard-extracted-frame-2")).toContain("top:0.25rem");
    expect(element(compact, "storyboard-extracted-frame-3")).toContain("top:0.25rem");
    expect(element(compact, "storyboard-extracted-frame-4")).toContain("top:0.25rem");
    expect(element(compact, "storyboard-visual-layer-track-2")).toContain("height:2.75rem");
    const expanded = renderAtScale(64);
    expect(element(expanded, "storyboard-extracted-frame-3")).toContain("top:0.25rem");
    expect(element(expanded, "storyboard-visual-layer-track-2")).toContain("height:2.75rem");
  });

  it("raises the playhead image above nearby one-frame thumbnails", () => {
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline({ playheadMs: 1_000 })}
        shots={[
          {
            ...shots[0],
            timelineItem: {
              ...shots[0].timelineItem!,
              imageClips: [
                {
                  id: "active-frame",
                  imageId: 99,
                  imageUrl: "/active-frame.webp",
                  label: "当前抽帧",
                  offsetFrames: 30,
                  durationFrames: 1,
                  visualLayer: 1,
                },
                {
                  id: "nearby-frame",
                  imageId: 100,
                  imageUrl: "/nearby-frame.webp",
                  label: "相邻抽帧",
                  offsetFrames: 33,
                  durationFrames: 1,
                  visualLayer: 1,
                },
              ],
            },
          },
          shots[1],
        ]}
        selectedShotNo={1}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    const activeFrame = html.match(
      /<div(?=[^>]*data-testid="storyboard-extracted-frame-99")[^>]*>/
    )?.[0];
    const nearbyFrame = html.match(
      /<div(?=[^>]*data-testid="storyboard-extracted-frame-100")[^>]*>/
    )?.[0];

    expect(activeFrame).toContain("z-30");
    expect(nearbyFrame).toContain("z-10");
  });

  it("keeps repeated extracted image ids distinct across source shots", () => {
    const repeatedFrame = {
      id: "image-99",
      imageId: 99,
      imageUrl: "/frame-99.webp",
      atMs: 1_000,
    };
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline()}
        shots={shots.map(shot => ({
          ...shot,
          extractedFrames: [repeatedFrame],
        }))}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(
      html.match(/data-testid="storyboard-extracted-frame-99"/g)
    ).toHaveLength(2);
  });

  it("does not redraw a moved image clip as a legacy V2 frame on its source shot", () => {
    const html = renderToStaticMarkup(
      <StoryboardEditRow timeline={boardTimeline()} selectedShotNo={null} onSelectShot={vi.fn()} columnSpan={2}
        shots={[
          { ...shots[0], timelineItem: { stableShotId: "sh-01", position: 0, included: true, plannedDurationMs: 2000, transform: DEFAULT_TIMELINE_TRANSFORM,
            imageClips: [{ id: "moved-99", imageId: 99, imageUrl: "/99.webp", label: "Frame 99", offsetFrames: 90, timelineStartFrame: 90, durationFrames: 1, visualLayer: 1 }] } },
          { ...shots[1], extractedFrames: [{ id: "legacy-99", imageId: 99, imageUrl: "/99.webp", atMs: 3000 }] },
        ]} />
    );
    expect(html.match(/data-testid="storyboard-extracted-frame-99"/g)).toHaveLength(1);
    expect(html).toContain('data-visual-object-id="moved-99"');
  });

  it("keeps a deleted frame out after refresh and shows it again only after restoring its clip", () => {
    const clip = { id: "frame-2064", imageId: 2064, imageUrl: "/2064.png", label: "00:12.700", offsetFrames: 381, durationFrames: 1, visualLayer: 1 };
    const archiveFrame = { id: "image-2064", imageId: 2064, imageUrl: "/2064.png", atMs: 12700 };
    const renderWithClips = (imageClips: typeof clip[]) => renderToStaticMarkup(
      <StoryboardEditRow timeline={boardTimeline()} selectedShotNo={1} onSelectShot={vi.fn()} columnSpan={2}
        shots={[{ ...shots[0], extractedFrames: [archiveFrame], timelineItem: {
          stableShotId: "sh-01", included: true, position: 0, plannedDurationMs: 2000,
          transform: DEFAULT_TIMELINE_TRANSFORM, imageClips,
        } }, shots[1]]} />
    );
    expect(renderWithClips([clip])).toContain('data-testid="storyboard-extracted-frame-2064"');
    // A fresh render has the archive image but the authoritative clip list is empty.
    expect(renderWithClips([])).not.toContain('data-testid="storyboard-extracted-frame-2064"');
    expect(renderWithClips([clip])).toContain('data-visual-object-id="frame-2064"');
    expect(archiveFrame.imageId).toBe(2064);
  });

  it("keeps legacy extracted frames clickable without advertising a dead drag target", () => {
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline()}
        shots={[
          {
            ...shots[0],
            extractedFrames: [
              {
                id: "legacy-image-99",
                imageId: 99,
                imageUrl: "/frame-99.webp",
                atMs: 1_000,
              },
            ],
          },
          shots[1],
        ]}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    const legacyFrame = html.match(
      /<div(?=[^>]*data-testid="storyboard-extracted-frame-99")[^>]*>/
    )?.[0];

    expect(legacyFrame).toBeDefined();
    expect(legacyFrame).toContain("cursor-pointer");
    expect(legacyFrame).toContain("top:0.25rem");
    expect(legacyFrame).toContain("h-8");
    expect(legacyFrame).toContain("rounded-[2px]");
    expect(legacyFrame).not.toContain("cursor-grab");
    expect(legacyFrame).not.toContain("touch-none");
    expect(legacyFrame).not.toContain("data-pointer-clip-move");
  });

  it("renders repeated extractions of the same image as independent movable clips", () => {
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline()}
        shots={[
          {
            ...shots[0],
            extractedFrames: [
              {
                id: "image-99",
                imageId: 99,
                imageUrl: "/frame-99.webp",
                atMs: 1_000,
              },
            ],
            timelineItem: {
              stableShotId: "sh-01",
              included: true,
              position: 0,
              plannedDurationMs: 2_000,
              transform: {
                cropX: 0,
                cropY: 0,
                cropWidth: 1,
                cropHeight: 1,
                zoom: 1,
                panX: 0,
                panY: 0,
              },
              imageClips: [
                {
                  id: "image-clip-99-first",
                  imageId: 99,
                  imageUrl: "/frame-99.webp",
                  label: "第一层抽帧",
                  offsetFrames: 30,
                  durationFrames: 1,
                  visualLayer: 1,
                },
                {
                  id: "image-clip-99-second",
                  imageId: 99,
                  imageUrl: "/frame-99.webp",
                  label: "第二层抽帧",
                  offsetFrames: 30,
                  durationFrames: 1,
                  visualLayer: 2,
                },
              ],
            },
          },
          shots[1],
        ]}
        selectedShotNo={1}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(
      html.match(/data-testid="storyboard-extracted-frame-99"/g)
    ).toHaveLength(2);
    expect(html).toContain('data-testid="storyboard-visual-layer-track-2"');
    expect(html).toContain('data-testid="storyboard-visual-layer-track-3"');
    expect(
      html.match(/data-pointer-clip-move="true"/g)?.length
    ).toBeGreaterThanOrEqual(2);
    expect(html.match(/cursor-grab/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("renders higher layers above lower layers without a standing empty layer on top", () => {
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline()}
        shots={[
          {
            ...shots[0],
            timelineItem: {
              stableShotId: "sh-01",
              included: true,
              position: 0,
              plannedDurationMs: 2_000,
              visualLayer: 0,
              imageClips: [
                {
                  id: "upper-still",
                  imageId: 77,
                  imageUrl: "/upper-still.webp",
                  label: "上层图片",
                  offsetFrames: 0,
                  durationFrames: 1,
                  visualLayer: 3,
                },
              ],
              transform: {
                cropX: 0,
                cropY: 0,
                cropWidth: 1,
                cropHeight: 1,
                zoom: 1,
                panX: 0,
                panY: 0,
              },
            },
          },
          shots[1],
        ]}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(html).toContain('data-testid="storyboard-visual-layer-track-4"');
    // 不再常驻空白投放层：最高有素材的 V4 就是顶层，新建区只在拖动时出现。
    expect(html).not.toContain('data-testid="storyboard-visual-layer-track-5"');
    expect(html).not.toContain('data-testid="storyboard-new-visual-layer-drop"');
    expect(html.indexOf("视觉层 4")).toBeLessThan(html.indexOf("视觉层 3"));
    expect(html.indexOf("视觉层 4")).toBeLessThan(html.indexOf("视觉层 2"));
    expect(html.indexOf('data-testid="storyboard-visual-header-2"')).toBeLessThan(html.indexOf('data-testid="storyboard-visual-header-1"'));
    expect(html.match(/data-testid="storyboard-top-playhead"/g)).toHaveLength(
      1
    );
  });

  it("keeps visibility on the header and all insert, delete and move commands in the track menu", () => {
    const html = renderRow(
      boardTimeline({
        visualLayerState: { count: 3, explicitCount: 3, hidden: [1] },
        onManageVisualLayer: vi.fn(),
      })
    );
    expect(html).toContain('aria-label="显示视觉层 2"');
    expect(html).toContain('aria-label="隐藏视觉层 1"');
    expect(html).toContain('aria-label="删除视觉层 3"');
    expect(html).toContain('aria-label="视觉层 2 上移"');
    expect(html).toContain("在上方插入图层");
    expect(html).toContain("在下方插入图层");
    expect(html).toContain("拖动可调整整层顺序");
    expect(html).toContain("opacity-35 grayscale");
  });

  /**
   * 画面轨至少保留两条。已经只剩两条时，删轨按钮保持红色可见并给出明确提示，
   * 不会静默无反应。
   */
  it("shows delete explanation on the minimum second layer", () => {
    const html = renderRow(
      boardTimeline({
        visualLayerState: { count: 2, explicitCount: 1, hidden: [] },
        onManageVisualLayer: vi.fn(),
      })
    );
    expect(html).toContain("至少保留两条画面轨，这条删不掉");
    expect(html).not.toContain("最高的空白投放层始终保留");
    expect(html).toContain('data-testid="storyboard-visual-header-delete-2"');
    expect(html).toContain('data-testid="storyboard-visual-header-delete-1"');
  });

  it("renders an insert gap between video tracks and above the top one, but not without a layer manager", () => {
    const withManager = renderRow(
      boardTimeline({
        visualLayerState: { count: 3, explicitCount: 1, hidden: [] },
        onManageVisualLayer: vi.fn(),
      })
    );
    // 最上方、V3/V2 之间、V2 与主轨之间各一条插入缝。
    expect(withManager.match(/storyboard-visual-layer-gap-/g)).toHaveLength(3);
    expect(withManager).toContain('aria-label="在此插入画面轨"');
    expect(renderRow(boardTimeline({}))).not.toContain(
      "storyboard-visual-layer-gap-"
    );
  });

  it("keeps V1 and V2+ tracks the same compact height without vertical dead space", () => {
    const html = renderRow(
      boardTimeline({
        visualLayerState: { count: 2, explicitCount: 1, hidden: [] },
      })
    );
    const v1Track = html.match(/<div[^>]*data-testid="storyboard-edit-track"[^>]*>/)?.[0];
    const v2Track = html.match(/<div[^>]*data-testid="storyboard-visual-layer-track-2"[^>]*>/)?.[0];
    expect(v1Track).toContain("h-11");
    expect(v2Track).toContain("h-11");
    expect(v2Track).not.toContain("overflow-hidden");
  });

  it("renders a new-layer drop zone only while dragging visual media", () => {
    const idleHtml = renderRow(
      boardTimeline({
        visualLayerState: { count: 2, explicitCount: 1, hidden: [] },
      })
    );
    expect(idleHtml).not.toContain('data-testid="storyboard-new-visual-layer-drop"');

    const draggingHtml = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline({
          visualLayerState: { count: 2, explicitCount: 1, hidden: [] },
          onMoveVisualClip: vi.fn(),
        })}
        shots={shots}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
        visualDragActive
      />
    );
    expect(draggingHtml).toContain('data-testid="storyboard-new-visual-layer-drop"');
    expect(draggingHtml).toContain('data-storyboard-visual-layer="2"');
    expect(draggingHtml).toContain("拖到这里新建画面轨");
  });

  it("collapses the left track header column to a compact icon rail and expands as an overlay", () => {
    expect(STORYBOARD_TRACK_HEADER_WIDTH).toBe(48);

    const collapsedHtml = renderRow(
      boardTimeline({
        visualLayerState: { count: 2, explicitCount: 1, hidden: [] },
        onManageVisualLayer: vi.fn(),
      })
    );
    expect(collapsedHtml).toContain('data-storyboard-header-rail="true"');
    expect(collapsedHtml).toContain('data-header-expanded="false"');
    expect(collapsedHtml).toContain('data-testid="storyboard-visual-header-1"');
    expect(collapsedHtml).toContain('data-testid="storyboard-visual-header-2"');
    expect(collapsedHtml).toContain(">V1<");
    expect(collapsedHtml).toContain(">V2<");

    const expandedHtml = renderToStaticMarkup(
      <TrackHeaderRailProvider defaultExpanded>
        <StoryboardVisualLayerHeader
          visualLayer={0}
          hidden={false}
          onToggleHidden={vi.fn()}
          onAddAbove={vi.fn()}
          onAddBelow={vi.fn()}
          onMoveUp={vi.fn()}
          onMoveDown={vi.fn()}
          canMoveUp
          canMoveDown={false}
          canDelete={false}
          onDelete={vi.fn()}
          onDropLayer={vi.fn()}
        />
      </TrackHeaderRailProvider>
    );
    expect(expandedHtml).toContain('data-header-expanded="true"');
    expect(expandedHtml).toContain("w-[176px]");
  });

  it("renders a legacy overlay only once even when several visual layers exist", () => {
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline({
          overlays: [
            {
              id: "legacy-overlay",
              kind: "generated-video",
              takeId: 9,
              sourceStableShotId: "sh-01",
              videoUrl: "/overlay.mp4",
              startFrame: 0,
              targetEndFrame: 60,
              mediaEndFrame: 45,
              endFrame: 60,
              stackOrder: 10,
              leftImageId: 1,
              rightImageId: 2,
              transform: {
                cropX: 0,
                cropY: 0,
                cropWidth: 1,
                cropHeight: 1,
                zoom: 1,
                panX: 0,
                panY: 0,
              },
            },
          ],
        })}
        shots={[
          {
            ...shots[0],
            timelineItem: {
              stableShotId: "sh-01",
              included: true,
              position: 0,
              plannedDurationMs: 2_000,
              visualLayer: 0,
              imageClips: [
                {
                  id: "upper-still-overlay-case",
                  imageId: 78,
                  imageUrl: "/upper-still.webp",
                  label: "上层图片",
                  offsetFrames: 0,
                  durationFrames: 1,
                  visualLayer: 3,
                },
              ],
              transform: {
                cropX: 0,
                cropY: 0,
                cropWidth: 1,
                cropHeight: 1,
                zoom: 1,
                panX: 0,
                panY: 0,
              },
            },
          },
          shots[1],
        ]}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(
      html.match(/data-testid="storyboard-overlay-legacy-overlay"/g)
    ).toHaveLength(1);
  });

  it("renders a persisted overlay video and its explicit uncovered tail", () => {
    const html = renderRow(
      boardTimeline({
        overlays: [
          {
            id: "overlay-a",
            kind: "generated-video",
            takeId: 9,
            sourceStableShotId: "sh-01",
            videoUrl: "/api/videos/overlay-a.mp4",
            startFrame: 30,
            targetEndFrame: 150,
            mediaEndFrame: 120,
            endFrame: 150,
            stackOrder: 10,
            leftImageId: 1,
            rightImageId: 2,
            transform: {
              cropX: 0,
              cropY: 0,
              cropWidth: 1,
              cropHeight: 1,
              zoom: 1,
              panX: 0,
              panY: 0,
            },
          },
        ],
        onCreateExtractedFrameTransition: vi.fn(),
      })
    );
    expect(html).toContain('data-testid="storyboard-overlay-overlay-a"');
    expect(html).toContain('src="/api/videos/overlay-a.mp4"');
    expect(html).toContain('title="未生成区间 · 留空"');
    expect(html).toContain('aria-keyshortcuts="Shift+F10 ContextMenu"');
  });

  it("reveals both trim edges and the reorder handle only on the selected shot", () => {
    const unselected = renderRow(boardTimeline());
    expect(unselected).not.toContain(
      'data-testid="storyboard-edit-trim-sh-02"'
    );
    expect(unselected).not.toContain(
      'data-testid="storyboard-edit-trim-start-sh-02"'
    );

    const selected = renderRow(boardTimeline(), 2);
    expect(selected).toContain('data-testid="storyboard-edit-trim-sh-02"');
    expect(selected).toContain(
      'data-testid="storyboard-edit-trim-start-sh-02"'
    );
    expect(selected).toContain('aria-label="拖动左边缘修剪 0102 的时长"');
    expect(selected).toContain('data-testid="storyboard-edit-reorder-sh-02"');
    const moveGrip = selected.match(
      /<button(?=[^>]*data-testid="storyboard-edit-reorder-sh-02")[^>]*>/
    )?.[0];
    expect(moveGrip).toContain("left-1/2");
    expect(moveGrip).toContain("w-8");
    expect(moveGrip).toContain("-translate-x-1/2");
    expect(selected).not.toContain('data-testid="storyboard-edit-trim-sh-01"');
  });

  it("draws one continuous playhead across the whole track", () => {
    const html = renderRow(boardTimeline({ playheadMs: 2_000 }));
    expect(html).toContain('data-testid="storyboard-edit-playhead"');
    expect(html).toContain('data-testid="storyboard-top-playhead"');
    expect(html).toContain('aria-label="拖动顶层播放头"');
    expect(html).toMatch(
      /<span(?=[^>]*data-testid="storyboard-edit-playhead")(?=[^>]*pointer-events-none)[^>]*>/
    );
    expect(html).toContain("left:32px");
  });

  it("highlights a selection that runs across a shot boundary", () => {
    const html = renderRow(
      boardTimeline({ selectedRange: { startMs: 1_000, endMs: 5_000 } })
    );
    expect(html).toContain('data-testid="storyboard-edit-selection"');
    expect(html).toContain("left:16px;width:64px");
  });

  it("removes the visible timecode footer without losing live status", () => {
    const html = renderRow(boardTimeline());
    expect(html).not.toContain(">00:00.000<");
    expect(html).not.toContain(">00:08.000<");
    expect(html).toContain('data-testid="storyboard-edit-status"');
    expect(html).toContain('class="sr-only"');
    expect(html).toContain("2 镜");
  });
});

describe("StoryboardEditTransport", () => {
  it("labels the transport by the current playback state", () => {
    expect(
      renderToStaticMarkup(
        <StoryboardEditTransport
          timeline={boardTimeline({ playheadMs: 1_500 })}
        />
      )
    ).toContain('aria-label="播放"');
    expect(
      renderToStaticMarkup(
        <StoryboardEditTransport
          timeline={boardTimeline({ isPlaying: true })}
        />
      )
    ).toContain('aria-label="暂停"');
  });

  it("shows the playhead timecode", () => {
    expect(
      renderToStaticMarkup(
        <StoryboardEditTransport
          timeline={boardTimeline({ playheadMs: 1_500 })}
        />
      )
    ).toContain("00:01.500");
  });
});

describe("StoryboardEditRow shortcuts", () => {
  it("advertises the keyboard shortcuts on the track itself", () => {
    expect(renderRow(boardTimeline())).toContain("aria-keyshortcuts");
  });

  it("uses the six-dot grip for one shot by default and reserves Shift-drag for a group", () => {
    const html = renderRow(
      boardTimeline({
        previewGroupMove: () => ({
          kind: "ok",
          stableShotIds: ["sh-01"],
          boundaryStableShotId: null,
        }),
        onMoveTimelineGroup: vi.fn(),
        onMoveVisualClip: vi.fn(),
      }),
      1
    );
    expect(html).toContain('data-testid="storyboard-edit-group-grip-sh-01"');
    // 单镜换顺序不再抢这个手势，只留在 ⌥←/⌥→ 和右键菜单里。
    expect(html).not.toContain('data-testid="storyboard-edit-reorder-sh-01"');
    expect(html).toContain("拖动只移动 0101");
    expect(html).toContain("按住 Shift 拖动才整体移动连续镜头");
    expect(html).toContain("⌥← / ⌥→");
    // 短镜头的两侧已经留给裁剪，把批量抓手放到镜头上方，
    // 不再覆盖中间用于“只移动这一镜”的画面区域。
    expect(html).toMatch(
      /<button[^>]*-top-4[^>]*data-testid="storyboard-edit-group-grip-sh-01"/
    );
    // 原生 HTML drag 会接管指针并触发 pointercancel，批量移动模式必须关掉它。
    expect(html).toMatch(
      /<button[^>]*draggable="false"[^>]*data-testid="storyboard-edit-group-grip-sh-01"/
    );
  });

  it("marks an enabled shared seam as magnetic", () => {
    const html = renderRow(
      boardTimeline({
        magneticJoins: [
          {
            leftStableShotId: "sh-01",
            rightStableShotId: "sh-02",
            boundaryFrame: 60,
          },
        ],
        onRollTimelineJoin: vi.fn(),
        onDetachTimelineMagnet: vi.fn(),
      }),
      1
    );
    expect(html).toContain(
      'data-testid="storyboard-magnetic-join-sh-01-sh-02"'
    );
    expect(html).toContain("left:32px");
  });

  it("keeps the old single-shot reorder drag when the group action is not wired", () => {
    const html = renderRow(boardTimeline(), 1);
    expect(html).toContain('data-testid="storyboard-edit-reorder-sh-01"');
    expect(html).not.toContain(
      'data-testid="storyboard-edit-group-grip-sh-01"'
    );
    expect(html).toMatch(
      /<button[^>]*draggable="true"[^>]*data-testid="storyboard-edit-reorder-sh-01"/
    );
  });

  it("draws each anchor on the ruler and inside its shot but keeps one keyboard stop", () => {
    const html = renderRow(
      boardTimeline({
        anchors: [
          { id: "anchor-a", stableShotId: "sh-01", timelineFrame: 30 },
          { id: "anchor-b", stableShotId: "sh-02", timelineFrame: 120 },
        ],
        onAddAnchor: vi.fn(),
        onRemoveAnchor: vi.fn(),
      })
    );
    expect(html).toContain('data-testid="storyboard-edit-anchor-anchor-a"');
    expect(html).toContain('data-testid="storyboard-edit-anchor-anchor-b"');
    // 镜头块里那道是视觉副本，读屏和 Tab 都不该再停一次。
    const inShotMark = html.match(
      /<span[^>]*data-testid="storyboard-edit-shot-anchor-anchor-a"[^>]*>/
    )?.[0];
    expect(inShotMark).toContain('aria-hidden="true"');

    // 时间尺上的锚点走 roving focus：只有一个能被 Tab 到，其余靠方向键走。
    const anchorButtons =
      html.match(
        /<button[^>]*data-testid="storyboard-edit-anchor-[^"]*"[^>]*>/g
      ) ?? [];
    expect(anchorButtons).toHaveLength(2);
    expect(
      anchorButtons.filter(button => button.includes('tabindex="0"'))
    ).toHaveLength(1);
    expect(
      anchorButtons.filter(button => button.includes('tabindex="-1"'))
    ).toHaveLength(1);
    expect(html).toContain("按 Delete 取消");
  });

  it("marks an anchored shot as position-locked in its block label", () => {
    const anchoredShots = shots.map((shot, index) =>
      index === 0
        ? { ...shot, timing: { ...shot.timing, anchorFrames: [30] } }
        : shot
    );
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline({
          anchors: [
            { id: "anchor-a", stableShotId: "sh-01", timelineFrame: 30 },
          ],
          onAddAnchor: vi.fn(),
        })}
        shots={anchoredShots}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(html).toContain("0101");
    expect(html).toContain("· 锁");
  });

  it("uses the maximum end as the track length so a moved-back shot is not clipped", () => {
    const movedShots = [
      {
        ...shots[0],
        timing: {
          ...shots[0].timing,
          startMs: 0,
          endMs: 8_000,
          durationMs: 8_000,
          startFrame: 0,
          durationFrames: 240,
        },
      },
      {
        ...shots[1],
        timing: {
          ...shots[1].timing,
          startMs: 2_000,
          endMs: 4_000,
          durationMs: 2_000,
          startFrame: 60,
          durationFrames: 60,
        },
      },
    ];
    const html = renderToStaticMarkup(
      <StoryboardEditRow
        timeline={boardTimeline({ totalMs: 4_000 })}
        shots={movedShots}
        selectedShotNo={null}
        onSelectShot={vi.fn()}
        columnSpan={2}
      />
    );
    expect(html).toContain("left:0%;width:100%");
    expect(html).toContain("left:32px;width:32px");
  });
});
