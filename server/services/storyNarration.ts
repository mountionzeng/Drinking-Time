import { resolveBookModuleSource, type BookModuleTarget } from "./bookModuleSource";
import { BOOK_NARRATION_VOICES, type BookNarrationVoiceGender } from "../../shared/bookNarrationVoice";
import { estimateStoryNarrationCostMinor } from "../../shared/narrationCost";
export { estimateStoryNarrationCostMinor } from "../../shared/narrationCost";
import { formatComputeQuote } from "../../shared/computeMoney";
import { renderContextFromStory } from "../../shared/renderContextPack";
import { storyEmotion } from "./creationEmotion";
/**
 * Paid narration workflow for formal Timeline subtitles (U5).
 *
 * Quote -> durable hold/attempt -> immutable managed candidate -> explicit
 * adopt. Merely editing, moving, previewing, exporting, or loading a Story
 * never imports this module's generation command and therefore cannot call a
 * provider or touch the compute ledger.
 */
import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { StoryAudioAsset } from "../../drizzle/schema";
import type { VisualEditOperationRef } from "../../shared/visualEditReceipt";
import { toYuan } from "../../shared/computeMoney";
import { normalizeAudioState } from "../../shared/timelineAudioModel";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { ENV } from "../_core/env";
import {
  loadOwnedStory,
  loadOwnedStoryTimelineEnvelope,
} from "../persistence/storyVisualPersistence";
import {
  listOperationProviderAttempts,
  recordOperationProviderAttempt,
  reserveForOperation,
  settleOperation,
} from "./computeLedger";
import {
  discardReadyStoryAudioAsset,
  listOwnedStoryAudioAssets,
  findReusableReadyStoryAudioAsset,
  loadReadyStoryAudioAsset,
} from "./storyAudioAssets";
import {
  importAudioBytes,
  materializeRemoteAudio,
  type ImportAudioBytesInput,
  type MaterializeRemoteAudioInput,
} from "./storyAudioImport";
import { isVisualEditSessionEpochAllowed } from "./visualEditSessionRegistry";
import {
  generateStoryVoice302,
  narrationModelForProvider,
  ELEVENLABS_NARRATION_SETTINGS,
  StoryVoice302Error,
  type StoryVoice302Result,
} from "./storyVoice302";
import { masterNarrationAudioBytes } from "./narrationMastering";
import {
  adoptNarrationCandidateForStory,
  type TimelineMediaCommandResult,
} from "./timelineAudioEditing";
import { withVisualEditServiceLock } from "./visualClipEditing";

const NARRATION_OPERATION_TYPE = "tts.narration";
const NARRATION_PRICE_VERSION = "tts-302-cny-v1";
export function narrationPriceVersion(provider: string): string {
  const model = narrationModelForProvider(provider);
  return model
    ? `tts-302-${model}-cny-v1${provider === "elevenlabs" ? `-${sha256(JSON.stringify(ELEVENLABS_NARRATION_SETTINGS)).slice(0, 12)}` : ""}`
    : NARRATION_PRICE_VERSION;
}
const NARRATION_QUOTE_TTL_MS = 5 * 60 * 1_000;
const NARRATION_PREPARED_RECOVERY_GRACE_MS = 10 * 60 * 1_000;

type NarrationQuoteClaims = {
  bookTarget?: BookModuleTarget;
  voiceGender?: BookNarrationVoiceGender;
  version: 1;
  userId: number;
  storyId: number;
  subtitleCueId: string;
  textRevision: number;
  textHash: string;
  bindingId: string;
  provider: string;
  voice: string;
  maxCostMinor: number;
  priceVersion: string;
  requestedAt: number;
  expiresAt: number;
};

export type StoryNarrationQuote = {
  /** 渲染依据（和其它入口同一份信息包）；朗读文字本身不变。 */
  renderContext: string[];
  quoteToken: string;
  storyId: number;
  subtitleCueId: string;
  textRevision: number;
  provider: string;
  voice: string;
  currency: "CNY";
  estimatedCny: number;
  expiresAt: number;
};

