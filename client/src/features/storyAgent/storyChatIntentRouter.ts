import { parseShotFieldEdits, type ShotFieldEdit } from "@shared/shotFieldEdit";
import { parseSoundChat } from "@shared/soundChat";
import {
  parseTimestampBridgeEdit,
  type TimestampBridgeEditIntent,
} from "@shared/timelineChatIntents";
import {
  parseInsertBlankShotBetweenIntent,
  parseVideoImageShotPlacementIntent,
  type InsertBlankShotBetweenIntent,
  type VideoImageShotPlacementIntent,
} from "@shared/timelineImagePlacement";
import { hasInlineChatImages } from "@shared/inlineChatImages";
import {
  isContextualSubtitleOrDialogueWriteRequest,
  isDialogueHookFollowUp,
  isWholeFilmDialogueRewriteRequest,
} from "./dialogueHookPipeline";
import {
  classifyActiveSceneChatMessage,
  isSceneVisualRequest,
  isSingleImageNewShotRequest,
  isTrailingContinuationOrGapShotRequest,
  stripInlineImageRefTokens,
  type ActiveSceneChatRoute,
  type SceneVisualHookState,
} from "./sceneVisualHook";
import { parseShotSpeedIntent, type ShotSpeedIntent } from "./shotSpeedChat";

export type StoryChatIntentDomain =
  | "video_adjustment"
  | "text_or_dialogue"
  | "audio_or_sound"
  | "book_manuscript"
  | "inquiry_or_other";

export type StoryChatIntentContext = {
  rawInput: string;
  workspaceContext?: string | null;
  inVideoEditor: boolean;
  effectiveRefImageIds: readonly number[];
  pinnedRefCount: number;
  hasInlineImageChips: boolean;
  hasPausedFrame: boolean;
  hasSelectedSubtitleCue: boolean;
  hasTextSelection: boolean;
  dialogueHookCanRefine: boolean;
  sceneVisualHookState: SceneVisualHookState | null;
};

export type StoryChatIntentDecision =
  | { domain: "book_manuscript"; action: "fallthrough_book" }
  | {
      domain: "video_adjustment";
      action: "place_image_as_shot";
      intent: VideoImageShotPlacementIntent;
    }
  | {
      domain: "video_adjustment";
      action: "insert_blank_shot";
      intent: InsertBlankShotBetweenIntent;
    }
  | { domain: "video_adjustment"; action: "continue_trailing_shot" }
  | { domain: "video_adjustment"; action: "single_image_to_video" }
  | {
      domain: "video_adjustment";
      action: "shot_speed_edit";
      intent: ShotSpeedIntent;
    }
  | {
      domain: "video_adjustment" | "text_or_dialogue";
      action: "shot_field_edit";
      edits: ShotFieldEdit[];
    }
  | {
      domain: "text_or_dialogue";
      action: "dialogue_rewrite";
      mode: "refine" | "start";
    }
  | {
      domain: "text_or_dialogue";
      action: "timestamp_dialogue_bridge";
      intent: TimestampBridgeEditIntent;
    }
  | { domain: "text_or_dialogue"; action: "fallthrough_text" }
  | { domain: "audio_or_sound"; action: "fallthrough_audio" }
  | {
      domain: "video_adjustment";
      action: "refine_active_scene";
      route: Extract<
        ActiveSceneChatRoute,
        { kind: "refine_candidate" | "refine_all" }
      >;
    }
  | { domain: "video_adjustment"; action: "plan_scene_visual" }
  | { domain: "video_adjustment"; action: "fallthrough_video" }
  | { domain: "inquiry_or_other"; action: "fallthrough" };

const BOOK_MANUSCRIPT_PLACEMENT_RE =
  /放(?:入|进|回|在|到).{0,6}(?:书稿|正文|文章)|采用到书稿/;

const EXPLICIT_IMAGE_OR_VIDEO_EDIT_RE =
  /改图|重画|重绘|画成|重新画|修图|擦掉|去水印|生成视频|渲染视频|做成视频|转成视频|变成视频|动起来|镜头|画面|机位|构图|景别|运镜|转场|抽帧|尾帧|首帧|放大|缩小|裁剪|调亮|调暗|调色/;

const PURE_AUDIO_KEYWORDS_RE =
  /配乐|背景音乐|bgm|音效|环境音|音量|淡入|淡出/i;

const AUDIO_VISUAL_CONFLICT_RE =
  /镜头|画面|构图|景别|运镜|重画|改图|生成视频|做成视频|放到|放在|插在/;

