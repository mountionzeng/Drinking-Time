import { describe, expect, it } from "vitest";
import {
  NEW_MUSIC_TRACK_TARGET,
  REPLACE_MUSIC_TRACK_TARGET,
} from "./timelineAudioModel";
import {
  formatTimelineSecond,
  resolveAudioEditScope,
  resolveAudioInlineAction,
} from "./timelineAudioEditScope";

describe("formatTimelineSecond", () => {
  it("formats frames into MM:SS", () => {
    expect(formatTimelineSecond(0)).toBe("00:00");
    expect(formatTimelineSecond(2010)).toBe("01:07");
    expect(formatTimelineSecond(2070)).toBe("01:09");
    expect(formatTimelineSecond(2099)).toBe("01:09");
    expect(formatTimelineSecond(-30)).toBe("00:00");
  });
});

describe("resolveAudioEditScope", () => {
  it("inserts a localized spot for additive 1-second SFX requests without replacing the clip", () => {
    const plan = resolveAudioEditScope({
      trackKind: "sfx",
      trackId: "sfx",
      instruction: "这1秒加马蹄声",
      playheadFrame: 2070,
      selectedClip: {
        id: "sfx-clip-1",
        timelineStartFrame: 2040,
        durationFrames: 90,
      },
    });
    expect(plan).toMatchObject({
      rangeMode: "spot",
      scope: "clip",
      targetFrame: 2070,
      windowDurationFrames: 30,
      trackId: "sfx",
    });
    expect(plan.replaceClipId).toBeUndefined();
    expect(plan.reasonLabel).toContain("01:09");
    expect(plan.reasonLabel).toContain("1.0s");

    const defaultSpot = resolveAudioEditScope({
      trackKind: "sfx",
      trackId: "sfx",
      instruction: "这一秒加马蹄声",
      playheadFrame: 2070,
      selectedClip: {
        id: "sfx-clip-1",
        timelineStartFrame: 2040,
        durationFrames: 90,
      },
    });
    expect(defaultSpot.windowDurationFrames).toBe(45);
    expect(defaultSpot.reasonLabel).toContain("1.5s");
  });

  it("replaces a short SFX clip when replacing on a 1-second cue", () => {
    const plan = resolveAudioEditScope({
      trackKind: "sfx",
      trackId: "sfx",
      instruction: "这1秒换成低沉的马蹄声",
      playheadFrame: 2070,
      selectedClip: {
        id: "sfx-clip-1",
        timelineStartFrame: 2070,
        durationFrames: 90,
      },
    });
    expect(plan).toMatchObject({
      rangeMode: "clip",
      scope: "clip",
      replaceClipId: "sfx-clip-1",
      targetFrame: 2070,
      windowDurationFrames: 90,
      trackId: "sfx",
    });
    expect(plan.reasonLabel).toContain("替换当前片段");
  });

  it("uses a localized spot when replacing on a long (>5s) SFX clip or explicit seconds", () => {
    const plan = resolveAudioEditScope({
      trackKind: "sfx",
      trackId: "sfx",
      instruction: "这2.5秒换成关门声",
      playheadFrame: 600,
      selectedClip: {
        id: "sfx-long",
        timelineStartFrame: 300,
        durationFrames: 300,
      },
    });
    expect(plan).toMatchObject({
      rangeMode: "spot",
      scope: "clip",
      targetFrame: 600,
      windowDurationFrames: 75,
      trackId: "sfx",
    });
    expect(plan.replaceClipId).toBeUndefined();
  });

  it("replaces the current SFX clip by default when no scope keywords are present", () => {
    const plan = resolveAudioEditScope({
      trackKind: "sfx",
      trackId: "sfx",
      instruction: "这段音效换成沉闷炮声",
      playheadFrame: 2100,
      selectedClip: {
        id: "sfx-clip-9",
        timelineStartFrame: 2070,
        durationFrames: 90,
      },
    });
    expect(plan).toMatchObject({
      rangeMode: "clip",
      scope: "clip",
      replaceClipId: "sfx-clip-9",
      targetFrame: 2070,
      windowDurationFrames: 90,
      trackId: "sfx",
    });
  });

  it("detects shot scope for current-shot instructions and local '这边' cues on long music clips", () => {
    const plan = resolveAudioEditScope({
      trackKind: "ambience",
      trackId: "ambience",
      instruction: "这一镜环境声换雨夜",
      playheadFrame: 450,
      selectedClip: {
        id: "amb-1",
        timelineStartFrame: 300,
        durationFrames: 300,
      },
    });
    expect(plan).toMatchObject({
      rangeMode: "shot",
      scope: "shot",
      targetFrame: 450,
      trackId: "ambience",
    });

    const localMusic = resolveAudioEditScope({
      trackKind: "music",
      trackId: "music",
      instruction: "这边配乐换轻一点",
      playheadFrame: 2010,
      selectedClip: {
        id: "music-full",
        timelineStartFrame: 0,
        durationFrames: 2970,
      },
    });
    expect(localMusic).toMatchObject({
      rangeMode: "shot",
      scope: "shot",
      targetFrame: 2010,
      trackId: "music",
    });
    expect(localMusic.reasonLabel).toContain("01:07");
  });

  it("detects from-shot scope for '从这边开始' and trailing instructions without wiping earlier music", () => {
    const fromHere = resolveAudioEditScope({
      trackKind: "music",
      trackId: "music",
      instruction: "从这边开始换成更紧张的音乐",
      playheadFrame: 2010,
      selectedClip: {
        id: "music-1",
        timelineStartFrame: 0,
        durationFrames: 2970,
      },
    });
    expect(fromHere).toMatchObject({
      rangeMode: "from-shot",
      scope: "from-shot",
      targetFrame: 2010,
      trackId: NEW_MUSIC_TRACK_TARGET,
    });
    expect(fromHere.reasonLabel).toBe("已自动识别范围：从 01:07 到片尾");

    const trailing = resolveAudioEditScope({
      trackKind: "music",
      trackId: "music",
      instruction: "后面配乐换紧张一点",
      playheadFrame: 900,
      selectedClip: {
        id: "music-1",
        timelineStartFrame: 0,
        durationFrames: 2970,
      },
    });
    expect(trailing).toMatchObject({
      rangeMode: "from-shot",
      scope: "from-shot",
      targetFrame: 900,
      trackId: NEW_MUSIC_TRACK_TARGET,
    });
  });

  it("detects whole-story music replacement", () => {
    const plan = resolveAudioEditScope({
      trackKind: "music",
      trackId: "music",
      instruction: "整片音乐重新做",
      playheadFrame: 1200,
      selectedClip: {
        id: "music-1",
        timelineStartFrame: 0,
        durationFrames: 2970,
      },
    });
    expect(plan).toMatchObject({
      rangeMode: "story",
      scope: "story",
      targetFrame: 0,
      trackId: REPLACE_MUSIC_TRACK_TARGET,
    });
  });

  it("replaces a short segmented music clip when user mentions 这段, else replaces whole music track", () => {
    const segmented = resolveAudioEditScope({
      trackKind: "music",
      trackId: "music-2",
      instruction: "这段换轻一点",
      playheadFrame: 300,
      selectedClip: {
        id: "music-seg",
        timelineStartFrame: 240,
        durationFrames: 300,
      },
    });
    expect(segmented).toMatchObject({
      rangeMode: "clip",
      scope: "clip",
      replaceClipId: "music-seg",
      targetFrame: 240,
      windowDurationFrames: 300,
      trackId: "music-2",
    });

    const wholeTrack = resolveAudioEditScope({
      trackKind: "music",
      trackId: "music",
      instruction: "换成大提琴低音氛围",
      playheadFrame: 300,
      selectedClip: {
        id: "music-full",
        timelineStartFrame: 0,
        durationFrames: 2970,
      },
    });
    expect(wholeTrack).toMatchObject({
      rangeMode: "story",
      scope: "story",
      targetFrame: 0,
      trackId: REPLACE_MUSIC_TRACK_TARGET,
    });
  });
});

