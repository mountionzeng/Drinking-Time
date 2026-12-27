import { describe, expect, it } from "vitest";
import type { SceneVisualHookState } from "./sceneVisualHook";
import {
  classifyStoryChatIntent,
  type StoryChatIntentContext,
} from "./storyChatIntentRouter";

function makeCtx(
  overrides: Partial<StoryChatIntentContext> & Pick<StoryChatIntentContext, "rawInput">
): StoryChatIntentContext {
  return {
    workspaceContext: "video",
    inVideoEditor: true,
    effectiveRefImageIds: [],
    pinnedRefCount: 0,
    hasInlineImageChips: false,
    hasPausedFrame: false,
    hasSelectedSubtitleCue: false,
    hasTextSelection: false,
    dialogueHookCanRefine: false,
    sceneVisualHookState: null,
    ...overrides,
  };
}

const mockActiveSceneState: SceneVisualHookState = {
  id: "scene-1",
  instruction: "城墙夜景",
  shotNo: 8,
  stableShotId: "shot-8",
  steps: [
    { id: "plan_image", title: "规划", status: "done" },
    { id: "render_image", title: "生图", status: "awaiting_confirm" },
    { id: "plan_video", title: "规划视频", status: "pending" },
    { id: "render_video", title: "生成视频", status: "pending" },
  ],
  candidates: [{ imageId: 2755, imageUrl: "https://example.com/2755.png", index: 0 }],
};

