import { randomUUID } from "node:crypto";
import { logMediaUnknown, startMediaDiagnostics, trackMediaResponse } from "./mediaUnknownLog";
import { guardComputeFetch, ComputeAccessError } from "./computeRequestAccess";
import { ENV } from "../_core/env";

export const DOUBAO_DIRECT_TTS_ENDPOINT =
  "https://openspeech.bytedance.com/api/v3/tts/unidirectional";

export const DOUBAO_V2_SPEAKER_MAP: Readonly<Record<string, string>> = {
  zh_male_wennuanahu_moon_bigtts: "zh_male_m191_uranus_bigtts",
  zh_female_wenrouxiaoya_moon_bigtts: "zh_female_vv_uranus_bigtts",
};

export function resolveDoubaoDirectSpeaker(
  voice: string,
  resourceId: string
): string {
  if (resourceId === "seed-tts-2.0") {
    return DOUBAO_V2_SPEAKER_MAP[voice] ?? voice;
  }
  return voice;
}

type StoryVoiceFetch = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

// Fixed per-provider model: changing it also invalidates that provider's quotes.
export const MINIMAX_NARRATION_MODEL = "speech-2.8-turbo";
export const ELEVENLABS_NARRATION_MODEL = "eleven_multilingual_v2";
// Keep this preset paired with the signed narration price version.
export const ELEVENLABS_NARRATION_SETTINGS = {
  stability: 0.35, similarity_boost: 0.75, style: 0, speed: 0.94,
  use_speaker_boost: true,
} as const;

export function narrationModelForProvider(provider: string): string | undefined {
  if (provider === "minimaxi") return MINIMAX_NARRATION_MODEL;
  if (provider === "elevenlabs") return ELEVENLABS_NARRATION_MODEL;
  // The 302 wrapper does not disclose Doubao's backing model revision.
  if (provider === "doubao") return "doubao-tts-unversioned";
  return undefined;
}

export type StoryVoice302Result = {
  audioUrl: string;
  audioBytes?: Buffer;
  provider: string;
  voice: string;
};

export class StoryVoice302Error extends Error {
  readonly outcome:
    | "not_charged_failure"
    | "charged_failure"
    | "submission_unknown";
  readonly upstreamBody?: string;

  constructor(
    outcome: "not_charged_failure" | "charged_failure" | "submission_unknown",
    message: string,
    upstreamBody?: string
  ) {
    super(message);
    this.name = "StoryVoice302Error";
    this.outcome = outcome;
    if (upstreamBody) this.upstreamBody = upstreamBody;
  }
}

function positiveInteger(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function safeOption(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 80 || !/^[\w.-]+$/i.test(normalized)) {
    throw new StoryVoice302Error("not_charged_failure", `${label}配置无效`);
  }
  return normalized;
}

const ERROR_BODY_LIMIT = 300;

