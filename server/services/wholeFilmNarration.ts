/**
 * Unified whole-film single-take narration + Whisper/silence-aligned subtitle
 * pipeline.
 *
 * Synthesizes the entire active film narration in ONE single provider call
 * (preventing cold-start pitch/timbre/volume jumps across shots), masters it
 * to broadcast -16 LUFS via local FFmpeg, aligns every line with Whisper
 * (falling back cleanly to FFmpeg silence/proportional alignment), plans smooth
 * cinema J-cut / L-cut phrases that never coincide with video cut boundaries,
 * and replaces the narration track + C1 subtitles in ONE atomic CAS command
 * (preserving `screen-text` track and all previous library audio assets).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  BOOK_NARRATION_VOICES,
  type BookNarrationVoiceGender,
} from "../../shared/bookNarrationVoice";
import { bookVoiceLines } from "../../shared/bookVideoAudio";
import { toYuan } from "../../shared/computeMoney";
import { planContinuousNarration } from "../../shared/continuousNarrationPlan";
import { estimateStoryNarrationCostMinor } from "../../shared/narrationCost";
import { normalizeAudioState } from "../../shared/timelineAudioModel";
import type { StoryTimelineItem } from "../../shared/storyMaterial";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import {
  SCREEN_TEXT_TRACK_ID,
  SUBTITLE_TRACK_ID,
  normalizeSubtitleState,
  type SubtitleCue,
  type SubtitleTrack,
} from "../../shared/timelineSubtitleModel";
import type { VisualEditOperationRef } from "../../shared/visualEditReceipt";
import { ENV } from "../_core/env";
import {
  loadOwnedStory,
  loadOwnedStoryTimelineEnvelope,
} from "../persistence/storyVisualPersistence";
import { resolveManagedAudioPath } from "./audioMedia";
import {
  listOperationProviderAttempts,
  recordOperationProviderAttempt,
  reserveForOperation,
  settleOperation,
} from "./computeLedger";
import {
  alignNarrationLines,
  type NarrationAlignmentResult,
} from "./narrationAlignment";
import { masterNarrationAudioBytes } from "./narrationMastering";
import {
  findReusableReadyStoryAudioAsset,
  loadReadyStoryAudioAsset,
} from "./storyAudioAssets";
import {
  importAudioBytes,
  materializeRemoteAudio,
  type ImportAudioBytesInput,
  type MaterializeRemoteAudioInput,
} from "./storyAudioImport";
import { narrationPriceVersion } from "./storyNarration";
import {
  StoryVoice302Error,
  generateStoryVoice302,
  narrationModelForProvider,
  type StoryVoice302Result,
} from "./storyVoice302";
import {
  runMediaCommand,
  type TimelineMediaCommandResult,
} from "./timelineAudioEditing";

const WHOLE_FILM_OPERATION_TYPE = "tts.whole-film-narration";
const QUOTE_TTL_MS = 5 * 60 * 1_000;
const MAX_SCRIPT_CHARS = 5_000;

export type WholeFilmNarrationLine = {
  stableShotId: string;
  text: string;
};

type WholeFilmQuoteClaims = {
  version: 1;
  kind: "whole-film-narration";
  userId: number;
  storyId: number;
  fullTextHash: string;
  lines: WholeFilmNarrationLine[];
  provider: string;
  voice: string;
  voiceGender?: BookNarrationVoiceGender;
  maxCostMinor: number;
  priceVersion: string;
  requestedAt: number;
  expiresAt: number;
};

export type WholeFilmNarrationQuote = {
  quoteToken: string;
  provider: string;
  voice: string;
  charCount: number;
  lineCount: number;
  shotCount: number;
  estimatedCny: number;
  expiresAt: number;
  lines: WholeFilmNarrationLine[];
};

export type WholeFilmNarrationResult =
  | {
      status: "ready";
      assetId: number;
      phraseCount: number;
      cueCount: number;
      alignmentMethod: NarrationAlignmentResult["method"];
      durationFrames: number;
      replayed: boolean;
      timeline: TimelineMediaCommandResult;
    }
  | { status: "submission-unknown"; message: string }
  | { status: "error"; message: string };

export type WholeFilmNarrationDependencies = {
  now: () => number;
  generateVoice: (input: {
    text: string;
    provider: string;
    voice: string;
  }) => Promise<StoryVoice302Result>;
  materializeRemote: (
    input: MaterializeRemoteAudioInput
  ) => ReturnType<typeof materializeRemoteAudio>;
  importBytes: (
    input: ImportAudioBytesInput
  ) => ReturnType<typeof importAudioBytes>;
  masterAudioBytes: (
    bytes: Buffer
  ) => Promise<{ bytes: Buffer; mastered: boolean }>;
  alignLines: typeof alignNarrationLines;
  reserve: typeof reserveForOperation;
  settle: typeof settleOperation;
  recordAttempt: typeof recordOperationProviderAttempt;
  listAttempts: typeof listOperationProviderAttempts;
};

const defaultDependencies: WholeFilmNarrationDependencies = {
  now: Date.now,
  generateVoice: generateStoryVoice302,
  materializeRemote: materializeRemoteAudio,
  importBytes: importAudioBytes,
  masterAudioBytes: async bytes => masterNarrationAudioBytes(bytes),
  alignLines: alignNarrationLines,
  reserve: reserveForOperation,
  settle: settleOperation,
  recordAttempt: recordOperationProviderAttempt,
  listAttempts: listOperationProviderAttempts,
};

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function quoteSigningKey(): string {
  const key = ENV.cookieSecret || ENV.api302Key;
  if (!key && ENV.isProduction) {
    throw new Error("服务器尚未配置旁白报价签名密钥");
  }
  return key || "local-story-narration-quote-key";
}

function encodeQuote(claims: WholeFilmQuoteClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", quoteSigningKey())
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

function decodeQuote(token: string): WholeFilmQuoteClaims | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", quoteSigningKey())
    .update(payload)
    .digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (actual.toString("base64url") !== signature) return null;
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as WholeFilmQuoteClaims;
    return parsed?.version === 1 && parsed?.kind === "whole-film-narration"
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function resolveProviderVoice(voiceGender?: BookNarrationVoiceGender) {
  if (voiceGender === "male" || voiceGender === "female") {
    const preset = BOOK_NARRATION_VOICES[voiceGender];
    return { provider: preset.provider, voice: preset.voice };
  }
  const configuredProvider = ENV.tts302Provider.trim();
  const configuredVoice = ENV.tts302Voice.trim();
  if (configuredProvider === "doubao") {
    return {
      provider: "doubao",
      voice: configuredVoice || BOOK_NARRATION_VOICES.male.voice,
    };
  }
  return {
    provider: configuredProvider || BOOK_NARRATION_VOICES.male.provider,
    voice: configuredVoice || BOOK_NARRATION_VOICES.male.voice,
  };
}

function extractLinesFromStory(
  storyBody: Record<string, unknown>,
  envelope: NonNullable<Awaited<ReturnType<typeof loadOwnedStoryTimelineEnvelope>>>
): WholeFilmNarrationLine[] {
  const rawItems = Array.isArray(envelope.items)
    ? (envelope.items as StoryTimelineItem[])
    : [];
  const activeRows = buildTimelineLayout(
    rawItems.filter(item => item?.included)
  );
  const subtitleState = normalizeSubtitleState(
    envelope.extensions.subtitleTracks
  );
  const c1Cues = subtitleState.tracks
    .filter(track => track.id !== SCREEN_TEXT_TRACK_ID)
    .flatMap(track => track.cues)
    .sort((a, b) => a.startFrame - b.startFrame);

  const bodyShots = Array.isArray(storyBody.shots)
    ? (storyBody.shots as Array<Record<string, unknown>>)
    : [];
  const dialogueByShotId = new Map<string, string>();
  for (const shot of bodyShots) {
    if (
      shot &&
      typeof shot.stableShotId === "string" &&
      typeof shot.dialogue === "string" &&
      shot.dialogue.trim()
    ) {
      dialogueByShotId.set(shot.stableShotId, shot.dialogue.trim());
    }
  }

  const lines: WholeFilmNarrationLine[] = [];
  for (const row of activeRows) {
    const shotId = row.item.stableShotId;
    const shotCues = c1Cues.filter(
      cue =>
        cue.provenance.kind === "shot-dialogue" &&
        cue.provenance.stableShotId === shotId &&
        cue.text.trim()
    );
    if (shotCues.length > 0) {
      for (const cue of shotCues) {
        lines.push({ stableShotId: shotId, text: cue.text.trim() });
      }
      continue;
    }
    const dialogue = dialogueByShotId.get(shotId);
    if (dialogue) {
      for (const part of bookVoiceLines(dialogue)) {
        lines.push({ stableShotId: shotId, text: part });
      }
    }
  }

  // Fallback for standalone unbound C1 cues if no shot-linked lines were found
  if (lines.length === 0 && c1Cues.length > 0 && activeRows.length > 0) {
    const fallbackShotId = activeRows[0].item.stableShotId;
    for (const cue of c1Cues) {
      if (cue.text.trim()) {
        lines.push({
          stableShotId:
            cue.provenance.kind === "shot-dialogue"
              ? cue.provenance.stableShotId
              : fallbackShotId,
          text: cue.text.trim(),
        });
      }
    }
  }
  return lines;
}

export async function quoteWholeFilmNarration(input: {
  storyId: number;
  userId: number;
  voiceGender?: BookNarrationVoiceGender;
  customLines?: WholeFilmNarrationLine[];
  now?: () => number;
}): Promise<WholeFilmNarrationQuote> {
  const [story, envelope] = await Promise.all([
    loadOwnedStory({ storyId: input.storyId, userId: input.userId }),
    loadOwnedStoryTimelineEnvelope({
      storyId: input.storyId,
      userId: input.userId,
    }),
  ]);
  if (!story || !envelope) {
    throw new Error("故事或时间线不存在，无法生成全片旁白报价");
  }
  const rawItems = Array.isArray(envelope.items)
    ? (envelope.items as StoryTimelineItem[])
    : [];
  const activeRows = buildTimelineLayout(
    rawItems.filter(item => item?.included)
  );
  if (activeRows.length === 0) {
    throw new Error("当前时间线还没有有效镜头，无法生成全片旁白");
  }

  const lines = (
    input.customLines && input.customLines.length > 0
      ? input.customLines
          .map(l => ({ stableShotId: l.stableShotId, text: l.text.trim() }))
          .filter(l => l.text.length > 0)
      : extractLinesFromStory((story.body ?? {}) as Record<string, unknown>, envelope)
  );
  if (lines.length === 0) {
    throw new Error("当前时间线没有可用于朗读的台词或字幕");
  }
  const fullText = lines.map(l => l.text).join("\n");
  if (fullText.length > MAX_SCRIPT_CHARS) {
    throw new Error(`全片旁白最多支持 ${MAX_SCRIPT_CHARS} 字，请先精简或分段`);
  }

  const { provider, voice } = resolveProviderVoice(input.voiceGender);
  const maxCostMinor = estimateStoryNarrationCostMinor(fullText);
  const requestedAt = (input.now ?? Date.now)();
  const expiresAt = requestedAt + QUOTE_TTL_MS;
  const claims: WholeFilmQuoteClaims = {
    version: 1,
    kind: "whole-film-narration",
    userId: input.userId,
    storyId: input.storyId,
    fullTextHash: sha256(fullText),
    lines,
    provider,
    voice,
    ...(input.voiceGender ? { voiceGender: input.voiceGender } : {}),
    maxCostMinor,
    priceVersion: narrationPriceVersion(provider),
    requestedAt,
    expiresAt,
  };

  return {
    quoteToken: encodeQuote(claims),
    provider,
    voice,
    charCount: fullText.length,
    lineCount: lines.length,
    shotCount: new Set(lines.map(l => l.stableShotId)).size,
    estimatedCny: toYuan(maxCostMinor),
    expiresAt,
    lines,
  };
}

export async function generateAndPlaceWholeFilmNarration(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  quoteToken: string;
  dependencies?: Partial<WholeFilmNarrationDependencies>;
}): Promise<WholeFilmNarrationResult> {
  const deps: WholeFilmNarrationDependencies = {
    ...defaultDependencies,
    ...input.dependencies,
  };
  const claims = decodeQuote(input.quoteToken);
  if (!claims) {
    return { status: "error", message: "全片旁白报价无效，请重新报价" };
  }
  const now = deps.now();
  if (
    claims.userId !== input.userId ||
    claims.storyId !== input.storyId ||
    claims.priceVersion !== narrationPriceVersion(claims.provider)
  ) {
    return { status: "error", message: "全片旁白报价作用域不匹配，请重新报价" };
  }
  const fullText = claims.lines.map(l => l.text).join("\n");
  if (
    !fullText.trim() ||
    sha256(fullText) !== claims.fullTextHash ||
    estimateStoryNarrationCostMinor(fullText) !== claims.maxCostMinor
  ) {
    return { status: "error", message: "全片旁白报价内容校验失败，请重新报价" };
  }

  const operationId = input.operation.operationId;
  const model = narrationModelForProvider(claims.provider);
  const providerModel = model ?? claims.voice;
  const requestHash = sha256(
    JSON.stringify({
      operationType: WHOLE_FILM_OPERATION_TYPE,
      storyId: input.storyId,
      fullTextHash: claims.fullTextHash,
      provider: claims.provider,
      voice: claims.voice,
      maxCostMinor: claims.maxCostMinor,
      priceVersion: claims.priceVersion,
    })
  );
  const provenance = {
    kind: "whole-film-narration-master",
    operationId,
    storyId: input.storyId,
    fullTextHash: claims.fullTextHash,
    lineCount: claims.lines.length,
    provider: claims.provider,
    voice: claims.voice,
    ...(model ? { model } : {}),
    ...(claims.voiceGender ? { voiceGender: claims.voiceGender } : {}),
    priceVersion: claims.priceVersion,
    requestedAt: claims.requestedAt,
  };

  const reservation = await deps.reserve({
    userId: input.userId,
    operationId,
    operationType: WHOLE_FILM_OPERATION_TYPE,
    requestHash,
    maxCostMinor: claims.maxCostMinor,
    storyId: input.storyId,
    quoteExpiresAt: new Date(claims.expiresAt),
    now: new Date(now),
  });
  if (reservation.outcome === "conflict") {
    return { status: "error", message: "这个生成操作已用于另一份全片旁白" };
  }
  if (reservation.outcome === "insufficient_balance") {
    return { status: "error", message: "算力余额不足，无法生成全片旁白" };
  }
  if (reservation.outcome === "no_trusted_max_cost") {
    return { status: "error", message: "全片旁白费用上界不可用" };
  }
  if (reservation.outcome === "quote_expired") {
    return { status: "error", message: "全片旁白报价已过期，请重新确认" };
  }

  let asset =
    reservation.outcome === "replayed"
      ? await findReusableReadyStoryAudioAsset({
          scope: { storyId: input.storyId, userId: input.userId },
          sourceKind: "tts",
          sourceKey: operationId,
        })
      : null;
  let replayed = Boolean(asset);

  if (!asset) {
    if (reservation.outcome === "replayed") {
      if (reservation.status === "submission_unknown") {
        return {
          status: "submission-unknown",
          message: "上一次全片旁白请求结果未知，已保留预占且不会自动重试",
        };
      }
      if (
        reservation.status === "released" ||
        reservation.status === "exception"
      ) {
        return { status: "error", message: "这次全片旁白生成已经结束，请重新发起" };
      }
    }

    let voice: StoryVoice302Result | null = null;
    if (reservation.outcome === "replayed") {
      const attempts = await deps.listAttempts(operationId);
      const submitted = [...attempts].reverse().find(attempt => {
        if (attempt.status !== "submitted" || !attempt.usage) return false;
        return typeof (attempt.usage as Record<string, unknown>).providerAudioUrl === "string";
      });
      if (submitted) {
        const usage = submitted.usage as Record<string, unknown>;
        voice = {
          audioUrl: String(usage.providerAudioUrl),
          provider: claims.provider,
          voice: claims.voice,
        };
      } else {
        return {
          status: "submission-unknown",
          message: "上一次全片旁白正在处理或结果未确认，请勿重复提交",
        };
      }
    }

    if (!voice) {
      await deps.recordAttempt({
        operationId,
        attemptIndex: 1,
        provider: claims.provider,
        model: providerModel,
        status: "prepared",
        usage: provenance,
      });
      try {
        voice = await deps.generateVoice({
          text: fullText,
          provider: claims.provider,
          voice: claims.voice,
        });
      } catch (error) {
        const providerError =
          error instanceof StoryVoice302Error
            ? error
            : {
                outcome: "submission_unknown" as const,
                message: error instanceof Error ? error.message : "全片旁白请求结果未知",
                upstreamBody: undefined,
              };
        await deps.recordAttempt({
          operationId,
          attemptIndex: 1,
          provider: claims.provider,
          model: providerModel,
          status: providerError.outcome,
          usage: {
            ...provenance,
            ...(providerError.upstreamBody
              ? { upstreamErrorBody: providerError.upstreamBody }
              : {}),
          },
          ...(providerError.outcome === "charged_failure"
            ? { costMinor: claims.maxCostMinor }
            : {}),
        });
        await deps.settle({
          operationId,
          outcome:
            providerError.outcome === "submission_unknown"
              ? { kind: "submission_unknown" }
              : providerError.outcome === "charged_failure"
                ? {
                    kind: "charged_failure",
                    verifiedCostMinor: claims.maxCostMinor,
                  }
                : { kind: "not_charged_failure" },
          reason: providerError.message,
        });
        return providerError.outcome === "submission_unknown"
          ? { status: "submission-unknown", message: providerError.message }
          : { status: "error", message: providerError.message };
      }

      await deps.recordAttempt({
        operationId,
        attemptIndex: 1,
        provider: claims.provider,
        model: providerModel,
        status: "submitted",
        usage: {
          ...provenance,
          ...(voice.audioUrl
            ? { providerAudioUrl: voice.audioUrl }
            : { providerAudioMode: "direct-bytes" }),
        },
      });
    }

    const assetOpId = `wf-tts-${sha256(operationId).slice(0, 48)}`;
    const displayName = "有声书-全片母带.mp3";
    let imported;
    if (voice.audioBytes && voice.audioBytes.length > 0) {
      const mastered = await deps.masterAudioBytes(voice.audioBytes);
      imported = await deps.importBytes({
        scope: { storyId: input.storyId, userId: input.userId },
        operationId: assetOpId,
        sourceKind: "tts",
        bytes: mastered.bytes,
        displayName,
        sourceKey: operationId,
        mediaKind: "narration",
        provenance: {
          ...provenance,
          ...(mastered.mastered ? { mastered: "lufs-16-hp75" } : {}),
        },
      });
    } else {
      imported = await deps.materializeRemote({
        scope: { storyId: input.storyId, userId: input.userId },
        operationId: assetOpId,
        sourceKind: "tts",
        url: voice.audioUrl,
        displayName,
        sourceKey: operationId,
        mediaKind: "narration",
        provenance,
      });
      // Attempt post-download mastering for remote-URL providers without failing the paid asset
      if (imported.status === "ready") {
        try {
          const rawBytes = await readFile(
            resolveManagedAudioPath(imported.asset.storageKey)
          );
          const mastered = await deps.masterAudioBytes(rawBytes);
          if (mastered.mastered) {
            const reimported = await deps.importBytes({
              scope: { storyId: input.storyId, userId: input.userId },
              operationId: `${assetOpId}-m`,
              sourceKind: "tts",
              bytes: mastered.bytes,
              displayName,
              sourceKey: `${operationId}-mastered`,
              mediaKind: "narration",
              provenance: {
                ...provenance,
                sourceAssetId: imported.asset.id,
                mastered: "lufs-16-hp75",
              },
            });
            if (reimported.status === "ready") imported = reimported;
          }
        } catch {
          // Keep original ready asset if local mastering fails.
        }
      }
    }

    if (imported.status !== "ready") {
      await deps.recordAttempt({
        operationId,
        attemptIndex: 1,
        provider: claims.provider,
        model: providerModel,
        status: "charged_failure",
        usage: { ...provenance, importError: imported.reason },
        costMinor: claims.maxCostMinor,
      });
      await deps.settle({
        operationId,
        outcome: { kind: "charged_failure", verifiedCostMinor: claims.maxCostMinor },
        reason: imported.reason,
      });
      return { status: "error", message: imported.reason };
    }

    asset = imported.asset;
    await deps.recordAttempt({
      operationId,
      attemptIndex: 1,
      provider: claims.provider,
      model: providerModel,
      status: "succeeded",
      usage: { ...provenance, assetId: asset.id },
      costMinor: claims.maxCostMinor,
    });
    await deps.settle({
      operationId,
      outcome: { kind: "succeeded", verifiedCostMinor: claims.maxCostMinor },
    });
    replayed = false;
  }

  const readyAsset =
    (await loadReadyStoryAudioAsset({
      scope: { storyId: input.storyId, userId: input.userId },
      assetId: asset.id,
    })) ?? asset;
  const durationFrames = Math.max(1, readyAsset.durationFrames ?? 1);
  const durationSec = durationFrames / 30;

  let audioPath = "";
  try {
    audioPath = resolveManagedAudioPath(readyAsset.storageKey);
  } catch {
    audioPath = "";
  }
  const alignment = await deps.alignLines({
    audioPath,
    lines: claims.lines.map(l => l.text),
    durationSec,
  });

  const idPrefix = `wf-${readyAsset.id}-${sha256(operationId).slice(0, 6)}`;
  let phraseCount = 0;
  let cueCount = 0;

  const timelineResult = await runMediaCommand(
    {
      storyId: input.storyId,
      userId: input.userId,
      operation: {
        editorSessionEpoch: input.operation.editorSessionEpoch,
        operationId: `place-${operationId}`,
      },
      allowRetiredSession: true,
      mediaVersionIntent: `全片连贯旁白与字幕（${claims.lines.length} 句）`,
      commandPayload: {
        type: "whole-film-narration-place",
        assetId: readyAsset.id,
        operationId,
        alignmentMethod: alignment.method,
      },
    },
    ({ items, audio, subtitle }) => {
      const visualRows = buildTimelineLayout(
        Array.isArray(items) ? items.filter(item => item?.included) : []
      ).map(row => ({
        stableShotId: row.item.stableShotId,
        startFrame: row.startFrame,
        endFrame: row.endFrame,
        durationFrames: row.durationFrames,
      }));
      if (visualRows.length === 0) {
        return { status: "error", message: "当前时间线没有有效镜头" };
      }

      const plan = planContinuousNarration({
        lines: claims.lines.map((line, i) => ({
          stableShotId: line.stableShotId,
          text: line.text,
          srcStartSec: alignment.lines[i]?.start ?? 0,
          srcEndSec: alignment.lines[i]?.end ?? Math.max(0.1, durationSec),
        })),
        shots: visualRows,
        silences: alignment.silences,
        options: {
          audioDurationFrames: durationFrames,
          idPrefix,
        },
      });
      phraseCount = plan.phrases.length;
      cueCount = plan.cues.length;

      const nextAudioState = normalizeAudioState({
        tracks: audio.tracks.map(track =>
          track.kind === "narration"
            ? {
                ...track,
                clips: plan.phrases.map(phrase => ({
                  id: phrase.clipId,
                  assetId: readyAsset.id,
                  timelineStartFrame: phrase.timelineStartFrame,
                  sourceInFrame: phrase.sourceInFrame,
                  sourceOutFrame: phrase.sourceOutFrame,
                  durationFrames: phrase.durationFrames,
                  gain: 1,
                  muted: false,
                  fadeInFrames: phrase.fadeInFrames,
                  fadeOutFrames: phrase.fadeOutFrames,
                  speechBindingId: phrase.bindingId,
                  textStale: false,
                })),
              }
            : track
        ),
      });

      const preservedTracks = subtitle.tracks.filter(
        track => track.id === SCREEN_TEXT_TRACK_ID
      );
      const existingC1 = subtitle.tracks.find(
        track => track.id !== SCREEN_TEXT_TRACK_ID
      );
      const nextCues: SubtitleCue[] = plan.cues.map(cue => ({
        id: cue.cueId,
        startFrame: cue.startFrame,
        durationFrames: cue.durationFrames,
        text: cue.text,
        provenance: { kind: "shot-dialogue", stableShotId: cue.stableShotId },
        sourceTextRevision: 1,
        textEdited: false,
        timingEdited: true,
        textRevision: 1,
        speechBindingId: cue.bindingId,
      }));
      const nextC1Track: SubtitleTrack = {
        id: existingC1?.id ?? SUBTITLE_TRACK_ID,
        ...(existingC1?.name ? { name: existingC1.name } : {}),
        ...(existingC1?.placement ? { placement: existingC1.placement } : {}),
        cues: nextCues,
      };
      const nextSubtitleState = normalizeSubtitleState({
        tracks: [nextC1Track, ...preservedTracks],
      });

      return {
        status: "ok",
        changed: true,
        nextExtensions: {
          audioTracks: nextAudioState,
          subtitleTracks: nextSubtitleState,
        },
      };
    }
  );

  if (timelineResult.status === "error") {
    return { status: "error", message: timelineResult.error };
  }

  return {
    status: "ready",
    assetId: readyAsset.id,
    phraseCount,
    cueCount,
    alignmentMethod: alignment.method,
    durationFrames,
    replayed,
    timeline: timelineResult,
  };
}