describe("classifyStoryChatIntent", () => {
  it("routes video placement, insertion, continuation, and speed edits to video_adjustment even while dialogueHookCanRefine is true", () => {
    const placeRes = classifyStoryChatIntent(
      makeCtx({
        rawInput: "[[ref:image%3A2712]] 这张图放在02和03之间",
        effectiveRefImageIds: [2712],
        hasInlineImageChips: true,
        dialogueHookCanRefine: true,
        hasSelectedSubtitleCue: true,
      })
    );
    expect(placeRes.domain).toBe("video_adjustment");
    expect(placeRes.action).toBe("place_image_as_shot");

    const contextualPlace = classifyStoryChatIntent(
      makeCtx({
        rawInput: "把这张图放上去单独作为一个镜头",
        effectiveRefImageIds: [2712],
        dialogueHookCanRefine: true,
      })
    );
    expect(contextualPlace.domain).toBe("video_adjustment");
    expect(contextualPlace.action).toBe("place_image_as_shot");

    const insertBlank = classifyStoryChatIntent(
      makeCtx({
        rawInput: "在08和09之间再加一个镜头",
        dialogueHookCanRefine: true,
        hasSelectedSubtitleCue: true,
      })
    );
    expect(insertBlank.domain).toBe("video_adjustment");
    expect(insertBlank.action).toBe("insert_blank_shot");

    const insertBlankTypo = classifyStoryChatIntent(
      makeCtx({
        rawInput: "在02和03之间再加一个情头",
        dialogueHookCanRefine: true,
      })
    );
    expect(insertBlankTypo.domain).toBe("video_adjustment");
    expect(insertBlankTypo.action).toBe("insert_blank_shot");

    const continueTrail = classifyStoryChatIntent(
      makeCtx({
        rawInput: "[[ref:image%3A2755]] 我希望就这个角度开始制作后面的镜头",
        effectiveRefImageIds: [2755],
        hasInlineImageChips: true,
        dialogueHookCanRefine: true,
        hasSelectedSubtitleCue: true,
      })
    );
    expect(continueTrail.domain).toBe("video_adjustment");
    expect(continueTrail.action).toBe("continue_trailing_shot");

    const toVideo = classifyStoryChatIntent(
      makeCtx({
        rawInput: "[[ref:image%3A2712]] 把这张图做成视频",
        effectiveRefImageIds: [2712],
        hasInlineImageChips: true,
        dialogueHookCanRefine: true,
      })
    );
    expect(toVideo.domain).toBe("video_adjustment");
    expect(toVideo.action).toBe("single_image_to_video");

    const speedEdit = classifyStoryChatIntent(
      makeCtx({
        rawInput: "第 5 镜画面太慢了",
        dialogueHookCanRefine: true,
        hasSelectedSubtitleCue: true,
      })
    );
    expect(speedEdit.domain).toBe("video_adjustment");
    expect(speedEdit.action).toBe("shot_speed_edit");

    const cameraField = classifyStoryChatIntent(
      makeCtx({
        rawInput: "第 3 镜的景别改成特写",
        dialogueHookCanRefine: true,
      })
    );
    expect(cameraField.domain).toBe("video_adjustment");
    expect(cameraField.action).toBe("shot_field_edit");

    const mixedField = classifyStoryChatIntent(
      makeCtx({
        rawInput: "第 3 镜台词改成明天见，景别改成特写",
      })
    );
    expect(mixedField.domain).toBe("video_adjustment");
    expect(mixedField.action).toBe("shot_field_edit");
  });

  it("routes dialogue, subtitle, and narration writing requests to text_or_dialogue even with stale selected imageId", () => {
    const stiffDialogue = classifyStoryChatIntent(
      makeCtx({
        rawInput: "我觉得这段台词非常的僵硬",
        effectiveRefImageIds: [2712],
      })
    );
    expect(stiffDialogue).toEqual({
      domain: "text_or_dialogue",
      action: "dialogue_rewrite",
      mode: "start",
    });

    const shotStiffDialogue = classifyStoryChatIntent(
      makeCtx({
        rawInput: "第 10 镜台词太生硬了",
        effectiveRefImageIds: [2712],
      })
    );
    expect(shotStiffDialogue).toEqual({
      domain: "text_or_dialogue",
      action: "dialogue_rewrite",
      mode: "start",
    });

    const writeShotDialogue = classifyStoryChatIntent(
      makeCtx({
        rawInput: "给第8镜后面写一句台词",
        effectiveRefImageIds: [2712],
      })
    );
    expect(writeShotDialogue).toEqual({
      domain: "text_or_dialogue",
      action: "dialogue_rewrite",
      mode: "start",
    });

    const writeNarration = classifyStoryChatIntent(
      makeCtx({
        rawInput: "帮我写一段旁白词",
        effectiveRefImageIds: [2712],
      })
    );
    expect(writeNarration).toEqual({
      domain: "text_or_dialogue",
      action: "dialogue_rewrite",
      mode: "start",
    });

    const polishSubtitle = classifyStoryChatIntent(
      makeCtx({
        rawInput: "把这里的字幕润色一下",
        effectiveRefImageIds: [2712],
      })
    );
    expect(polishSubtitle).toEqual({
      domain: "text_or_dialogue",
      action: "dialogue_rewrite",
      mode: "start",
    });

    const cueSelected = classifyStoryChatIntent(
      makeCtx({
        rawInput: "太书面了，改得口语自然一点",
        hasSelectedSubtitleCue: true,
        effectiveRefImageIds: [2712],
      })
    );
    expect(cueSelected).toEqual({
      domain: "text_or_dialogue",
      action: "dialogue_rewrite",
      mode: "start",
    });

    const cueCompact = classifyStoryChatIntent(
      makeCtx({
        rawInput: "精简一点",
        hasSelectedSubtitleCue: true,
        effectiveRefImageIds: [2712],
      })
    );
    expect(cueCompact).toEqual({
      domain: "text_or_dialogue",
      action: "dialogue_rewrite",
      mode: "start",
    });

    const followUp = classifyStoryChatIntent(
      makeCtx({
        rawInput: "再克制一点，不要太像口号",
        dialogueHookCanRefine: true,
        effectiveRefImageIds: [2712],
      })
    );
    expect(followUp).toEqual({
      domain: "text_or_dialogue",
      action: "dialogue_rewrite",
      mode: "refine",
    });

    const literalDialogue = classifyStoryChatIntent(
      makeCtx({
        rawInput: "第 3 镜的台词改成明天见",
        effectiveRefImageIds: [2712],
      })
    );
    expect(literalDialogue.domain).toBe("text_or_dialogue");
    expect(literalDialogue.action).toBe("shot_field_edit");

    const bridge = classifyStoryChatIntent(
      makeCtx({
        rawInput: "在93秒那里加一句承接，把两个名字放到最后",
        effectiveRefImageIds: [2712],
      })
    );
    expect(bridge.domain).toBe("text_or_dialogue");
    expect(bridge.action).toBe("timestamp_dialogue_bridge");

    const textSelection = classifyStoryChatIntent(
      makeCtx({
        rawInput: "这里再展开一点",
        hasTextSelection: true,
        effectiveRefImageIds: [2712],
      })
    );
    expect(textSelection).toEqual({
      domain: "text_or_dialogue",
      action: "fallthrough_text",
    });
  });

  it("does not let open dialogue hook swallow explicit visual/video commands", () => {
    const res = classifyStoryChatIntent(
      makeCtx({
        rawInput: "把第 3 镜放大一点",
        dialogueHookCanRefine: true,
      })
    );
    expect(res.domain).toBe("video_adjustment");
    expect(res.action).not.toBe("dialogue_rewrite");

    const scenePlan = classifyStoryChatIntent(
      makeCtx({
        rawInput: "这一幕我希望看到双方打仗的情景",
      })
    );
    expect(scenePlan).toEqual({
      domain: "video_adjustment",
      action: "plan_scene_visual",
    });

    const refineScene = classifyStoryChatIntent(
      makeCtx({
        rawInput: "前景的人压暗一点，再加一点雾气",
        sceneVisualHookState: mockActiveSceneState,
      })
    );
    expect(refineScene.domain).toBe("video_adjustment");
    expect(refineScene.action).toBe("refine_active_scene");
  });

  it("isolates audio_or_sound, book_manuscript, and pure questions", () => {
    expect(
      classifyStoryChatIntent(
        makeCtx({
          rawInput: "换一段背景音乐",
          effectiveRefImageIds: [2712],
        })
      )
    ).toEqual({
      domain: "audio_or_sound",
      action: "fallthrough_audio",
    });

    expect(
      classifyStoryChatIntent(
        makeCtx({
          rawInput: "把这张图放进书稿正文",
          effectiveRefImageIds: [2712],
          hasInlineImageChips: true,
        })
      )
    ).toEqual({
      domain: "book_manuscript",
      action: "fallthrough_book",
    });

    expect(
      classifyStoryChatIntent(
        makeCtx({
          rawInput: "帮我润色一下第二段",
          workspaceContext: "book",
          inVideoEditor: false,
        })
      )
    ).toEqual({
      domain: "book_manuscript",
      action: "fallthrough_book",
    });

    expect(
      classifyStoryChatIntent(
        makeCtx({
          rawInput: "第 8 镜讲了什么？",
        })
      )
    ).toEqual({
      domain: "inquiry_or_other",
      action: "fallthrough",
    });

    expect(
      classifyStoryChatIntent(
        makeCtx({
          rawInput: "请问这里用哪张好？",
        })
      )
    ).toEqual({
      domain: "inquiry_or_other",
      action: "fallthrough",
    });
  });

  it("routes inline reference image creation with destination shot straight into plan_scene_visual", () => {
    const res = classifyStoryChatIntent(
      makeCtx({
        rawInput:
          "[[ref:image%3A2797]] 我希望你这个场景为主，但是天空的颜色和人物改成这个样子 先出一张风景图，我想放在第一个镜头里面",
        effectiveRefImageIds: [2797],
        hasInlineImageChips: true,
      })
    );
    expect(res).toEqual({
      domain: "video_adjustment",
      action: "plan_scene_visual",
    });
  });
});
