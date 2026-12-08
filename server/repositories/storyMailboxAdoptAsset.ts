import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, rm } from "node:fs/promises";
import path from "node:path";
import * as s from "../../drizzle/schema";
import type { AdoptPeerClip } from "../../shared/collaborationVideoTrack";
import { timelineMsToFrames, type StoryTimelineItem, type StoryTimelineOverlay } from "../../shared/storyMaterial";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import { insertAudioClip, normalizeAudioState } from "../../shared/timelineAudioModel";
import { appendVideoEditRevision } from "../persistence/videoEditHistory";
import { projectLegacyTimelineMedia } from "../services/legacyTimelineMedia";
import { localImagePathForUrl } from "../services/imageAssets";
import { localVideoDir } from "../services/videoMedia";
import { mintAudioStorageKey, resolveManagedAudioPath } from "../services/audioMedia";
import { memoryState, nextMemoryId } from "./runtime";
import { requireMailboxPair, withMailboxPair, mailboxGone } from "./storyMailbox";
import { receivedVideoBaseline, storyCollaborations } from "./storyMailboxCollaborationReview";
import { getMailboxHandoff, mailboxHandoffEnabled } from "./storyMailboxHandoff";
import { captureMailboxPackage } from "./storyMailboxPackage";
import { peerAssetList } from "./storyMailboxPeerAssets";
import { decodeStoryTimelinePayload, encodeStoryTimelinePayload } from "./timelineCodec";
import { placePeerVideo } from "./storyMailboxAdoptClip";

