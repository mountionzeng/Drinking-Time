import { legnextReferenceImage } from "./legnextReferenceImage";
import { withDeadline } from "./providerDeadline";
import { downloadLegnextImage, isLegnextImageUrl, LegnextImageGone } from "./legnextImageDownload";
import { bookDelivery, savedBookDelivery, saveBookDelivery } from "./legnextBookDelivery";
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { IMAGE_RECEIPT_CANDIDATES_PENDING, IMAGE_RECEIPT_DOWNLOAD_PENDING, IMAGE_RECEIPT_LOOKUP_UNAVAILABLE, IMAGE_RECEIPT_NOT_FOUND } from "../../shared/imageOrderAdmission";
import { assertComputeRequestAccess } from "./computeRequestAccess";
import { localImageDir, storeImageBytes, type ImageGenResult } from "./imageGen";
import { hasMjReceiptField, providerErrorFromBody, shortProviderReason } from "./providerError";
import {
  buildLegnextDiffusionRequest,
  legnextAspectRatio,
  legnextDiffusionPrompt,
  legnextPrompt,
  LEGNEXT_BASE as BASE,
  LEGNEXT_MAX_PROMPT_CHARS,
  LEGNEXT_RECEIPT_PREFIX as PREFIX,
  LEGNEXT_REFUSAL_STATUSES,
  parseLegnextJob,
  parseLegnextSubmit,
} from "./render/adapters/legnextDiffusion";
export { legnextPrompt } from "./render/adapters/legnextDiffusion";
const pending = (id: string, message = "图片任务已受理，请稍后恢复同一任务，不会重复购买。"): ImageGenResult => ({ status: "error", errorCode: "timeout_pending", providerTaskId: id, message });
export const isLegnextReceipt = (id: string) => id.startsWith(PREFIX);

async function downloadPng(url: URL) {
  const bytes = await downloadLegnextImage(url);
  if (bytes.length > 25 * 1024 * 1024 || bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) throw new Error("Invalid image");
  return bytes;
}

async function splitLegnextGrid(url: URL) {
  const grid = sharp(await downloadPng(url), { limitInputPixels: 64 * 1024 * 1024 });
  const { width, height, format } = await grid.metadata();
  if (format !== "png" || !width || !height || width < 512 || height < 512 || width % 2 || height % 2)
    throw new Error("Invalid diffusion grid");
  const tileWidth = width / 2, tileHeight = height / 2;
  return Promise.all([
    [0, 0], [tileWidth, 0], [0, tileHeight], [tileWidth, tileHeight],
  ].map(([left, top]) => grid.clone().extract({ left, top, width: tileWidth, height: tileHeight }).png().toBuffer()));
}

function upstreamTimeout(task: {error?:{message?:string;raw_message?:string};meta?:{usage?:{consume?:number}}}) {
  const detail = [task.error?.raw_message, task.error?.message].join(" ");
  const reason = /did not acknowledge within grace period after submit timeout/i.test(detail)
    ? "提交超时，宽限期内仍未收到上游确认"
    : /task timeout: fetch failed: internal task id is empty/i.test(detail) ? "等待超时，上游未返回内部任务编号"
    : /task timeout: callback and fetch both did not complete task/i.test(detail) ? "等待超时，回调和原单查询均未取得结果" : undefined;
  if (reason) return `MJ 上游${reason}。${task.meta?.usage?.consume === 0 ? "供应商回执记录消耗 0 点。" : "供应商消耗待核对。"}`;
}

async function localBookCandidate(key: string, index: number) {
  const name = `legnext-${key}-${index}.png`;
  try {
    const file = path.join(localImageDir(), name);
    const info = await stat(file);
    if (!info.isFile() || !info.size || info.size > 25 * 1024 * 1024) return;
    const image = sharp(file, { limitInputPixels: 64 * 1024 * 1024, failOn: "warning" });
    if ((await image.metadata()).format !== "png") return;
    // A header can survive an interrupted write. Decode before attaching it to a book.
    await image.resize(1, 1, { fit: "fill" }).raw().toBuffer();
    return { imageUrl: `/api/images/${name}`, imageKey: `generated/${name}`, candidateIndex: index };
  } catch { return undefined; }
}

