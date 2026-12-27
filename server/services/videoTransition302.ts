import { DEFAULT_302_BASE_URL, normalize302BaseUrl } from "./api302Base";
export { DEFAULT_302_BASE_URL };
import { q2TurboCredits } from "../../shared/videoRenderCost";
export {
  estimateViduQ2TransitionCny,
  estimateViduQ2TransitionCost,
} from "../../shared/videoRenderCost";
export type {
  ViduTransitionCostEstimate,
  ViduTransitionCnyEstimate,
} from "../../shared/videoRenderCost";
import { guardComputeFetch, ComputeAccessError } from "./computeRequestAccess";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ENV } from "../_core/env";
import { probeVideoFileMetadata } from "./videoConform";
import { estimateShotVideoCost } from "../../shared/shotDirector";
import { rewriteMultiRefPromptTokens } from "../../shared/videoModelCapabilities";
import {
  ossConfigFromEnv,
  publicReferenceKey,
  putPublicReference,
} from "./publicReferenceHost";
import type { ShotVideoSubmitResult } from "./videoGen";

type Fetcher = typeof fetch;

const UPLOAD_PATH = "/302/upload-file";
const VIDU_UPLOAD_CREATE_PATH = "/vidu/tools/v2/files/uploads";
const VIDU_UPLOAD_FINISH_PATH =
  "/vidu/tools/v2/files/uploads/{resourceId}/finish";
const VIDU_SUBMIT_PATH = "/vidu/ent/v2/start-end2video";
const VIDU_FETCH_PATH = "/vidu/ent/v2/tasks/{taskId}/creations";
const DIRECT_VIDU_SUBMIT_PATH = "/ent/v2/start-end2video";
const DIRECT_VIDU_FETCH_PATH = "/ent/v2/tasks/{taskId}/creations";
export const WAN_TRANSITION_SUBMIT_PATH = "/302/submit/wan-2.2-i2v-fast";
export const WAN_TRANSITION_FETCH_PATH = "/302/task/{taskId}/fetch";
export const VIDEO_V2_CREATE_PATH = "/302/v2/video/create";
export const VIDEO_V2_FETCH_PATH = "/302/v2/video/fetch/{taskId}";
export const WAVESPEED_VIDU_START_END_PATH =
  "/ws/api/v3/vidu/start-end-to-video-q2-turbo";
export const WAVESPEED_VIDU_I2V_PATH =
  "/ws/api/v3/vidu/image-to-video-q2-turbo";
export const WAVESPEED_VIDU_REF2VIDEO_PATH =
  "/ws/api/v3/vidu/reference-to-video-q2";
export const WAVESPEED_POLL_PATH = "/ws/api/v3/predictions/{taskId}/result";
export const VIDU_Q2_MAX_REFERENCE_IMAGES = 7;

export const ALIYUN_WAN_VIDEO_SYNTHESIS_PATH =
  "/aliyun/api/v1/services/aigc/video-generation/video-synthesis";
export const ALIYUN_WAN_TASK_POLL_PATH = "/aliyun/api/v1/tasks/{taskId}";
export const WAN_27_MAX_REFERENCE_IMAGES = 5;

export type ViduQ2Resolution = "540p" | "720p" | "1080p";

export type ViduTransitionSpec = {
  prompt: string;
  firstImageUrl: string;
  lastImageUrl: string;
  durationSec: number;
  resolution: ViduQ2Resolution;
  model?: "viduq2-turbo";
  movementAmplitude?: "auto" | "small" | "medium" | "large";
};

export type ViduTransitionRefreshResult =
  | { status: "available"; taskId: string; videoUrl: string }
  | { status: "processing"; taskId: string }
  | {
      status: "retryable";
      taskId: string;
      message: string;
      providerCode?: string;
    }
  | {
      status: "task_failed";
      cancelled?: true;
      taskId: string;
      message: string;
      providerCode?: string;
    }
  | {
      status: "query_error";
      taskId: string;
      message: string;
      providerCode?: string;
    }
  | { status: "timed_out"; taskId: string; message: string };

export type ViduSubmissionState = "not_submitted" | "unknown";

export class ViduSubmissionError extends Error {
  readonly submissionState: ViduSubmissionState;

  constructor(message: string, submissionState: ViduSubmissionState) {
    super(message);
    this.name = "ViduSubmissionError";
    this.submissionState = submissionState;
  }
}

function normalizedBaseUrl() {
  return normalize302BaseUrl(ENV.api302BaseUrl);
}

function endpoint(pathname: string) {
  return new URL(pathname.replace(/^\/+/, ""), `${normalizedBaseUrl()}/`);
}

