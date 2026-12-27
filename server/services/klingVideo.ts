import { ENV } from "../_core/env";
import { estimateShotVideoCost } from "../../shared/shotDirector";
import { rewriteMultiRefPromptTokens } from "../../shared/videoModelCapabilities";
import { ComputeAccessError, guardComputeFetch } from "./computeRequestAccess";
import { providerErrorFromBody } from "./providerError";
import type { ShotVideoSubmitResult, ShotVideoTaskRefreshResult } from "./videoGen";

export const DEFAULT_KLING_BASE_URL = "https://api-beijing.klingai.com";
export const KLING_45_MODEL = "kling-4.5-preview";
export const KLING_45_I2V_PATH = "/image-to-video/kling-4.5-preview";
export const KLING_POLL_PATH = "/tasks?task_ids={taskId}";
export const KLING_MAX_PROMPT_CHARS = 20000;
export const KLING_45_MAX_REFERENCE_IMAGES = 9;

export type KlingResolution = "480p" | "1080p";

type KlingContentItem =
  | { type: "prompt"; text: string }
  | { type: "first_frame"; url: string }
  | { type: "last_frame"; url: string }
  | { type: "refer_image"; url: string; id: string };

type KlingSubmitBody = {
  contents: KlingContentItem[];
  settings: {
    duration: number;
    resolution: KlingResolution;
    aspect_ratio?: string;
  };
  options: {
    watermark_info: { enabled: false };
  };
};

type KlingTaskOutput = {
  type?: unknown;
  id?: unknown;
  url?: unknown;
  watermark_url?: unknown;
  duration?: unknown;
  expires_at?: unknown;
};

type KlingTaskRecord = {
  id?: unknown;
  task_id?: unknown;
  status?: unknown;
  message?: unknown;
  outputs?: unknown;
  usage?: unknown;
  billing?: unknown;
};

type KlingResponseEnvelope = {
  code?: unknown;
  message?: unknown;
  request_id?: unknown;
  data?: unknown;
};

/** Validate and normalize a Kling HTTPS origin, falling back to Beijing default. */
export function normalizeKlingBaseUrl(raw?: string | null): string {
  const candidate = raw?.trim();
  if (!candidate) return DEFAULT_KLING_BASE_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password) {
      return parsed.origin;
    }
  } catch {
    // Fall back to official Beijing endpoint when malformed.
  }
  return DEFAULT_KLING_BASE_URL;
}

/**
 * Kling accepts either a public HTTPS URL or a raw Base64 image string.
 * Strip any `data:image/...;base64,` URI prefix so only raw Base64 is sent.
 */
export function normalizeKlingImageInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return trimmed.replace(/^data:image\/[^;]+;base64,/i, "").trim();
}

export function isKlingSubmitPath(path: string): boolean {
  const norm = path.trim().replace(/\/+$/, "");
  const normalized = norm.startsWith("/") ? norm : `/${norm}`;
  return (
    normalized === KLING_45_I2V_PATH ||
    normalized.startsWith("/image-to-video/kling-") ||
    normalized.startsWith("/text-to-video/kling-")
  );
}

export function isKlingPollPath(path: string): boolean {
  const norm = path.trim();
  if (!norm) return false;
  const normalized = norm.startsWith("/") ? norm : `/${norm}`;
  return normalized === KLING_POLL_PATH || normalized.startsWith("/tasks?task_ids=");
}

/**
 * Build the official Kling 4.5 Preview image-to-video / multi-image reference request.
 * IMPORTANT:
 * - Do NOT send `settings.audio` (4.5-preview has no `audio` field; native audio is ON by default).
 * - First/last frame mode (1–2 images): NEVER send `settings.aspect_ratio`.
 * - Multi-image reference mode (3–9 images): NEVER mix `first_frame`/`last_frame`; use `refer_image`
 *   with `id: "Image1".."ImageN"`, rewrite `图N`/`Image N` to `@ImageN`, and include `settings.aspect_ratio`.
 */
