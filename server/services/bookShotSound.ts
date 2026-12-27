import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { bookAudioText, readBookAudio } from "../../shared/bookAudioBlock";
import { readBookShotChapter } from "../../shared/bookShotDocument";
import {
  validWritingStyle,
  writingModuleTexts,
} from "../../shared/bookWritingStyle";
import type {
  ShotSoundSettings,
  ShotSoundKind,
} from "../../shared/bookShotSound";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import { audioClipEndFrame, insertAudioClip } from "../../shared/timelineAudioModel";
import { alignSubtitlesToNarrationClip } from "../../shared/timelineSpeechBinding";
import { getChapter, saveChapterContent } from "../repositories/chapters";
import { getStoryById } from "../repositories/stories";
import { jsonRecord } from "../repositories/storyValues";
import {
  resolveBookModuleSource,
  type BookModuleTarget,
} from "./bookModuleSource";
import { quoteStorySceneAudio } from "./storyAudioGeneration";
import { quoteStoryNarration } from "./storyNarration";
import {
  findReusableReadyStoryAudioAsset,
  loadReadyStoryAudioAsset,
} from "./storyAudioAssets";
import { resolveManagedAudioPath } from "./audioMedia";
import { importAudioBytes } from "./storyAudioImport";
import { runMediaCommand } from "./timelineAudioEditing";

type Scope = { storyId: number; userId: number };
type Target = { chapterId: number; moduleId: string };
const hash = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, 32);
const rowId = (target: Target, kind: ShotSoundKind) =>
  `sound-${kind}-${hash(target.chapterId + ":" + target.moduleId)}`;

export async function quoteShotSound(
  input: Scope & Target & { kind: ShotSoundKind; edits: ShotSoundSettings }
) {
  const { chapterId, moduleId, kind, edits } = input;
  const bookTarget = {
    chapterId,
    moduleId,
    shotSound: {
      kind,
      edits,
      digest: "",
      previousAssetId: undefined as number | undefined,
    },
  };
  const source = await resolveBookModuleSource({ ...input, ...bookTarget });
  if (!source.sound) throw new Error("本镜声音参数无法读取。");
  const chapter = await getChapter(chapterId, input.userId);
  if (!chapter) throw new Error("分镜不存在。");
  const index =
    chapter.blocks.writingStyle?.findIndex(
      row => row.id === rowId(input, kind)
    ) ?? -1;
  const texts = writingModuleTexts(
    chapter.blocks.body,
    chapter.blocks.writingStyle
  );
  bookTarget.shotSound.previousAssetId = readBookAudio(
    texts[index] ?? ""
  )?.assetId;
  bookTarget.shotSound.digest = source.fingerprint;
  const quote =
    kind === "music" || kind === "sfx"
      ? await quoteStorySceneAudio({
          ...input,
          kind,
          targetFrame: source.sound.startFrame,
          scope: "book",
          bookTarget,
          intent: edits.intent,
        })
      : await quoteStoryNarration({
          ...input,
          subtitleCueId: rowId(input, kind),
          bookTarget,
          voiceGender: edits.voice,
        });
  return {
    kind,
    ...source.sound,
    quoteToken: quote.quoteToken,
    expiresAt: quote.expiresAt,
    estimatedCny: quote.estimatedCny,
    model: "model" in quote ? quote.model : quote.voice,
    provider: quote.provider,
    subtitleCueId: rowId(input, kind),
  };
}

