import { createHash } from "node:crypto";
import { readBookAudio } from "../../shared/bookAudioBlock";
import { readBookImage } from "../../shared/bookImageBlock";
import { readBookShotChapter, shotDirections, shotMediaDirections } from "../../shared/bookShotDocument";
import { readShotField } from "../../shared/bookShotFormat";
import type { StoredChapterBlocks } from "../../shared/chapterStore";
import { validWritingStyle, type BookWritingStyle } from "../../shared/bookWritingStyle";
import { getChapter, listChapters, saveChapterContent } from "../repositories/chapters";
import { getStoryById } from "../repositories/stories";
import {
  persistPreparedStoryBody,
  StoryBodyRevisionConflictError,
} from "./storyBodyPersistence";
import { getStoryRevision } from "./storySync";
import { isPlaceholderShotText } from "./timelineWindowContext";

const ASSET_REF_RE = /\/api\/[\w./-]+/i;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function lineCountOf(text: string): number {
  return text.replace(/\r\n?/g, "\n").split("\n").length;
}

function withLineCount(
  row: BookWritingStyle[number],
  text: string
): BookWritingStyle[number] {
  const count = lineCountOf(text);
  if (count <= 1) {
    const { lineCount: _drop, ...rest } = row;
    return rest;
  }
  return { ...row, lineCount: count };
}

function extractTextOnlySfx(sound: string): string {
  const lines = sound
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !ASSET_REF_RE.test(l))
    .map(l => {
      const f = readShotField(l);
      if (f?.kind === "sound") return f.inline.trim();
      if (!f && !/^台词|^旁白|^对白|^音乐/.test(l)) return l;
      return "";
    })
    .filter(Boolean);
  return lines.join("；");
}

function formatFieldLine(kind: "picture" | "motion" | "sound" | "voice", value: string): string {
  const clean = value.trim();
  if (!clean) return "";
  if (readShotField(clean)?.kind === kind) return clean;
  const prefix =
    kind === "picture"
      ? "画面描述："
      : kind === "motion"
        ? "视频："
        : kind === "sound"
          ? "音效："
          : "台词：";
  return `${prefix}${clean}`;
}

export function manualChapterShotModuleId(stableShotId: string): string {
  return `edit-${stableShotId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 80)}`;
}

/**
 * Pure update of one storyboard chapter's `blocks` (`body` + `writingStyle`)
 * from an editing shot's current dual-version text/prompt fields.
 * Never deletes or alters embedded `![图片]`, `![有声书]`, or `![音乐]` rows.
 */
