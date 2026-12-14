import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { EncryptJWT, jwtDecrypt } from "jose";
import sharp from "sharp";
import { ENV } from "../_core/env";
import { getGeneratedImageById } from "../repositories/images";
import { uploadFileTo302 } from "./videoTransition302";
import { readOwnedImageBytes } from "./ownedImageBytes";
import { ossConfigFromEnv, publicReferenceKey, putPublicReference } from "./publicReferenceHost";
import { withDeadline } from "./providerDeadline";
import { verify302File } from "./verify302File";
import { isProviderPublicImageUrl } from "../../shared/providerImageUrl";

import { bookAppearanceCrop, type BookAppearanceRole } from "./bookAppearanceCrop";
import { bookSupportSketchSvg, type BookSupportSketch } from "../../shared/bookSupportSketch";

type Scope = { storyId: number; userId: number; imageId: number; roundId: string; allowPublicHosting?: boolean; reuseHostedThumbnail?: boolean; appearance?: BookAppearanceRole };
const audience = "storyboard-preview-cover-copy";
const sessionKey = randomBytes(32);
const key = () => ENV.cookieSecret ? createHash("sha256").update(audience).update("\0").update(ENV.cookieSecret).digest() : sessionKey;
const subject = (s: Scope) => [s.userId, s.storyId, s.imageId, s.roundId, ...(s.appearance ? [
  typeof s.appearance==="string" ? s.appearance : "prop:"+encodeURIComponent(s.appearance.prop)] : [])].join("/");

type ThumbnailScope = Pick<Scope, "userId" | "storyId" | "allowPublicHosting" | "reuseHostedThumbnail"> & {imageId?: number};
function verifiedCopyPath(scope: ThumbnailScope, bytes: Buffer) {
  const key = createHash("sha256").update(JSON.stringify([process.cwd(), scope.userId, scope.storyId, scope.imageId ?? "support-sketch"]))
    .update(bytes).digest("hex");
  return join(tmpdir(), `dt-reference-thumbnails-${process.getuid?.() ?? "local"}`, key);
}

