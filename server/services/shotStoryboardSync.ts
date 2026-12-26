import {
  buildStructuredShotScriptText,
  mergeShotSoundText,
} from "../../shared/shotDualVersionSync";
import { getGeneratedImageById } from "../repositories/images";
import { getStoryById } from "../repositories/stories";
import { getVideoTakeById } from "../repositories/videos";
import { syncShotBackToStoryboardChapter } from "./shotChapterBackSync";
import { applyStoryShotFieldPatch } from "./storyShotFieldPatch";
import {
  extractCleanTakePrompt,
  isPlaceholderShotText,
} from "./timelineWindowContext";

const IMAGE_BOILERPLATE_LINES = [
  /^Compose one new image from the supplied reference images\.?$/i,
  /^图\d+\s+is the base:.*$/i,
  /^Take from each reference only what the user names below.*$/i,
  /^Create exactly one cinematic key frame for\s+SH\d+\.?$/i,
];

function stripLeadingFramingClause(text: string): string {
  return text
    .replace(/^以所选图片为首帧[^。]*。/u, "")
    .replace(/^以首帧为起点[，,]?/u, "")
    .replace(/^\d+\s*秒(?:连续)?镜头[，,]?/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

function summarizeSubject(text: string, max = 48): string {
  const cleaned = stripLeadingFramingClause(text);
  if (!cleaned) return "";
  const firstSentence = cleaned.split(/[。！？；\n]/)[0]?.trim() || cleaned;
  return firstSentence.length > max ? firstSentence.slice(0, max).trim() : firstSentence;
}

/**
 * Strip prompt-wrapper boilerplate from a generated image prompt so only the
 * creator's concrete visual description remains. Returns "" for pure video-ref
 * frames whose prompt only records frame provenance.
 */
export function extractCleanImagePrompt(
  image: { prompt?: unknown } | undefined | null,
  max = 260
): string {
  const raw = typeof image?.prompt === "string" ? image.prompt.trim() : "";
  if (!raw) return "";
  if (/^视频参考帧\s*\/\s*Video reference/i.test(raw)) return "";
  const withoutHeader = raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !IMAGE_BOILERPLATE_LINES.some(re => re.test(line)))
    .map(line => line.replace(/^在候选图\s*#\d+\s*基础上修改画面（[^）]*）[：:]\s*/u, "").trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return withoutHeader.slice(0, max);
}

/**
 * Compute a conservative storyboard-shot patch from an adopted VideoTake (and
 * optional source GeneratedImage). Only empty or placeholder fields are filled;
 * user-authored text on existing book shots is NEVER overwritten.
 */
export function buildSyncedShotPatch(
  shot: Record<string, unknown>,
  take: { prompt?: unknown; parameterSnapshot?: unknown },
  sourceImage?: { prompt?: unknown } | null
): Record<string, string> | null {
  const cleanVideo = extractCleanTakePrompt(take, 260);
  const cleanImage = extractCleanImagePrompt(sourceImage, 260);
  if (!cleanVideo && !cleanImage) return null;

  const patch: Record<string, string> = {};
  if (cleanVideo && isPlaceholderShotText(shot.videoPrompt)) {
    patch.videoPrompt = cleanVideo;
  }
  const visualDraft = cleanImage || cleanVideo;
  if (visualDraft && isPlaceholderShotText(shot.promptDraft)) {
    patch.promptDraft = visualDraft;
  }
  if (cleanVideo && isPlaceholderShotText(shot.action)) {
    patch.action = cleanVideo.slice(0, 160);
  }
  if (visualDraft && isPlaceholderShotText(shot.subject)) {
    const summary = summarizeSubject(visualDraft, 48);
    if (summary) patch.subject = summary;
  }
  if (Object.keys(patch).length === 0) return null;

  if (isPlaceholderShotText(shot.scriptText)) {
    const built = buildStructuredShotScriptText({
      subject: patch.subject ?? (typeof shot.subject === "string" ? shot.subject : ""),
      promptDraft: patch.promptDraft ?? (typeof shot.promptDraft === "string" ? shot.promptDraft : ""),
      videoPrompt: patch.videoPrompt ?? (typeof shot.videoPrompt === "string" ? shot.videoPrompt : ""),
      dialogue: typeof shot.dialogue === "string" ? shot.dialogue : "",
      sound: typeof shot.sound === "string" ? shot.sound : "",
    });
    if (built) patch.scriptText = built;
  }

  // Clear stale placeholder notes/intents once real content is synced in.
  if (shot.note === "手动添加，等待补充。") {
    patch.note = "";
  }
  if (shot.intent === "承接上一镜，等待补充画面任务。") {
    patch.intent = "";
  }
  return patch;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Sync real visual/action text from an adopted/reused/appended VideoTake back
 * onto `story.body.shots` (via canonical `applyStoryShotFieldPatch`), prompt
 * lineage, and owning storyboard chapter.
 */
export async function syncStoryboardShotFromAdoptedTake(input: {
  storyId: number;
  userId: number;
  stableShotId: string;
  takeId: number;
}): Promise<{ updated: boolean }> {
  const take = await getVideoTakeById(input.takeId, input.userId);
  if (!take) return { updated: false };
  const rawSourceImage = take.sourceImageId
    ? await getGeneratedImageById(take.sourceImageId).catch(() => null)
    : null;
  const sourceImage =
    rawSourceImage &&
    (rawSourceImage.userId == null || rawSourceImage.userId === input.userId) &&
    (rawSourceImage.storyId == null || rawSourceImage.storyId === input.storyId)
      ? rawSourceImage
      : null;

  const story = await getStoryById(input.storyId, input.userId);
  if (!story) return { updated: false };
  const shots = Array.isArray(record(story.body).shots)
    ? (record(story.body).shots as unknown[]).map(record)
    : [];
  const shot = shots.find(s => s.stableShotId === input.stableShotId);
  if (!shot) return { updated: false };

  const patch = buildSyncedShotPatch(shot, take, sourceImage);
  if (!patch) return { updated: false };

  const result = await applyStoryShotFieldPatch({
    storyId: input.storyId,
    userId: input.userId,
    stableShotId: input.stableShotId,
    patch,
  });
  if (result.status !== "ok") return { updated: false };

  await syncShotBackToStoryboardChapter({
    storyId: result.story.id,
    userId: input.userId,
    stableShotId: input.stableShotId,
  }).catch(() => undefined);
  return { updated: true };
}

function cleanGeneratedSoundSummary(raw: string): string {
  return raw
    .replace(/^根据当前视频画面动作与场景生成克制的现场物理音效[：:]?/u, "")
    .replace(/^根据画面与情节生成克制的现场物理音效[：:]?/u, "")
    .replace(/^服从镜头情绪[，,]?不喧宾夺主[。.]?/u, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 260);
}

/**
 * After paid SFX/ambience generation succeeds on a shot, sync its clean sound
 * description back onto the shot's text/prompt versions and storyboard chapter.
 */
export async function syncShotSoundFromGeneratedAudio(input: {
  storyId: number;
  userId: number;
  stableShotId: string;
  soundSummary: string;
  kind: "sfx" | "ambience";
}): Promise<{ updated: boolean }> {
  const clean = cleanGeneratedSoundSummary(input.soundSummary);
  if (!clean) return { updated: false };

  const story = await getStoryById(input.storyId, input.userId);
  if (!story) return { updated: false };
  const shots = Array.isArray(record(story.body).shots)
    ? (record(story.body).shots as unknown[]).map(record)
    : [];
  const shot = shots.find(s => s.stableShotId === input.stableShotId);
  if (!shot) return { updated: false };

  const existingSound = typeof shot.sound === "string" ? shot.sound : "";
  const label = input.kind === "ambience" ? "环境声：" : "音效：";
  const nextSound = mergeShotSoundText(existingSound, [`${label}${clean}`]);
  if (nextSound === existingSound.trim()) return { updated: false };

  const result = await applyStoryShotFieldPatch({
    storyId: input.storyId,
    userId: input.userId,
    stableShotId: input.stableShotId,
    patch: { sound: nextSound },
  });
  if (result.status !== "ok") return { updated: false };

  await syncShotBackToStoryboardChapter({
    storyId: result.story.id,
    userId: input.userId,
    stableShotId: input.stableShotId,
  }).catch(() => undefined);
  return { updated: true };
}
