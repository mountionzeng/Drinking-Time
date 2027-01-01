import { beforeEach, describe, expect, it, vi } from "vitest";
import { NEW_MUSIC_TRACK_TARGET, REPLACE_MUSIC_TRACK_TARGET } from "../../shared/timelineAudioModel";

const mocks = vi.hoisted(() => ({
  loadOwnedStory: vi.fn(),
  loadOwnedStoryTimelineEnvelope: vi.fn(),
  readStorySceneAudioContext: vi.fn(),
  invokeLlm: vi.fn(),
}));

vi.mock("../persistence/storyVisualPersistence", () => ({
  loadOwnedStory: mocks.loadOwnedStory,
  loadOwnedStoryTimelineEnvelope: mocks.loadOwnedStoryTimelineEnvelope,
}));

vi.mock("./storyAudioGeneration", async importOriginal => {
  const actual = await importOriginal<typeof import("./storyAudioGeneration")>();
  return {
    ...actual,
    readStorySceneAudioContext: mocks.readStorySceneAudioContext,
  };
});

import {
  getStorySceneAudioOverview,
  planStorySceneAudio,
} from "./sceneAudioPlan";

describe("sceneAudioPlan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadOwnedStory.mockResolvedValue({
      id: 1226,
      userId: 48,
      title: "满城",
      body: {
        artSystem: { name: "暖色墨线插画" },
      },
    });
    mocks.loadOwnedStoryTimelineEnvelope.mockResolvedValue({
      storyId: 1226,
      version: 10,
      items: [],
      extensions: {
        subtitleTracks: {
          tracks: [
            {
              id: "subtitle",
              cues: [
                {
                  id: "cue-1",
                  startFrame: 60,
                  durationFrames: 90,
                  text: "日本宣布投降已经一个月了。",
                  provenance: { kind: "manual" },
                  textRevision: 1,
                  sourceTextRevision: 1,
                  textEdited: false,
                  timingEdited: false,
                },
                {
                  id: "cue-2",
                  startFrame: 1200,
                  durationFrames: 120,
                  text: "西北城角终于举起了白旗。",
                  provenance: { kind: "manual" },
                  textRevision: 1,
                  sourceTextRevision: 1,
                  textEdited: false,
                  timingEdited: false,
                },
              ],
            },
          ],
        },
        audioTracks: {
          tracks: [
            {
              id: "music",
              kind: "music",
              label: "音乐 1",
              muted: false,
              defaultGain: 1,
              clips: [
                {
                  id: "c1",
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
            },
          ],
        },
      },
    });
    mocks.readStorySceneAudioContext.mockResolvedValue({
      stableShotId: "shot-1",
      shotNo: 1,
      endShotNo: 4,
      startFrame: 0,
      durationFrames: 600,
      emotionSummary: "沉静克制、压抑蓄势",
      sceneSummary: "夕阳下的城门与碎石旷野",
      actionSummary: "战士骑马缓缓靠近城门",
      soundSummary: "风声低吹",
      dialogue: "日本宣布投降已经一个月了。",
    });
  });

  it("summarizes whole-film tone, art style, dialogue, and existing A2 clip count", async () => {
    const overview = await getStorySceneAudioOverview({
      storyId: 1226,
      userId: 48,
      kind: "music",
      targetFrame: 0,
      scope: "from-shot",
    });
    expect(overview.storyTitle).toBe("满城");
    expect(overview.artStyle).toBe("暖色墨线插画");
    expect(overview.filmTone).toContain("沉静克制");
    expect(overview.scopeLabel).toBe("第 01 镜–第 04 镜");
    expect(overview.durationSec).toBe(20);
    expect(overview.existingMusicTrackCount).toBe(1);
    expect(overview.existingMusicClipCount).toBe(1);
    expect(overview.existingMusicSummary).toContain("替换当前轨");
    expect(overview.dialogueExcerpt).toContain("日本宣布投降");
  });

  it("includes full chronological subtitle cues and defaults to REPLACE_MUSIC_TRACK_TARGET when replacing existing music", async () => {
    mocks.invokeLlm.mockRejectedValue(new Error("offline"));
    const plan = await planStorySceneAudio(
      {
        storyId: 1226,
        userId: 48,
        kind: "music",
        targetFrame: 0,
        scope: "story",
        targetTrackId: REPLACE_MUSIC_TRACK_TARGET,
      },
      { invokeLlm: mocks.invokeLlm }
    );
    expect(plan.recommendedTrackTarget).toBe(REPLACE_MUSIC_TRACK_TARGET);
    expect(plan.currentLayerDiagnosis).toContain("直接替换现有音乐轨");
    expect(plan.sections.length).toBe(2);
    expect(plan.sections[0].arrangement).toContain("日本宣布投降");
    const passedUserPrompt = String(mocks.invokeLlm.mock.calls[0]?.[0]?.messages?.[1]?.content ?? "");
    expect(passedUserPrompt).toContain("西北城角终于举起了白旗");
  });

  it("returns structured LLM arrangement plan with compiled prompt preview", async () => {
    mocks.invokeLlm.mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              filmToneSummary: "暖色历史墨线质感，克制蓄势",
              currentLayerDiagnosis: "A2 已有主音乐段，缺少低频大提琴铺底",
              recommendedTrackTarget: NEW_MUSIC_TRACK_TARGET,
              sections: [
                { timeRange: "0.0–6.0s", stage: "起势", arrangement: "极轻风声与低音长音进入" },
                { timeRange: "6.0–20.0s", stage: "推进", arrangement: "叠加薄弦乐与低频脉动" },
              ],
              planPrompt: "低音大提琴长音铺底，中后段叠入克制的低频脉动，让出旁白中频",
              avoid: "人声吟唱与突兀重鼓",
            }),
          },
        },
      ],
    });

    const plan = await planStorySceneAudio(
      {
        storyId: 1226,
        userId: 48,
        kind: "music",
        targetFrame: 0,
        scope: "from-shot",
        userIdea: "层次太单一，加一点厚度",
      },
      { invokeLlm: mocks.invokeLlm }
    );
    expect(plan.source).toBe("llm");
    expect(plan.recommendedTrackTarget).toBe(NEW_MUSIC_TRACK_TARGET);
    expect(plan.sections).toHaveLength(2);
    expect(plan.planPrompt).toContain("低音大提琴");
    expect(plan.compiledPromptPreview).toContain("低音大提琴");
    expect(mocks.invokeLlm).toHaveBeenCalledTimes(1);
  });

  it("falls back cleanly to deterministic whole-film plan when LLM fails", async () => {
    mocks.invokeLlm.mockRejectedValue(new Error("llm offline"));
    const plan = await planStorySceneAudio(
      {
        storyId: 1226,
        userId: 48,
        kind: "music",
        targetFrame: 0,
        scope: "story",
      },
      { invokeLlm: mocks.invokeLlm }
    );
    expect(plan.source).toBe("deterministic");
    expect(plan.recommendedTrackTarget).toBe(REPLACE_MUSIC_TRACK_TARGET);
    expect(plan.filmToneSummary).toContain("满城");
    expect(plan.currentLayerDiagnosis).toContain("直接替换现有音乐轨");
    expect(plan.sections.length).toBeGreaterThanOrEqual(2);
    expect(plan.compiledPromptPreview.length).toBeGreaterThan(20);
  });
});
