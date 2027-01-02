import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import * as s from "../../drizzle/schema";
import type { AdoptPeerClip } from "../../shared/collaborationVideoTrack";
import { timelineMsToFrames, type StoryTimelineItem, type StoryTimelineOverlay } from "../../shared/storyMaterial";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import { audioTrackId, insertAudioClip, normalizeAudioState } from "../../shared/timelineAudioModel";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { mailboxMediaChanges } from "./storyMailboxVideoTracks";
import { appendVideoEditRevision } from "../persistence/videoEditHistory";
import { projectLegacyTimelineMedia } from "../services/legacyTimelineMedia";
import { localImagePathForUrl } from "../services/imageAssets";
import { localVideoDir } from "../services/videoMedia";
import { mintAudioStorageKey, resolveManagedAudioPath } from "../services/audioMedia";
import { linkOrCopyImmutableFile } from "../services/immutableMediaLink";
import { memoryState, nextMemoryId } from "./runtime";
import { requireMailboxPair, withMailboxPair, mailboxGone } from "./storyMailbox";
import { canDeliverUpdate } from "./memorySpace";
import { receivedVideoBaseline, sharedAudioIds, storyCollaborations } from "./storyMailboxCollaborationReview";
import { getMailboxHandoff, mailboxHandoffEnabled } from "./storyMailboxHandoff";
import { captureMailboxPackage } from "./storyMailboxPackage";
import { peerAssetList } from "./storyMailboxPeerAssets";
import { decodeStoryTimelinePayload, encodeStoryTimelinePayload } from "./timelineCodec";
import { placePeerVideo } from "./storyMailboxAdoptClip";
import { authorTimelineForAdopt } from "./storyMailboxAdoptTimeline";