export async function resumeLegnextImage(id: string, mode?: "retexture" | "book-diffusion"): Promise<ImageGenResult> {
  const jobId = id.slice(PREFIX.length);
  if (!isLegnextReceipt(id) || !/^[a-f0-9-]{36}$/i.test(jobId)) return { status: "error", message: "图片任务标识无效" };
  const editMode = mode === "retexture" ? mode : undefined;
  const key = createHash("sha256").update(jobId).digest("hex");
  try {
    const lookup = await withDeadline(fetch(`${BASE}/v1/job/${jobId}`, { redirect: "error", signal: AbortSignal.timeout(15_000) })
      .then(async response => ({ response, task: await response.json() })), 15_000, "job lookup timed out").catch(() => undefined);
    const task = lookup?.task;
    const missing = lookup?.response.status === 404 && task?.code === 404 && task.message === "Task not found";
    const readable = lookup?.response.ok && task;
    let job = parseLegnextJob(readable ? task : null, editMode);
    let local: Awaited<ReturnType<typeof localBookCandidate>>[] = [];
    if (mode === "book-diffusion" && job.kind !== "failed") {
      const delivery = job.kind === "completed" && bookDelivery(job.imageUrls, Boolean(job.grid));
      const saved = await savedBookDelivery(key);
      if (delivery && JSON.stringify(delivery) !== JSON.stringify(saved)) {
        // Even if the journal disk is unavailable, still try to retrieve the original pixels.
        await saveBookDelivery(key, delivery).catch(() => undefined);
      } else if (!delivery && saved) {
        job = { kind:"completed", imageUrls:saved.urls, ...(saved.grid && {grid:true}) };
      }
      if (job.kind === "completed" || !readable) {
        local = await Promise.all([0, 1, 2, 3].map(index => localBookCandidate(key, index)));
        const candidates = local.filter(file => file !== undefined);
        if (candidates.length === 4 || (missing && !saved && candidates.length)) {
          return { status:"ok", ...candidates[0], candidates, providerTaskId:id };
        }
        if (!readable && !saved) return { ...pending(id, missing ? IMAGE_RECEIPT_NOT_FOUND : IMAGE_RECEIPT_LOOKUP_UNAVAILABLE), partialCandidates:candidates };
      }
    }
    if (!readable && job.kind !== "completed") return pending(id, IMAGE_RECEIPT_LOOKUP_UNAVAILABLE);
    if (job.kind === "failed") {
      const providerError = job.providerError;
      const timeout = upstreamTimeout(task);
      if (timeout) return {status:"error",errorCode:"upstream_timeout",providerTaskId:id,providerError,providerConfirmedFailure:true,message:timeout};
      const invalidPrompt = /Invalid_Prompt_Parameter|invalid prompt parameter/i.test(String(task.error?.raw_message ?? task.error?.message ?? ""));
      const referenceUnavailable = /reference image could not be fetched/i.test(String(task.error?.raw_message ?? task.error?.message ?? ""));
      if (referenceUnavailable) return { status: "error", providerTaskId: id, providerError, providerConfirmedFailure: true,
        message: task.meta?.usage?.consume === 0
          ? "参考图片未能被供应商读取，本次未生成图片；供应商回执显示未扣费。请稍后重新确认生成。"
          : "参考图片未能被供应商读取，本次未生成图片，费用仍待核对。原图保留，没有自动重试。" };
      const reason = shortProviderReason(providerError);
      return { status: "error", providerTaskId: id, providerError, providerConfirmedFailure: true, message: invalidPrompt
        ? "供应商确认本次图片生成失败：MJ 拒绝了精修参数，未生成图片。原图保留，没有自动重试。"
        : `供应商确认本次图片生成失败${reason ? `（${reason}）` : ""}，请联系支持核对费用。` };
    }
    if (job.kind === "pending") return pending(id);
    const urls = job.imageUrls;
    if (editMode === "retexture" ? urls.length < 1 || urls.length > 4 : urls.length !== 4 && !job.grid) return pending(id, IMAGE_RECEIPT_CANDIDATES_PENDING);
    // Validate the entire batch before downloading. Four independent candidates
    // can arrive together; waiting for each CDN transfer added four latencies.
    const imageUrls = urls.map(value => {
      const url = new URL(String(value));
      if (!isLegnextImageUrl(url)) throw new Error("Unexpected image host");
      return url;
    });
    let sources: URL[] | Buffer[] = imageUrls;
    if (job.grid) {
      try { sources = await splitLegnextGrid(imageUrls[0]!); }
      catch (error) {
        const cached = local.filter(file => file !== undefined);
        if (missing && error instanceof LegnextImageGone) {
          return cached.length ? {status:"ok", ...cached[0], candidates:cached, providerTaskId:id} : pending(id,IMAGE_RECEIPT_NOT_FOUND);
        }
        return {...pending(id, IMAGE_RECEIPT_DOWNLOAD_PENDING), ...(cached.length && {partialCandidates:cached})};
      }
    }
    const outputs = await Promise.allSettled(sources.map(async (source, index) => {
      const existing = local[index];
      if (existing) return existing;
      const bytes = source instanceof URL ? await downloadPng(source) : source;
      if (mode === "book-diffusion" && source instanceof URL) {
        await sharp(bytes, {limitInputPixels:64 * 1024 * 1024, failOn:"warning"}).resize(1,1,{fit:"fill"}).raw().toBuffer();
      }
      const saved = await storeImageBytes(bytes, "image/png", { storageKey: `generated/legnext-${key}-${index}.png` });
      if (!saved.imageUrl) throw new Error("Image not saved");
      return { imageUrl: saved.imageUrl, imageKey: saved.imageKey, ...(mode === "book-diffusion" && {candidateIndex:index}) };
    }));
    // Drain every transfer before releasing the task lease, including failures.
    const candidates = outputs.flatMap(output => output.status === "fulfilled" ? [output.value] : []);
    const failures = outputs.filter(output => output.status === "rejected");
    if (failures.length) {
      if (missing && failures.every(output=>output.reason instanceof LegnextImageGone)) {
        return candidates.length ? {status:"ok", ...candidates[0], candidates, providerTaskId:id} : pending(id,IMAGE_RECEIPT_NOT_FOUND);
      }
      return { ...pending(id, IMAGE_RECEIPT_DOWNLOAD_PENDING),
        ...(mode === "book-diffusion" && candidates.length > 0 && {partialCandidates:candidates}) };
    }
    return { status: "ok", ...candidates[0], candidates, providerTaskId: id };
  } catch { return pending(id, IMAGE_RECEIPT_LOOKUP_UNAVAILABLE); } // No raw errors containing capability URLs or credentials.
}

