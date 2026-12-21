import { isDeepStrictEqual } from "node:util";
import { bookMotionModels } from "../../shared/bookMotionModels";
import { withVideoElementRule } from "../../shared/videoMotionPolicy";
import type { VideoTake } from "../../drizzle/schema";
import { isAuthDisabled } from "../_core/authMode";
import { ENV } from "../_core/env";
import { normalize302BaseUrl } from "./api302Base";
import { bookMotionPayload } from "./bookMotion302";

// The dashboard is account-wide. Only the private loopback editor may consult it.
export function canRecoverWanReceipt(take: VideoTake) {
  return isAuthDisabled() && !!ENV.api302Key && !take.taskId && take.provider === "302" &&
    take.model === bookMotionModels["video.wan-fast"].model && !!take.durationSec && !!take.sourceImageId;
}

type RecordPage = { items?: { req?: string; resp?: string }[]; pagination?: { total_page?: number } };

export function matchWanReceipt(page: RecordPage, expected: ReturnType<typeof bookMotionPayload>, createdAt: number) {
  if (!Array.isArray(page.items) || page.pagination?.total_page !== 1) return;
  const ids = new Set<string>();
  for (const item of page.items) {
    if (typeof item.req !== "string" || typeof item.resp !== "string") return;
    try {
      const request = JSON.parse(item.req);
      if (!isDeepStrictEqual(request, expected)) continue;
      const receipt = JSON.parse(item.resp);
      const time = Date.parse(receipt.created_at);
      if (receipt.model !== bookMotionModels["video.wan-fast"].model || !Number.isFinite(time) ||
          time < createdAt - 5000 || time > createdAt + 240000 ||
          typeof receipt.id !== "string" || !/^[\w.-]{1,150}$/u.test(receipt.id)) return;
      ids.add(receipt.id);
    } catch { return; }
  }
  return ids.size === 1 ? [...ids][0] : undefined;
}

/** Only an exact match of the original PNG, outgoing prompt and all render parameters can restore a handle. */
export async function findWanReceipt(take: VideoTake, png: Buffer) {
  const createdAt = new Date(take.createdAt).getTime();
  const url = new URL("/dashboard/api-record", normalize302BaseUrl(ENV.api302BaseUrl));
  url.search = new URLSearchParams({ page: "1", limit: "2", start_time: String(Math.floor(createdAt / 1000) - 5),
    end_time: String(Math.min(Math.ceil(createdAt / 1000) + 300, Math.floor(Date.now() / 1000))) }).toString();
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Authorization: "Bearer " + ENV.api302Key, "Accept-Encoding": "identity" } });
  if (!response.ok) return;
  const expected = bookMotionPayload("video.wan-fast", { prompt: withVideoElementRule(take.prompt),
    sourceImage: "data:image/png;base64," + png.toString("base64"), durationSec: take.durationSec! });
  return matchWanReceipt(await response.json(), expected, createdAt);
}