async function fitVoice(
  scope: Scope,
  asset: NonNullable<Awaited<ReturnType<typeof loadReadyStoryAudioAsset>>>,
  window: number,
  speed: number
) {
  const rate = Math.max(speed, (asset.durationFrames ?? 0) / window);
  if (rate > 2)
    throw new Error(
      "台词超过这段时间能清楚读出的长度。原录音已入库，请延长时间或缩短台词。"
    );
  if (Math.abs(rate - 1) < 0.001) return asset;
  const key = `shot-voice:${asset.id}:${window}:${speed}`;
  const found = await findReusableReadyStoryAudioAsset({
    scope,
    sourceKind: "tts",
    sourceKey: key,
  });
  if (found) return found;
  const dir = await mkdtemp(path.join(os.tmpdir(), "shot-voice-"));
  try {
    const output = path.join(dir, "voice.wav");
    await promisify(execFile)(
      process.env.FFMPEG_PATH || "ffmpeg",
      [
        "-nostdin",
        "-loglevel",
        "error",
        "-i",
        resolveManagedAudioPath(asset.storageKey),
        "-af",
        "atempo=" + rate.toFixed(6),
        "-c:a",
        "pcm_s16le",
        output,
      ],
      { timeout: 90000 }
    );
    const saved = await importAudioBytes({
      scope,
      operationId: randomUUID(),
      sourceKind: "tts",
      sourceKey: key,
      bytes: await readFile(output),
      displayName: asset.displayName + " · 镜内配音",
      mediaKind: "narration",
      provenance: { kind: "shot-voice-fit", sourceAssetId: asset.id, rate },
    });
    if (saved.status !== "ready") throw new Error(saved.reason);
    return saved.asset;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The asset's server-written receipt determines its shot, settings and position. */
export async function placeShotSound(scope: Scope, assetId: number) {
  const raw = await loadReadyStoryAudioAsset({ scope, assetId });
  const target = jsonRecord(raw?.provenance).bookTarget as
    | BookModuleTarget
    | undefined;
  if (!raw || !target?.shotSound)
    throw new Error("没有找到本镜声音的生成回执。");
  const { kind, edits, previousAssetId } = target.shotSound;
  const { sound } = await resolveBookModuleSource({ ...scope, ...target });
  if (!sound) throw new Error("镜头时间已变化，请重新核对。");
  const slot = rowId(target, kind);
  const window = sound.endFrame - sound.startFrame;
  // Narration belongs to the independent speech track: keep its natural length
  // and pace unless the user explicitly requested a speed multiplier.
  const explicitSpeed =
    edits.speed !== undefined && Math.abs(edits.speed - 1) >= 0.001
      ? edits.speed
      : null;
  const asset =
    kind === "narration" && explicitSpeed !== null
      ? await fitVoice(scope, raw, Math.max(raw.durationFrames ?? 1, window), explicitSpeed)
      : raw;
  const durationFrames =
    kind === "narration"
      ? Math.max(0, asset.durationFrames ?? 0)
      : Math.min(asset.durationFrames ?? 0, window);
  if (!durationFrames) throw new Error("声音没有可播放的时长。");
  const timing = { startFrame: sound.startFrame, durationFrames };
  const suffix =
    kind === "music" ? " · 配乐" : kind === "sfx" ? " · 音效" : " · 配音";
  const line = bookAudioText(
    scope.storyId,
    asset.id,
    sound.title + suffix,
    kind,
    timing
  );
  let revision = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const chapter = await getChapter(target.chapterId, scope.userId);
    const blocks = chapter?.blocks;
    if (
      !chapter ||
      chapter.storyId !== scope.storyId ||
      !blocks?.writingStyle ||
      !validWritingStyle(blocks.body, blocks.writingStyle)
    )
      throw new Error("分镜结构已变化。");
    const doc = readBookShotChapter(chapter);
    const shot = doc.shots.find(row => row.moduleId === target.moduleId);
    if (!shot) throw new Error("原分镜已移除。");
    const source = await resolveBookModuleSource({ ...scope, ...target });
    if (source.fingerprint !== target.shotSound.digest)
      throw new Error("分镜已修改。");
    const style = [...blocks.writingStyle],
      texts = [...doc.texts];
    const existing = style.findIndex(row => row.id === slot);
    if (existing >= 0 && texts[existing] === line) {
      revision = chapter.version;
      break;
    }
    if (readBookAudio(texts[existing] ?? "")?.assetId !== previousAssetId)
      throw new Error("本镜已有更新的声音，这次生成的素材可在仓库试听。");
    if (existing >= 0) texts[existing] = line;
    else {
      const index =
        style.findLastIndex(
          row => doc.nodes.get(row.id)?.shot === shot.moduleId
        ) + 1;
      style.splice(index, 0, {
        id: slot,
        format: "text",
        parentId: shot.moduleId,
        collapsed: false,
      });
      texts.splice(index, 0, line);
    }
    try {
      const saved = await saveChapterContent({
        id: chapter.id,
        userId: scope.userId,
        expectedVersion: chapter.version,
        content: {
          blocks: { ...blocks, writingStyle: style, body: texts.join("\n") },
        },
        reason: "shot-sound",
      });
      revision = saved.version;
      break;
    } catch (cause) {
      if (
        attempt === 2 ||
        !(
          cause instanceof Error &&
          "code" in cause &&
          cause.code === "CONFLICT"
        )
      )
        throw cause;
    }
  }
  const story = await getStoryById(scope.storyId, scope.userId);
  const shots = jsonRecord(story?.body).shots;
  const draftId = `book-shot-${target.chapterId}-${target.moduleId}`;
  const links = Array.isArray(shots)
    ? shots
        .map(jsonRecord)
        .filter(row => jsonRecord(row.publishingVideo).draftShotId === draftId)
    : [];
  if (links.length === 1 && typeof links[0].stableShotId === "string") {
    const stableId = links[0].stableShotId;
    const result = await runMediaCommand(
      {
        ...scope,
        operation: {
          editorSessionEpoch: "shot-sound",
          operationId: "place-sound-" + raw.id,
        },
        allowRetiredSession: true,
        commandPayload: { slot, assetId: raw.id },
        mediaVersionIntent: edits.intent ?? sound.title,
      },
      ({ items, audio, subtitle }, ids) => {
        const layout = buildTimelineLayout(
          Array.isArray(items) ? items.filter(item => item?.included) : []
        );
        const row = layout.find(entry => entry.item.stableShotId === stableId);
        if (!row)
          return {
            status: "error",
            message:
              "当前剪辑的镜头已移除。核对剪辑后可用原素材重试。",
          };
        if (kind !== "narration") {
          const nextRow = layout
            .filter(entry => entry.startFrame >= row.endFrame)
            .sort((a, b) => a.startFrame - b.startFrame)[0];
          const availableSpanFrames = nextRow
            ? Math.max(row.durationFrames, nextRow.startFrame - row.startFrame)
            : Infinity;
          if (availableSpanFrames < sound.startFrame + durationFrames)
            return {
              status: "error",
              message:
                "当前剪辑的镜头已移除或时长不足。核对剪辑后可用原素材重试。",
            };
        }
        let timelineStartFrame = row.startFrame + sound.startFrame;
        if (kind === "narration") {
          // Narration flows independently across video cuts (L-cut allowed);
          // only push forward if it would collide with an earlier narration clip.
          const earlier = (
            audio.tracks.find(t => t.kind === "narration")?.clips ?? []
          )
            .filter(c => c.id !== slot)
            .filter(c => c.timelineStartFrame <= timelineStartFrame)
            .sort((a, b) => audioClipEndFrame(b) - audioClipEndFrame(a))[0];
          if (earlier) {
            const prevEnd = audioClipEndFrame(earlier);
            if (timelineStartFrame < prevEnd + 12) {
              timelineStartFrame = prevEnd + 15;
            }
          }
        }
        const state = {
          tracks: audio.tracks.map(track => ({
            ...track,
            clips: track.clips.filter(clip => clip.id !== slot),
          })),
        };
        const next = insertAudioClip(state, {
          kind,
          assetId: asset.id,
          id: slot,
          timelineStartFrame,
          sourceOutFrame: durationFrames,
          ...(kind === "narration" ? { fadeInFrames: 2, fadeOutFrames: 3 } : {}),
          ...(kind === "sfx" ? { linkedShotId: stableId } : {}),
        });
        if (next.status === "error") return next;
        if (kind === "narration") {
          const shotCueIds = subtitle.tracks
            .filter(t => t.id !== "screen-text")
            .flatMap(t => t.cues)
            .filter(
              c =>
                c.provenance.kind === "shot-dialogue" &&
                c.provenance.stableShotId === stableId
            )
            .map(c => c.id);
          if (shotCueIds.length > 0) {
            const aligned = alignSubtitlesToNarrationClip(subtitle, next.state, {
              narrationClipId: slot,
              subtitleCueIds: shotCueIds,
              bindingId: ids.next(),
            });
            if (aligned.status === "ok" && aligned.changed) {
              return {
                status: "ok",
                changed: true,
                nextExtensions: {
                  audioTracks: aligned.audioState,
                  subtitleTracks: aligned.subtitleState,
                },
              };
            }
          }
        }
        return {
          status: "ok",
          changed: true,
          nextExtensions: { audioTracks: next.state },
        };
      }
    );
    if (result.status === "error")
      throw new Error("分镜已保存，剪辑音轨未更新：" + result.error);
  }
  return {
    chapterId: target.chapterId,
    version: revision,
    assetId: asset.id,
    durationFrames,
    linkedToLiveCut:
      links.length === 1 && typeof links[0].stableShotId === "string",
  };
}