describe("resolveAudioInlineAction", () => {
  it("resolves user's exact 01:07 lower-volume complaint as a free from-playhead mix edit", () => {
    const action = resolveAudioInlineAction({
      trackKind: "music",
      trackId: "music",
      instruction: "我觉得从这边开始配音的音效就应该降低，感觉太吵了",
      playheadFrame: 2010,
      selectedClip: {
        id: "music-full",
        timelineStartFrame: 0,
        durationFrames: 2970,
        gain: 1,
      },
    });
    expect(action).toMatchObject({
      kind: "mix-edit",
      trackId: "music",
      range: "from-playhead",
      startFrame: 2010,
      operation: { type: "gain-relative", multiplier: 0.55 },
      actionLabel: "从 01:07 降音量",
    });
  });

  it("routes generation requests starting from playhead to paid dialog on a new layer", () => {
    const action = resolveAudioInlineAction({
      trackKind: "music",
      trackId: "music",
      instruction: "从这边开始换成更紧张的音乐",
      playheadFrame: 2010,
      selectedClip: {
        id: "music-full",
        timelineStartFrame: 0,
        durationFrames: 2970,
        gain: 1,
      },
    });
    expect(action).toMatchObject({
      kind: "generate",
      actionLabel: "从 01:07 重做",
      plan: {
        rangeMode: "from-shot",
        scope: "from-shot",
        targetFrame: 2010,
        trackId: NEW_MUSIC_TRACK_TARGET,
      },
    });
  });

  it("supports mute, explicit percent, fade, and window mix edits even on narration tracks", () => {
    expect(
      resolveAudioInlineAction({
        trackKind: "narration",
        trackId: "narration",
        instruction: "从这里开始调到40%",
        playheadFrame: 150,
        selectedClip: { id: "nar-1", timelineStartFrame: 0, durationFrames: 600 },
      })
    ).toMatchObject({
      kind: "mix-edit",
      range: "from-playhead",
      startFrame: 150,
      operation: { type: "gain-absolute", gain: 0.4 },
      actionLabel: "从 00:05 调到40%",
    });

    expect(
      resolveAudioInlineAction({
        trackKind: "sfx",
        trackId: "sfx",
        instruction: "这2秒静音",
        playheadFrame: 600,
        selectedClip: { id: "sfx-1", timelineStartFrame: 300, durationFrames: 600 },
      })
    ).toMatchObject({
      kind: "mix-edit",
      range: "window",
      startFrame: 600,
      endFrame: 660,
      operation: { type: "mute", muted: true },
      actionLabel: "00:20 局部静音",
    });
  });
});