export function buildKlingI2VRequest(input: {
  baseUrl?: string | null;
  prompt: string;
  sourceImage: string;
  endImage?: string | null;
  referenceImages?: readonly string[];
  aspectRatio?: string | null;
  durationSec: number;
  resolution: KlingResolution;
}): { url: string; body: KlingSubmitBody } {
  const base = normalizeKlingBaseUrl(input.baseUrl);
  const rawRefs = input.referenceImages ?? [];
  if (rawRefs.length >= 3) {
    if (rawRefs.length > KLING_45_MAX_REFERENCE_IMAGES) {
      throw new Error(
        `已达到图像上限（Kling 4.5 最多支持 ${KLING_45_MAX_REFERENCE_IMAGES} 张参考图，当前已选 ${rawRefs.length} 张）`
      );
    }
    const normalizedRefs = rawRefs.map(normalizeKlingImageInput);
    if (normalizedRefs.some(url => !url)) {
      throw new Error("Kling 多图参考存在空图片输入，本次未提交");
    }
    const rewrittenPrompt = rewriteMultiRefPromptTokens(
      input.prompt,
      normalizedRefs.length,
      "kling"
    );
    const contents: KlingContentItem[] = [
      { type: "prompt", text: rewrittenPrompt },
      ...normalizedRefs.map((url, idx) => ({
        type: "refer_image" as const,
        url,
        id: `Image${idx + 1}`,
      })),
    ];
    return {
      url: `${base}${KLING_45_I2V_PATH}`,
      body: {
        contents,
        settings: {
          duration: input.durationSec,
          resolution: input.resolution,
          aspect_ratio: input.aspectRatio?.trim() || "1:1",
        },
        options: {
          watermark_info: { enabled: false },
        },
      },
    };
  }
  const firstFrame = normalizeKlingImageInput(input.sourceImage);
  const lastFrame = input.endImage ? normalizeKlingImageInput(input.endImage) : "";
  const contents: KlingContentItem[] = [
    { type: "prompt", text: input.prompt },
    { type: "first_frame", url: firstFrame },
  ];
  if (lastFrame) {
    contents.push({ type: "last_frame", url: lastFrame });
  }
  return {
    url: `${base}${KLING_45_I2V_PATH}`,
    body: {
      contents,
      settings: {
        duration: input.durationSec,
        resolution: input.resolution,
      },
      options: {
        watermark_info: { enabled: false },
      },
    },
  };
}

function klingAuthHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${ENV.klingApiKey}`,
    "Content-Type": "application/json",
  };
}

function klingSubmissionStateForHttpStatus(
  status: number
): "not_submitted" | "unknown" {
  if (status === 408 || status === 429 || status >= 500) return "unknown";
  return "not_submitted";
}

function klingSubmissionStateForCode(
  code: number
): "not_submitted" | "unknown" {
  if (code >= 1000 && code < 1400) return "not_submitted";
  return "unknown";
}

function parseJsonSafe(rawText: string): KlingResponseEnvelope {
  if (!rawText) return {};
  try {
    const parsed = JSON.parse(rawText);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as KlingResponseEnvelope)
      : {};
  } catch {
    return {};
  }
}

function extractSubmitTaskId(json: KlingResponseEnvelope): string {
  const data =
    json.data && typeof json.data === "object" && !Array.isArray(json.data)
      ? (json.data as Record<string, unknown>)
      : null;
  const candidates = [data?.id, data?.task_id, (json as Record<string, unknown>).task_id];
  for (const value of candidates) {
    if (typeof value === "string" || typeof value === "number") {
      const text = String(value).trim();
      if (text) return text;
    }
  }
  return "";
}

function extractMessage(json: KlingResponseEnvelope, fallback: string): string {
  return typeof json.message === "string" && json.message.trim()
    ? json.message.trim()
    : fallback;
}

function extractVideoUrlFromOutputs(outputs: unknown): string {
  if (!Array.isArray(outputs)) return "";
  const items = outputs.filter(
    (entry): entry is KlingTaskOutput =>
      Boolean(entry) && typeof entry === "object" && !Array.isArray(entry)
  );
  const videoItem = items.find(
    entry =>
      String(entry.type ?? "").toLowerCase() === "video" &&
      typeof entry.url === "string" &&
      entry.url.trim().length > 0
  );
  if (videoItem && typeof videoItem.url === "string") return videoItem.url.trim();
  const anyWithUrl = items.find(
    entry => typeof entry.url === "string" && entry.url.trim().length > 0
  );
  return anyWithUrl && typeof anyWithUrl.url === "string"
    ? anyWithUrl.url.trim()
    : "";
}

async function fetchWithAbort<T>(
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function submitKling45Video(
  input: {
    prompt: string;
    sourceImage: string;
    endImage?: string;
    referenceImages?: readonly string[];
    aspectRatio?: string;
    durationSec: number;
    resolution: KlingResolution;
  },
  options: { fetcher?: typeof fetch } = {}
): Promise<ShotVideoSubmitResult> {
  const hasMultiRef = Boolean(input.referenceImages && input.referenceImages.length >= 3);
  try {
    estimateShotVideoCost({
      durationSec: input.durationSec,
      motion: "low",
      priceProfile: input.resolution === "480p" ? "kling-4.5-480p" : "kling-4.5-1080p",
    });
    if (!ENV.klingApiKey.trim()) {
      throw new Error(
        "KLING_API_KEY 未配置，无法调用 Kling 4.5 Preview，本次未提交付费任务且未切换其他模型。"
      );
    }
    if (hasMultiRef) {
      const refs = input.referenceImages!;
      if (refs.length > KLING_45_MAX_REFERENCE_IMAGES) {
        throw new Error(
          `已达到图像上限（Kling 4.5 最多支持 ${KLING_45_MAX_REFERENCE_IMAGES} 张参考图，当前已选 ${refs.length} 张）`
        );
      }
      if (refs.some(img => !img.trim())) {
        throw new Error("Kling 多图参考存在空图片输入，本次未提交");
      }
    } else if (!input.sourceImage.trim()) {
      throw new Error("请先选择当前镜头首帧图片");
    }
    if (!input.prompt.trim() || input.prompt.length > KLING_MAX_PROMPT_CHARS) {
      throw new Error(
        `Kling 4.5 视频提示词须为1至${KLING_MAX_PROMPT_CHARS}个字符，请精简后提交`
      );
    }
  } catch (error) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: error instanceof Error ? error.message : "Kling 视频参数无效",
    };
  }

  const { url, body } = buildKlingI2VRequest({
    baseUrl: ENV.klingBaseUrl,
    prompt: input.prompt,
    sourceImage: input.sourceImage,
    endImage: input.endImage,
    referenceImages: input.referenceImages,
    aspectRatio: input.aspectRatio,
    durationSec: input.durationSec,
    resolution: input.resolution,
  });

  try {
    const response = await fetchWithAbort(60_000, signal =>
      guardComputeFetch(options.fetcher ?? globalThis.fetch)(url, {
        method: "POST",
        headers: klingAuthHeaders(),
        body: JSON.stringify(body),
        signal,
      })
    );
    const rawText = await response.text();
    const json = parseJsonSafe(rawText);
    if (!response.ok) {
      return {
        status: "error",
        submissionState: klingSubmissionStateForHttpStatus(response.status),
        message: extractMessage(
          json,
          rawText.trim().slice(0, 120) || `Kling 视频提交失败 HTTP ${response.status}`
        ),
        providerError: providerErrorFromBody("kling-video", json, response.status),
      };
    }
    if (typeof json.code === "number" && json.code !== 0) {
      return {
        status: "error",
        submissionState: klingSubmissionStateForCode(json.code),
        message: extractMessage(json, `Kling 视频提交失败：code ${json.code}`),
        providerError: providerErrorFromBody("kling-video", json, response.status),
      };
    }
    const taskId = extractSubmitTaskId(json);
    if (!taskId) {
      return {
        status: "error",
        submissionState: "unknown",
        message: "Kling 未返回任务编号，已停止自动重试，请核对控制台任务",
      };
    }
    return {
      status: "ok",
      taskId,
      prompt: input.prompt,
      submitUrl: url,
      submittedParameters: body as unknown as Record<string, unknown>,
    };
  } catch (error) {
    return {
      status: "error",
      submissionState:
        error instanceof ComputeAccessError ? "not_submitted" : "unknown",
      message: error instanceof Error ? error.message : "Kling 视频提交结果未知",
    };
  }
}

export async function refreshKlingVideoTask(
  taskId: string,
  options: { fetcher?: typeof fetch; baseUrl?: string; pollPath?: string } = {}
): Promise<ShotVideoTaskRefreshResult> {
  if (!ENV.klingApiKey.trim()) {
    return {
      status: "unfollowable",
      taskId,
      message: "KLING_API_KEY 未配置，无法查询 Kling 视频任务。",
    };
  }
  const baseUrl = normalizeKlingBaseUrl(options.baseUrl ?? ENV.klingBaseUrl);
  const pollPathTemplate = options.pollPath?.trim() || KLING_POLL_PATH;
  const resolvedPath = pollPathTemplate.replaceAll(
    "{taskId}",
    encodeURIComponent(taskId)
  );
  const url = `${baseUrl}${resolvedPath.startsWith("/") ? resolvedPath : `/${resolvedPath}`}`;

  try {
    const response = await fetchWithAbort(30_000, signal =>
      guardComputeFetch(options.fetcher ?? globalThis.fetch)(url, {
        method: "GET",
        headers: klingAuthHeaders(),
        signal,
      })
    );
    const rawText = await response.text();
    const json = parseJsonSafe(rawText);
    if (!response.ok) {
      return {
        status: "failed",
        taskId,
        queryFailed: true,
        message: extractMessage(json, `Kling 视频任务查询失败 HTTP ${response.status}`),
        providerError: providerErrorFromBody("kling-video", json, response.status),
      };
    }
    if (typeof json.code === "number" && json.code !== 0) {
      return {
        status: "failed",
        taskId,
        queryFailed: true,
        message: extractMessage(json, `Kling 视频任务查询失败：code ${json.code}`),
        providerError: providerErrorFromBody("kling-video", json, response.status),
      };
    }

    const rawData = json.data;
    const task: KlingTaskRecord | null = Array.isArray(rawData)
      ? ((rawData.find(
          item =>
            item &&
            typeof item === "object" &&
            String((item as KlingTaskRecord).id ?? "") === taskId
        ) as KlingTaskRecord | undefined) ??
        ((rawData[0] && typeof rawData[0] === "object"
          ? rawData[0]
          : null) as KlingTaskRecord | null))
      : rawData && typeof rawData === "object"
        ? (rawData as KlingTaskRecord)
        : null;

    if (!task) {
      return { status: "processing", taskId };
    }

    const rawStatus = String(task.status ?? "").toLowerCase();
    if (rawStatus === "succeeded" || rawStatus === "succeed" || rawStatus === "completed") {
      const videoUrl = extractVideoUrlFromOutputs(task.outputs);
      if (!videoUrl) {
        return {
          status: "failed",
          taskId,
          providerConfirmed: true,
          message: "Kling 任务已完成但未返回视频地址",
        };
      }
      return {
        status: "available",
        videoUrl,
        taskId,
      };
    }
    if (rawStatus === "failed" || rawStatus === "failure" || rawStatus === "error") {
      const taskMsg =
        typeof task.message === "string" && task.message.trim()
          ? task.message.trim()
          : "";
      return {
        status: "failed",
        taskId,
        providerConfirmed: true,
        message: taskMsg || extractMessage(json, "Kling 视频生成失败"),
        providerError: providerErrorFromBody("kling-video", json),
      };
    }
    return { status: "processing", taskId };
  } catch (error) {
    return {
      status: "timeout",
      taskId,
      message: error instanceof Error ? error.message : "Kling 视频任务查询失败",
    };
  }
}
