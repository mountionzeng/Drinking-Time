import { canonicalizeShotNo } from "../../shared/imageAsset";
import { normalizeShotIdentity } from "../../shared/shotIdentity";
import { emotionStateSchema, resolveCreationEmotion } from "../../shared/creationEmotion";
import {
  buildShotFrameDescriptionsBlock,
  resolveTimelineShotContext,
} from "../../shared/storyArcTimeline";
import {
  confirmedShotScene,
  formatSpatialRelationsBlock,
} from "../../shared/shotSceneDirection";
import { cleanScenePromptDraft } from "../../shared/shotSpatialMemory";
import type { VideoPromptShotContext } from "./videoPromptDirector";

export function storyVideoContext(
  body: unknown,
  stableShotId: string,
  shotNo: number,
  timeline?: unknown,
  shotImages?: ReadonlyArray<{ id?: number; prompt?: string | null }>
): {
  cueCode?: string;
  currentShot?: VideoPromptShotContext;
  previousShot?: VideoPromptShotContext;
  nextShot?: VideoPromptShotContext;
} {
  const record =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const shots = Array.isArray(record.shots)
    ? record.shots.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item)
      )
    : [];
  const index = shots.findIndex((shot, candidateIndex) => {
    const identity =
      normalizeShotIdentity(shot.stableShotId) ??
      normalizeShotIdentity(shot.shotIdentity) ??
      normalizeShotIdentity(shot.shotKey);
    if (identity) return identity === stableShotId;
    const canonical = canonicalizeShotNo(
      shot.shotNo as string | number | null | undefined
    );
    return (
      canonical === `SH${String(shotNo).padStart(2, "0")}` ||
      (!canonical && candidateIndex + 1 === shotNo)
    );
  });
  if (index < 0) return {};

  const current = shots[index];
  const emotion = emotionStateSchema.safeParse(record.creationEmotion);
  const linkedDraft = current.publishingVideo as { draftShotId?: unknown } | undefined;
  const chapterId = typeof linkedDraft?.draftShotId === "string"
    ? /^book-shot-(\d+)-/.exec(linkedDraft.draftShotId)?.[1]
    : undefined;
  const currentId = normalizeShotIdentity(current.stableShotId) ??
    normalizeShotIdentity(current.shotIdentity) ?? normalizeShotIdentity(current.shotKey);
  const snapshot = emotion.success
    ? resolveCreationEmotion(emotion.data, { chapterId, shotId: currentId ?? undefined })
    : undefined;
  const timelineCtx = resolveTimelineShotContext({
    body,
    timeline,
    stableShotId: currentId ?? stableShotId,
    shotNo,
  });
  const baseEmotionPacing = snapshot?.layers.slice().reverse().flatMap(layer => {
    if (!layer.intent) return [];
    const scope = { story: "作品", chapter: "章节", shot: "本镜" }[layer.scope.kind];
    return [`${scope}：${layer.intent.raw.replace(/\s+/g, " ").slice(0, 75)}`];
  }).join("\n");
  const arcPacingLine = timelineCtx.arcPoint
    ? `曲线位置：${timelineCtx.arcPoint.beat} · ${timelineCtx.arcPoint.emotion}（${timelineCtx.arcPoint.intensity}/100 · ${timelineCtx.arcPoint.trend}）；节奏：${timelineCtx.pacingInstruction}`
    : "";
  const shotFramesBlock = shotImages?.length
    ? buildShotFrameDescriptionsBlock(
        shotImages.slice(0, 6).map(img => ({
          imageId: img.id,
          role: "本镜画面",
          rawPrompt: img.prompt,
        })),
        4
      )
    : "";
  const spatialBlock = formatSpatialRelationsBlock({
    confirmedScene: confirmedShotScene(record, current),
    sourceText: [
      typeof current.dialogue === "string" ? current.dialogue : "",
      timelineCtx.alignedDialogue,
      typeof current.action === "string" ? current.action : "",
      shotFramesBlock,
    ]
      .filter(Boolean)
      .join("\n"),
  });
  const emotionPacing = [baseEmotionPacing, arcPacingLine, spatialBlock, shotFramesBlock]
    .filter(Boolean)
    .join("\n");

  const context = (
    shot: Record<string, unknown> | undefined
  ): VideoPromptShotContext | undefined => {
    if (!shot) return undefined;
    const value = (key: string) =>
      typeof shot[key] === "string" ? String(shot[key]).trim() : "";
    const rawMood = value("mood") || value("emotion");
    const resolvedMood =
      rawMood && rawMood !== "未标"
        ? rawMood
        : shot === current && timelineCtx.arcPoint
          ? timelineCtx.arcPoint.emotion
          : rawMood;
    const resolvedDialogue =
      value("dialogue") || (shot === current ? timelineCtx.alignedDialogue : "");
    return {
      shotType: value("shotType"),
      cameraAngle: value("cameraAngle"),
      cameraHeight: value("cameraHeight"),
      lens: value("lens"),
      intent: cleanScenePromptDraft(value("intent")) || cleanScenePromptDraft(value("promptDraft")),
      ...(shot === current && emotionPacing ? { emotionPacing } : {}),
      ...(value("location") ? { location: value("location") } : {}),
      subject: value("subject"),
      action: value("action"),
      performance: value("performance"),
      environmentMotion: value("environmentMotion"),
      cameraMove: value("cameraMove"),
      cameraPath: value("cameraPath"),
      subjectPath: value("subjectPath"),
      videoStart: value("videoStart"),
      videoEnd: value("videoEnd"),
      mood: resolvedMood,
      timeLight: value("timeLight"),
      lighting: value("lighting"),
      colorPalette: value("colorPalette"),
      materialTexture: value("materialTexture"),
      dialogue: resolvedDialogue,
      sound: value("sound"),
      soundBridge: value("soundBridge"),
      transitionIn: value("transitionIn"),
      transitionOut: value("transitionOut"),
      transitionIntent: value("transitionIntent"),
      videoPrompt: value("videoPrompt"),
      negativePrompt: value("negativePrompt"),
    };
  };

  return {
    cueCode:
      typeof shots[index]?.cueCode === "string"
        ? String(shots[index]?.cueCode).trim()
        : undefined,
    currentShot: context(shots[index]),
    previousShot: context(shots[index - 1]),
    nextShot: context(shots[index + 1]),
  };
}