function bearerHeaders(contentType?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${ENV.api302Key}`,
  };
  if (contentType) headers["Content-Type"] = contentType;
  return headers;
}

function requireApiKey() {
  if (!ENV.api302Key) {
    throw new Error("API302_KEY 未配置，无法调用 302 视频接口");
  }
}

export function hasDirectViduConfig(): boolean {
  return Boolean(ENV.viduApiKey.trim());
}

function directViduBaseUrl() {
  return (ENV.viduBaseUrl || "https://api.vidu.cn").replace(/\/+$/, "");
}

function directViduHeaders(contentType?: string): Record<string, string> {
  const apiKey = ENV.viduApiKey.trim();
  if (!apiKey) {
    throw new Error("VIDU_API_KEY 未配置，无法直连 Vidu 官方接口");
  }
  const headers: Record<string, string> = {
    Authorization: `Token ${apiKey}`,
  };
  if (contentType) headers["Content-Type"] = contentType;
  return headers;
}

function jsonRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function failureMessage(value: unknown, fallback: string) {
  const record = jsonRecord(value);
  const nestedErr = jsonRecord(record.error);
  for (const candidate of [
    nestedErr.message_cn,
    nestedErr.message,
    nestedErr.detail,
    record.message_cn,
    record.message,
    record.description,
    record.err_msg,
    record.detail,
    record.error,
  ]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return fallback;
}

function providerCode(value: unknown) {
  const code = jsonRecord(value).err_code;
  if (typeof code === "string" || typeof code === "number") {
    const normalized = String(code).trim();
    return normalized || undefined;
  }
  return undefined;
}

function viduTaskFailure(record: Record<string, unknown>) {
  const code = providerCode(record);
  if (code === "AuditSubmitIllegal") {
    const blocked = Array.isArray(record.blocked_resources) ? record.blocked_resources.map(jsonRecord) : [];
    const pictures = blocked.flatMap(resource => resource.content_type === "image" &&
      typeof resource.index === "number" && Number.isSafeInteger(resource.index) && resource.index >= 0
      ? [resource.index + 1] : []);
    const subject = pictures.length ? `第 ${[...new Set(pictures)].join("、")} 张输入图` : "提交内容";
    return `${subject}未通过 Vidu 审核（${code}）`;
  }
  const fallback = code && /^[A-Za-z0-9_.-]{1,80}$/u.test(code)
    ? `Vidu 视频生成失败（${code}）` : "Vidu 未提供具体失败原因";
  return failureMessage(record, fallback);
}

function requestDeadline(timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  };
}

function providerErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  const cause = error.cause ? String(error.cause).trim() : "";
  return cause ? `${error.message}（${cause}）` : error.message;
}

function isRequestAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

class UploadTransportError extends Error {}

/**
 * Vidu 的图片上传不会创建付费视频任务，可以在网关瞬时断连时补一次。
 * 每次都重建 deadline，避免第一次失败后沿用已 abort 的 signal。
 */
async function runUploadRequest<T>(input: {
  stage: string;
  timeoutMs: number;
  request: (signal: AbortSignal) => Promise<T>;
}): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const deadline = requestDeadline(input.timeoutMs);
    try {
      return await input.request(deadline.signal);
    } catch (error) {
      lastError = error;
      if (attempt > 0 || isRequestAbort(error)) break;
    } finally {
      deadline.clear();
    }
  }
  throw new UploadTransportError(
    `${input.stage}：${providerErrorMessage(lastError, "网络请求失败")}`
  );
}

function temporarySiblingPath(outputPath: string) {
  const extension = path.extname(outputPath) || ".tmp";
  const stem = path.basename(outputPath, path.extname(outputPath));
  return path.join(
    path.dirname(outputPath),
    `.${stem}.${process.pid}.${randomUUID()}.part${extension}`
  );
}

export function buildViduTransitionBody(input: ViduTransitionSpec) {
  q2TurboCredits(input.durationSec, input.resolution);
  if (!input.firstImageUrl.trim() || !input.lastImageUrl.trim()) {
    throw new Error("首帧和尾帧 URL 都不能为空");
  }
  const prompt = input.prompt.trim();
  if (prompt.length > 5_000) {
    throw new Error("Vidu 提示词不能超过 5000 个字符");
  }
  return {
    model: input.model ?? "viduq2-turbo",
    images: [input.firstImageUrl, input.lastImageUrl],
    prompt,
    duration: input.durationSec,
    resolution: input.resolution,
    movement_amplitude: input.movementAmplitude ?? "auto",
  };
}

export function viduSubmissionStateForHttpStatus(
  status: number
): ViduSubmissionState {
  return status === 408 || status === 429 || status >= 500
    ? "unknown"
    : "not_submitted";
}

export async function uploadFileTo302(
  input: { fileName: string; bytes: Uint8Array; contentType: string },
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
) {
  requireApiKey();
  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const copy = new Uint8Array(input.bytes.byteLength);
  copy.set(input.bytes);
  const form = new FormData();
  form.append(
    "file",
    new Blob([copy.buffer as ArrayBuffer], { type: input.contentType }),
    input.fileName
  );
  const deadline = requestDeadline(options.timeoutMs ?? 30_000);
  const retryDelaysMs = [600, 1200];
  try {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      const response = await fetcher(endpoint(UPLOAD_PATH).toString(), {
        method: "POST",
        headers: bearerHeaders(),
        body: form,
        signal: deadline.signal,
      });
      const json = await response.json().catch(() => ({}));
      if (response.ok) {
        const url = jsonRecord(json).data;
        if (typeof url !== "string" || !url.trim()) {
          throw new Error("302 图片上传成功，但没有返回可用 URL");
        }
        return url.trim();
      }
      lastError = new Error(
        failureMessage(json, `302 图片上传失败 HTTP ${response.status}`)
      );
      if (![502, 503, 504].includes(response.status) || attempt === retryDelaysMs.length) {
        throw lastError;
      }
      await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt]));
    }
    throw lastError ?? new Error("302 图片上传失败");
  } finally {
    deadline.clear();
  }
}

function uploadRecord(value: unknown) {
  const record = jsonRecord(value);
  return record.data && typeof record.data === "object"
    ? jsonRecord(record.data)
    : record;
}

export async function uploadFileToVidu(
  input: { bytes: Uint8Array; contentType: string },
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
) {
  requireApiKey();
  if (
    input.bytes.byteLength <= 0 ||
    input.bytes.byteLength >= 10 * 1024 * 1024
  ) {
    throw new Error("Vidu 上传图片必须大于 0 且小于 10MB");
  }
  if (!["image/png", "image/jpeg", "image/webp"].includes(input.contentType)) {
    throw new Error("Vidu 上传只支持 PNG、JPEG 或 WEBP");
  }

  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const timeoutMs = options.timeoutMs ?? 60_000;
  const fallbackUpload = async (
    primaryMessage: string,
    allowInlineFallback: boolean
  ) => {
    const extension =
      input.contentType === "image/jpeg"
        ? "jpg"
        : input.contentType === "image/webp"
          ? "webp"
          : "png";
    try {
      return await uploadFileTo302(
        {
          fileName: `vidu-frame.${extension}`,
          bytes: input.bytes,
          contentType: input.contentType,
        },
        { fetcher, timeoutMs }
      );
    } catch (fallbackError) {
      if (allowInlineFallback && !(fallbackError instanceof ComputeAccessError)) {
        return `data:${input.contentType};base64,${Buffer.from(input.bytes).toString("base64")}`;
      }
      throw new Error(
        `${primaryMessage}；备用通用上传失败：${providerErrorMessage(
          fallbackError,
          "网络请求失败"
        )}`
      );
    }
  };
  let createResponse: Response;
  let createJson: unknown;
  try {
    ({ response: createResponse, json: createJson } = await runUploadRequest({
      stage: "Vidu 创建图片上传会话失败",
      timeoutMs,
      request: async signal => {
        const response = await fetcher(
          endpoint(VIDU_UPLOAD_CREATE_PATH).toString(),
          {
            method: "POST",
            headers: bearerHeaders("application/json"),
            body: JSON.stringify({ scene: "vidu" }),
            signal,
          }
        );
        const json = await response.json().catch(() => ({}));
        return { response, json };
      },
    }));
  } catch (error) {
    if (!(error instanceof UploadTransportError)) throw error;
    return await fallbackUpload(
      providerErrorMessage(error, "Vidu 图片上传失败"),
      false
    );
  }
  if (!createResponse.ok) {
    const msg = failureMessage(
      createJson,
      `Vidu 创建图片上传会话失败 HTTP ${createResponse.status}`
    );
    if ([404, 405, 501, 502, 503, 504].includes(createResponse.status)) {
      return await fallbackUpload(msg, true);
    }
    throw new Error(msg);
  }

  const session = uploadRecord(createJson);
  const resourceId =
    typeof session.id === "string" || typeof session.id === "number"
      ? String(session.id).trim()
      : "";
  const putUrl =
    typeof session.put_url === "string" ? session.put_url.trim() : "";
  if (!resourceId || !putUrl) {
    throw new Error("Vidu 创建图片上传会话成功，但缺少 id 或 put_url");
  }
  let parsedPutUrl: URL;
  try {
    parsedPutUrl = new URL(putUrl);
  } catch {
    throw new Error("Vidu 返回了无效的图片上传地址");
  }
  if (parsedPutUrl.protocol !== "https:") {
    throw new Error("Vidu 图片上传地址必须使用 HTTPS");
  }

  let uploadResponse: Response;
  uploadResponse = await runUploadRequest({
    stage: "Vidu 图片二进制上传失败",
    timeoutMs,
    request: async signal => {
      const copy = new Uint8Array(input.bytes.byteLength);
      copy.set(input.bytes);
      return fetcher(putUrl, {
        method: "PUT",
        headers: { "Content-Type": input.contentType },
        body: copy,
        signal,
      });
    },
  });
  if (!uploadResponse.ok) {
    throw new Error(`Vidu 图片二进制上传失败 HTTP ${uploadResponse.status}`);
  }
  const etag = uploadResponse.headers.get("etag")?.trim() ?? "";
  if (!etag) throw new Error("Vidu 图片上传成功，但响应缺少 ETag");

  let finishResponse: Response;
  let finishJson: unknown;
  ({ response: finishResponse, json: finishJson } = await runUploadRequest({
    stage: "Vidu 完成图片上传失败",
    timeoutMs,
    request: async signal => {
      const response = await fetcher(
        endpoint(
          VIDU_UPLOAD_FINISH_PATH.replace(
            "{resourceId}",
            encodeURIComponent(resourceId)
          )
        ).toString(),
        {
          method: "PUT",
          headers: bearerHeaders("application/json"),
          body: JSON.stringify({ etag }),
          signal,
        }
      );
      const json = await response.json().catch(() => ({}));
      return { response, json };
    },
  }));
  if (!finishResponse.ok) {
    throw new Error(
      failureMessage(
        finishJson,
        `Vidu 完成图片上传失败 HTTP ${finishResponse.status}`
      )
    );
  }
  const uri = uploadRecord(finishJson).uri;
  let parsedUri: URL | undefined;
  try {
    parsedUri = typeof uri === "string" ? new URL(uri.trim()) : undefined;
  } catch {
    parsedUri = undefined;
  }
  if (
    !parsedUri ||
    parsedUri.protocol !== "ssupload:" ||
    !parsedUri.searchParams.get("id")?.trim()
  ) {
    throw new Error("Vidu 完成图片上传成功，但没有返回 ssupload URI");
  }
  return String(uri).trim();
}

async function submitViduJsonTransition(input: {
  spec: ViduTransitionSpec;
  targetUrl: string;
  headers: Record<string, string>;
  options?: { fetcher?: Fetcher; timeoutMs?: number };
}) {
  const fetcher = guardComputeFetch(
    (input.options?.fetcher ?? globalThis.fetch) as Fetcher
  );
  const body = buildViduTransitionBody(input.spec);
  let response: Response;
  let json: unknown;
  let rawText = "";
  const deadline = requestDeadline(input.options?.timeoutMs ?? 45_000);
  try {
    response = await fetcher(input.targetUrl, {
      method: "POST",
      headers: input.headers,
      body: JSON.stringify(body),
      signal: deadline.signal,
    });
    rawText = await response.text();
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
  } catch (error) {
    throw new ViduSubmissionError(
      providerErrorMessage(error, "Vidu 提交请求失败"),
      error instanceof ComputeAccessError ? "not_submitted" : "unknown"
    );
  } finally {
    deadline.clear();
  }
  if (!response.ok) {
    const trimmedText = rawText.trim().slice(0, 120);
    throw new ViduSubmissionError(
      failureMessage(
        json,
        trimmedText || `Vidu 提交失败 HTTP ${response.status}`
      ),
      viduSubmissionStateForHttpStatus(response.status)
    );
  }
  const taskId = jsonRecord(json).task_id;
  const normalizedTaskId =
    typeof taskId === "string" || typeof taskId === "number"
      ? String(taskId).trim()
      : "";
  if (!normalizedTaskId) {
    throw new ViduSubmissionError(
      "Vidu 已响应但没有返回 task_id，为避免重复扣费已禁止自动重提",
      "unknown"
    );
  }
  return {
    taskId: normalizedTaskId,
    submitUrl: input.targetUrl,
    submittedParameters: body,
  };
}

export async function submitViduTransition(
  input: ViduTransitionSpec,
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
) {
  requireApiKey();
  return submitViduJsonTransition({
    spec: input,
    targetUrl: endpoint(VIDU_SUBMIT_PATH).toString(),
    headers: bearerHeaders("application/json"),
    options,
  });
}

export async function submitDirectViduTransition(
  input: ViduTransitionSpec,
  options: { fetcher?: Fetcher; timeoutMs?: number; baseUrl?: string } = {}
) {
  const baseUrl = (options.baseUrl?.trim() || directViduBaseUrl()).replace(
    /\/+$/,
    ""
  );
  const targetUrl = new URL(
    DIRECT_VIDU_SUBMIT_PATH.replace(/^\/+/, ""),
    `${baseUrl}/`
  ).toString();
  return submitViduJsonTransition({
    spec: input,
    targetUrl,
    headers: directViduHeaders("application/json"),
    options,
  });
}

async function fetchViduCreationsRefresh(input: {
  taskId: string;
  baseUrl: string;
  pollPath: string;
  headers: Record<string, string>;
  options?: { fetcher?: Fetcher; timeoutMs?: number };
}): Promise<ViduTransitionRefreshResult> {
  const fetcher = guardComputeFetch(
    (input.options?.fetcher ?? globalThis.fetch) as Fetcher
  );
  const url = new URL(
    input.pollPath
      .replace("{taskId}", encodeURIComponent(input.taskId))
      .replace(/^\/+/, ""),
    `${input.baseUrl}/`
  );
  const deadline = requestDeadline(input.options?.timeoutMs ?? 20_000);
  let response: Response;
  let json: unknown;
  try {
    response = await fetcher(url.toString(), {
      method: "GET",
      headers: input.headers,
      signal: deadline.signal,
    });
    json = await response.json();
  } catch (error) {
    return {
      status: "retryable",
      taskId: input.taskId,
      message: error instanceof Error ? error.message : "Vidu 任务查询请求失败",
    };
  } finally {
    deadline.clear();
  }
  if (!response.ok) {
    const retryable =
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500;
    return {
      status: retryable ? "retryable" : "query_error",
      taskId: input.taskId,
      message: failureMessage(
        json,
        `Vidu 任务查询失败 HTTP ${response.status}`
      ),
      providerCode: providerCode(json),
    };
  }
  const record = jsonRecord(json);
  const creations = Array.isArray(record.creations) ? record.creations : [];
  for (const creation of creations) {
    const videoUrl = jsonRecord(creation).url;
    if (typeof videoUrl === "string" && videoUrl.trim()) {
      return {
        status: "available",
        taskId: input.taskId,
        videoUrl: videoUrl.trim(),
      };
    }
  }
  const state =
    typeof record.state === "string" ? record.state.toLowerCase() : "";
  if (["failed", "failure", "error", "cancelled", "canceled"].includes(state)) {
    return {
      status: "task_failed",
      ...(["cancelled", "canceled"].includes(state)
        ? { cancelled: true as const }
        : {}),
      taskId: input.taskId,
      message: ["cancelled", "canceled"].includes(state)
        ? failureMessage(json, "Vidu 任务已取消")
        : viduTaskFailure(record),
      providerCode: providerCode(json),
    };
  }
  if (state === "success") {
    return {
      status: "query_error",
      taskId: input.taskId,
      message: "Vidu 任务显示成功，但没有返回视频 URL",
      providerCode: providerCode(json),
    };
  }
  return { status: "processing", taskId: input.taskId };
}

export async function refreshViduTransition(
  taskId: string,
  options: { fetcher?: Fetcher; timeoutMs?: number; baseUrl?: string; pollPath?: string } = {}
): Promise<ViduTransitionRefreshResult> {
  requireApiKey();
  const baseUrl = normalize302BaseUrl(options.baseUrl);
  const pollPath = (options.pollPath?.trim() || VIDU_FETCH_PATH).replace(/\/+$/, "") || VIDU_FETCH_PATH;
  return fetchViduCreationsRefresh({
    taskId,
    baseUrl,
    pollPath,
    headers: bearerHeaders(),
    options,
  });
}

export async function refreshDirectViduTransition(
  taskId: string,
  options: { fetcher?: Fetcher; timeoutMs?: number; baseUrl?: string; pollPath?: string } = {}
): Promise<ViduTransitionRefreshResult> {
  const baseUrl = (options.baseUrl?.trim() || directViduBaseUrl()).replace(/\/+$/, "");
  const pollPath =
    (options.pollPath?.trim() || DIRECT_VIDU_FETCH_PATH).replace(/\/+$/, "") ||
    DIRECT_VIDU_FETCH_PATH;
  return fetchViduCreationsRefresh({
    taskId,
    baseUrl,
    pollPath,
    headers: directViduHeaders(),
    options,
  });
}

async function pollUntilViduSettled(
  taskId: string,
  refresh: (taskId: string) => Promise<ViduTransitionRefreshResult>,
  options: {
    pollMs?: number;
    timeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {}
) {
  const startedAt = Date.now();
  const pollMs = options.pollMs ?? 3_000;
  const timeoutMs = options.timeoutMs ?? 300_000;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  while (Date.now() - startedAt < timeoutMs) {
    const result = await refresh(taskId);
    if (result.status !== "processing" && result.status !== "retryable") {
      return result;
    }
    await sleep(pollMs);
  }
  return {
    status: "timed_out" as const,
    taskId,
    message: "Vidu 视频生成等待超时；任务可能仍在运行，禁止自动重提",
  };
}

export async function waitForViduTransition(
  taskId: string,
  options: {
    fetcher?: Fetcher;
    pollMs?: number;
    timeoutMs?: number;
    requestTimeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {}
) {
  return pollUntilViduSettled(
    taskId,
    id =>
      refreshViduTransition(id, {
        fetcher: options.fetcher,
        timeoutMs: options.requestTimeoutMs,
      }),
    options
  );
}

export async function waitForDirectViduTransition(
  taskId: string,
  options: {
    fetcher?: Fetcher;
    pollMs?: number;
    timeoutMs?: number;
    requestTimeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {}
) {
  return pollUntilViduSettled(
    taskId,
    id =>
      refreshDirectViduTransition(id, {
        fetcher: options.fetcher,
        timeoutMs: options.requestTimeoutMs,
      }),
    options
  );
}

export function buildWanTransitionBody(input: ViduTransitionSpec) {
  if (!input.firstImageUrl.trim() || !input.lastImageUrl.trim()) {
    throw new Error("首帧和尾帧 URL 都不能为空");
  }
  const prompt = input.prompt.trim().slice(0, 2_000);
  if (!prompt) {
    throw new Error("视频提示词不能为空");
  }
  const fps = input.durationSec <= 6 ? 20 : 12;
  const numFrames = Math.max(81, Math.min(121, Math.round(input.durationSec * fps + 1)));
  return {
    image: input.firstImageUrl,
    last_image: input.lastImageUrl,
    prompt,
    resolution: input.resolution === "720p" ? "720p" : "480p",
    frames_per_second: fps,
    num_frames: numFrames,
    interpolate_output: false,
  };
}

export async function submitWanTransitionVideo(
  input: ViduTransitionSpec,
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
) {
  requireApiKey();
  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const body = buildWanTransitionBody(input);
  let response: Response;
  let json: unknown;
  let rawText = "";
  const deadline = requestDeadline(options.timeoutMs ?? 60_000);
  try {
    response = await fetcher(endpoint(WAN_TRANSITION_SUBMIT_PATH).toString(), {
      method: "POST",
      headers: bearerHeaders("application/json"),
      body: JSON.stringify(body),
      signal: deadline.signal,
    });
    rawText = await response.text();
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
  } catch (error) {
    throw new ViduSubmissionError(
      providerErrorMessage(error, "Wan 2.2 提交请求失败"),
      error instanceof ComputeAccessError ? "not_submitted" : "unknown"
    );
  } finally {
    deadline.clear();
  }
  if (!response.ok) {
    const trimmedText = rawText.trim().slice(0, 120);
    throw new ViduSubmissionError(
      failureMessage(
        json,
        trimmedText || `Wan 2.2 提交失败 HTTP ${response.status}`
      ),
      viduSubmissionStateForHttpStatus(response.status)
    );
  }
  const top = jsonRecord(json);
  const data = jsonRecord(top.data);
  const prediction = jsonRecord(top.prediction ?? data.prediction);
  const rawId =
    top.task_id ??
    top.id ??
    top.taskId ??
    data.task_id ??
    data.id ??
    prediction.id;
  const normalizedTaskId =
    typeof rawId === "string" || typeof rawId === "number"
      ? String(rawId).trim()
      : "";
  if (!normalizedTaskId) {
    throw new ViduSubmissionError(
      "Wan 2.2 已响应但没有返回 task_id，为避免重复扣费已禁止自动重提",
      "unknown"
    );
  }
  return {
    taskId: normalizedTaskId,
    submitUrl: endpoint(WAN_TRANSITION_SUBMIT_PATH).toString(),
    submittedParameters: body,
  };
}

export async function refreshWanTransition(
  taskId: string,
  options: { fetcher?: Fetcher; timeoutMs?: number; baseUrl?: string; pollPath?: string } = {}
): Promise<ViduTransitionRefreshResult> {
  requireApiKey();
  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const baseUrl = (options.baseUrl?.trim() || normalizedBaseUrl()).replace(/\/+$/, "");
  const pollPath =
    (options.pollPath?.trim() || WAN_TRANSITION_FETCH_PATH).replace(/\/+$/, "") ||
    WAN_TRANSITION_FETCH_PATH;
  const url = new URL(
    pollPath.replace("{taskId}", encodeURIComponent(taskId)).replace(/^\/+/, ""),
    `${baseUrl}/`
  );
  const deadline = requestDeadline(options.timeoutMs ?? 20_000);
  let response: Response;
  let json: unknown;
  try {
    response = await fetcher(url.toString(), {
      method: "GET",
      headers: bearerHeaders(),
      signal: deadline.signal,
    });
    const rawText =
      typeof response.text === "function"
        ? await response.text()
        : JSON.stringify((await response.json?.()) ?? {});
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
  } catch (error) {
    return {
      status: "retryable",
      taskId,
      message: error instanceof Error ? error.message : "Wan 2.2 任务查询请求失败",
    };
  } finally {
    deadline.clear();
  }
  if (!response.ok) {
    const retryable =
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500;
    return {
      status: retryable ? "retryable" : "query_error",
      taskId,
      message: failureMessage(
        json,
        `Wan 2.2 任务查询失败 HTTP ${response.status}`
      ),
      providerCode: providerCode(json),
    };
  }
  const top = jsonRecord(json);
  const data = jsonRecord(top.data);
  const body = Object.keys(data).length > 0 ? data : top;
  const state = String(body.status ?? body.state ?? "").toLowerCase();
  if (["failed", "failure", "error", "canceled", "cancelled", "expired"].includes(state)) {
    return {
      status: "task_failed",
      ...(/cancel/.test(state) ? { cancelled: true as const } : {}),
      taskId,
      message: failureMessage(json, `Wan 2.2 任务失败（${state}）`),
      providerCode: providerCode(json),
    };
  }
  if (["success", "succeeded", "completed"].includes(state)) {
    const output = body.output;
    const rawUrl = Array.isArray(output) ? output[0] : output;
    if (typeof rawUrl === "string" && /^https?:\/\//i.test(rawUrl.trim())) {
      return { status: "available", taskId, videoUrl: rawUrl.trim() };
    }
    return {
      status: "query_error",
      taskId,
      message: "Wan 2.2 任务显示成功，但缺少视频链接",
      providerCode: providerCode(json),
    };
  }
  return { status: "processing", taskId };
}

export async function waitForWanTransition(
  taskId: string,
  options: {
    fetcher?: Fetcher;
    pollMs?: number;
    timeoutMs?: number;
    requestTimeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {}
) {
  const startedAt = Date.now();
  const pollMs = options.pollMs ?? 3_000;
  const timeoutMs = options.timeoutMs ?? 300_000;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  while (Date.now() - startedAt < timeoutMs) {
    const result = await refreshWanTransition(taskId, {
      fetcher: options.fetcher,
      timeoutMs: options.requestTimeoutMs,
    });
    if (result.status !== "processing" && result.status !== "retryable") {
      return result;
    }
    await sleep(pollMs);
  }
  return {
    status: "timed_out" as const,
    taskId,
    message: "Wan 2.2 视频生成等待超时；任务可能仍在运行，禁止自动重提",
  };
}

export type Unified302V2Model =
  | "viduq2-turbo"
  | "wan2.7-i2v"
  | "doubao-seedance-2.0-fast";

export function build302V2VideoBody(
  input: ViduTransitionSpec & { v2Model: Unified302V2Model }
) {
  if (!input.firstImageUrl.trim() || !input.lastImageUrl.trim()) {
    throw new Error("首帧和尾帧 URL 都不能为空");
  }
  const prompt = input.prompt.trim().slice(0, 2_000);
  if (!prompt) {
    throw new Error("视频提示词不能为空");
  }
  return {
    model: input.v2Model,
    prompt,
    image: input.firstImageUrl,
    end_image: input.lastImageUrl,
    duration: input.durationSec,
    resolution: input.resolution,
    aspect_ratio: "1:1",
  };
}

async function uploadDataUrlIfNeeded(
  rawUrl: string,
  prefix: string,
  label: string,
  fetcher?: Fetcher
): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  if (!rawUrl.startsWith("data:")) return { ok: true, url: rawUrl };
  const ossConfig = ossConfigFromEnv();
  if (!ossConfig) return { ok: true, url: rawUrl };
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(rawUrl);
  if (!match) {
    return { ok: false, message: `${label}图片编码格式无效，本次未提交付费任务` };
  }
  const contentType = match[1];
  const ext =
    contentType === "image/jpeg"
      ? "jpg"
      : contentType === "image/webp"
        ? "webp"
        : "png";
  const bytes = Buffer.from(match[2], "base64");
  try {
    const publicUrl = await putPublicReference({
      key: publicReferenceKey(`${prefix}.${ext}`, bytes),
      bytes,
      contentType,
      config: ossConfig,
      fetcher,
    });
    if (!publicUrl || !/^https:\/\//i.test(publicUrl)) {
      return { ok: false, message: `OSS 上传${label}未返回公网地址，本次未提交付费任务` };
    }
    return { ok: true, url: publicUrl };
  } catch (error) {
    return {
      ok: false,
      message: providerErrorMessage(error, `OSS 上传${label}失败，本次未提交付费任务`),
    };
  }
}

export async function submit302V2SingleVideo(
  input: {
    prompt: string;
    sourceImage: string;
    endImage?: string;
    durationSec: number;
    resolution?: ViduQ2Resolution;
    v2Model?: Unified302V2Model;
  },
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
): Promise<ShotVideoSubmitResult> {
  if (!ENV.api302Key) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: "API302_KEY 未配置，无法调用 302 视频接口",
    };
  }
  const prompt = input.prompt.trim();
  const sourceImage = input.sourceImage.trim();
  const endImage = input.endImage?.trim() || "";
  try {
    estimateShotVideoCost({
      durationSec: input.durationSec,
      motion: "low",
      priceProfile: input.v2Model === "viduq2-turbo" ? "vidu-economy" : "wan-2.7",
    });
    if (!sourceImage) throw new Error("请先选择当前镜头图片");
    if (!prompt || prompt.length > 2000) {
      throw new Error("视频要求须为1至2000个字符，请精简后提交");
    }
  } catch (error) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: error instanceof Error ? error.message : "302 V2 视频参数无效",
    };
  }

  const uploadedStart = await uploadDataUrlIfNeeded(sourceImage, "shot-i2v", "首帧", options.fetcher);
  if (!uploadedStart.ok) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: uploadedStart.message,
    };
  }
  const imageUrl = uploadedStart.url;

  let endImageUrl: string | undefined;
  if (endImage) {
    const uploadedEnd = await uploadDataUrlIfNeeded(endImage, "shot-i2v-end", "尾帧", options.fetcher);
    if (!uploadedEnd.ok) {
      return {
        status: "error",
        submissionState: "not_submitted",
        message: uploadedEnd.message,
      };
    }
    endImageUrl = uploadedEnd.url;
  }

  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const body = {
    model: input.v2Model ?? "wan2.7-i2v",
    prompt,
    image: imageUrl,
    ...(endImageUrl ? { end_image: endImageUrl } : {}),
    duration: input.durationSec,
    resolution: input.resolution ?? "720p",
    aspect_ratio: "1:1",
  };
  const submitUrl = endpoint(VIDEO_V2_CREATE_PATH).toString();
  const deadline = requestDeadline(options.timeoutMs ?? 60_000);
  try {
    const response = await fetcher(submitUrl, {
      method: "POST",
      headers: bearerHeaders("application/json"),
      body: JSON.stringify(body),
      signal: deadline.signal,
    });
    const rawText =
      typeof response.text === "function"
        ? await response.text()
        : JSON.stringify((await response.json?.()) ?? {});
    let json: unknown = {};
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
    if (!response.ok) {
      return {
        status: "error",
        submissionState: viduSubmissionStateForHttpStatus(response.status),
        message: failureMessage(
          json,
          rawText.trim().slice(0, 120) || `302 V2 视频提交失败 HTTP ${response.status}`
        ),
      };
    }
    const top = jsonRecord(json);
    const data = jsonRecord(top.data);
    const prediction = jsonRecord(top.prediction ?? data.prediction);
    const rawId =
      top.task_id ??
      top.id ??
      top.taskId ??
      data.task_id ??
      data.id ??
      data.taskId ??
      prediction.id;
    const taskId =
      typeof rawId === "string" || typeof rawId === "number"
        ? String(rawId).trim()
        : "";
    if (!taskId) {
      return {
        status: "error",
        submissionState: "unknown",
        message: "302 V2 已响应但没有返回 task_id，为避免重复扣费已禁止自动重提",
      };
    }
    return {
      status: "ok",
      taskId,
      prompt: input.prompt,
      submitUrl,
      submittedParameters: body,
    };
  } catch (error) {
    return {
      status: "error",
      submissionState: error instanceof ComputeAccessError ? "not_submitted" : "unknown",
      message: providerErrorMessage(error, "302 V2 视频提交请求失败"),
    };
  } finally {
    deadline.clear();
  }
}

export async function submit302V2TransitionVideo(
  input: ViduTransitionSpec & { v2Model: Unified302V2Model },
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
) {
  requireApiKey();
  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const body = build302V2VideoBody(input);
  let response: Response;
  let json: unknown;
  let rawText = "";
  const deadline = requestDeadline(options.timeoutMs ?? 60_000);
  try {
    response = await fetcher(endpoint(VIDEO_V2_CREATE_PATH).toString(), {
      method: "POST",
      headers: bearerHeaders("application/json"),
      body: JSON.stringify(body),
      signal: deadline.signal,
    });
    rawText = await response.text();
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
  } catch (error) {
    throw new ViduSubmissionError(
      providerErrorMessage(error, "302 V2 视频提交请求失败"),
      error instanceof ComputeAccessError ? "not_submitted" : "unknown"
    );
  } finally {
    deadline.clear();
  }
  if (!response.ok) {
    const trimmedText = rawText.trim().slice(0, 120);
    const rawErrorMessage = failureMessage(
      json,
      trimmedText || `302 V2 视频提交失败 HTTP ${response.status}`
    );
    const isViduChannelUnavailable =
      input.v2Model.startsWith("vidu") &&
      ((response.status === 404 && /\/vidu\/ent\/v2\//i.test(rawErrorMessage)) ||
        response.status === 503 ||
        /No available channels currently|-10008/i.test(rawErrorMessage));
    const errorMessage = isViduChannelUnavailable
      ? "302.ai 的 Vidu 通道当前不可用（返回 404 / 无可用通道，属 302 服务端故障，未扣费）。可改选 Wan 2.7 首尾帧，或在 .env 配置 VIDU_API_KEY 直连 Vidu 官方接口。"
      : rawErrorMessage;
    const submissionState =
      isViduChannelUnavailable ||
      /dash-api\.302\.ai\/gpt\/api\/upload\/|\/gpt\/api\/upload\//i.test(
        rawErrorMessage
      )
        ? "not_submitted"
        : viduSubmissionStateForHttpStatus(response.status);
    throw new ViduSubmissionError(errorMessage, submissionState);
  }
  const top = jsonRecord(json);
  const data = jsonRecord(top.data);
  const prediction = jsonRecord(top.prediction ?? data.prediction);
  const rawId =
    top.task_id ??
    top.id ??
    top.taskId ??
    data.task_id ??
    data.id ??
    data.taskId ??
    prediction.id;
  const normalizedTaskId =
    typeof rawId === "string" || typeof rawId === "number"
      ? String(rawId).trim()
      : "";
  if (!normalizedTaskId) {
    throw new ViduSubmissionError(
      "302 V2 已响应但没有返回 task_id，为避免重复扣费已禁止自动重提",
      "unknown"
    );
  }
  return {
    taskId: normalizedTaskId,
    submitUrl: endpoint(VIDEO_V2_CREATE_PATH).toString(),
    submittedParameters: body,
  };
}

function extract302V2VideoUrl(
  body: Record<string, unknown>,
  top: Record<string, unknown>
): string | null {
  const outputObj = jsonRecord(body.output);
  const resultObj = jsonRecord(body.result);
  const videoObj = jsonRecord(body.video);
  const videosFirst = Array.isArray(body.videos) ? jsonRecord(body.videos[0]) : {};
  const creationsFirst = Array.isArray(body.creations) ? jsonRecord(body.creations[0]) : {};
  const outputArrayFirst = Array.isArray(body.output) ? body.output[0] : undefined;
  const candidates: unknown[] = [
    body.video_url,
    body.url,
    typeof body.output === "string" ? body.output : undefined,
    typeof outputArrayFirst === "string" ? outputArrayFirst : jsonRecord(outputArrayFirst).url,
    outputObj.video_url,
    outputObj.url,
    resultObj.video_url,
    resultObj.url,
    videoObj.url,
    videosFirst.url,
    creationsFirst.url,
    top.video_url,
    top.url,
  ];
  for (const item of candidates) {
    if (typeof item === "string" && /^https?:\/\//i.test(item.trim())) {
      return item.trim();
    }
  }
  return null;
}

export async function refresh302V2Transition(
  taskId: string,
  options: { fetcher?: Fetcher; timeoutMs?: number; baseUrl?: string; pollPath?: string } = {}
): Promise<ViduTransitionRefreshResult> {
  requireApiKey();
  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const baseUrl = (options.baseUrl?.trim() || normalizedBaseUrl()).replace(/\/+$/, "");
  const pollPath =
    (options.pollPath?.trim() || VIDEO_V2_FETCH_PATH).replace(/\/+$/, "") ||
    VIDEO_V2_FETCH_PATH;
  const url = new URL(
    pollPath.replace("{taskId}", encodeURIComponent(taskId)).replace(/^\/+/, ""),
    `${baseUrl}/`
  );
  const deadline = requestDeadline(options.timeoutMs ?? 20_000);
  let response: Response;
  let json: unknown;
  try {
    response = await fetcher(url.toString(), {
      method: "GET",
      headers: bearerHeaders(),
      signal: deadline.signal,
    });
    const rawText =
      typeof response.text === "function"
        ? await response.text()
        : JSON.stringify((await response.json?.()) ?? {});
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
  } catch (error) {
    return {
      status: "retryable",
      taskId,
      message: error instanceof Error ? error.message : "302 V2 任务查询请求失败",
    };
  } finally {
    deadline.clear();
  }
  if (!response.ok) {
    const retryable =
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500;
    return {
      status: retryable ? "retryable" : "query_error",
      taskId,
      message: failureMessage(
        json,
        `302 V2 任务查询失败 HTTP ${response.status}`
      ),
      providerCode: providerCode(json),
    };
  }
  const top = jsonRecord(json);
  const data = jsonRecord(top.data);
  const body = Object.keys(data).length > 0 ? data : top;
  const state = String(body.status ?? body.state ?? top.status ?? top.state ?? "").toLowerCase();
  if (["failed", "failure", "error", "canceled", "cancelled", "expired"].includes(state)) {
    return {
      status: "task_failed",
      ...(/cancel/.test(state) ? { cancelled: true as const } : {}),
      taskId,
      message: failureMessage(json, `302 V2 任务失败（${state}）`),
      providerCode: providerCode(json),
    };
  }
  if (["completed", "succeeded", "success", "finished"].includes(state)) {
    const videoUrl = extract302V2VideoUrl(body, top);
    if (videoUrl) {
      return { status: "available", taskId, videoUrl };
    }
    return {
      status: "query_error",
      taskId,
      message: "302 V2 任务显示成功，但缺少视频链接",
      providerCode: providerCode(json),
    };
  }
  return { status: "processing", taskId };
}

export async function waitFor302V2Transition(
  taskId: string,
  options: {
    fetcher?: Fetcher;
    pollMs?: number;
    timeoutMs?: number;
    requestTimeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {}
) {
  const startedAt = Date.now();
  const pollMs = options.pollMs ?? 3_000;
  const timeoutMs = options.timeoutMs ?? 300_000;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  while (Date.now() - startedAt < timeoutMs) {
    const result = await refresh302V2Transition(taskId, {
      fetcher: options.fetcher,
      timeoutMs: options.requestTimeoutMs,
    });
    if (result.status !== "processing" && result.status !== "retryable") {
      return result;
    }
    await sleep(pollMs);
  }
  return {
    status: "timed_out" as const,
    taskId,
    message: "302 V2 视频生成等待超时；任务可能仍在运行，禁止自动重提",
  };
}

export function buildWavespeedViduBody(input: ViduTransitionSpec) {
  if (!input.firstImageUrl.trim() || !input.lastImageUrl.trim()) {
    throw new Error("首帧和尾帧 URL 都不能为空");
  }
  const prompt = input.prompt.trim().slice(0, 2_000);
  if (!prompt) {
    throw new Error("视频提示词不能为空");
  }
  if (!Number.isInteger(input.durationSec) || input.durationSec < 1 || input.durationSec > 8) {
    throw new Error("Vidu 首尾帧时长必须是 1 到 8 秒的整数");
  }
  return {
    prompt,
    image: input.firstImageUrl,
    last_image: input.lastImageUrl,
    duration: input.durationSec,
    resolution: input.resolution === "1080p" ? "1080p" : "720p",
    bgm: false,
    movement_amplitude: input.movementAmplitude ?? "auto",
  };
}

export function buildWavespeedViduSingleBody(input: {
  prompt: string;
  imageUrl: string;
  durationSec: number;
  resolution: ViduQ2Resolution;
  movementAmplitude?: "auto" | "small" | "medium" | "large";
}) {
  if (!input.imageUrl.trim()) {
    throw new Error("首帧 URL 不能为空");
  }
  const prompt = input.prompt.trim().slice(0, 2_000);
  if (!prompt) {
    throw new Error("视频提示词不能为空");
  }
  if (!Number.isInteger(input.durationSec) || input.durationSec < 1 || input.durationSec > 8) {
    throw new Error("Vidu 单图视频时长必须是 1 到 8 秒的整数");
  }
  return {
    prompt,
    image: input.imageUrl,
    duration: input.durationSec,
    resolution: input.resolution === "1080p" ? "1080p" : "720p",
    bgm: false,
    movement_amplitude: input.movementAmplitude ?? "auto",
  };
}

export function buildWavespeedViduReferenceBody(input: {
  prompt: string;
  imageUrls: readonly string[];
  durationSec: number;
  resolution: ViduQ2Resolution;
  aspectRatio?: string;
  movementAmplitude?: "auto" | "small" | "medium" | "large";
}) {
  if (input.imageUrls.length < 1) {
    throw new Error("至少需要 1 张参考图");
  }
  if (input.imageUrls.length > VIDU_Q2_MAX_REFERENCE_IMAGES) {
    throw new Error(
      `已达到图像上限（Vidu Q2 最多支持 ${VIDU_Q2_MAX_REFERENCE_IMAGES} 张参考图，当前已选 ${input.imageUrls.length} 张）`
    );
  }
  if (input.imageUrls.some(url => !url.trim())) {
    throw new Error("Vidu 参考图 URL 不能为空");
  }
  const prompt = rewriteMultiRefPromptTokens(
    input.prompt.trim(),
    input.imageUrls.length,
    "vidu"
  ).slice(0, 2_000);
  if (!prompt) {
    throw new Error("视频提示词不能为空");
  }
  if (!Number.isInteger(input.durationSec) || input.durationSec < 1 || input.durationSec > 8) {
    throw new Error("Vidu 参考生视频时长必须是 1 到 8 秒的整数");
  }
  return {
    prompt,
    images: [...input.imageUrls],
    duration: input.durationSec,
    resolution: input.resolution === "1080p" ? "1080p" : "720p",
    aspect_ratio: input.aspectRatio?.trim() || "1:1",
    movement_amplitude: input.movementAmplitude ?? "auto",
  };
}

export function buildAliyunWan27R2VBody(input: {
  prompt: string;
  imageUrls: readonly string[];
  durationSec: number;
  resolution?: "720P" | "1080P";
  aspectRatio?: string;
}) {
  if (input.imageUrls.length < 1) {
    throw new Error("至少需要 1 张参考图");
  }
  if (input.imageUrls.length > WAN_27_MAX_REFERENCE_IMAGES) {
    throw new Error(
      `已达到图像上限（Wan 2.7 最多支持 ${WAN_27_MAX_REFERENCE_IMAGES} 张参考图，当前已选 ${input.imageUrls.length} 张）`
    );
  }
  if (input.imageUrls.some(url => !url.trim())) {
    throw new Error("Wan 2.7 参考图 URL 不能为空");
  }
  const prompt = rewriteMultiRefPromptTokens(
    input.prompt.trim(),
    input.imageUrls.length,
    "wan"
  );
  if (!prompt || prompt.length > 2_000) {
    throw new Error("Wan 2.7 视频提示词须为 1 至 2000 个字符");
  }
  if (!Number.isInteger(input.durationSec) || input.durationSec < 2 || input.durationSec > 10) {
    throw new Error("Wan 2.7 参考生视频时长必须是 2 到 10 秒的整数");
  }
  return {
    model: "wan2.7-r2v" as const,
    input: {
      prompt,
      media: input.imageUrls.map(url => ({
        type: "reference_image" as const,
        url,
      })),
    },
    parameters: {
      resolution: input.resolution ?? "720P",
      ratio: input.aspectRatio?.trim() || "1:1",
      duration: input.durationSec,
      watermark: false,
    },
  };
}

async function postWavespeedViduTask(
  submitPath: string,
  body: Record<string, unknown>,
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
) {
  requireApiKey();
  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const targetUrl = endpoint(submitPath).toString();
  let response: Response;
  let json: unknown;
  let rawText = "";
  const deadline = requestDeadline(options.timeoutMs ?? 60_000);
  try {
    response = await fetcher(targetUrl, {
      method: "POST",
      headers: bearerHeaders("application/json"),
      body: JSON.stringify(body),
      signal: deadline.signal,
    });
    rawText = await response.text();
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
  } catch (error) {
    throw new ViduSubmissionError(
      providerErrorMessage(error, "302 Wavespeed Vidu 提交请求失败"),
      error instanceof ComputeAccessError ? "not_submitted" : "unknown"
    );
  } finally {
    deadline.clear();
  }
  const top = jsonRecord(json);
  const topCode = typeof top.code === "number" ? top.code : null;
  if (!response.ok || (topCode !== null && topCode >= 400)) {
    const httpStatus = response.ok
      ? topCode !== null && topCode >= 500
        ? 500
        : 400
      : response.status;
    const trimmedText = rawText.trim().slice(0, 120);
    throw new ViduSubmissionError(
      failureMessage(
        json,
        trimmedText || `302 Wavespeed Vidu 提交失败 HTTP ${httpStatus}`
      ),
      viduSubmissionStateForHttpStatus(httpStatus)
    );
  }
  const data = jsonRecord(top.data);
  const rawId = data.id ?? top.id ?? top.task_id;
  const normalizedTaskId =
    typeof rawId === "string" || typeof rawId === "number"
      ? String(rawId).trim()
      : "";
  if (!normalizedTaskId) {
    throw new ViduSubmissionError(
      "302 Wavespeed Vidu 已响应但没有返回 task_id，为避免重复扣费已禁止自动重提",
      "unknown"
    );
  }
  return {
    taskId: normalizedTaskId,
    submitUrl: targetUrl,
    submittedParameters: body,
  };
}

export async function submitWavespeedViduTransition(
  input: ViduTransitionSpec,
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
) {
  return postWavespeedViduTask(
    WAVESPEED_VIDU_START_END_PATH,
    buildWavespeedViduBody(input),
    options
  );
}

export async function submitWavespeedViduShotVideo(
  input: {
    prompt: string;
    sourceImage: string;
    endImage: string;
    durationSec: number;
    resolution?: ViduQ2Resolution;
  },
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
): Promise<ShotVideoSubmitResult> {
  if (!ENV.api302Key) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: "API302_KEY 未配置，无法调用 302 视频接口",
    };
  }
  const uploadedStart = await uploadDataUrlIfNeeded(
    input.sourceImage.trim(),
    "shot-vidu-start",
    "首帧",
    options.fetcher
  );
  if (!uploadedStart.ok) {
    return { status: "error", submissionState: "not_submitted", message: uploadedStart.message };
  }
  const uploadedEnd = await uploadDataUrlIfNeeded(
    input.endImage.trim(),
    "shot-vidu-end",
    "尾帧",
    options.fetcher
  );
  if (!uploadedEnd.ok) {
    return { status: "error", submissionState: "not_submitted", message: uploadedEnd.message };
  }
  const clampedDuration = Math.max(1, Math.min(8, Math.round(input.durationSec)));
  try {
    const submitted = await submitWavespeedViduTransition(
      {
        prompt: input.prompt,
        firstImageUrl: uploadedStart.url,
        lastImageUrl: uploadedEnd.url,
        durationSec: clampedDuration,
        resolution: input.resolution ?? "720p",
        movementAmplitude: "auto",
      },
      options
    );
    return {
      status: "ok",
      taskId: submitted.taskId,
      prompt: input.prompt,
      submitUrl: submitted.submitUrl,
      submittedParameters: submitted.submittedParameters,
    };
  } catch (error) {
    if (error instanceof ViduSubmissionError) {
      return {
        status: "error",
        submissionState: error.submissionState,
        message: error.message,
      };
    }
    return {
      status: "error",
      submissionState: "unknown",
      message: providerErrorMessage(error, "302 Wavespeed Vidu 提交请求失败"),
    };
  }
}

export async function submitWavespeedViduSingleVideo(
  input: {
    prompt: string;
    sourceImage: string;
    durationSec: number;
    resolution?: ViduQ2Resolution;
  },
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
): Promise<ShotVideoSubmitResult> {
  if (!ENV.api302Key) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: "API302_KEY 未配置，无法调用 302 视频接口",
    };
  }
  const uploadedStart = await uploadDataUrlIfNeeded(
    input.sourceImage.trim(),
    "shot-vidu-start",
    "首帧",
    options.fetcher
  );
  if (!uploadedStart.ok) {
    return { status: "error", submissionState: "not_submitted", message: uploadedStart.message };
  }
  const clampedDuration = Math.max(1, Math.min(8, Math.round(input.durationSec)));
  try {
    const submitted = await postWavespeedViduTask(
      WAVESPEED_VIDU_I2V_PATH,
      buildWavespeedViduSingleBody({
        prompt: input.prompt,
        imageUrl: uploadedStart.url,
        durationSec: clampedDuration,
        resolution: input.resolution ?? "720p",
        movementAmplitude: "auto",
      }),
      options
    );
    return {
      status: "ok",
      taskId: submitted.taskId,
      prompt: input.prompt,
      submitUrl: submitted.submitUrl,
      submittedParameters: submitted.submittedParameters,
    };
  } catch (error) {
    if (error instanceof ViduSubmissionError) {
      return {
        status: "error",
        submissionState: error.submissionState,
        message: error.message,
      };
    }
    return {
      status: "error",
      submissionState: "unknown",
      message: providerErrorMessage(error, "302 Wavespeed Vidu 提交请求失败"),
    };
  }
}

export async function submitWavespeedViduReferenceVideo(
  input: {
    prompt: string;
    referenceImages: readonly string[];
    durationSec: number;
    resolution?: ViduQ2Resolution;
    aspectRatio?: string;
  },
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
): Promise<ShotVideoSubmitResult> {
  if (!ENV.api302Key) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: "API302_KEY 未配置，无法调用 302 视频接口",
    };
  }
  try {
    estimateShotVideoCost({
      durationSec: input.durationSec,
      motion: "low",
      priceProfile: "vidu-economy",
    });
    if (input.referenceImages.length < 1) {
      throw new Error("至少需要 1 张参考图");
    }
    if (input.referenceImages.length > VIDU_Q2_MAX_REFERENCE_IMAGES) {
      throw new Error(
        `已达到图像上限（Vidu Q2 最多支持 ${VIDU_Q2_MAX_REFERENCE_IMAGES} 张参考图，当前已选 ${input.referenceImages.length} 张）`
      );
    }
  } catch (error) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: error instanceof Error ? error.message : "Vidu 参考生视频参数无效",
    };
  }

  const imageUrls: string[] = [];
  for (let idx = 0; idx < input.referenceImages.length; idx += 1) {
    const uploaded = await uploadDataUrlIfNeeded(
      input.referenceImages[idx]!.trim(),
      `shot-vidu-ref-${idx + 1}`,
      `参考图${idx + 1}`,
      options.fetcher
    );
    if (!uploaded.ok) {
      return {
        status: "error",
        submissionState: "not_submitted",
        message: uploaded.message,
      };
    }
    imageUrls.push(uploaded.url);
  }

  const clampedDuration = Math.max(1, Math.min(8, Math.round(input.durationSec)));
  try {
    const body = buildWavespeedViduReferenceBody({
      prompt: input.prompt,
      imageUrls,
      durationSec: clampedDuration,
      resolution: input.resolution ?? "720p",
      aspectRatio: input.aspectRatio,
      movementAmplitude: "auto",
    });
    const submitted = await postWavespeedViduTask(
      WAVESPEED_VIDU_REF2VIDEO_PATH,
      body,
      options
    );
    return {
      status: "ok",
      taskId: submitted.taskId,
      prompt: input.prompt,
      submitUrl: submitted.submitUrl,
      submittedParameters: submitted.submittedParameters,
      submitPath: WAVESPEED_VIDU_REF2VIDEO_PATH,
      pollPath: WAVESPEED_POLL_PATH,
      providerModel: "viduq2-reference",
    };
  } catch (error) {
    if (error instanceof ViduSubmissionError) {
      return {
        status: "error",
        submissionState: error.submissionState,
        message: error.message,
      };
    }
    return {
      status: "error",
      submissionState: "unknown",
      message: providerErrorMessage(error, "302 Wavespeed Vidu 参考生视频提交失败"),
    };
  }
}

export async function submitAliyunWan27R2VVideo(
  input: {
    prompt: string;
    referenceImages: readonly string[];
    durationSec: number;
    aspectRatio?: string;
  },
  options: { fetcher?: Fetcher; timeoutMs?: number } = {}
): Promise<ShotVideoSubmitResult> {
  if (!ENV.api302Key) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: "API302_KEY 未配置，无法调用 302 视频接口",
    };
  }
  const prompt = input.prompt.trim();
  try {
    estimateShotVideoCost({
      durationSec: input.durationSec,
      motion: "low",
      priceProfile: "wan-2.7",
    });
    if (input.referenceImages.length < 1) {
      throw new Error("至少需要 1 张参考图");
    }
    if (input.referenceImages.length > WAN_27_MAX_REFERENCE_IMAGES) {
      throw new Error(
        `已达到图像上限（Wan 2.7 最多支持 ${WAN_27_MAX_REFERENCE_IMAGES} 张参考图，当前已选 ${input.referenceImages.length} 张）`
      );
    }
    if (!prompt || prompt.length > 2_000) {
      throw new Error("Wan 2.7 视频提示词须为 1 至 2000 个字符，请精简后提交");
    }
  } catch (error) {
    return {
      status: "error",
      submissionState: "not_submitted",
      message: error instanceof Error ? error.message : "Wan 2.7 参考生视频参数无效",
    };
  }

  const imageUrls: string[] = [];
  for (let idx = 0; idx < input.referenceImages.length; idx += 1) {
    const uploaded = await uploadDataUrlIfNeeded(
      input.referenceImages[idx]!.trim(),
      `shot-wan-ref-${idx + 1}`,
      `参考图${idx + 1}`,
      options.fetcher
    );
    if (!uploaded.ok) {
      return {
        status: "error",
        submissionState: "not_submitted",
        message: uploaded.message,
      };
    }
    imageUrls.push(uploaded.url);
  }

  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const body = buildAliyunWan27R2VBody({
    prompt,
    imageUrls,
    durationSec: Math.max(2, Math.min(10, Math.round(input.durationSec))),
    resolution: "720P",
    aspectRatio: input.aspectRatio,
  });
  const submitUrl = endpoint(ALIYUN_WAN_VIDEO_SYNTHESIS_PATH).toString();
  const deadline = requestDeadline(options.timeoutMs ?? 60_000);
  try {
    const response = await fetcher(submitUrl, {
      method: "POST",
      headers: {
        ...bearerHeaders("application/json"),
        "X-DashScope-Async": "enable",
      },
      body: JSON.stringify(body),
      signal: deadline.signal,
    });
    const rawText =
      typeof response.text === "function"
        ? await response.text()
        : JSON.stringify((await response.json?.()) ?? {});
    let json: unknown = {};
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
    if (!response.ok) {
      return {
        status: "error",
        submissionState: viduSubmissionStateForHttpStatus(response.status),
        message: failureMessage(
          json,
          rawText.trim().slice(0, 120) || `Wan 2.7 参考生视频提交失败 HTTP ${response.status}`
        ),
      };
    }
    const top = jsonRecord(json);
    const output = jsonRecord(top.output);
    const data = jsonRecord(top.data);
    const rawId = output.task_id ?? top.task_id ?? data.task_id;
    const taskId =
      typeof rawId === "string" || typeof rawId === "number"
        ? String(rawId).trim()
        : "";
    if (!taskId) {
      return {
        status: "error",
        submissionState: "unknown",
        message: "Wan 2.7 参考生视频未返回 task_id，为避免重复扣费已禁止自动重提",
      };
    }
    return {
      status: "ok",
      taskId,
      prompt: input.prompt,
      submitUrl,
      submittedParameters: body as unknown as Record<string, unknown>,
      submitPath: ALIYUN_WAN_VIDEO_SYNTHESIS_PATH,
      pollPath: ALIYUN_WAN_TASK_POLL_PATH,
      providerModel: "wan2.7-r2v",
    };
  } catch (error) {
    return {
      status: "error",
      submissionState: error instanceof ComputeAccessError ? "not_submitted" : "unknown",
      message: providerErrorMessage(error, "Wan 2.7 参考生视频提交请求失败"),
    };
  } finally {
    deadline.clear();
  }
}

export async function refreshAliyunWanVideoTask(
  taskId: string,
  options: { fetcher?: Fetcher; timeoutMs?: number; baseUrl?: string; pollPath?: string } = {}
): Promise<ViduTransitionRefreshResult> {
  requireApiKey();
  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const baseUrl = (options.baseUrl?.trim() || normalizedBaseUrl()).replace(/\/+$/, "");
  const pollPath =
    (options.pollPath?.trim() || ALIYUN_WAN_TASK_POLL_PATH).replace(/\/+$/, "") ||
    ALIYUN_WAN_TASK_POLL_PATH;
  const url = new URL(
    pollPath.replace("{taskId}", encodeURIComponent(taskId)).replace(/^\/+/, ""),
    `${baseUrl}/`
  );
  const deadline = requestDeadline(options.timeoutMs ?? 20_000);
  let response: Response;
  let json: unknown;
  try {
    response = await fetcher(url.toString(), {
      method: "GET",
      headers: bearerHeaders(),
      signal: deadline.signal,
    });
    const rawText =
      typeof response.text === "function"
        ? await response.text()
        : JSON.stringify((await response.json?.()) ?? {});
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
  } catch (error) {
    return {
      status: "retryable",
      taskId,
      message: error instanceof Error ? error.message : "Wan 2.7 参考生视频任务查询请求失败",
    };
  } finally {
    deadline.clear();
  }
  if (!response.ok) {
    const retryable =
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500;
    return {
      status: retryable ? "retryable" : "query_error",
      taskId,
      message: failureMessage(
        json,
        `Wan 2.7 参考生视频任务查询失败 HTTP ${response.status}`
      ),
      providerCode: providerCode(json),
    };
  }
  const top = jsonRecord(json);
  const outputRaw = jsonRecord(top.output);
  const dataRaw = jsonRecord(top.data);
  const output =
    Object.keys(outputRaw).length > 0
      ? outputRaw
      : Object.keys(dataRaw).length > 0
        ? dataRaw
        : top;
  const state = String(output.task_status ?? output.status ?? top.status ?? "").toUpperCase();
  if (["SUCCEEDED", "SUCCESS", "COMPLETED"].includes(state)) {
    const videoUrl =
      typeof output.video_url === "string" && /^https?:\/\//i.test(output.video_url.trim())
        ? output.video_url.trim()
        : extract302V2VideoUrl(output, top);
    if (videoUrl) {
      return { status: "available", taskId, videoUrl };
    }
    return {
      status: "query_error",
      taskId,
      message: "Wan 2.7 参考生视频任务显示成功，但缺少视频链接",
      providerCode: providerCode(output) ?? providerCode(json),
    };
  }
  if (["FAILED", "CANCELED", "CANCELLED", "UNKNOWN", "EXPIRED"].includes(state)) {
    return {
      status: "task_failed",
      ...(/CANCEL/.test(state) ? { cancelled: true as const } : {}),
      taskId,
      message: failureMessage(
        output,
        failureMessage(json, `Wan 2.7 参考生视频失败（${state}）`)
      ),
      providerCode: providerCode(output) ?? providerCode(json),
    };
  }
  return { status: "processing", taskId };
}

export async function refreshWavespeedViduTransition(
  taskId: string,
  options: { fetcher?: Fetcher; timeoutMs?: number; baseUrl?: string; pollPath?: string } = {}
): Promise<ViduTransitionRefreshResult> {
  requireApiKey();
  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const baseUrl = (options.baseUrl?.trim() || normalizedBaseUrl()).replace(/\/+$/, "");
  const pollPath =
    (options.pollPath?.trim() || WAVESPEED_POLL_PATH).replace(/\/+$/, "") ||
    WAVESPEED_POLL_PATH;
  const url = new URL(
    pollPath.replace("{taskId}", encodeURIComponent(taskId)).replace(/^\/+/, ""),
    `${baseUrl}/`
  );
  const deadline = requestDeadline(options.timeoutMs ?? 20_000);
  let response: Response;
  let json: unknown;
  try {
    response = await fetcher(url.toString(), {
      method: "GET",
      headers: bearerHeaders(),
      signal: deadline.signal,
    });
    const rawText =
      typeof response.text === "function"
        ? await response.text()
        : JSON.stringify((await response.json?.()) ?? {});
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = {};
    }
  } catch (error) {
    return {
      status: "retryable",
      taskId,
      message: error instanceof Error ? error.message : "302 Wavespeed Vidu 任务查询请求失败",
    };
  } finally {
    deadline.clear();
  }
  const top = jsonRecord(json);
  const topCode = typeof top.code === "number" ? top.code : null;
  if (!response.ok || (topCode !== null && topCode >= 400)) {
    const httpStatus = response.ok
      ? topCode !== null && topCode >= 500
        ? 500
        : 400
      : response.status;
    const retryable =
      httpStatus === 408 || httpStatus === 429 || httpStatus >= 500;
    return {
      status: retryable ? "retryable" : "query_error",
      taskId,
      message: failureMessage(
        json,
        `302 Wavespeed Vidu 任务查询失败 HTTP ${httpStatus}`
      ),
      providerCode: providerCode(json),
    };
  }
  const data = jsonRecord(top.data);
  const body = Object.keys(data).length > 0 ? data : top;
  const state = String(body.status ?? body.state ?? top.status ?? "").toLowerCase();
  if (["failed", "failure", "error", "canceled", "cancelled", "expired"].includes(state)) {
    const bodyError =
      typeof body.error === "string" && body.error.trim()
        ? body.error.trim()
        : "";
    return {
      status: "task_failed",
      ...(/cancel/.test(state) ? { cancelled: true as const } : {}),
      taskId,
      message: bodyError || failureMessage(json, `302 Wavespeed Vidu 任务失败（${state}）`),
      providerCode: providerCode(json),
    };
  }
  if (["completed", "succeeded", "success", "finished"].includes(state)) {
    const outputsFirst = Array.isArray(body.outputs) ? body.outputs[0] : undefined;
    const directOutputUrl =
      typeof outputsFirst === "string" && /^https?:\/\//i.test(outputsFirst.trim())
        ? outputsFirst.trim()
        : null;
    const videoUrl = directOutputUrl ?? extract302V2VideoUrl(body, top);
    if (videoUrl) {
      return { status: "available", taskId, videoUrl };
    }
    return {
      status: "query_error",
      taskId,
      message: "302 Wavespeed Vidu 任务显示成功，但缺少视频链接",
      providerCode: providerCode(json),
    };
  }
  return { status: "processing", taskId };
}

export async function waitForWavespeedViduTransition(
  taskId: string,
  options: {
    fetcher?: Fetcher;
    pollMs?: number;
    timeoutMs?: number;
    requestTimeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {}
) {
  return pollUntilViduSettled(
    taskId,
    id =>
      refreshWavespeedViduTransition(id, {
        fetcher: options.fetcher,
        timeoutMs: options.requestTimeoutMs,
      }),
    options
  );
}

export async function downloadVideoToFile(
  videoUrl: string,
  outputPath: string,
  options: {
    fetcher?: Fetcher;
    timeoutMs?: number;
    maxBytes?: number;
  } = {}
) {
  const fetcher = guardComputeFetch(
    (options.fetcher ?? globalThis.fetch) as Fetcher
  );
  const maxBytes = options.maxBytes ?? 200 * 1024 * 1024;
  await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
  const temporaryPath = temporarySiblingPath(outputPath);
  const deadline = requestDeadline(options.timeoutMs ?? 120_000);
  let handle: fs.promises.FileHandle | undefined;
  try {
    const response = await fetcher(videoUrl, { signal: deadline.signal });
    if (!response.ok) {
      throw new Error(`生成视频下载失败 HTTP ${response.status}`);
    }
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new Error("生成视频超过 200MB");
    }
    if (!response.body) throw new Error("生成视频响应为空");

    handle = await fs.promises.open(temporaryPath, "wx");
    const reader = response.body.getReader();
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("生成视频超过大小限制");
        throw new Error("生成视频超过 200MB");
      }
      let writtenBytes = 0;
      while (writtenBytes < value.byteLength) {
        const { bytesWritten } = await handle.write(
          value.subarray(writtenBytes)
        );
        if (bytesWritten <= 0) {
          throw new Error("生成视频写入临时文件失败");
        }
        writtenBytes += bytesWritten;
      }
    }
    if (totalBytes === 0) throw new Error("生成视频响应为空");
    await handle.sync();
    await handle.close();
    handle = undefined;
    await fs.promises.rename(temporaryPath, outputPath);
    return outputPath;
  } catch (error) {
    await handle?.close().catch(() => undefined);
    await fs.promises.rm(temporaryPath, { force: true });
    throw error;
  } finally {
    deadline.clear();
  }
}

function numberArg(value: number) {
  return String(Number(value.toFixed(3)));
}

export function buildHardCutArgs(input: {
  generatedVideoPath: string;
  lastFramePath: string;
  outputPath: string;
  totalDurationSec: number;
  cutAtSec: number;
  size?: number;
  fps?: number;
}) {
  if (
    !Number.isFinite(input.cutAtSec) ||
    input.cutAtSec <= 0 ||
    input.cutAtSec >= input.totalDurationSec
  ) {
    throw new Error("硬切时间必须大于 0 且小于总时长");
  }
  const size = input.size ?? 720;
  const fps = input.fps ?? 30;
  const holdSec = input.totalDurationSec - input.cutAtSec;
  const filter = [
    `[0:v]trim=duration=${numberArg(input.cutAtSec)},setpts=PTS-STARTPTS,scale=${size}:${size}:force_original_aspect_ratio=increase,crop=${size}:${size},fps=${fps},format=yuv420p[v0]`,
    `[1:v]trim=duration=${numberArg(holdSec)},setpts=PTS-STARTPTS,scale=${size}:${size}:force_original_aspect_ratio=decrease,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${fps},format=yuv420p[v1]`,
    "[v0][v1]concat=n=2:v=1:a=0[outv]",
  ].join(";");
  return [
    "-y",
    "-i",
    input.generatedVideoPath,
    "-loop",
    "1",
    "-framerate",
    String(fps),
    "-i",
    input.lastFramePath,
    "-filter_complex",
    filter,
    "-map",
    "[outv]",
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "18",
    "-movflags",
    "+faststart",
    "-frames:v",
    String(Math.round(input.totalDurationSec * fps)),
    input.outputPath,
  ];
}

/**
 * 硬切要重编码，所以必须先知道源视频多大。
 *
 * 2026-08-19：`buildHardCutArgs` 的 `size ?? 720` 兜底原本被两个调用方当成默认值
 * 显式传了 `size: 720`，于是 viduq2-turbo 实际返回的 1440×1440 每次都被压回 720——
 * 按 1080p 计了费（65 credits），拿到手的却是 720p 成片。尺寸得跟着源走。
 */
async function probeSquareVideoSize(
  videoPath: string
): Promise<number | undefined> {
  try {
    const { width, height } = await probeVideoFileMetadata(videoPath);
    const size = Math.min(width, height);
    return Number.isFinite(size) && size > 0 ? Math.round(size) : undefined;
  } catch (error) {
    console.warn(
      `[videoTransition302] 无法探测源视频尺寸，硬切退回默认值：${
        error instanceof Error ? error.message : error
      }`
    );
    return undefined;
  }
}

export async function hardCutToLastFrame(
  input: Parameters<typeof buildHardCutArgs>[0],
  options: { ffmpegPath?: string; timeoutMs?: number } = {}
) {
  await fs.promises.mkdir(path.dirname(input.outputPath), { recursive: true });
  const temporaryPath = temporarySiblingPath(input.outputPath);
  const ffmpegPath = options.ffmpegPath ?? process.env.FFMPEG_PATH ?? "ffmpeg";
  const size =
    input.size ?? (await probeSquareVideoSize(input.generatedVideoPath));
  const args = buildHardCutArgs({ ...input, size, outputPath: temporaryPath });
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(ffmpegPath, args, {
        stdio: ["ignore", "ignore", "pipe"],
      });
      let stderr = "";
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill("SIGKILL");
        reject(new Error("ffmpeg 硬切处理超时"));
      }, options.timeoutMs ?? 120_000);
      child.stderr.on("data", chunk => {
        stderr = `${stderr}${String(chunk)}`.slice(-12_000);
      });
      child.on("error", error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", code => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(stderr.trim() || `ffmpeg 退出码 ${code}`));
      });
    });
    await fs.promises.rename(temporaryPath, input.outputPath);
  } catch (error) {
    await fs.promises.rm(temporaryPath, { force: true });
    throw error;
  }
  return input.outputPath;
}
