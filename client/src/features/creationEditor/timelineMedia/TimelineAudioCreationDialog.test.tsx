import { describe, expect, it } from "vitest";
import { NEW_MUSIC_TRACK_TARGET, type AudioTrack } from "@shared/timelineAudioModel";
import {
  MUSIC_LAYER_PRESETS,
  TIMELINE_AUDIO_SCOPE_OPTIONS,
  appendMusicPresetIntent,
  defaultMusicTargetTrackId,
  timelineAudioCreationCopy,
} from "./TimelineAudioCreationDialog";

const emptyMusicTrack: AudioTrack = {
  id: "music",
  label: "音乐 1",
  kind: "music",
  muted: false,
  defaultGain: 1,
  clips: [],
};

const populatedMusicTrack: AudioTrack = {
  ...emptyMusicTrack,
  clips: [
    {
      id: "clip-1",
      assetId: 47,
      timelineStartFrame: 0,
      sourceInFrame: 0,
      sourceOutFrame: 300,
      durationFrames: 300,
      gain: 1,
      muted: false,
      fadeInFrames: 0,
      fadeOutFrames: 0,
    },
  ],
};

describe("TimelineAudioCreationDialog", () => {
  it("keeps narration subtitle-led and gives each generated sound a concrete intent", () => {
    expect(timelineAudioCreationCopy("narration").description).toContain(
      "字幕位置绑定"
    );
    expect(timelineAudioCreationCopy("music").description).toContain("情绪");
    expect(timelineAudioCreationCopy("ambience").description).toContain(
      "可循环"
    );
    expect(timelineAudioCreationCopy("sfx").description).toContain("落点");
  });

  it("offers explicit current, remaining, and whole-story music ranges", () => {
    expect(TIMELINE_AUDIO_SCOPE_OPTIONS.map(option => option.value)).toEqual([
      "shot",
      "from-shot",
      "story",
    ]);
    expect(TIMELINE_AUDIO_SCOPE_OPTIONS.map(option => option.label)).toEqual([
      "当前镜头",
      "从这里到结尾",
      "整个故事",
    ]);
  });

  it("defaults to stacking a new music layer when existing music track already has clips", () => {
    expect(defaultMusicTargetTrackId([populatedMusicTrack])).toBe(
      NEW_MUSIC_TRACK_TARGET
    );
    expect(defaultMusicTargetTrackId([emptyMusicTrack])).toBe("music");
    expect(defaultMusicTargetTrackId([populatedMusicTrack], "music")).toBe("music");
  });

  it("provides 5 concise music layer presets and appends cleanly without duplicating", () => {
    expect(MUSIC_LAYER_PRESETS.map(p => p.label)).toEqual([
      "弦乐铺底",
      "节奏鼓点",
      "氛围质感",
      "情绪递进",
      "钢琴点缀",
    ]);
    const first = appendMusicPresetIntent("", MUSIC_LAYER_PRESETS[0].prompt);
    expect(first).toBe(MUSIC_LAYER_PRESETS[0].prompt);
    expect(appendMusicPresetIntent(first, MUSIC_LAYER_PRESETS[0].prompt)).toBe(first);
    expect(appendMusicPresetIntent(first, MUSIC_LAYER_PRESETS[1].prompt)).toBe(
      `${MUSIC_LAYER_PRESETS[0].prompt}，${MUSIC_LAYER_PRESETS[1].prompt}`
    );
  });
});