/** Only an explicitly selected, owned private cover can be copied to the provider. */
export function preparePreviewCoverCopy(scope: Scope & { appearance: BookAppearanceRole }, expectedSource?: string): Promise<string | undefined>;
export function preparePreviewCoverCopy(scope: Scope & { appearance?: undefined }, expectedSource?: string): Promise<string>;
export async function preparePreviewCoverCopy(scope: Scope, expectedSource?: string) {
  const image = await getGeneratedImageById(scope.imageId);
  if (!image || image.storyId !== scope.storyId || image.userId !== scope.userId)
    throw new Error("封面已更换，请重新查看试图。");
  if (expectedSource !== undefined && image.imageUrl !== expectedSource) throw new Error("参考图已更换，请重新定位。本次未提交生成。");
  const original = await readOwnedImageBytes(image.imageUrl, scope.userId);
  if (!original && scope.appearance) return;
  if (!original) throw new Error("这张参考原图已经无法读取，请重新关联。");
  const crop = scope.appearance && await bookAppearanceCrop(original.bytes, scope.appearance,
    JSON.stringify([scope.userId,scope.storyId])).catch(() => undefined);
  if (scope.appearance && !crop) return;
  const pipeline = sharp(crop ?? original.bytes, { limitInputPixels: 80_000_000 });
  const meta = await pipeline.metadata();
  const side = Math.max(1, Math.min(768, Math.floor(Math.max(meta.width ?? 0, meta.height ?? 0) / 2)));
  const bytes = await pipeline.rotate().resize(side, side, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
  const verified = await hostVerifiedThumbnail(scope,bytes);
  return new EncryptJWT({ source: image.imageUrl, url: verified.href }).setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setAudience(audience).setSubject(subject(scope)).setExpirationTime("1h").encrypt(key());
}

/** The derived reference contains only geometry, without manuscript text or source pixels. */
export async function prepareBookSupportSketchUrl(scope: Pick<Scope,"userId" | "storyId">, sketch: BookSupportSketch) {
  const bytes = await sharp(Buffer.from(bookSupportSketchSvg(sketch))).jpeg({quality:88}).toBuffer();
  return (await hostVerifiedThumbnail({userId:scope.userId,storyId:scope.storyId,reuseHostedThumbnail:true}, bytes)).href;
}

async function hostVerifiedThumbnail(scope: ThumbnailScope, bytes: Buffer) {
  const fileName = `reference-${randomUUID()}.jpg`;
  const verify = async (url: URL) => {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`http-${response.status}`);
    }
    if (!/^image\/jpeg(?:;|$)/i.test(response.headers.get("content-type") ?? "") ||
      !Buffer.from(await response.arrayBuffer()).equals(bytes)) throw new Error("invalid-copy");
  };
  const verifyWithinDeadline = (url: URL) => withDeadline(verify(url), 20_000, "verify-timeout");
  const summary = (error: unknown) => {
    if (!(error instanceof Error)) return "transport-or-address";
    if (/^(?:http-\d{3}|invalid-copy|(?:upload|verify)-timeout)$/.test(error.message)) {
      return error.message;
    }
    const httpMatch = /HTTP\s+(\d{3})/i.exec(error.message);
    if (httpMatch) return `http-${httpMatch[1]}`;
    return "transport-or-address";
  };
  const config = scope.allowPublicHosting ? ossConfigFromEnv() : undefined;
  // A previous upload supplies an address only. Check the current owner's pixels
  // and mint a fresh round-bound receipt even when the address can be reused.
  const cache = scope.reuseHostedThumbnail ? verifiedCopyPath(scope, bytes) : undefined;
  let verified: URL | undefined;
  if (cache) {
    try { verified = await verify302File(new URL(await readFile(cache, "utf8")), verifyWithinDeadline); }
    catch { /* Missing, expired, or changed copy. Prepare the authorized thumbnail below. */ }
  }
  if (!verified && config) {
    try {
      const hosted = await withDeadline(putPublicReference({ key: publicReferenceKey(fileName, bytes), bytes,
        contentType: "image/jpeg", config }), 30_000, "upload-timeout");
      if (!hosted || !isProviderPublicImageUrl(hosted)) throw new Error("invalid-copy");
      const url = new URL(hosted);
      await verifyWithinDeadline(url);
      verified = url;
    } catch (error) {
      console.warn("[reference-thumbnail] OSS", summary(error));
    }
  }
  if (!verified) {
    let stage = "上传缩图";
    try {
      const address = await withDeadline(uploadFileTo302({ fileName, contentType: "image/jpeg", bytes }), 30_000, "upload-timeout");
      stage = "校验缩图地址";
      const url = new URL(address);
      stage = "回读缩图";
      verified = await verify302File(url, verifyWithinDeadline);
    } catch (error) {
      const code = summary(error);
      console.warn("[reference-thumbnail] 302", stage, code);
      const httpSuffix = /^http-(\d{3})$/.exec(code)?.[1];
      throw new Error(`302 ${stage}失败${httpSuffix ? `（HTTP ${httpSuffix}）` : ""}。本次没有提交生成。`);
    }
    if (cache) try {
      await mkdir(dirname(cache), { recursive: true, mode: 0o700 });
      const temporary = cache + "." + randomUUID();
      await writeFile(temporary, verified.href, { mode: 0o600 });
      await rename(temporary, cache);
    } catch { /* The verified URL remains usable for this round. */ }
  }
  return verified;
}

export async function openPreviewCoverCopy(receipt: string, scope: Scope) {
  try {
    const { payload } = await jwtDecrypt(receipt, key(), { audience, subject: subject(scope),
      keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"] });
    if (typeof payload.source !== "string" || typeof payload.url !== "string") throw new Error();
    return { source: payload.source, url: payload.url };
  } catch {
    throw new Error("这轮封面缩图凭据已失效，请重新查看报价。");
  }
}