export function applyShotPatchToStoryboardChapterBlocks(
  blocks: StoredChapterBlocks,
  input: {
    chapterId: number;
    stableShotId: string;
    draftShotId?: string;
    prevDraftShotId?: string;
    shotNo: number;
    subject: string;
    promptDraft: string;
    videoPrompt: string;
    dialogue: string;
    sound: string;
    scriptText: string;
  }
): { blocks: StoredChapterBlocks; changed: boolean } | null {
  if (!blocks.writingStyle || !validWritingStyle(blocks.body, blocks.writingStyle)) {
    return null;
  }
  const doc = readBookShotChapter({ id: input.chapterId, blocks });
  const style: BookWritingStyle = blocks.writingStyle.map(r => ({ ...r }));
  const texts: string[] = [...doc.texts];
  const manualModId = manualChapterShotModuleId(input.stableShotId);

  const matchedShot = doc.shots.find(
    s =>
      (input.draftShotId && s.id === input.draftShotId) ||
      s.moduleId === manualModId
  );

  const pictureLine = formatFieldLine("picture", input.promptDraft);
  const motionLine = formatFieldLine("motion", input.videoPrompt);
  const sfxBody = extractTextOnlySfx(input.sound);
  const soundLine = formatFieldLine("sound", sfxBody);
  const voiceLine = formatFieldLine("voice", input.dialogue);
  const titleText = !isPlaceholderShotText(input.subject)
    ? input.subject.trim()
    : `第 ${String(input.shotNo).padStart(2, "0")} 镜`;

  let changed = false;

  if (matchedShot) {
    const isManualBlock = matchedShot.moduleId === manualModId;
    if (isManualBlock && titleText) {
      const headIdx = style.findIndex(r => r.id === matchedShot.moduleId);
      if (headIdx >= 0 && texts[headIdx] !== titleText) {
        texts[headIdx] = titleText;
        style[headIdx] = withLineCount(style[headIdx]!, titleText);
        changed = true;
      }
    }

    const upsertChildField = (
      kind: "picture" | "motion" | "sound" | "voice",
      nextLine: string
    ) => {
      if (!nextLine) return;
      const ownedIndices: number[] = [];
      style.forEach((row, idx) => {
        if (row.parentId !== matchedShot.moduleId) return;
        const t = texts[idx] ?? "";
        if (readBookImage(t) || readBookAudio(t)) return;
        const f = readShotField(t.split("\n")[0] ?? "");
        if (f?.kind === kind) ownedIndices.push(idx);
      });
      if (ownedIndices.length > 0) {
        const targetIdx = ownedIndices[0]!;
        if (texts[targetIdx] !== nextLine) {
          texts[targetIdx] = nextLine;
          style[targetIdx] = withLineCount(style[targetIdx]!, nextLine);
          changed = true;
        }
        return;
      }
      // Insert before any trailing audio/image block if present, else at end of shot.
      const lastOwned = style.findLastIndex(
        r => r.id === matchedShot.moduleId || doc.nodes.get(r.id)?.shot === matchedShot.moduleId
      );
      if (lastOwned < 0) return;
      let insertAt = lastOwned + 1;
      for (let i = lastOwned; i >= 0; i -= 1) {
        const r = style[i]!;
        if (r.id === matchedShot.moduleId) break;
        if (r.parentId === matchedShot.moduleId && readBookAudio(texts[i] ?? "")) {
          insertAt = i;
        } else {
          break;
        }
      }
      const newRow: BookWritingStyle[number] = withLineCount(
        {
          id: `${matchedShot.moduleId}:${kind}`,
          format: "text",
          parentId: matchedShot.moduleId,
          collapsed: false,
        },
        nextLine
      );
      // Avoid duplicate deterministic IDs if a user deleted/re-added earlier.
      if (style.some(r => r.id === newRow.id)) {
        newRow.id = `${matchedShot.moduleId}:${kind}-${Date.now().toString(36)}`;
      }
      style.splice(insertAt, 0, newRow);
      texts.splice(insertAt, 0, nextLine);
      changed = true;
    };

    if (isManualBlock) {
      upsertChildField("picture", pictureLine);
      upsertChildField("motion", motionLine);
      upsertChildField("voice", voiceLine);
      upsertChildField("sound", soundLine);
    } else {
      upsertChildField("picture", pictureLine);
      upsertChildField("motion", motionLine);
      upsertChildField("sound", soundLine);
    }
  } else {
    // Only insert a new manual shot block when it has real content.
    if (!pictureLine && !motionLine && !soundLine && isPlaceholderShotText(input.subject)) {
      return null;
    }
    const newRows: BookWritingStyle = [
      withLineCount(
        { id: manualModId, format: "shot", parentId: null, collapsed: false },
        titleText
      ),
    ];
    const newTexts: string[] = [titleText];
    const pushChild = (suffix: string, line: string) => {
      if (!line) return;
      newRows.push(
        withLineCount(
          {
            id: `${manualModId}:${suffix}`,
            format: "text",
            parentId: manualModId,
            collapsed: false,
          },
          line
        )
      );
      newTexts.push(line);
    };
    pushChild("picture", pictureLine);
    pushChild("motion", motionLine);
    pushChild("voice", voiceLine);
    pushChild("sound", soundLine);

    let insertAt = style.length;
    if (input.prevDraftShotId) {
      const prevShot = doc.shots.find(
        s => s.id === input.prevDraftShotId || s.moduleId === input.prevDraftShotId
      );
      if (prevShot) {
        const lastPrev = style.findLastIndex(
          r => r.id === prevShot.moduleId || doc.nodes.get(r.id)?.shot === prevShot.moduleId
        );
        if (lastPrev >= 0) insertAt = lastPrev + 1;
      }
    }
    style.splice(insertAt, 0, ...newRows);
    texts.splice(insertAt, 0, ...newTexts);
    changed = true;
  }

  if (!changed) return null;
  const nextBody = texts.join("\n");
  if (!validWritingStyle(nextBody, style)) return null;
  return {
    changed: true,
    blocks: {
      ...blocks,
      body: nextBody,
      writingStyle: style,
    },
  };
}

