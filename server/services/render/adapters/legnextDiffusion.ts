/** Legnext /v1/diffusion adapter — pure request building and response parsing. */
import { providerErrorFromBody, type ProviderErrorDetail } from "../../providerError";

export const LEGNEXT_BASE = "https://api.legnext.ai/api";
export const LEGNEXT_RECEIPT_PREFIX = "legnext:";
export const LEGNEXT_MAX_PROMPT_CHARS = 8192;

/** Fixed V7 Fast price profile. Never forward model/speed switches from generated prose. */
export function legnextAspectRatio(value?: string) {
  if (!value || !/^\d{1,5}:\d{1,5}$/.test(value)) return "3:4";
  const [w, h] = value.split(":").map(Number);
  if (!w || !h) return "3:4";
  let a = w, b = h;
  while (b) [a, b] = [b, a % b];
  return `${w / a}:${h / a}`;
}

export function legnextPrompt(text: string, aspectRatio = "3:4") {
  return text.replace(/--(?:version|v|quality|q|ar|aspect)\s+\S+/gi, "")
    .replace(/--(?:turbo|fast|relax|draft|hd)\b/gi, "").trim() + ` --v 7 --fast --ar ${aspectRatio}`;
}

/** Reference URLs and --iw/--oref/--sref are appended exactly like the original inline code. */
export function legnextDiffusionPrompt(input: {
  text: string;
  aspectRatio: string;
  referenceUrls?: string[];
  imageWeight?: number;
  characterRefUrl?: string;
  characterWeight?: number;
  styleRefUrl?: string;
  additionalStyleUrls?: string[];
  styleWeight?: number;
}): string {
  let prompt = legnextPrompt(input.text, input.aspectRatio);
  // Callers de-duplicate their source images before uploading; keep the order given.
  const refs = input.referenceUrls ?? [];
  if (refs.length) prompt = refs.join(" ") + " " + prompt + ` --iw ${input.imageWeight ?? 0.5}`;
  if (input.characterRefUrl) prompt += ` --oref ${input.characterRefUrl} --ow ${input.characterWeight ?? 100}`;
  const styles = [...new Set([input.styleRefUrl, ...(input.additionalStyleUrls ?? [])].filter(Boolean))];
  if (styles.length) prompt += ` --sref ${styles.join(" ")}`;
  if (styles.length && input.styleWeight !== undefined) prompt += ` --sw ${input.styleWeight}`;
  return prompt;
}

export function buildLegnextDiffusionRequest(prompt: string): { url: string; body: { text: string } } {
  return { url: `${LEGNEXT_BASE}/v1/diffusion`, body: { text: prompt } };
}

/** Refusal statuses only when no valid job receipt accompanies the response. */
export const LEGNEXT_REFUSAL_STATUSES = [400, 401, 402, 403, 422, 429] as const;

export function parseLegnextSubmit(json: unknown): { receipt: string } | null {
  const jobId = json && typeof json === "object" ? (json as { job_id?: unknown }).job_id : undefined;
  if (typeof jobId !== "string" || !/^[a-f0-9-]{36}$/i.test(jobId)) return null;
  return { receipt: LEGNEXT_RECEIPT_PREFIX + jobId };
}

export type LegnextJobState =
  | { kind: "failed"; providerError: ProviderErrorDetail }
  | { kind: "pending" }
  | { kind: "completed"; imageUrls: unknown[]; grid?: true };

export function parseLegnextJob(task: unknown, editMode?: "retexture"): LegnextJobState {
  const record = task && typeof task === "object" ? (task as {
    status?: unknown;
    task_type?: unknown;
    error?: unknown;
    output?: { image_urls?: unknown; image_url?: unknown; available_actions?: { upscale?: unknown } };
  }) : {};
  if (record.status === "failed") return { kind: "failed", providerError: providerErrorFromBody("legnext", record.error ?? record) };
  if (record.status !== "completed") return { kind: "pending" };
  const urls = record.output?.image_urls ?? (editMode === "retexture" && typeof record.output?.image_url === "string" ? [record.output.image_url] : undefined);
  if (!Array.isArray(urls)) return { kind: "pending" };
  const upscale = record.output?.available_actions?.upscale;
  // A diffusion grid has one combined URL and four addressable quadrants.
  const grid = !editMode && record.task_type === "diffusion" && urls.length === 1 &&
    typeof urls[0] === "string" && urls[0] === record.output?.image_url &&
    Array.isArray(upscale) && upscale.length === 4 && [0, 1, 2, 3].every(index => upscale.includes(index));
  return { kind: "completed", imageUrls: urls, ...(grid ? { grid: true } : {}) };
}
