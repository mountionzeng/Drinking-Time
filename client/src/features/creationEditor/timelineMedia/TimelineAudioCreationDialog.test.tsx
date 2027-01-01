import { describe, expect, it } from "vitest";
import { NEW_MUSIC_TRACK_TARGET, REPLACE_MUSIC_TRACK_TARGET, type AudioTrack } from "@shared/timelineAudioModel";
import {
  TIMELINE_AUDIO_SCOPE_OPTIONS,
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
  it("keeps narration subtitle-led and directs music through whole-film AI planning first", () => {
    expect(timelineAudioCreationCopy("narration").description).toContain(
      "字幕位置绑定"
    );
    expect(timelineAudioCreationCopy("music").description).toContain("整片调性");
    expect(timelineAudioCreationCopy("music").description).toContain("先整理方案");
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

  it("defaults to replacing the existing music track when music clips already exist", () => {
    expect(defaultMusicTargetTrackId([populatedMusicTrack])).toBe(
      REPLACE_MUSIC_TRACK_TARGET
    );
    expect(defaultMusicTargetTrackId([emptyMusicTrack])).toBe("music");
    expect(defaultMusicTargetTrackId([populatedMusicTrack], NEW_MUSIC_TRACK_TARGET)).toBe(
      NEW_MUSIC_TRACK_TARGET
    );
  });
});