function hashValue(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function alignBookShotSourceHashes(input: {
  storyId: number;
  userId: number;
  stableShotId: string;
  draftShotId: string;
  chapter: { id: number; blocks: StoredChapterBlocks };
}) {
  const doc = readBookShotChapter(input.chapter);
  const srcShot = doc.shots.find(s => s.id === input.draftShotId);
  if (!srcShot) return;
  const dirs = shotDirections(srcShot.notes);
  const media = shotMediaDirections(dirs, srcShot.title);
  const timing = dirs.timing.filter(line =>
    /旁白|对白|开口|收住|风声|音效|音乐|声音|静音|静默|说完/.test(line)
  );
  const soundVal = [
    ...dirs.audio,
    ...timing,
    ...srcShot.audio
      .filter(a => a.storyId === input.storyId)
      .map(a => `${a.label}：${a.title} ${a.url}`),
  ].join("\n");

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const story = await getStoryById(input.storyId, input.userId);
    if (!story) return;
    const body = record(story.body);
    const baselines = { ...record(body.bookShotSourceHashes) };
    const prev = record(baselines[input.stableShotId]);
    baselines[input.stableShotId] = {
      ...prev,
      promptDraft: hashValue(media.picture),
      videoPrompt: hashValue(media.video),
      cameraMove: hashValue(dirs.motion.join("\n")),
      dialogue: hashValue(srcShot.dialogueText),
      sound: hashValue(soundVal),
      scriptText: hashValue(srcShot.text),
    };
    const expectedRevision = getStoryRevision(story.body);
    try {
      await persistPreparedStoryBody({
        storyId: input.storyId,
        userId: input.userId,
        expectedRevision,
        body: { ...body, bookShotSourceHashes: baselines, _revision: expectedRevision + 1 },
      });
      return;
    } catch (err) {
      if (!(err instanceof StoryBodyRevisionConflictError) || attempt > 0) return;
    }
  }
}

/**
 * Sync one editing shot's current text/prompt versions back into its owning
 * storyboard chapter (`storyChapters`) so chapter manuscript, shot text version,
 * and shot prompt version stay aligned.
 */
export async function syncShotBackToStoryboardChapter(input: {
  storyId: number;
  userId: number;
  stableShotId: string;
}): Promise<{ updated: boolean; chapterId?: number }> {
  const story = await getStoryById(input.storyId, input.userId);
  if (!story) return { updated: false };
  const body = record(story.body);
  const shots = Array.isArray(body.shots) ? body.shots.map(record) : [];
  const shotIndex = shots.findIndex(s => str(s.stableShotId) === input.stableShotId);
  if (shotIndex < 0) return { updated: false };

  const shot = shots[shotIndex]!;
  const draftShotId = str(record(shot.publishingVideo).draftShotId);
  const linkedChapterMatch = /^book-shot-(\d+)-/.exec(draftShotId);

  let prevDraftShotId: string | undefined;
  for (let i = shotIndex - 1; i >= 0; i -= 1) {
    const prev = shots[i]!;
    const prevDraft = str(record(prev.publishingVideo).draftShotId);
    if (prevDraft) {
      prevDraftShotId = prevDraft;
      break;
    }
    const prevSid = str(prev.stableShotId);
    if (prevSid) {
      prevDraftShotId = manualChapterShotModuleId(prevSid);
    }
  }

  let targetChapter = linkedChapterMatch
    ? await getChapter(Number(linkedChapterMatch[1]), input.userId)
    : null;
  if (!targetChapter) {
    const chapters = await listChapters(input.storyId, input.userId, "storyboard");
    targetChapter = chapters[0] ?? null;
  }
  if (!targetChapter || targetChapter.storyId !== input.storyId) {
    return { updated: false };
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current =
      attempt === 0 ? targetChapter : await getChapter(targetChapter.id, input.userId);
    if (!current || current.storyId !== input.storyId) return { updated: false };

    const applied = applyShotPatchToStoryboardChapterBlocks(current.blocks, {
      chapterId: current.id,
      stableShotId: input.stableShotId,
      ...(draftShotId ? { draftShotId } : {}),
      ...(prevDraftShotId ? { prevDraftShotId } : {}),
      shotNo:
        typeof shot.shotNo === "number" && shot.shotNo > 0
          ? shot.shotNo
          : shotIndex + 1,
      subject: str(shot.subject),
      promptDraft: str(shot.promptDraft),
      videoPrompt: str(shot.videoPrompt),
      dialogue: str(shot.dialogue),
      sound: str(shot.sound),
      scriptText: str(shot.scriptText),
    });
    if (!applied || !applied.changed) {
      return { updated: false, chapterId: current.id };
    }
    try {
      const saved = await saveChapterContent({
        id: current.id,
        userId: input.userId,
        expectedVersion: current.version,
        content: { blocks: applied.blocks },
        reason: "shot-dual-sync",
      });
      if (draftShotId.startsWith("book-shot-")) {
        await alignBookShotSourceHashes({
          storyId: input.storyId,
          userId: input.userId,
          stableShotId: input.stableShotId,
          draftShotId,
          chapter: saved,
        }).catch(() => undefined);
      }
      return { updated: true, chapterId: saved.id };
    } catch (err) {
      const isConflict =
        err instanceof Error && "code" in err && (err as { code?: string }).code === "CONFLICT";
      if (!isConflict || attempt > 0) return { updated: false, chapterId: current.id };
    }
  }
  return { updated: false };
}