const PURE_QUESTION_RE =
  /[？?]$|^(?:请问|为什么|怎么|如何)|哪(?:张|个)好|讲了什么/;

const IMPERATIVE_EDIT_OR_CREATE_RE =
  /^(?:帮我|请)?(?:把|将|给|在|往|顺着|就|用|拿|按)|(?:改成|改为|换成|设为|放[到在进]|插[到入进在]|加一个|新增|补一个|补一段|重画|重写|改顺|润色|精简|放慢|加快|调到|生成|制作|做成|转成|变成|动起来|删掉|删除)/;

const INLINE_SCENE_CREATION_RE =
  /(?:继续|开始|制作|做|拍|补|填|画|生成|出(?:一|几|\d+)?张|出图|重新出|风景图|新图|角度|空白|后面|下一镜|放[在到进].{0,10}(?:第\s*[\d一二两三四五六七八九十]+\s*(?:个)?镜|镜头|开头|片头))/;

const PURE_LOCAL_IMAGE_EDIT_RE = /去掉|删掉|擦掉|调亮|调暗|调色/;

/**
 * Single authoritative two-stage domain-first intent router for StoryAgentChat.
 *
 * Stage 1 classifies the user's domain (book_manuscript / video_adjustment /
 * text_or_dialogue / audio_or_sound / inquiry_or_other) so that:
 * - open dialogue hook cards never hijack explicit video placement/continuation/speed commands
 * - stale image selections or tray refs never hijack text/dialogue/audio edits into paid image edits
 */