/** Copy only the dropped asset and commit its placement with the target timeline revision. */
export async function adoptPeerAsset(userId: number, input: AdoptPeerClip & { startFrame: number }) {
  const match = (await storyCollaborations(userId, input.storyId)).find(m => m.thread.id === input.threadId);
  if (!match || !match.thread.copyStoryId || match.origin.snapshot.selection) throw mailboxGone();
  const { thread } = match, owner = thread.senderId === userId;
  const peerId = owner ? thread.recipientId : thread.senderId;
  const peerStory = owner ? thread.copyStoryId! : thread.sourceStoryId;
  const base = owner ? await receivedVideoBaseline(thread.id, peerId) : match.origin;
  if (!base) throw mailboxGone();
  const undo: Array<() => void> = [], files: string[] = [];
  const copy = async (src: string, dest: string) => {
    await copyFile(src, dest, constants.COPYFILE_EXCL);
    files.push(dest);
  };
  const conflict = () => new TRPCError({ code: "CONFLICT", message: "自己的剪辑线或好友素材已更新，请刷新页面后重新拖入。" });
  try {
    return await withMailboxPair(userId, peerId, async sql => {
      await requireMailboxPair(sql, userId, peerId);
      const handoff = await getMailboxHandoff(match.collaboration.handoffId, sql);
      if (!mailboxHandoffEnabled() || !handoff?.confirmedAt || !handoff.snapshot.shareCollaboration || handoff.snapshot.selection ||
          handoff.shareHash !== match.collaboration.generation || handoff.userId !== thread.senderId || handoff.sourceStoryId !== thread.sourceStoryId) throw mailboxGone();
      const stories = sql ? await sql.select().from(s.stories).where(inArray(s.stories.id, [input.storyId, peerStory])).orderBy(asc(s.stories.id)).for("update") : memoryState.stories;
      const target = stories.find(st => st.id === input.storyId && st.userId === userId);
      if (!target || !stories.some(st => st.id === peerStory && st.userId === peerId)) throw mailboxGone();
      const [timeline] = sql ? await sql.select().from(s.storyTimelines).where(and(eq(s.storyTimelines.storyId, input.storyId), eq(s.storyTimelines.userId, userId))).for("update")
        : memoryState.storyTimelines.filter(r => r.storyId === input.storyId && r.userId === userId);
      if (!timeline || timeline.version !== input.expectedVersion) throw conflict();
      const asset = (await peerAssetList(peerStory, peerId, base.snapshot, sql)).find(a => a.id === input.clipId);
      if (!asset || asset.revision !== input.revision) throw conflict();
      const sourceId = Number(asset.id.split(":")[2]), at = new Date(), start = input.startFrame;
      const source = await captureMailboxPackage(peerStory, peerId, sql);
      const payload = decodeStoryTimelinePayload(timeline.items);
      const items = payload.items as StoryTimelineItem[];
      const rows = buildTimelineLayout(items.filter(i => i.included !== false));
      const host = rows.filter(r => r.startFrame <= start).sort((a,b) => b.startFrame - a.startFrame)[0] ?? rows[0];
      const scope = { storyId: input.storyId, userId };
      let assetId: number;
      if (asset.kind === "audio") {
        const audio = source.audio.find(a => a.id === sourceId);
        if (!audio?.durationFrames) throw conflict();
        const { id: _, ...fields } = audio;
        const storageKey = mintAudioStorageKey();
        await copy(resolveManagedAudioPath(audio.storageKey), resolveManagedAudioPath(storageKey));
        const row = { ...fields, ...scope, storageKey, sourceKind: "local-upload" as const, sourceKey: null, provenance: null, createdAt: at, updatedAt: at };
        assetId = sql ? Number((await sql.insert(s.storyAudioAssets).values(row))[0].insertId) : nextMemoryId("storyAudioAsset");
        if (!sql) {
          memoryState.storyAudioAssets.push({ ...row, id: assetId });
          undo.push(() => { memoryState.storyAudioAssets = memoryState.storyAudioAssets.filter(r => r.id !== assetId); });
        }
        const kind = input.audioKind ?? (audio.mediaKind === "unknown" ? "sfx" : audio.mediaKind);
        const state = payload.extensions?.audioTracks == null ? projectLegacyTimelineMedia(target.body).audioState : normalizeAudioState(payload.extensions.audioTracks);
        const added = insertAudioClip(state, { id: randomUUID(), kind, assetId, timelineStartFrame: start, sourceOutFrame: audio.durationFrames, ...(kind === "dialogue" ? { speakerId: "unassigned" } : {}) });
        if (added.status === "error") throw new TRPCError({ code: "BAD_REQUEST", message: added.message });
        payload.extensions = { ...payload.extensions, audioTracks: added.state };
      } else {
        if (!host) throw new TRPCError({ code: "BAD_REQUEST", message: "请先在自己的时间线上放入一个镜头。" });
        if (asset.kind === "image") {
          const image = source.images.find(i => i.id === sourceId);
          if (!image) throw conflict();
          const { id: _, ...fields } = image;
          let imageUrl = image.imageUrl;
          const local = localImagePathForUrl(imageUrl);
          if (!local) throw conflict();
          const name = "collaboration-" + randomUUID() + path.extname(local);
          await copy(local, path.join(path.dirname(local), name));
          imageUrl = "/api/images/" + name;
          const row = { ...fields, ...scope, projectId: null, parentImageId: null, imageKey: name, imageUrl, shotIdentity: host.item.stableShotId,
            shotNo: null, isCurrent: false, createdAt: at };
          assetId = sql ? Number((await sql.insert(s.generatedImages).values(row))[0].insertId) : nextMemoryId("generatedImage");
          if (!sql) {
            memoryState.generatedImages.push({ ...row, id: assetId });
            undo.push(() => { memoryState.generatedImages = memoryState.generatedImages.filter(r => r.id !== assetId); });
          }
          payload.items = items.map(i => i !== host.item ? i : { ...i, imageClips: [...(i.imageClips ?? []),
            { id: randomUUID(), imageId: assetId, imageUrl, label: asset.label, offsetFrames: Math.max(0, start - host.startFrame),
              timelineStartFrame: start, durationFrames: Math.max(1, host.endFrame - Math.max(start, host.startFrame)), visualLayer: input.layer }] });
        } else {
          const take = source.videos.find(v => v.id === sourceId);
          if (!take?.videoKey || !take.durationSec) throw conflict();
          const { id: _, ...fields } = take;
          const row = { ...fields, ...scope, stableShotId: host.item.stableShotId, sourceImageId: null, model: "collaboration", provider: "local", videoUrl: null, videoKey: null, createdAt: at, updatedAt: at };
          assetId = sql ? Number((await sql.insert(s.videoTakes).values(row))[0].insertId) : nextMemoryId("videoTake");
          const key = "take-" + assetId + path.extname(take.videoKey), url = "/api/videos/" + key;
          await copy(path.join(localVideoDir(), take.videoKey), path.join(localVideoDir(), key));
          const range = { ...scope, stableShotId: host.item.stableShotId, takeId: assetId, startSec: 0, endSec: take.durationSec, label: asset.label, source: "manual" as const, createdAt: at, updatedAt: at };
          const rangeId = sql ? Number((await sql.insert(s.videoTakeRanges).values(range))[0].insertId) : nextMemoryId("videoTakeRange");
          if (sql) await sql.update(s.videoTakes).set({ videoUrl: url, videoKey: key }).where(eq(s.videoTakes.id, assetId));
          else {
            memoryState.videoTakes.push({ ...row, id: assetId, videoUrl: url, videoKey: key });
            memoryState.videoTakeRanges.push({ ...range, id: rangeId });
            undo.push(() => {
              memoryState.videoTakes = memoryState.videoTakes.filter(r => r.id !== assetId);
              memoryState.videoTakeRanges = memoryState.videoTakeRanges.filter(r => r.id !== rangeId);
            });
          }
          Object.assign(payload, placePeerVideo(items, (payload.overlays ?? []) as StoryTimelineOverlay[], { ...input, clipId: randomUUID() },
            { start, frames: timelineMsToFrames(take.durationSec * 1000), shot: host.item.stableShotId, existed: false, revision: input.revision }, host, assetId, rangeId, url));
        }
      }
      const patch = { version: timeline.version + 1, updatedAt: at, items: encodeStoryTimelinePayload(appendVideoEditRevision({
        currentVersion: timeline.version, currentValue: timeline.items, next: payload, previousStoryBody: target.body, nextStoryBody: target.body, savedAt: +at,
      })) };
      if (sql) await sql.update(s.storyTimelines).set(patch).where(eq(s.storyTimelines.id, timeline.id));
      else {
        const before = { ...timeline };
        undo.push(() => { Object.assign(timeline, before); });
        Object.assign(timeline, patch);
      }
      return { version: patch.version, assetId };
    }, () => undo.reverse().forEach(revert => revert()));
  } catch (error) {
    await Promise.all(files.map(file => rm(file, { force: true })));
    throw error;
  }
}