/** 脱敏：去掉 Bearer/sk-/key=/token 等可能出现在上游错误体里的凭据。 */
export function redactUpstreamErrorBody(raw: string): string {
  return raw
    .replace(/(authorization["']?\s*[:=]\s*["']?)(bearer\s+)?[^"',\s}]+/gi, "$1***")
    .replace(/bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***")
    .replace(/\bsk-[A-Za-z0-9._-]+/g, "sk-***")
    .replace(/((?:api[_-]?key|token|secret|access[_-]?key)["']?\s*[:=]\s*["']?)[^"',\s}&]+/gi, "$1***")
    .replace(/\s+/g, " ")
    .slice(0, ERROR_BODY_LIMIT);
}

async function readErrorBodySnippet(response: Response): Promise<string> {
  try {
    return redactUpstreamErrorBody(await response.text());
  } catch {
    return "";
  }
}

function extractUpstreamErrorDetail(bodySnippet: string): string {
  const trimmed = bodySnippet.trim();
  if (!trimmed) return "";
  try {
    const parsed = JSON.parse(trimmed) as {
      detail?: unknown;
      message?: unknown;
      msg?: unknown;
      error?: unknown;
      header?: { message?: unknown };
    };
    const errorField =
      parsed.error && typeof parsed.error === "object"
        ? (parsed.error as { message?: unknown }).message
        : parsed.error;
    for (const candidate of [
      parsed.detail,
      errorField,
      parsed.header?.message,
      parsed.message,
      parsed.msg,
    ]) {
      if (typeof candidate === "string" && candidate.trim()) {
        return candidate.trim().slice(0, 120);
      }
    }
  } catch {
    // Plain text error body: use redacted snippet below.
  }
  return trimmed.slice(0, 120);
}

export async function generateDoubaoDirectVoice(input: {
  text: string;
  voice: string;
  apiKey: string;
  resourceId?: string;
  timeoutMs?: number;
  fetcher?: StoryVoiceFetch;
}): Promise<StoryVoice302Result> {
  const narration = input.text.trim();
  if (!narration) {
    throw new StoryVoice302Error("not_charged_failure", "旁白文字不能为空");
  }
  const apiKey = input.apiKey.trim();
  if (!apiKey) {
    throw new StoryVoice302Error("not_charged_failure", "尚未配置 DOUBAO_SPEECH_API_KEY");
  }
  const voice = safeOption(input.voice, "语音音色");
  const resourceIds = input.resourceId?.trim()
    ? [input.resourceId.trim()]
    : ["seed-tts-1.0", "seed-tts-2.0"];

  const diag = startMediaDiagnostics("tts");
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    input.timeoutMs ?? positiveInteger(ENV.tts302TimeoutMs, 60_000)
  );
  const guardedFetch = trackMediaResponse(
    guardComputeFetch(input.fetcher ?? fetch),
    diag
  );
  const isResourceError = (status: number, text: string) =>
    (status === 400 || status === 403 || status === 0) &&
    /(resource|not\s*granted|55000000|45000000)/i.test(text);

  try {
    for (let i = 0; i < resourceIds.length; i += 1) {
      const resourceId = resourceIds[i];
      const speaker = resolveDoubaoDirectSpeaker(voice, resourceId);
      const hasNext = i < resourceIds.length - 1;
      const response = await guardedFetch(DOUBAO_DIRECT_TTS_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Api-Key": apiKey,
          "X-Api-Resource-Id": resourceId,
          "X-Api-Request-Id": randomUUID(),
        },
        body: JSON.stringify({
          user: { uid: "drinking-time-tts" },
          req_params: {
            text: narration,
            speaker,
            audio_params: {
              format: "mp3",
              sample_rate: 24000,
            },
          },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const bodySnippet = await readErrorBodySnippet(response);
        console.warn("[Doubao TTS] 火山引擎返回非 2xx", {
          resourceId,
          httpStatus: response.status,
          body: bodySnippet,
        });
        if (hasNext && isResourceError(response.status, bodySnippet)) {
          continue;
        }
        const detail = extractUpstreamErrorDetail(bodySnippet);
        const outcome =
          response.status === 408 ||
          response.status === 429 ||
          response.status >= 500
            ? "submission_unknown"
            : "not_charged_failure";
        const suffix = isResourceError(response.status, bodySnippet)
          ? "；请确认 DOUBAO_SPEECH_API_KEY 已在火山引擎控制台开通语音合成权限"
          : "";
        throw new StoryVoice302Error(
          outcome,
          `火山引擎豆包语音合成失败（HTTP ${response.status}${detail ? `：${detail}` : ""}${suffix}）`,
          bodySnippet
        );
      }

      const rawText = await response.text();
      const chunks: Buffer[] = [];
      let retryNextResource = false;
      for (const rawLine of rawText.split(/\r?\n/)) {
        const line = rawLine.trim().replace(/^data:\s*/, "");
        if (!line || line === "[DONE]") continue;
        let obj: { code?: number | string; message?: unknown; data?: unknown };
        try {
          obj = JSON.parse(line) as {
            code?: number | string;
            message?: unknown;
            data?: unknown;
          };
        } catch {
          throw new StoryVoice302Error(
            "submission_unknown",
            "火山引擎豆包语音响应无法解析，不会自动重试",
            redactUpstreamErrorBody(line)
          );
        }
        const codeStr = String(obj.code ?? "");
        if (codeStr === "0" || codeStr === "20000000") {
          if (typeof obj.data === "string" && obj.data.trim().length > 0) {
            chunks.push(Buffer.from(obj.data.trim(), "base64"));
          }
          continue;
        }
        const errMsg = typeof obj.message === "string" ? obj.message.trim() : "";
        if (
          hasNext &&
          chunks.length === 0 &&
          (/(resource|not\s*granted)/i.test(errMsg) ||
            codeStr === "55000000" ||
            codeStr === "45000000")
        ) {
          retryNextResource = true;
          break;
        }
        const outcome =
          chunks.length === 0 &&
          (/^4/.test(codeStr) ||
            codeStr === "55000000" ||
            codeStr === "55000001" ||
            /(resource|not\s*granted|unauthorized|invalid|speaker|quota)/i.test(
              errMsg
            ))
            ? "not_charged_failure"
            : "submission_unknown";
        const permHint = /(resource|not\s*granted|55000000|45000000)/i.test(
          `${codeStr} ${errMsg}`
        )
          ? "；请确认 DOUBAO_SPEECH_API_KEY 已在火山引擎控制台开通语音合成权限"
          : "";
        throw new StoryVoice302Error(
          outcome,
          `火山引擎豆包语音合成失败（code ${codeStr || "unknown"}${errMsg ? `：${errMsg.slice(0, 120)}` : ""}${permHint}）`,
          redactUpstreamErrorBody(line)
        );
      }
      if (retryNextResource) continue;

      const audioBytes = Buffer.concat(chunks);
      if (audioBytes.length === 0) {
        throw new StoryVoice302Error(
          "not_charged_failure",
          "火山引擎豆包语音未返回音频数据"
        );
      }
      return {
        audioUrl: "",
        audioBytes,
        provider: "doubao",
        voice,
      };
    }
    throw new StoryVoice302Error(
      "not_charged_failure",
      "火山引擎豆包语音合成失败；请确认 DOUBAO_SPEECH_API_KEY 已在火山引擎控制台开通语音合成权限"
    );
  } catch (error) {
    if (
      !(error instanceof ComputeAccessError) &&
      (!(error instanceof StoryVoice302Error) ||
        error.outcome === "submission_unknown")
    ) {
      logMediaUnknown(diag, error instanceof Error ? error.message : "unknown");
    }
    if (error instanceof ComputeAccessError) {
      throw new StoryVoice302Error("not_charged_failure", error.message);
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new StoryVoice302Error(
        "submission_unknown",
        "火山引擎豆包语音生成超时；请求结果未知，不会自动重试"
      );
    }
    if (error instanceof StoryVoice302Error) throw error;
    if (error instanceof TypeError) {
      throw new StoryVoice302Error(
        "submission_unknown",
        "火山引擎豆包语音请求连接中断；结果未知，不会自动重试"
      );
    }
    throw new StoryVoice302Error(
      "submission_unknown",
      "火山引擎豆包语音响应无法确认，不会自动重试"
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateStoryVoice302(input: {
  text: string;
  provider?: string;
  voice?: string;
  apiKey?: string;
  baseUrl?: string;
  doubaoSpeechApiKey?: string;
  doubaoTtsResourceId?: string;
  timeoutMs?: number;
  fetcher?: StoryVoiceFetch;
}): Promise<StoryVoice302Result> {
  const narration = input.text.trim();
  if (!narration)
    throw new StoryVoice302Error("not_charged_failure", "旁白文字不能为空");
  if (narration.length > 5_000) {
    throw new StoryVoice302Error(
      "not_charged_failure",
      "单镜旁白不能超过 5000 个字符"
    );
  }

  const provider = safeOption(
    input.provider ?? ENV.tts302Provider,
    "语音服务商"
  );
  const voice = safeOption(input.voice ?? ENV.tts302Voice, "语音音色");
  const doubaoDirectKey = (
    input.doubaoSpeechApiKey ?? (input.fetcher ? "" : ENV.doubaoSpeechApiKey)
  ).trim();
  if (provider === "doubao" && doubaoDirectKey) {
    return generateDoubaoDirectVoice({
      text: narration,
      voice,
      apiKey: doubaoDirectKey,
      resourceId: input.doubaoTtsResourceId ?? ENV.doubaoTtsResourceId,
      timeoutMs: input.timeoutMs,
      fetcher: input.fetcher,
    });
  }

  const apiKey = input.apiKey ?? ENV.api302Key;
  if (!apiKey.trim())
    throw new StoryVoice302Error("not_charged_failure", "尚未配置 302 API Key");
  const baseUrl = (input.baseUrl ?? ENV.api302BaseUrl)
    .trim()
    .replace(/\/+$/, "");
  if (!baseUrl)
    throw new StoryVoice302Error("not_charged_failure", "302 API 地址未配置");

  const diag = startMediaDiagnostics("tts");
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    input.timeoutMs ?? positiveInteger(ENV.tts302TimeoutMs, 60_000)
  );
  try {
    const isMiniMax = provider === "minimaxi";
    const isElevenLabs = provider === "elevenlabs";
    const isDoubao = provider === "doubao";
    const routes: Array<{ endpoint: string; body: Record<string, unknown> }> =
      isMiniMax
        ? [
            {
              endpoint: "/minimaxi/v1/t2a_v2",
              body: {
                model: MINIMAX_NARRATION_MODEL,
                text: narration,
                stream: false,
                output_format: "url",
                voice_setting: { voice_id: voice, speed: 1, vol: 1, pitch: 0 },
                audio_setting: {
                  sample_rate: 32000,
                  bitrate: 128000,
                  format: "mp3",
                  channel: 1,
                },
              },
            },
          ]
        : isElevenLabs
          ? [
              {
                endpoint: `/elevenlabs/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128&response_format=url`,
                body: {
                  text: narration,
                  model_id: ELEVENLABS_NARRATION_MODEL,
                  voice_settings: ELEVENLABS_NARRATION_SETTINGS,
                },
              },
            ]
          : isDoubao
            ? [
                {
                  endpoint: "/302/tts/generate",
                  body: { text: narration, provider, voice },
                },
                {
                  endpoint: "/302/audio/speech",
                  body: {
                    input: narration,
                    model: "doubao",
                    voice,
                    response_format: "mp3",
                    stream_format: "url",
                  },
                },
                {
                  endpoint: "/302/v2/audio/tts",
                  body: {
                    text: narration,
                    provider,
                    voice,
                    output_format: "mp3",
                  },
                },
              ]
            : [
                {
                  endpoint: "/302/tts/generate",
                  body: { text: narration, provider, voice },
                },
              ];
    const guardedFetch = trackMediaResponse(
      guardComputeFetch(input.fetcher ?? fetch),
      diag
    );
    let response!: Response;
    for (let i = 0; i < routes.length; i += 1) {
      const route = routes[i];
      response = await guardedFetch(`${baseUrl}${route.endpoint}`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(route.body),
        signal: controller.signal,
      });
      if (response.ok) break;
      const bodySnippet = await readErrorBodySnippet(response);
      console.warn("[302 TTS] 上游返回非 2xx", {
        endpoint: route.endpoint,
        httpStatus: response.status,
        body: bodySnippet,
      });
      // 仅在 HTTP 404（路径下线或未挂载）且还有备选通道时回落，其余错误绝不自动重试。
      if (response.status === 404 && i < routes.length - 1) {
        continue;
      }
      // 302 明确回 500 且没有给音频地址：供应商已确认失败、没有产出，可以释放预占。
      // 408/429/502/503/504 等可能已接单或网关中断，仍保持结果未知。
      const confirmedFailure =
        !isMiniMax &&
        !isElevenLabs &&
        !isDoubao &&
        response.status === 500 &&
        !/audio_url/i.test(bodySnippet);
      const detail =
        response.status === 404 ? extractUpstreamErrorDetail(bodySnippet) : "";
      throw new StoryVoice302Error(
        confirmedFailure ||
          !(
            response.status === 408 ||
            response.status === 429 ||
            response.status >= 500
          )
          ? "not_charged_failure"
          : "submission_unknown",
        detail
          ? `302 语音生成失败（HTTP 404：${detail}）`
          : `302 语音生成失败（HTTP ${response.status}）`,
        bodySnippet
      );
    }
    const payload = (await response.json()) as {
      audio_url?: unknown;
      url?: unknown;
      base_resp?: { status_code?: number };
      data?: {
        audio?: unknown;
        audio_url?: unknown;
        url?: unknown;
        status?: number;
      };
    };
    if (isMiniMax && (payload.base_resp?.status_code !== 0 || payload.data?.status !== 2)) {
      throw new StoryVoice302Error("submission_unknown", "302 MiniMax 未确认语音生成成功，不会自动重试");
    }
    const rawUrl = isMiniMax
      ? payload.data?.audio
      : isElevenLabs
        ? payload.url
        : payload.audio_url ??
          payload.data?.audio_url ??
          payload.data?.url ??
          payload.url;
    const audioUrl = typeof rawUrl === "string" ? rawUrl.trim() : "";
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(audioUrl);
    } catch {
      throw new StoryVoice302Error(
        "charged_failure",
        "302 没有返回可播放的音频地址"
      );
    }
    if (parsedUrl.protocol !== "https:") {
      throw new StoryVoice302Error(
        "charged_failure",
        "302 没有返回可播放的音频地址"
      );
    }
    return { audioUrl, provider, voice };
  } catch (error) {
    if (!(error instanceof ComputeAccessError) && (!(error instanceof StoryVoice302Error) || error.outcome === "submission_unknown"))
      logMediaUnknown(diag, error instanceof Error ? error.message : "unknown");
    if (error instanceof ComputeAccessError)
      throw new StoryVoice302Error("not_charged_failure", error.message);
    if (error instanceof Error && error.name === "AbortError") {
      throw new StoryVoice302Error(
        "submission_unknown",
        "302 语音生成超时；请求结果未知，不会自动重试"
      );
    }
    if (error instanceof StoryVoice302Error) throw error;
    if (error instanceof TypeError) {
      throw new StoryVoice302Error(
        "submission_unknown",
        "302 语音请求连接中断；结果未知，不会自动重试"
      );
    }
    throw new StoryVoice302Error(
      "submission_unknown",
      "302 语音响应无法确认，不会自动重试"
    );
  } finally {
    clearTimeout(timeout);
  }
}
