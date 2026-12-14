import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createTimelineViewport } from "@shared/timelineViewport";
import {
  emptyAudioState,
  type AudioClip,
  type AudioTrack,
} from "@shared/timelineAudioModel";
import {
  AudioTrackRow,
  AudioTrackSection,
  audioAssetUrl,
  audioClipDragGhost,
  audioClipPlacement,
} from "./AudioTrackRow";
import { cancelTimelinePointerDrag } from "./timelinePointerDrag";

vi.stubGlobal("React", React);

const viewport = createTimelineViewport({ totalMs: 10_000, scale: 24 });
const clip: AudioClip = {
  id: "music-1",
  assetId: 41,
  timelineStartFrame: 30,
  sourceInFrame: 10,
  sourceOutFrame: 100,
  durationFrames: 90,
  gain: 1,
  muted: false,
  fadeInFrames: 0,
  fadeOutFrames: 0,
};
const track: AudioTrack = {
  kind: "music",
  muted: false,
  defaultGain: 1,
  clips: [clip],
};

describe("AudioTrackRow", () => {
  it("uses the owned same-origin asset route and the shared frame viewport", () => {
    expect(audioAssetUrl(12, 41)).toBe("/api/story-audio-asset/12/41");
    expect(audioClipPlacement(clip, viewport)).toEqual({
      leftPx: 24,
      widthPx: 72,
    });
  });

  it("keeps click jitter authoritative and previews no-speed trims", () => {
    expect(
      audioClipDragGhost(clip, {
        kind: "move",
        deltaFrames: 12,
        passedThreshold: false,
      })
    ).toBe(clip);
    expect(
      audioClipDragGhost(clip, {
        kind: "move",
        deltaFrames: 12,
        passedThreshold: true,
      })
    ).toMatchObject({
      timelineStartFrame: 42,
      sourceInFrame: 10,
      sourceOutFrame: 100,
      durationFrames: 90,
    });
    expect(
      audioClipDragGhost(clip, {
        kind: "trim-start",
        deltaFrames: 20,
        passedThreshold: true,
      })
    ).toMatchObject({
      timelineStartFrame: 50,
      sourceInFrame: 30,
      sourceOutFrame: 100,
      durationFrames: 70,
    });
    expect(
      audioClipDragGhost(clip, {
        kind: "trim-end",
        deltaFrames: -200,
        passedThreshold: true,
      })
    ).toMatchObject({
      timelineStartFrame: 30,
      sourceInFrame: 10,
      sourceOutFrame: 11,
      durationFrames: 1,
    });
  });

  it("treats pointer cancellation as rollback instead of a move command", () => {
    const drag = { pointerId: 11, clipId: "music-1" };
    expect(cancelTimelinePointerDrag(drag, 11)).toBeNull();
    expect(cancelTimelinePointerDrag(drag, 12)).toBe(drag);
  });

  it("renders an accessible selected clip with independent trim handles", () => {
    const html = renderToStaticMarkup(
      <AudioTrackRow
        storyId={12}
        track={track}
        viewport={viewport}
        playheadMs={1_000}
        selectedClipId="music-1"
        pending={false}
        error={null}
        onSelectClip={vi.fn()}
        onMove={vi.fn()}
        onTrim={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    expect(html).toContain('data-testid="storyboard-audio-track-music"');
    expect(html).toContain('data-testid="storyboard-audio-clip-music-1"');
    expect(html).toContain('aria-label="音乐入点"');
    expect(html).toContain('aria-label="音乐出点"');
    expect(html).toContain('data-selected="true"');
    expect(html).toContain('title="向右拖动，展开原始素材的后续内容"');
    expect(html).toContain('data-visible="true"');
    expect(html).toContain("拖右侧展开后续素材");
  });

  it("renders dialogue as an ordinary editable lane with a mix-neutral speaker label", () => {
    const html = renderToStaticMarkup(
      <AudioTrackRow
        storyId={12}
        track={{
          ...track,
          kind: "dialogue",
          clips: [
            {
              ...clip,
              id: "dialogue-1",
              speakerId: "character-mother",
              speakerLabel: "母亲",
              soundPlanVersionId: "version-1",
              soundPlanRowId: "row-1",
            },
          ],
        }}
        viewport={viewport}
        playheadMs={0}
        selectedClipId="dialogue-1"
        pending={false}
        error={null}
        onSelectClip={vi.fn()}
        onMove={vi.fn()}
        onTrim={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    expect(html).toContain('aria-label="对白轨"');
    expect(html).toContain("对白 · 素材 #41 · 母亲");
    expect(html).toContain('aria-label="对白入点"');
    expect(html).toContain('aria-label="对白出点"');
  });

  it("folds all six empty tracks into one Add Sound row", () => {
    const html = renderToStaticMarkup(
      <AudioTrackSection
        storyId={12}
        audioState={emptyAudioState()}
        viewport={viewport}
        playheadMs={0}
        selectedClipId={null}
        pending={false}
        error={null}
        onSelectClip={vi.fn()}
        onMove={vi.fn()}
        onTrim={vi.fn()}
        onDelete={vi.fn()}
        onRequestAdd={vi.fn()}
      />
    );
    expect(html).toContain('data-testid="storyboard-audio-empty-row"');
    expect(html).toContain("添加声音");
    expect(html).not.toContain('data-testid="storyboard-audio-track-music"');
  });

  it("shows every ready source asset separately from its timeline references", () => {
    const html = renderToStaticMarkup(
      <AudioTrackSection
        storyId={12}
        audioState={{ tracks: [track] }}
        viewport={viewport}
        playheadMs={0}
        selectedClipId={null}
        pending={false}
        error={null}
        onSelectClip={vi.fn()}
        onMove={vi.fn()}
        onTrim={vi.fn()}
        onDelete={vi.fn()}
        onRequestAdd={vi.fn()}
        audioAssets={[
          {
            id: 41,
            displayName: "完整配乐.mp3",
            mediaKind: "music",
            durationFrames: 1821,
            createdAt: "2026-09-17T10:12:27.786Z",
            referenced: true,
            audioUrl: "/api/story-audio-asset/12/41",
          },
        ]}
        onInsertAsset={vi.fn()}
        onDiscardAsset={vi.fn()}
        onRequestGenerateMusic={vi.fn()}
      />
    );
    expect(html).toContain('data-testid="storyboard-audio-asset-library"');
    expect(html).toContain("完整配乐.mp3");
    expect(html).toContain("60.7s");
    expect(html).toContain("再次放入播放头");
    expect(html).toContain("版本中使用");
    expect(html).toContain('<div class="hidden">');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="声音素材库，1 份素材"');
    expect(html).toContain('data-testid="storyboard-audio-track-music"');
    expect(
      html.match(/data-testid="audio-library-generate-music"/g)
    ).toHaveLength(1);
    const header = html.slice(
      html.indexOf('data-testid="storyboard-audio-header-music"')
    );
    expect(
      header.indexOf('data-testid="audio-library-generate-music"')
    ).toBeLessThan(header.indexOf('role="cell"'));
  });

  it("renders multiple layered music tracks with add-track, mute, remove, and per-track asset insert controls", () => {
    const secondMusicTrack: AudioTrack = {
      id: "music-2",
      label: "音乐 2",
      kind: "music",
      muted: false,
      defaultGain: 0.7,
      clips: [],
    };
    const html = renderToStaticMarkup(
      <AudioTrackSection
        storyId={12}
        audioState={{ tracks: [track, secondMusicTrack] }}
        viewport={viewport}
        playheadMs={0}
        selectedClipId={null}
        pending={false}
        error={null}
        onSelectClip={vi.fn()}
        onMove={vi.fn()}
        onTrim={vi.fn()}
        onDelete={vi.fn()}
        onRequestAdd={vi.fn()}
        onAddMusicTrack={vi.fn()}
        onRemoveMusicTrack={vi.fn()}
        onSetTrackMuted={vi.fn()}
        audioAssets={[
          {
            id: 41,
            displayName: "铺底配乐.mp3",
            mediaKind: "music",
            durationFrames: 900,
            createdAt: "2026-12-11T00:00:00.000Z",
            referenced: false,
            audioUrl: "/api/story-audio-asset/12/41",
          },
        ]}
        onInsertAsset={vi.fn()}
      />
    );
    expect(html).toContain('data-testid="audio-add-music-track"');
    expect(html).toContain('data-testid="storyboard-audio-track-music"');
    expect(html).toContain('data-testid="storyboard-audio-track-music-2"');
    expect(html).toContain("音乐 1");
    expect(html).toContain("音乐 2");
    expect(html).toContain('data-testid="audio-track-mute-music"');
    expect(html).toContain('data-testid="audio-track-mute-music-2"');
    expect(html).not.toContain('data-testid="audio-remove-track-music"');
    expect(html).toContain('data-testid="audio-remove-track-music-2"');
    expect(html).toContain('data-testid="audio-asset-insert-41-music"');
    expect(html).toContain('data-testid="audio-asset-insert-41-music-2"');
  });
});