/** Copy only the dropped asset and commit its placement with the target timeline revision. */
export async function adoptPeerAsset(userId: number, input: AdoptPeerClip) {
  const match = (await storyCollaborations(userId, input.storyId)).find(m => m.thread.id === input.threadId);
  if (!match || !match.thread.copyStoryId || match.origin.snapshot.selection) throw mailboxGone();
  const { thread } = match, owner = thread.senderId === userId;
  const peerId = owner ? thread.recipientId : thread.senderId;
  const peerStory = owner ? thread.copyStoryId! : thread.sourceStoryId;
  const base = owner ? await receivedVideoBaseline(thread.id, peerId) : match.origin;
  if (!base) throw mailboxGone();
  const mine = input.clipId.startsWith("audio:") && !owner
    ? (await receivedVideoBaseline(thread.id, userId))?.snapshot.audio : match.origin.snapshot.audio;
  const undo: Array<() => void> = [], files: string[] = [];
  const copy = async (src: string, dest: string) => {
    await linkOrCopyImmutableFile(src, dest);
    files.push(dest);
  };
  const conflict = () => new TRPCError({ code: "CONFLICT", message: "自己的剪辑线或好友素材已更新，请刷新页面后重新拖入。" });
  try {
    return await withMailboxPair(userId, peerId, async sql => {
      await requireMailboxPair(sql, userId, peerId);
      if (!await canDeliverUpdate(thread.id,peerId,userId,sql)) throw mailboxGone();
      const handoff = await getMailboxHandoff(match.collaboration.handoffId, sql);
      if (!mailboxHandoffEnabled() || !handoff?.confirmedAt || !handoff.snapshot.shareCollaboration || handoff.snapshot.selection ||
          handoff.shareHash !== match.collaboration.generation || handoff.userId !== thread.senderId || handoff.sourceStoryId !== thread.sourceStoryId) throw mailboxGone();
      const stories = sql ? await sql.select().from(s.stories).where(inArray(s.stories.id, [input.storyId, peerStory])).orderBy(asc(s.stories.id)).for("update") : memoryState.stories;
      const target = stories.find(st => st.id === input.storyId && st.userId === userId);
      if (!target || !stories.some(st => st.id === peerStory && st.userId === peerId)) throw mailboxGone();
      // 作者自己的剪辑线还没落库时按投影补一条，而不是误判成并发冲突。
      const adoptedTimeline = await authorTimelineForAdopt(target, input.expectedVersion, sql, undo);
      if (!adoptedTimeline) throw conflict();
      const timeline = adoptedTimeline.timeline;
      const assets = await peerAssetList(peerStory, peerId, base.snapshot, sql);
      const source = await captureMailboxPackage(peerStory, peerId, sql);
      const placed = !input.clipId.startsWith("asset:");
      const edit = placed ? mailboxMediaChanges(base.snapshot, source, assets, true, sharedAudioIds(base.snapshot.audio, mine ?? []))
        .find(c => c.id === input.clipId && c.revision === input.revision && c.change !== "removed") : undefined;
      if (placed && !edit) throw conflict();
      const asset = assets.find(a => a.id === (edit?.audioAssetId ?? input.clipId));
      if (!placed && asset?.revision !== input.revision) throw conflict();
      const start = edit?.startFrame ?? input.startFrame;
      if (start == null) throw conflict();
      const at = new Date(), sourceId = Number(asset?.id.split(":")[2]);
      const overlaps = (frame: number, duration: number) => edit && frame < start + edit.durationFrames && start < frame + duration;
      const occupied = () => new TRPCError({ code: "CONFLICT", message: "原时间位置已有内容，请拖到另一条空轨。" });
      const payload = decodeStoryTimelinePayload(timeline.items);
      const items = payload.items as StoryTimelineItem[];
      const rows = buildTimelineLayout(items.filter(i => i.included !== false));
      const host = rows.filter(r => r.startFrame <= start).sort((a,b) => b.startFrame - a.startFrame)[0] ?? rows[0];
      const scope = { storyId: input.storyId, userId };
      let assetId: number | undefined;
      if (edit?.mediaKind === "subtitle") {
        const state = payload.extensions?.subtitleTracks == null ? projectLegacyTimelineMedia(target.body).subtitleState : normalizeSubtitleState(payload.extensions.subtitleTracks);
        let track = input.targetTrackId ? state.tracks.find(t => t.id === input.targetTrackId) : state.tracks[0];
        if (!track || !edit.label?.trim()) throw conflict();
        if (track.cues.some(c => overlaps(c.startFrame, c.durationFrames))) {
          if (state.tracks.some(t => t.cues.some(c => c.startFrame === start && c.durationFrames === edit.durationFrames && c.text === edit.label)))
            throw new TRPCError({ code: "CONFLICT", message: "原时间位置已有内容，这条字幕已在自己的剪辑中。" });
          track = { id: randomUUID(), cues: [] };
          state.tracks.push(track);
        }
        track.cues.push({ id: randomUUID(), text: edit.label, startFrame: start, durationFrames: edit.durationFrames,
          provenance: { kind: "manual" }, textEdited: true, timingEdited: true, sourceTextRevision: 0, textRevision: 1 });
        track.cues.sort((a, b) => a.startFrame - b.startFrame);
        payload.extensions = { ...payload.extensions, subtitleTracks: state };
      } else if (asset?.kind === "audio" || edit?.ownAudioId) {
        const localId = edit?.ownAudioId;
        const table = s.storyAudioAssets;
        const audio = !localId ? source.audio.find(a => a.id === sourceId)
          : sql ? (await sql.select().from(table).where(and(eq(table.id, localId), eq(table.storyId, input.storyId),
              eq(table.userId, userId), eq(table.status, "ready"))).limit(1))[0]
          : memoryState.storyAudioAssets.find(a => a.id === localId && a.storyId === input.storyId && a.userId === userId && a.status === "ready");
        if (!audio?.durationFrames) throw conflict();
        const mix = edit?.audioEdit;
        if (edit && (!mix || mix.sourceOutFrame > audio.durationFrames)) throw conflict();
        const kind = input.audioKind ?? mix?.kind ?? (audio.mediaKind === "unknown" ? "sfx" : audio.mediaKind);
        const state = payload.extensions?.audioTracks == null ? projectLegacyTimelineMedia(target.body).audioState : normalizeAudioState(payload.extensions.audioTracks);
        const track = state.tracks.find(t => t.kind === kind && (!input.targetTrackId || audioTrackId(t) === input.targetTrackId));
        if (!track) throw conflict();
        if (edit && track.clips.some(c => overlaps(c.timelineStartFrame, c.durationFrames))) throw occupied();
        if (localId) assetId = localId;
        else {
          const { id: _, ...fields } = audio;
          const storageKey = mintAudioStorageKey();
          await copy(resolveManagedAudioPath(audio.storageKey), resolveManagedAudioPath(storageKey));
          const row = { ...fields, ...scope, storageKey, sourceKind: "local-upload" as const, sourceKey: null, provenance: null, createdAt: at, updatedAt: at };
          assetId = sql ? Number((await sql.insert(s.storyAudioAssets).values(row))[0].insertId) : nextMemoryId("storyAudioAsset");
          if (!sql) {
            memoryState.storyAudioAssets.push({ ...row, id: assetId });
            undo.push(() => { memoryState.storyAudioAssets = memoryState.storyAudioAssets.filter(r => r.id !== assetId); });
          }
        }
        const id = randomUUID();
        const added = insertAudioClip(state, { ...mix, id, kind, trackId: audioTrackId(track), assetId, timelineStartFrame: start,
          sourceOutFrame: mix?.sourceOutFrame ?? audio.durationFrames, ...(kind === "dialogue" ? { speakerId: "unassigned" } : {}) });
        if (added.status === "error") throw new TRPCError({ code: "BAD_REQUEST", message: added.message });
        if (mix?.muted) added.state.tracks.flatMap(t => t.clips).find(c => c.id === id)!.muted = true;
        payload.extensions = { ...payload.extensions, audioTracks: added.state };
      } else {
        if (!asset) throw conflict();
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