type NarrationCandidateProvenance = {
  model?: string;
  bookTarget?: BookModuleTarget;
  voiceGender?: BookNarrationVoiceGender;
  kind: "story-narration-candidate";
  operationId: string;
  storyId: number;
  subtitleCueId: string;
  textRevision: number;
  textHash: string;
  bindingId: string;
  provider: string;
  voice: string;
  priceVersion: string;
  requestedAt: number;
};

export type StoryNarrationCandidate = {
  assetId: number;
  subtitleCueId: string;
  textRevision: number;
  bindingId: string;
  provider: string;
  voice: string;
  durationFrames: number;
  audioUrl: string;
  requestedAt: number;
  adopted: boolean;
  adoptable: boolean;
  unavailableReason?: string;
};

export class StoryNarrationProviderError extends Error {
  readonly outcome:
    | "not_charged_failure"
    | "charged_failure"
    | "submission_unknown";

  constructor(
    outcome: "not_charged_failure" | "charged_failure" | "submission_unknown",
    message: string
  ) {
    super(message);
    this.name = "StoryNarrationProviderError";
    this.outcome = outcome;
  }
}

type StoryNarrationDependencies = {
  now: () => number;
  generateVoice: (input: {
    text: string;
    provider: string;
    voice: string;
  }) => Promise<StoryVoice302Result>;
  materializeRemote: (
    input: MaterializeRemoteAudioInput
  ) => ReturnType<typeof materializeRemoteAudio>;
  masterAudioBytes?: (
    bytes: Buffer
  ) => Promise<{ bytes: Buffer; mastered: boolean }>;
  importBytes: (
    input: ImportAudioBytesInput
  ) => ReturnType<typeof importAudioBytes>;
  reserve: typeof reserveForOperation;
  settle: typeof settleOperation;
  recordAttempt: typeof recordOperationProviderAttempt;
  listAttempts: typeof listOperationProviderAttempts;
};

const defaultDependencies: StoryNarrationDependencies = {
  now: Date.now,
  generateVoice: generateStoryVoice302,
  materializeRemote: materializeRemoteAudio,
  masterAudioBytes: async bytes =>
    process.env.VITEST
      ? { bytes, mastered: false }
      : masterNarrationAudioBytes(bytes),
  importBytes: importAudioBytes,
  reserve: reserveForOperation,
  settle: settleOperation,
  recordAttempt: recordOperationProviderAttempt,
  listAttempts: listOperationProviderAttempts,
};

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function narrationTextHash(text: string): string {
  return sha256(text.trim());
}

function quoteSigningKey(): string {
  const key = ENV.cookieSecret || ENV.api302Key;
  if (!key && ENV.isProduction) {
    throw new Error("服务器尚未配置旁白报价签名密钥");
  }
  return key || "local-story-narration-quote-key";
}

function encodeQuote(claims: NarrationQuoteClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", quoteSigningKey())
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

function decodeQuote(token: string): NarrationQuoteClaims | null {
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
    ) as NarrationQuoteClaims;
    return parsed?.version === 1 ? parsed : null;
  } catch {
    return null;
  }
}

import { shotActionHeading } from "../../shared/bookShotActions";

async function resolveCue(input: {
  storyId: number;
  userId: number;
  subtitleCueId: string;
  bookTarget?: BookModuleTarget;
}) {
  if(input.bookTarget){
    const source=await resolveBookModuleSource({...input,...input.bookTarget});
    if(source.image || source.parts?.some(part=>part.image))throw new Error("请选择文字模块生成有声书");
    if(source.source.length>5000)throw new Error("每次有声书最多5000字，请减少所选文字或先拆分模块");
    const heading = input.bookTarget.shotSpeech && shotActionHeading(source.source);
    const text = heading && heading.kind === "voice" ? heading.inline : source.source;
    if (!text.trim()) throw new Error("请先填写本镜台词");
    return {cue:{id:input.subtitleCueId,text,textRevision:input.bookTarget.wholeBook ? parseInt(source.fingerprint.slice(0, 12), 16) : 1,speechBindingId:null},timeline:null};
  }
  const [story, timeline] = await Promise.all([
    loadOwnedStory({ storyId: input.storyId, userId: input.userId }),
    loadOwnedStoryTimelineEnvelope({
      storyId: input.storyId,
      userId: input.userId,
    }),
  ]);
  if (!story || !timeline) throw new Error("故事或时间线不存在，无法生成旁白");
  const subtitleState = normalizeSubtitleState(
    timeline.extensions.subtitleTracks
  );
  const cue = subtitleState.tracks.flatMap(track => track.cues).find(
    candidate => candidate.id === input.subtitleCueId
  );
  if (!cue) throw new Error("字幕块不存在或已经更新");
  if (!cue.text.trim()) throw new Error("字幕文字为空，不能生成旁白");
  return { cue, timeline };
}