export function classifyStoryChatIntent(
  ctx: StoryChatIntentContext
): StoryChatIntentDecision {
  const rawInput = ctx.rawInput;
  const cleanText =
    stripInlineImageRefTokens(rawInput) || rawInput.trim();
  const hasInlineImageChips =
    ctx.hasInlineImageChips || hasInlineChatImages(rawInput);

  // 1. Explicit book manuscript placement always stays in book_manuscript domain.
  if (BOOK_MANUSCRIPT_PLACEMENT_RE.test(cleanText)) {
    return { domain: "book_manuscript", action: "fallthrough_book" };
  }

  // 2. Non-video book workspace defaults to book_manuscript unless it's a field/audio command.
  if (!ctx.inVideoEditor && ctx.workspaceContext === "book") {
    const fieldEdits = parseShotFieldEdits(rawInput);
    if (fieldEdits.length > 0) {
      const onlyDialogue = fieldEdits.every(e => e.field === "dialogue");
      return {
        domain: onlyDialogue ? "text_or_dialogue" : "video_adjustment",
        action: "shot_field_edit",
        edits: fieldEdits,
      };
    }
    return { domain: "book_manuscript", action: "fallthrough_book" };
  }

  // 3. In video editor, high-precision video actions take priority BEFORE dialogueHookCanRefine.
  if (ctx.inVideoEditor) {
    // Only let a single image placement claim the message if the image was
    // explicitly referenced (inline chip, pinned tray ref, `#id`, or "这张图/该图/图片"),
    // so a stale selected imageId never hijacks text commands like
    // "在93秒那里加一句承接，把两个名字放到最后".
    const hasExplicitImageRef =
      hasInlineImageChips ||
      ctx.pinnedRefCount > 0 ||
      /#\s*\d+|(?:这|该|此|那)(?:一)?张(?:图|照片|画面)|图片|照片/.test(cleanText);
    const imagePlacement = hasExplicitImageRef
      ? parseVideoImageShotPlacementIntent(rawInput, ctx.effectiveRefImageIds)
      : null;
    if (imagePlacement) {
      return {
        domain: "video_adjustment",
        action: "place_image_as_shot",
        intent: imagePlacement,
      };
    }

    const insertBlankShot = parseInsertBlankShotBetweenIntent(
      rawInput,
      ctx.effectiveRefImageIds
    );
    if (insertBlankShot) {
      return {
        domain: "video_adjustment",
        action: "insert_blank_shot",
        intent: insertBlankShot,
      };
    }

    if (isTrailingContinuationOrGapShotRequest(cleanText)) {
      return {
        domain: "video_adjustment",
        action: "continue_trailing_shot",
      };
    }

    if (
      ctx.effectiveRefImageIds.length === 1 &&
      isSingleImageNewShotRequest(cleanText, 1)
    ) {
      return {
        domain: "video_adjustment",
        action: "single_image_to_video",
      };
    }

    const speedIntent = parseShotSpeedIntent(cleanText);
    if (speedIntent) {
      return {
        domain: "video_adjustment",
        action: "shot_speed_edit",
        intent: speedIntent,
      };
    }
  }

  // 4. Explicit dialogue / subtitle / narration script rewrite & writing requests.
  // Evaluated before `parseShotFieldEdits` so subjective requests like
  // "第 10 镜台词太生硬了" or "给第8镜后面写一句台词" never get treated as
  // literal field replacements. Literal replacements like "第 3 镜台词改成明天见"
  // return false from both helpers and fall straight through to step 5.
  if (!hasInlineImageChips) {
    if (
      isWholeFilmDialogueRewriteRequest(cleanText) ||
      isContextualSubtitleOrDialogueWriteRequest(
        cleanText,
        ctx.hasSelectedSubtitleCue
      )
    ) {
      return {
        domain: "text_or_dialogue",
        action: "dialogue_rewrite",
        mode:
          ctx.dialogueHookCanRefine && isDialogueHookFollowUp(cleanText)
            ? "refine"
            : "start",
      };
    }
  }

  // 5. Structured literal shot field edits (free): split cleanly by domain.
  const fieldEdits = parseShotFieldEdits(rawInput);
  if (fieldEdits.length > 0) {
    const onlyDialogue = fieldEdits.every(e => e.field === "dialogue");
    return {
      domain: onlyDialogue ? "text_or_dialogue" : "video_adjustment",
      action: "shot_field_edit",
      edits: fieldEdits,
    };
  }

  // 6. Contextual text / dialogue / subtitle / narration follow-ups.
  // Isolated from stale activeSelection.imageId / warehouse selection refs.
  const hasExplicitVisualEditVerb = EXPLICIT_IMAGE_OR_VIDEO_EDIT_RE.test(cleanText);
  if (!hasInlineImageChips && !hasExplicitVisualEditVerb) {
    if (ctx.dialogueHookCanRefine && isDialogueHookFollowUp(cleanText)) {
      return {
        domain: "text_or_dialogue",
        action: "dialogue_rewrite",
        mode: "refine",
      };
    }

    const bridgeIntent = parseTimestampBridgeEdit(cleanText);
    if (
      bridgeIntent &&
      (bridgeIntent.wantsBridge ||
        Boolean(bridgeIntent.explicitText) ||
        !bridgeIntent.wantsGapFix)
    ) {
      return {
        domain: "text_or_dialogue",
        action: "timestamp_dialogue_bridge",
        intent: bridgeIntent,
      };
    }

    if (ctx.hasTextSelection) {
      return { domain: "text_or_dialogue", action: "fallthrough_text" };
    }
  }

  // 6. Audio / sound domain.
  if (
    !hasInlineImageChips &&
    (Boolean(parseSoundChat(cleanText)) ||
      (PURE_AUDIO_KEYWORDS_RE.test(cleanText) &&
        !AUDIO_VISUAL_CONFLICT_RE.test(cleanText)))
  ) {
    return { domain: "audio_or_sound", action: "fallthrough_audio" };
  }

  // 7. Remaining video-editor routing.
  if (ctx.inVideoEditor) {
    if (
      PURE_QUESTION_RE.test(cleanText) &&
      !IMPERATIVE_EDIT_OR_CREATE_RE.test(cleanText) &&
      !hasInlineImageChips &&
      ctx.pinnedRefCount === 0
    ) {
      return { domain: "inquiry_or_other", action: "fallthrough" };
    }

    if (ctx.sceneVisualHookState) {
      const route = classifyActiveSceneChatMessage(
        cleanText,
        ctx.sceneVisualHookState,
        ctx.pinnedRefCount
      );
      if (route.kind === "refine_candidate" || route.kind === "refine_all") {
        return {
          domain: "video_adjustment",
          action: "refine_active_scene",
          route,
        };
      }
    }

    const hasInlineSceneCreation =
      hasInlineImageChips &&
      INLINE_SCENE_CREATION_RE.test(cleanText) &&
      !PURE_LOCAL_IMAGE_EDIT_RE.test(cleanText) &&
      !/[？?]|怎么|为什么|如何/.test(cleanText);

    if (
      ctx.pinnedRefCount > 0 ||
      hasInlineSceneCreation ||
      isSceneVisualRequest(cleanText, ctx.hasPausedFrame)
    ) {
      return { domain: "video_adjustment", action: "plan_scene_visual" };
    }

    return { domain: "video_adjustment", action: "fallthrough_video" };
  }

  return { domain: "inquiry_or_other", action: "fallthrough" };
}
