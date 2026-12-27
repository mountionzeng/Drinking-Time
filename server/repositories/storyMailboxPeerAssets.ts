import path from "node:path";
import { resolveManagedAudioPath, isValidAudioStorageKey } from "../services/audioMedia";
import { localVideoDir } from "../services/videoMedia";
import { localImagePathForUrl } from "../services/imageAssets";
import { and, asc, eq } from "drizzle-orm";
import * as s from "../../drizzle/schema";
import type { CollaborationAsset } from "../../shared/collaborationVideoTrack";
import { mailboxDigest, type MailboxPackage, type MailboxSql } from "./storyMailboxPackage";
import { getDb, memoryState } from "./runtime";

// The poll needs identities, readiness and display names, never generation parameters.
export async function peerAssetList(storyId: number, userId: number, baseline: MailboxPackage, sql?: MailboxSql | null) {
  return listMediaFiles(storyId, userId, baseline, sql);
}

// Owner-only file listing also includes imported music and retained collaboration assets.
export function ownedStoryMedia(storyId: number, userId: number) {
  return listMediaFiles(storyId, userId, null);
}

async function listMediaFiles(storyId: number, userId: number, baseline: MailboxPackage | null, sql?: MailboxSql | null) {
  const db = sql === undefined ? await getDb() : sql;
  const image = s.generatedImages, video = s.videoTakes, audio = s.storyAudioAssets;
  const owned = (r: { storyId: number | null; userId: number | null }) => r.storyId === storyId && r.userId === userId;
  const [images, videos, sounds, signals] = db ? await Promise.all([
    db.select({ id: image.id, url: image.imageUrl, name: image.shotNo, key: image.imageKey }).from(image).where(and(eq(image.storyId, storyId), eq(image.userId, userId))),
    db.select({ id: video.id, url: video.videoUrl, file: video.videoKey, duration: video.durationSec, provider: video.provider, model: video.model }).from(video)
      .where(and(eq(video.storyId, storyId), eq(video.userId, userId), eq(video.status, "available"))),
    db.select({ id: audio.id, name: audio.displayName, format: audio.codecName, file: audio.storageKey, duration: audio.durationFrames, checksum: audio.checksum }).from(audio)
      .where(and(eq(audio.storyId, storyId), eq(audio.userId, userId), eq(audio.status, "ready"), baseline ? eq(audio.sourceKind, "tts") : undefined)),
    db.select({ id: s.imageSignals.id, imageId: s.imageSignals.imageId, action: s.imageSignals.action }).from(s.imageSignals)
      .where(and(eq(s.imageSignals.storyId, storyId), eq(s.imageSignals.userId, userId))).orderBy(asc(s.imageSignals.createdAt), asc(s.imageSignals.id)),
  ]) : [
    memoryState.generatedImages.filter(owned).map(r => ({ id: r.id, url: r.imageUrl, name: r.shotNo, key: r.imageKey })),
    memoryState.videoTakes.filter(r => owned(r) && r.status === "available").map(r => ({ id: r.id, url: r.videoUrl, file: r.videoKey, duration: r.durationSec, provider: r.provider, model: r.model })),
    memoryState.storyAudioAssets.filter(r => owned(r) && r.status === "ready" && (!baseline || r.sourceKind === "tts")).map(r => ({ id: r.id, name: r.displayName, format: r.codecName, file: r.storageKey, duration: r.durationFrames, checksum: r.checksum })),
    memoryState.imageSignals.filter(owned).sort((a, b) => +a.createdAt - +b.createdAt || a.id - b.id),
  ];
  const imageActions = new Map(signals.map(s => [s.imageId, s.action]));
  const result: (CollaborationAsset & { file: string; mime?: string })[] = [];
  const collect = (kind: CollaborationAsset["kind"], id: number, label: string, source: unknown, file: string, mime?: string) =>
    result.push({ id: "asset:" + kind + ":" + id, kind, label, file, mime, revision: mailboxDigest([kind, id, source]) });
  const oldImages = new Set(baseline?.images.map(i => i.id)), oldTakes = new Set(baseline?.videos.map(v => v.id)), oldAudio = new Set(baseline?.audio.map(a => a.id));
  for (const r of images) if (!oldImages.has(r.id) && imageActions.get(r.id) !== "swipe_left" && (!baseline || !r.key?.startsWith("collaboration-")) && /^\/(api\/images|local-images)\/[\w.-]+\.(png|jpe?g|webp|gif|avif)$/i.test(r.url))
    collect("image", r.id, (r.name ? r.name + " · " : "") + "#" + r.id, r.url, localImagePathForUrl(r.url)!);
  for (const r of videos) if (!oldTakes.has(r.id) && (!baseline || !(r.provider === "local" && r.model === "collaboration")) && r.duration && r.duration > 0 &&
      r.url === "/api/videos/" + r.file && (new RegExp("^take-" + r.id + "\\.(mp4|mov|webm)$").test(r.file || "") || (!baseline && /^(?:mailbox|collaboration)-[a-f0-9-]+\.(mp4|mov|webm)$/.test(r.file || ""))))
    collect("video", r.id, "#" + r.id, [r.file, r.duration], path.join(localVideoDir(), r.file!));
  for (const r of sounds) if (!oldAudio.has(r.id) && isValidAudioStorageKey(r.file) && r.duration && r.duration > 0)
    collect("audio", r.id, r.name || "#" + r.id, [r.file, r.duration, r.checksum], resolveManagedAudioPath(r.file), r.format === "mp3" ? "audio/mpeg" : r.format === "aac" ? "audio/mp4" : r.format?.startsWith("pcm") ? "audio/wav" : undefined);
  return result;
}
