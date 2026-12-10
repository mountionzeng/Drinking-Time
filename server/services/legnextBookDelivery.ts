import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { localImageDir } from "./imageGen";
import { isLegnextImageUrl } from "./legnextImageDownload";

export type LegnextDelivery = { urls: string[]; grid: boolean };

// Capability URLs belong to the server. Only the downloaded PNGs are served by /api/images/:file.
function receiptFile(key: string) {
  return path.join(localImageDir(), ".legnext-receipts", key + ".json");
}

export function bookDelivery(urls: unknown[], grid: boolean): LegnextDelivery | undefined {
  if (urls.length !== (grid ? 1 : 4)) return;
  try {
    if (urls.every(url => typeof url === "string" && isLegnextImageUrl(new URL(url)))) return { urls: urls as string[], grid };
  } catch { /* An unusable provider URL must not replace an earlier usable batch. */ }
}

export async function savedBookDelivery(key: string) {
  try {
    const data = JSON.parse(await readFile(receiptFile(key), "utf8"));
    if (typeof data?.grid === "boolean" && Array.isArray(data.urls)) return bookDelivery(data.urls, data.grid);
  } catch { /* Older receipts predate this download list. */ }
}

export async function saveBookDelivery(key: string, delivery: LegnextDelivery) {
  const file = receiptFile(key);
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    await mkdir(path.dirname(file), { recursive:true, mode:0o700 });
    await writeFile(temp, JSON.stringify(delivery), { mode:0o600 });
    await rename(temp, file);
  } finally { await rm(temp, {force:true}).catch(() => undefined); }
}

export async function clearBookDelivery(receipt: string | null | undefined) {
  if (!receipt?.startsWith("legnext:")) return;
  const key = createHash("sha256").update(receipt.slice("legnext:".length)).digest("hex");
  await rm(receiptFile(key), {force:true}).catch(() => undefined);
}