export const LEGNEXT_RETEXTURE_MAX_PROMPT_CHARS = 1000;

/** Retexture has its own editor. Follow its minimal documented payload: prose only, without diffusion model/speed flags. */
export function legnextRetexturePrompt(text: string) {
  return text.replace(/--[a-z][\w-]*(?:\s+(?!--)\S+)?/gi, "").replace(/\s+/g, " ").trim();
}

/** Printable ASCII only (space..~). Retexture prompts with anything else are not submitted. */
export function isPlainAsciiPrompt(text: string) {
  return /^[\x20-\x7E]*$/.test(text);
}

/** `inlinePoll: false` returns right after the receipt is durable; the image task worker fetches the result. */
export type LegnextOptions = { verifiedReferenceUrls?: readonly string[]; editMode?: "retexture"; inlinePoll?: boolean; aspectRatio?: string; referenceImageUrl?: string; referenceContextImageUrls?: string[]; characterRef?: string; styleRef?: string; additionalStyleRefs?: string[]; characterWeight?: number; styleWeight?: number; imageWeight?: number; submitTimeoutMs?: number };
const DEFAULT_SUBMIT_TIMEOUT_MS = 45_000;

async function prepareReferences(options: LegnextOptions, submitTimeoutMs: number) {
    const refs = [options.referenceImageUrl, ...(options.referenceContextImageUrls ?? [])].filter((v): v is string => Boolean(v));
    const sources = [...new Set([...refs, options.characterRef, options.styleRef, ...(options.additionalStyleRefs ?? [])].filter((v): v is string => Boolean(v)))];
    // One image commonly supplies both composition and style. Upload it once,
    // and prepare distinct references concurrently before the single paid POST.
    const uploaded = new Map(await withDeadline(Promise.all(sources.map(async source => {
      const url = options.verifiedReferenceUrls?.includes(source) ? source : await legnextReferenceImage(source);
      if (!url || !/^https:\/\//i.test(url)) throw new Error("参考图上传未返回可读取的 HTTPS 地址");
      return [source, url] as const;
    })), submitTimeoutMs, "legnext reference prepare timed out"));
    return { refs, uploaded };
}

export async function prepareMjDiffusionPrompt(text: string, options: LegnextOptions) {
    const { refs, uploaded } = await prepareReferences(options, Math.max(1, options.submitTimeoutMs ?? DEFAULT_SUBMIT_TIMEOUT_MS));
    return legnextDiffusionPrompt({
      text,
      aspectRatio: legnextAspectRatio(options.aspectRatio),
      referenceUrls: [...new Set(refs)].map(source => uploaded.get(source)!),
      imageWeight: options.imageWeight,
      styleWeight: options.styleWeight,
      characterRefUrl: options.characterRef ? uploaded.get(options.characterRef) : undefined,
      characterWeight: options.characterWeight,
      styleRefUrl: options.styleRef ? uploaded.get(options.styleRef) : undefined,
      additionalStyleUrls: options.additionalStyleRefs?.map(ref => uploaded.get(ref)!),
    });
}
export async function generateLegnextImage(text: string, onAccepted: (id: string) => Promise<void>, options: LegnextOptions = {}): Promise<ImageGenResult> {
  const key = process.env.LEGNEXT_API_KEY?.trim();
  if (!key) return { status: "error", submissionNotStarted: true, message: "MJ 新供应商尚未配置，请联系管理员。" };
  const retexture = options.editMode === "retexture";
  if (retexture && (!options.referenceImageUrl || options.referenceContextImageUrls?.length || options.characterRef || options.styleRef || options.additionalStyleRefs?.length))
    return { status: "error", message: "原图精修需要唯一底图，不能混入其他参考图。本次未提交。" };
  // Retexture retains the uploaded canvas; do not impose the old 16:9 diffusion preset.
  let prompt = retexture
    ? legnextRetexturePrompt(text)
    : legnextPrompt(text, legnextAspectRatio(options.aspectRatio));
  if (retexture && prompt.length > LEGNEXT_RETEXTURE_MAX_PROMPT_CHARS)
    return { status: "error", message: `原图精修描述超过 ${LEGNEXT_RETEXTURE_MAX_PROMPT_CHARS} 字，本次未提交。请缩短修改要求后再试。` };
  // Never strip characters silently: a non-ASCII remixPrompt (Chinese, full-width punctuation) is refused before the paid POST.
  if (retexture && !isPlainAsciiPrompt(prompt))
    return { status: "error", message: "MJ 原图精修目前只接受纯英文提示词（不能含中文或全角标点），本次未提交。" };
  let baseImageUrl: string | undefined;
  try {
    if (retexture) {
      const {uploaded} = await prepareReferences(options, Math.max(1, options.submitTimeoutMs ?? DEFAULT_SUBMIT_TIMEOUT_MS));
      baseImageUrl = uploaded.get(options.referenceImageUrl!);
    } else {
      prompt = await prepareMjDiffusionPrompt(text, options);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = /^Reference cannot be read before submission: http-(\d{3})$/.exec(message)?.[1];
    const reason = status ? `参考图回读失败（HTTP ${status}）。` : message.includes("timed out") ? "准备参考图超时。"
      : message.includes("invalid-copy") ? "参考地址返回的内容不是可用图片。" : "参考图暂时无法上传到模型可读取的位置。";
    return { status: "error", submissionNotStarted:true, errorCode:"reference_unavailable", message: reason + "本次没有提交图片任务。" };
  }
  if (prompt.length > LEGNEXT_MAX_PROMPT_CHARS) return { status: "error", message: "图片描述过长，请缩短后再试。" };
  await assertComputeRequestAccess();
  let receipt: string | undefined;
  const submitTimeoutMs = Math.max(1, options.submitTimeoutMs ?? DEFAULT_SUBMIT_TIMEOUT_MS);
  try {
    // Exactly one POST. Network errors and malformed receipts are not permission to buy again.
    // AbortSignal.timeout can fail to reject through the local HTTP proxy; a
    // Promise.race deadline still returns to the client if fetch hangs.
    const request = retexture ? { url: `${BASE}/v1/retexture`, body: { imgUrl: baseImageUrl, remixPrompt: prompt } } : buildLegnextDiffusionRequest(prompt);
    const submission = fetch(request.url, {
      method: "POST", headers: { "x-api-key": key, "content-type": "application/json" },
      body: JSON.stringify(request.body), redirect: "error", signal: AbortSignal.timeout(submitTimeoutMs),
    }).then(async response => {
      const body = await response.json().catch(() => null);
      const accepted = parseLegnextSubmit(body);
      // A delayed response can arrive after the caller timed out. Persist its
      // receipt against this same operation before allowing a status lookup.
      if (accepted) {
        receipt = accepted.receipt;
        await onAccepted(accepted.receipt);
      }
      return { status: response.status, body, accepted };
    });
    const reply = await withDeadline(submission, submitTimeoutMs, "legnext submit timed out");
    if (!reply.accepted) {
      if ((LEGNEXT_REFUSAL_STATUSES as readonly number[]).includes(reply.status)) {
        const providerError = providerErrorFromBody("legnext", reply.body, reply.status);
        if (hasMjReceiptField(reply.body)) return { status: "error", submissionUncertain: true, message: "供应商回执格式异常，请核对原任务。" };
        const reason = [providerError.code, providerError.message].join(" ");
        if (reply.status === 429 && !/quota|credit|balance|billing|额度|余额/i.test(reason) &&
            /rate.?limit|too many requests|concurren|overload|queue.{0,12}full|限流|拥挤/i.test(reason)) {
          return { status: "error", errorCode: "overloaded", providerError, message: "MJ 通道拥挤，本次未受理。" };
        }
        return { status: "error", providerError, message: `MJ 供应商拒绝请求（${shortProviderReason(providerError)}），请联系管理员核对。` };
      }
      throw new Error("unknown");
    }
    receipt = reply.accepted.receipt;
    if (options.inlinePoll === false) return pending(receipt);
    const deadline = Date.now() + 90_000;
    for (let attempt = 0; attempt < 12 && Date.now() < deadline; attempt++) {
      const result = await resumeLegnextImage(receipt, options.editMode);
      if (result.errorCode !== "timeout_pending") return result;
      await new Promise(resolve => setTimeout(resolve, 5_000));
    }
    return pending(receipt);
  } catch (error) {
    if (error instanceof Error && error.message.includes("timed out"))
      console.error("[generateLegnextImage] paid submit timed out; receipt not confirmed");
    return receipt ? pending(receipt) : { status: "error", submissionUncertain: true, message: "图片提交结果暂未确认，请勿重复生成；请联系支持核对。" };
  }
}