function providerAndVoice(input: { provider?: string; voice?: string; bookTarget?: BookModuleTarget; voiceGender?: BookNarrationVoiceGender }) {
  if (input.voiceGender !== undefined) {
    if (!input.bookTarget || (input.voiceGender !== "female" && input.voiceGender !== "male")) {
      throw new Error("有声书声音选择无效");
    }
    const preset = BOOK_NARRATION_VOICES[input.voiceGender];
    if ((input.provider !== undefined && input.provider !== preset.provider) ||
      (input.voice !== undefined && input.voice !== preset.voice)) {
      throw new Error("有声书声音已更新，请重新确认费用");
    }
    return { provider: preset.provider, voice: preset.voice };
  }
  const configuredProvider = ENV.tts302Provider.trim();
  const configuredVoice = ENV.tts302Voice.trim();
  const provider = (input.provider ?? configuredProvider).trim();
  const voice = (input.voice ?? configuredVoice).trim();
  if (provider !== configuredProvider || voice !== configuredVoice) {
    throw new Error("旁白服务商或音色不在当前白名单");
  }
  return { provider, voice };
}

export async function quoteStoryNarration(input: {
  bookTarget?: BookModuleTarget;
  voiceGender?: BookNarrationVoiceGender;
  storyId: number;
  userId: number;
  subtitleCueId: string;
  provider?: string;
  voice?: string;
  now?: () => number;
}): Promise<StoryNarrationQuote> {
  const { cue } = await resolveCue(input);
  const { provider, voice } = providerAndVoice(input);
  const requestedAt = (input.now ?? Date.now)();
  // 旁白报价也给出渲染依据：本行字幕文字就是「台词与旁白」，其余（声音方向、前后镜、情绪、位置）现取。
  const cueProvenance = "provenance" in cue ? cue.provenance : null;
  const shotId = cueProvenance && (cueProvenance.kind === "shot-dialogue" || cueProvenance.kind === "shot-screen-text")
    ? cueProvenance.stableShotId : null;
  const quoteStory = await loadOwnedStory({ storyId: input.storyId, userId: input.userId });
  const quoteBody = quoteStory && typeof quoteStory.body === "object" && quoteStory.body ? quoteStory.body as Record<string, unknown> : {};
  const { pack: quotePack } = renderContextFromStory({
    body: quoteBody,
    stableShotId: shotId,
    medium: "narration",
    creationEmotion: storyEmotion(quoteBody, {}),
  });
  const renderContext = [`台词与旁白：${cue.text}`, ...quotePack.lines.filter(line => !line.startsWith("台词与旁白："))];
  const claims: NarrationQuoteClaims = {
    bookTarget:input.bookTarget,
    ...(input.voiceGender ? { voiceGender: input.voiceGender } : {}),
    version: 1,
    userId: input.userId,
    storyId: input.storyId,
    subtitleCueId: cue.id,
    textRevision: cue.textRevision,
    textHash: narrationTextHash(cue.text),
    bindingId: cue.speechBindingId ?? (input.bookTarget?.wholeBook ? sha256(JSON.stringify({ storyId: input.storyId, cue: cue.id, revision: cue.textRevision, text: cue.text, provider, voice })) : randomUUID()),
    provider,
    voice,
    maxCostMinor: estimateStoryNarrationCostMinor(cue.text),
    priceVersion: narrationPriceVersion(provider),
    requestedAt,
    expiresAt: requestedAt + NARRATION_QUOTE_TTL_MS,
  };
  return {
    renderContext,
    quoteToken: encodeQuote(claims),
    storyId: input.storyId,
    subtitleCueId: cue.id,
    textRevision: cue.textRevision,
    provider,
    voice,
    currency: "CNY",
    estimatedCny: toYuan(claims.maxCostMinor),
    expiresAt: claims.expiresAt,
  };
}

function narrationProvenance(
  value: unknown
): NarrationCandidateProvenance | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<NarrationCandidateProvenance>;
  if (
    record.kind !== "story-narration-candidate" ||
    typeof record.operationId !== "string" ||
    typeof record.storyId !== "number" ||
    typeof record.subtitleCueId !== "string" ||
    typeof record.textRevision !== "number" ||
    typeof record.textHash !== "string" ||
    typeof record.bindingId !== "string" ||
    typeof record.provider !== "string" ||
    typeof record.voice !== "string" ||
    typeof record.requestedAt !== "number"
  ) {
    return null;
  }
  return record as NarrationCandidateProvenance;
}

function candidateFromAsset(
  asset: StoryAudioAsset,
  provenance: NarrationCandidateProvenance,
  options: { adopted: boolean; adoptable: boolean; unavailableReason?: string }
): StoryNarrationCandidate {
  return {
    assetId: asset.id,
    subtitleCueId: provenance.subtitleCueId,
    textRevision: provenance.textRevision,
    bindingId: provenance.bindingId,
    provider: provenance.provider,
    voice: provenance.voice,
    durationFrames: Math.max(1, asset.durationFrames ?? 1),
    audioUrl: `/api/story-audio-asset/${asset.storyId}/${asset.id}`,
    requestedAt: provenance.requestedAt,
    adopted: options.adopted,
    adoptable: options.adoptable,
    ...(options.unavailableReason
      ? { unavailableReason: options.unavailableReason }
      : {}),
  };
}

export async function listStoryNarrationCandidates(input: {
  storyId: number;
  userId: number;
  subtitleCueId?: string;
}): Promise<StoryNarrationCandidate[]> {
  if (
    !(await loadOwnedStory({ storyId: input.storyId, userId: input.userId }))
  ) {
    return [];
  }
  const [assets, envelope] = await Promise.all([
    listOwnedStoryAudioAssets({ storyId: input.storyId, userId: input.userId }),
    loadOwnedStoryTimelineEnvelope({
      storyId: input.storyId,
      userId: input.userId,
    }),
  ]);
  if (!envelope) return [];
  const subtitle = normalizeSubtitleState(envelope.extensions.subtitleTracks);
  const audio = normalizeAudioState(envelope.extensions.audioTracks);
  const refs = new Set(
    audio.tracks.flatMap(track => track.clips.map(clip => clip.assetId))
  );
  const ready = assets
    .flatMap(asset => {
      const provenance = narrationProvenance(asset.provenance);
      return asset.status === "ready" &&
        asset.sourceKind === "tts" &&
        provenance && !provenance.bookTarget &&
        (!input.subtitleCueId ||
          provenance.subtitleCueId === input.subtitleCueId)
        ? [{ asset, provenance }]
        : [];
    })
    .sort(
      (left, right) =>
        right.provenance.requestedAt - left.provenance.requestedAt ||
        right.asset.id - left.asset.id
    );
  const newestByCue = new Map<string, number>();
  for (const entry of ready) {
    if (!newestByCue.has(entry.provenance.subtitleCueId)) {
      newestByCue.set(
        entry.provenance.subtitleCueId,
        entry.provenance.requestedAt
      );
    }
  }
  return ready.map(({ asset, provenance }) => {
    const cue = subtitle.tracks.flatMap(track => track.cues).find(
      candidate => candidate.id === provenance.subtitleCueId
    );
    let unavailableReason: string | undefined;
    if (!cue) unavailableReason = "字幕已经删除";
    else if (
      cue.textRevision !== provenance.textRevision ||
      narrationTextHash(cue.text) !== provenance.textHash
    ) {
      unavailableReason = "字幕文字已经更新";
    } else if (
      cue.speechBindingId &&
      cue.speechBindingId !== provenance.bindingId
    ) {
      unavailableReason = "字幕绑定已经更新";
    } else if (
      (newestByCue.get(provenance.subtitleCueId) ?? provenance.requestedAt) >
      provenance.requestedAt
    ) {
      unavailableReason = "已有更新的旁白候选";
    }
    return candidateFromAsset(asset, provenance, {
      adopted: refs.has(asset.id),
      adoptable: !unavailableReason,
      ...(unavailableReason ? { unavailableReason } : {}),
    });
  });
}

export type GenerateStoryNarrationResult =
  | {
      status: "candidate-ready";
      candidate: StoryNarrationCandidate;
      replayed: boolean;
    }
  | { status: "pending"; message: string }
  | { status: "submission-unknown"; message: string }
  | { status: "error"; message: string };

export async function generateStoryNarrationCandidate(input: {
  storyId: number;
  userId: number;
  subtitleCueId: string;
  operationId: string;
  quoteToken: string;
  dependencies?: Partial<StoryNarrationDependencies>;
}): Promise<GenerateStoryNarrationResult> {
  const dependencies = { ...defaultDependencies, ...input.dependencies };
  const claims = decodeQuote(input.quoteToken);
  if (!claims) return { status: "error", message: "旁白报价无效，请重新确认" };
  const now = dependencies.now();
  if (
    claims.userId !== input.userId ||
    claims.storyId !== input.storyId ||
    claims.subtitleCueId !== input.subtitleCueId ||
    claims.priceVersion !== narrationPriceVersion(claims.provider)
  ) {
    return { status: "error", message: "旁白报价已过期或作用域不匹配" };
  }

  let resolved;
  try {
    resolved = await resolveCue({...input,bookTarget:claims.bookTarget});
    providerAndVoice({ provider: claims.provider, voice: claims.voice, bookTarget: claims.bookTarget, voiceGender: claims.voiceGender });
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "旁白目标不可用",
    };
  }
  const { cue } = resolved;
  if (
    cue.textRevision !== claims.textRevision ||
    narrationTextHash(cue.text) !== claims.textHash ||
    estimateStoryNarrationCostMinor(cue.text) !== claims.maxCostMinor ||
    (cue.speechBindingId != null && cue.speechBindingId !== claims.bindingId)
  ) {
    return {
      status: "error",
      message: "字幕文字或绑定已经更新，请重新生成旁白",
    };
  }

  const model = narrationModelForProvider(claims.provider);
  const providerModel = model ?? claims.voice;
  const requestHash = sha256(
    JSON.stringify({
      operationType: NARRATION_OPERATION_TYPE,
      storyId: input.storyId,
      subtitleCueId: input.subtitleCueId,
      textRevision: claims.textRevision,
      textHash: claims.textHash,
      bindingId: claims.bindingId,
      provider: claims.provider,
      voice: claims.voice,
      maxCostMinor: claims.maxCostMinor,
      priceVersion: claims.priceVersion,
    })
  );
  const provenance: NarrationCandidateProvenance = {
    ...(model ? { model } : {}),
    bookTarget:claims.bookTarget,
    ...(claims.voiceGender ? { voiceGender: claims.voiceGender } : {}),
    kind: "story-narration-candidate",
    operationId: input.operationId,
    storyId: input.storyId,
    subtitleCueId: input.subtitleCueId,
    textRevision: claims.textRevision,
    textHash: claims.textHash,
    bindingId: claims.bindingId,
    provider: claims.provider,
    voice: claims.voice,
    priceVersion: claims.priceVersion,
    requestedAt: claims.requestedAt,
  };
  const reservation = await dependencies.reserve({
    userId: input.userId,
    operationId: input.operationId,
    operationType: NARRATION_OPERATION_TYPE,
    requestHash,
    maxCostMinor: claims.maxCostMinor,
    storyId: input.storyId,
    quoteExpiresAt: new Date(claims.expiresAt),
    now: new Date(now),
  });
  if (reservation.outcome === "conflict") {
    return { status: "error", message: "这个生成操作已用于另一份旁白" };
  }
  if (reservation.outcome === "insufficient_balance") {
    return {
      status: "error",
      message: `算力余额不足，需要 ${formatComputeQuote(toYuan(reservation.requiredMinor))}`,
    };
  }
  if (reservation.outcome === "no_trusted_max_cost") {
    return { status: "error", message: "旁白费用上界不可用" };
  }
  if (reservation.outcome === "quote_expired") {
    return { status: "error", message: "旁白报价已过期，请重新确认" };
  }
  let voice: StoryVoice302Result | null = null;
  if (reservation.outcome === "replayed") {
    const asset = await findReusableReadyStoryAudioAsset({
      scope: { storyId: input.storyId, userId: input.userId },
      sourceKind: "tts",
      sourceKey: input.operationId,
    });
    const provenance = narrationProvenance(asset?.provenance);
    if (reservation.status === "settled" && asset && provenance) {
      const candidates = await listStoryNarrationCandidates({
        storyId: input.storyId,
        userId: input.userId,
        subtitleCueId: input.subtitleCueId,
      });
      const candidate = candidates.find(item => item.assetId === asset.id);
      if (candidate) {
        return { status: "candidate-ready", candidate, replayed: true };
      }
      return {
        status: "candidate-ready",
        candidate: candidateFromAsset(asset, provenance, {
          adopted: false,
          adoptable: false,
          unavailableReason: "字幕或候选已经更新",
        }),
        replayed: true,
      };
    }
    if (reservation.status === "submission_unknown") {
      return {
        status: "submission-unknown",
        message: "上一次请求结果未知，已保留预占且不会自动重试",
      };
    }
    if (
      reservation.status === "released" ||
      reservation.status === "exception"
    ) {
      return { status: "error", message: "这次旁白生成已经结束，请重新发起" };
    }
    const attempts = await dependencies.listAttempts(input.operationId);
    const submitted = [...attempts].reverse().find(attempt => {
      if (attempt.status !== "submitted" || !attempt.usage) return false;
      const usage = attempt.usage as Record<string, unknown>;
      return typeof usage.providerAudioUrl === "string";
    });
    if (submitted) {
      const usage = submitted.usage as Record<string, unknown>;
      voice = {
        audioUrl: String(usage.providerAudioUrl),
        provider: claims.provider,
        voice: claims.voice,
      };
    } else {
      // A durable prepared attempt with no provider result after the original
      // request has returned to us is the crash window between provider
      // success and recording its URL. The provider offers no result lookup or
      // documented idempotency key, so the only safe recovery is to freeze the
      // operation as submission-unknown instead of leaving it pending forever
      // or risking a second paid submission.
      const prepared = [...attempts]
        .reverse()
        .find(attempt => attempt.status === "prepared");
      const preparedAt = prepared
        ? new Date(prepared.updatedAt ?? prepared.createdAt).getTime()
        : Number.NaN;
      if (
        prepared &&
        Number.isFinite(preparedAt) &&
        now - preparedAt >= NARRATION_PREPARED_RECOVERY_GRACE_MS
      ) {
        const message =
          "上一次旁白请求可能已经提交，但结果未能确认；已冻结操作且不会自动重试";
        await dependencies.recordAttempt({
          operationId: input.operationId,
          attemptIndex: 1,
          provider: claims.provider,
          model: providerModel,
          status: "submission_unknown",
          usage: provenance,
        });
        await dependencies.settle({
          operationId: input.operationId,
          outcome: { kind: "submission_unknown" },
          reason: message,
        });
        return { status: "submission-unknown", message };
      }
      return { status: "pending", message: "这次旁白正在生成，请勿重复提交" };
    }
  }
  if (!voice) {
    await dependencies.recordAttempt({
      operationId: input.operationId,
      attemptIndex: 1,
      provider: claims.provider,
      model: providerModel,
      status: "prepared",
      usage: provenance,
    });

    try {
      voice = await dependencies.generateVoice({
        text: cue.text,
        provider: claims.provider,
        voice: claims.voice,
      });
    } catch (error) {
      const providerError =
        error instanceof StoryNarrationProviderError ||
        error instanceof StoryVoice302Error
          ? error
          : new StoryNarrationProviderError(
              "submission_unknown",
              error instanceof Error ? error.message : "旁白请求结果未知"
            );
      const upstreamErrorBody =
        providerError instanceof StoryVoice302Error && providerError.upstreamBody
          ? providerError.upstreamBody
          : undefined;
      await dependencies.recordAttempt({
        operationId: input.operationId,
        attemptIndex: 1,
        provider: claims.provider,
        model: providerModel,
        status: providerError.outcome,
        usage: {
          ...provenance,
          ...(upstreamErrorBody ? { upstreamErrorBody } : {}),
        },
        ...(providerError.outcome === "charged_failure"
          ? { costMinor: claims.maxCostMinor }
          : {}),
      });
      await dependencies.settle({
        operationId: input.operationId,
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
    await dependencies.recordAttempt({
      operationId: input.operationId,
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

  const displayName = claims.bookTarget
    ? `有声书-${cue.text.slice(0, 16)}.mp3`
    : `旁白-${input.subtitleCueId}.mp3`;
  const assetOpId = `tts-asset-${sha256(input.operationId).slice(0, 48)}`;
  const mastered =
    voice.audioBytes && voice.audioBytes.length > 0 && dependencies.masterAudioBytes
      ? await dependencies.masterAudioBytes(voice.audioBytes)
      : null;
  const importedProvenance = mastered?.mastered
    ? { ...provenance, mastered: "lufs-16-hp75" }
    : provenance;
  const imported =
    voice.audioBytes && voice.audioBytes.length > 0
      ? await dependencies.importBytes({
          scope: { storyId: input.storyId, userId: input.userId },
          operationId: assetOpId,
          sourceKind: "tts",
          bytes: mastered ? mastered.bytes : voice.audioBytes,
          displayName,
          sourceKey: input.operationId,
          mediaKind: "narration",
          provenance: importedProvenance,
        })
      : await dependencies.materializeRemote({
          scope: { storyId: input.storyId, userId: input.userId },
          operationId: assetOpId,
          sourceKind: "tts",
          url: voice.audioUrl,
          displayName,
          sourceKey: input.operationId,
          mediaKind: "narration",
          provenance,
        });
  if (imported.status !== "ready") {
    await dependencies.recordAttempt({
      operationId: input.operationId,
      attemptIndex: 1,
      provider: claims.provider,
      model: providerModel,
      status: "charged_failure",
      costMinor: claims.maxCostMinor,
      usage: { ...provenance, assetFailureCode: imported.failureCode },
    });
    await dependencies.settle({
      operationId: input.operationId,
      outcome: {
        kind: "charged_failure",
        verifiedCostMinor: claims.maxCostMinor,
      },
      reason: imported.reason,
    });
    return {
      status: "error",
      message: `旁白已生成，但受管音频导入失败：${imported.reason}`,
    };
  }
  await dependencies.recordAttempt({
    operationId: input.operationId,
    attemptIndex: 1,
    provider: claims.provider,
    model: providerModel,
    status: "succeeded",
    costMinor: claims.maxCostMinor,
    usage: provenance,
  });
  await dependencies.settle({
    operationId: input.operationId,
    outcome: { kind: "succeeded", verifiedCostMinor: claims.maxCostMinor },
  });
  return {
    status: "candidate-ready",
    candidate: candidateFromAsset(imported.asset, provenance, {
      adopted: false,
      adoptable: true,
    }),
    replayed: imported.reused,
  };
}

export async function adoptStoryNarrationCandidate(input: {
  storyId: number;
  userId: number;
  subtitleCueId: string;
  candidateAssetId: number;
  expectedTextRevision: number;
  operation: VisualEditOperationRef;
}): Promise<TimelineMediaCommandResult> {
  const asset = await loadReadyStoryAudioAsset({
    scope: { storyId: input.storyId, userId: input.userId },
    assetId: input.candidateAssetId,
  });
  const provenance = narrationProvenance(asset?.provenance);
  if (
    !asset ||
    asset.sourceKind !== "tts" ||
    !provenance ||
    provenance.storyId !== input.storyId ||
    provenance.subtitleCueId !== input.subtitleCueId
  ) {
    return {
      status: "error",
      error: "旁白候选不存在或不属于这条字幕",
      errorKind: "invalid",
    };
  }
  const candidates = await listStoryNarrationCandidates({
    storyId: input.storyId,
    userId: input.userId,
    subtitleCueId: input.subtitleCueId,
  });
  const candidate = candidates.find(item => item.assetId === asset.id);
  if (!candidate?.adoptable) {
    return {
      status: "error",
      error: candidate?.unavailableReason ?? "字幕或候选已经更新，请重新生成",
      errorKind: "invalid",
    };
  }
  if (provenance.textRevision !== input.expectedTextRevision) {
    return {
      status: "error",
      error: "字幕文字已经更新，请重新生成旁白",
      errorKind: "invalid",
    };
  }
  return adoptNarrationCandidateForStory({
    storyId: input.storyId,
    userId: input.userId,
    operation: input.operation,
    subtitleCueId: input.subtitleCueId,
    expectedTextRevision: input.expectedTextRevision,
    bindingId: provenance.bindingId,
    candidateAssetId: input.candidateAssetId,
  });
}

/** Delete candidate bytes only when no Timeline clip still references them. */
export async function discardStoryNarrationCandidate(input: {
  storyId: number;
  userId: number;
  candidateAssetId: number;
  operation: VisualEditOperationRef;
}): Promise<{ status: "ok" } | { status: "error"; message: string }> {
  if (
    !isVisualEditSessionEpochAllowed({
      storyId: input.storyId,
      userId: input.userId,
      editorSessionEpoch: input.operation.editorSessionEpoch,
    })
  ) {
    return {
      status: "error",
      message: "这个剪辑会话已经失效，请刷新后重试",
    };
  }
  return withVisualEditServiceLock(input.storyId, input.userId, async () => {
    if (
      !isVisualEditSessionEpochAllowed({
        storyId: input.storyId,
        userId: input.userId,
        editorSessionEpoch: input.operation.editorSessionEpoch,
      })
    ) {
      return {
        status: "error",
        message: "这个剪辑会话已经失效，请刷新后重试",
      };
    }
    // Adoption and discard must observe one serial Story state: otherwise a
    // clip can be committed after this reference check while discard removes
    // the same asset's managed bytes.
    const asset = await loadReadyStoryAudioAsset({
      scope: { storyId: input.storyId, userId: input.userId },
      assetId: input.candidateAssetId,
    });
    if (!asset || !narrationProvenance(asset.provenance)) {
      return { status: "error", message: "旁白候选不存在或无权删除" };
    }
    if(narrationProvenance(asset.provenance)?.bookTarget) return {status:"error",message:"有声书请在素材仓库管理，避免删除正文引用"};
    const envelope = await loadOwnedStoryTimelineEnvelope({
      storyId: input.storyId,
      userId: input.userId,
    });
    const audio = normalizeAudioState(envelope?.extensions.audioTracks);
    if (
      audio.tracks.some(track =>
        track.clips.some(clip => clip.assetId === input.candidateAssetId)
      )
    ) {
      return {
        status: "error",
        message: "这份声音正在时间线上使用，请先删除引用",
      };
    }
    const discarded = await discardReadyStoryAudioAsset({
      scope: { storyId: input.storyId, userId: input.userId },
      assetId: input.candidateAssetId,
      reason: "用户删除未采用的旁白候选",
    });
    return discarded
      ? { status: "ok" }
      : { status: "error", message: "旁白候选删除失败，请稍后重试" };
  });
}
