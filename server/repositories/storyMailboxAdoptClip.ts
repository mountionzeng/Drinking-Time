import { TRPCError } from "@trpc/server";
import { and, eq, inArray, asc } from "drizzle-orm";
import { constants } from "node:fs";
import { copyFile, mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as s from "../../drizzle/schema";
import { DEFAULT_TIMELINE_TRANSFORM, DEFAULT_TIMELINE_VIDEO_EFFECTS, timelineFramesToMs, type StoryTimelineItem, type StoryTimelineOverlay } from "../../shared/storyMaterial";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import { appendVideoEditRevision } from "../persistence/videoEditHistory";
import { localVideoDir } from "../services/videoMedia";
import { renderCollaborationClip } from "../services/videoExport";
import { probeVideoFileMetadata } from "../services/videoConform";
import { memoryState, nextMemoryId } from "./runtime";
import { mailboxGone, requireMailboxPair, withMailboxPair } from "./storyMailbox";
import { canDeliverUpdate } from "./memorySpace";
import { returnedFilm, storyCollaborations, mailboxPeerVideoPreview, receivedVideoBaseline } from "./storyMailboxCollaborationReview";
import { authorTimelineForAdopt } from "./storyMailboxAdoptTimeline";
import { getMailboxHandoff, mailboxHandoffEnabled } from "./storyMailboxHandoff";
import { captureMailboxPackage, mailboxDigest } from "./storyMailboxPackage";
import { collaborationPlacement, changedPreviewSegment } from "./storyMailboxVideoTracks";
import { decodeStoryTimelinePayload, encodeStoryTimelinePayload } from "./timelineCodec";
import { getStoryTimeline } from "./timelines";
import { getStoryById } from "./stories";

const conflict = () => new TRPCError({ code: "CONFLICT", message: "自己的剪辑线已在别处更新，请刷新页面后重新拖入。" });
type Placement = NonNullable<ReturnType<typeof collaborationPlacement>>;
type Input = { storyId: number; threadId: string; clipId: string; revision: string; expectedVersion: number; layer: number };

function placementHost(rows: ReturnType<typeof buildTimelineLayout>, clipId: string, placement: Placement) {
  const own = rows.find(r => r.item.stableShotId === placement.shot);
  if (clipId.startsWith("primary:") && own) return own;
  if (own && placement.start >= own.startFrame && placement.start < own.endFrame) return own;
  return rows.filter(r => r.startFrame <= placement.start).sort((a, b) => b.startFrame - a.startFrame)[0] ?? rows[0];
}

function friendClipId(input: Input) {
  return "friend-" + mailboxDigest([input.threadId, input.clipId]).slice(0, 32);
}

export function placePeerVideo(items: StoryTimelineItem[], overlays: StoryTimelineOverlay[], input: Input, p: Placement,
  host: ReturnType<typeof buildTimelineLayout>[number], takeId: number, rangeId: number, videoUrl = `/api/videos/take-${takeId}.mp4`) {
  const durationMs = timelineFramesToMs(p.frames);
  const edited = input.clipId.slice(input.clipId.indexOf(":") + 1);
  const primary = input.clipId.startsWith("primary:") && p.shot === host.item.stableShotId;
  const overlay = p.existed && input.clipId.startsWith("overlay:") && overlays.find(o => o.id === edited);
  if (overlay) return { items, overlays: overlays.map(o => o === overlay ? { ...o, takeId, videoUrl,
    startFrame: p.start, targetEndFrame: p.start + p.frames, endFrame: p.start + p.frames, mediaEndFrame: p.start + p.frames,
    visualLayer: input.layer, transform: DEFAULT_TIMELINE_TRANSFORM, effects: DEFAULT_TIMELINE_VIDEO_EFFECTS } : o) };
  const editId = p.existed && input.clipId.startsWith("clip:") ? edited : friendClipId(input);
  const original = buildTimelineLayout(items.filter(i => i.included !== false));
  const start = primary ? p.start : Math.min(host.startFrame, p.start);
  const length = primary ? p.frames : Math.max(host.endFrame, p.start + p.frames) - start;
  const next = items.map(item => {
    const clips = item.visualClips?.filter(c => c.id !== editId);
    if (item !== host.item) return clips?.length !== item.visualClips?.length ? { ...item, visualClips: clips } : item;
    const timing = { timelineStartFrame: start, durationFrames: length, plannedDurationMs: timelineFramesToMs(length) };
    if (primary) return { ...item, ...timing, visualClipsReplacePrimary: false, visualLayer: input.layer,
      transform: DEFAULT_TIMELINE_TRANSFORM, primaryVideoEdit: { takeId, sourceStartSec: 0, sourceEndSec: durationMs / 1000, effects: DEFAULT_TIMELINE_VIDEO_EFFECTS } };
    const offset = timelineFramesToMs(host.startFrame - start);
    return { ...item, ...timing, visualClips: [...(clips ?? []).map(c => offset ? { ...c, offsetMs: c.offsetMs + offset } : c),
      { id: editId, takeId, rangeId, videoUrl, sourceStableShotId: item.stableShotId, label: "好友剪辑",
        visualLayer: input.layer, sourceStartSec: 0, sourceEndSec: durationMs / 1000, offsetMs: timelineFramesToMs(p.start - start), durationMs }] };
  });
  // Pin legacy implicit starts only if this one adoption would ripple a neighbour.
  const before = new Map(original.map(row => [row.item.stableShotId, row]));
  let cursor = 0;
  for (const item of [...next].filter(i => i.included !== false).sort((a,b) => a.position - b.position)) {
    const originalRow = before.get(item.stableShotId)!;
    const oldStart = originalRow.startFrame;
    if (item.stableShotId !== host.item.stableShotId && item.timelineStartFrame == null && cursor !== oldStart)
      next[next.indexOf(item)] = { ...item, timelineStartFrame: oldStart };
    const rowStart = item.timelineStartFrame ?? oldStart;
    cursor = Math.max(cursor, rowStart + (item.durationFrames ?? originalRow.durationFrames));
  }
  return { items: next, overlays };
}

let activeImports = 0;
export async function adoptMailboxClip(userId: number, input: Input) {
  if (activeImports >= 2) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "正在采用其他片段，请稍后再拖入。" });
  activeImports++;
  try { return await importClip(userId, input); }
  finally { activeImports--; }
}

/** The accepted cut becomes an asset of the person who dropped it. */
async function importClip(userId: number, input: Input) {
  const match = (await storyCollaborations(userId, input.storyId)).find(m => m.thread.id === input.threadId);
  if (!match || !match.thread.copyStoryId) throw mailboxGone();
  const isReturn = input.clipId.startsWith("returned-film:");
  const author = match.thread.senderId === userId;
  const peerId = author ? match.thread.recipientId : match.thread.senderId;
  const peerStoryId = author ? match.thread.copyStoryId : match.thread.sourceStoryId;
  const baseline = author ? await receivedVideoBaseline(input.threadId, peerId) : match.origin;
  const segment = await mailboxPeerVideoPreview(userId, input.storyId, input.threadId, input.clipId, input.revision);
  if (!segment || !baseline) throw mailboxGone();
  if (!(await getStoryById(input.storyId, userId))) throw mailboxGone();
  // 还没落库的剪辑线在客户端看来是版本 0；只有真的存在记录时才比对版本。
  const existingTimeline = await getStoryTimeline(input.storyId, userId);
  if (existingTimeline ? existingTimeline.version !== input.expectedVersion : input.expectedVersion !== 0) throw conflict();
  const directory = await mkdtemp(path.join(os.tmpdir(), "adopt-friend-cut-"));
  const rendered = path.join(directory, "selected.mp4");
  const source = path.join(localVideoDir(), segment.file);
  let createdFile: string | undefined;
  const undo: Array<() => void> = [];
  let rollback = () => {};
  try {
    const meta = await probeVideoFileMetadata(source);
    await renderCollaborationClip(segment, source, rendered, { width: Math.max(2, Math.floor(meta.width / 2) * 2), height: Math.max(2, Math.floor(meta.height / 2) * 2) });
    return await withMailboxPair(userId, peerId, async sql => {
      await requireMailboxPair(sql, userId, peerId);
      if (!await canDeliverUpdate(input.threadId,peerId,userId,sql)) throw mailboxGone();
      const handoff = await getMailboxHandoff(match.collaboration.handoffId, sql);
      if (!mailboxHandoffEnabled() || !handoff?.confirmedAt || !handoff.snapshot.shareCollaboration || (!isReturn && handoff.snapshot.selection) ||
          handoff.shareHash !== match.collaboration.generation || handoff.userId !== match.thread.senderId || handoff.sourceStoryId !== match.thread.sourceStoryId) throw mailboxGone();
      if (sql) await sql.select({ id: s.stories.id }).from(s.stories).where(inArray(s.stories.id, [input.storyId, peerStoryId])).orderBy(asc(s.stories.id)).for("update");
      const [story] = sql ? await sql.select().from(s.stories).where(and(eq(s.stories.id, input.storyId), eq(s.stories.userId, userId)))
        : memoryState.stories.filter(r => r.id === input.storyId && r.userId === userId);
      if (!story) throw mailboxGone();
      // 作者自己的剪辑线还没落库时按投影补一条，而不是误判成并发冲突。
      const adoptedTimeline = await authorTimelineForAdopt(story, input.expectedVersion, sql, undo);
      if (!adoptedTimeline) throw conflict();
      const row = adoptedTimeline.timeline;
      const returned = isReturn ? await returnedFilm(match, userId, input.storyId, sql) : undefined;
      const current = isReturn ? null : { ...await captureMailboxPackage(peerStoryId, peerId, sql), videoFiles: undefined };
      const placement = current ? collaborationPlacement(baseline.snapshot, current, input.clipId) : returned?.placement;
      const latest = current ? changedPreviewSegment(baseline.snapshot, current, input.clipId) : returned?.segment;
      if (!placement || placement.revision !== input.revision || mailboxDigest(latest) !== mailboxDigest(segment)) throw conflict();
      const payload = decodeStoryTimelinePayload(row.items);
      const items = payload.items as StoryTimelineItem[];
      const host = placementHost(buildTimelineLayout(items.filter(i => i.included !== false)), input.clipId, placement);
      if (!host) throw new TRPCError({ code: "BAD_REQUEST", message: "请先在自己的画面轨放入一个镜头。" });
      const stableShotId = host.item.stableShotId;
      // A refreshed client may confirm the same immutable return again. Check only
      // after validating the grant, current return and locked timeline version.
      const prior = isReturn && host.item.visualClips?.find(c => c.id === friendClipId(input));
      if (prior) {
        const candidate = placePeerVideo(items, [], input, placement, host, prior.takeId, prior.rangeId);
        const expected = candidate.items.find(i => i.stableShotId === stableShotId)?.visualClips?.find(c => c.id === prior.id);
        if (expected && mailboxDigest(prior) === mailboxDigest(expected)) {
          const [take] = sql
            ? await sql.select().from(s.videoTakes).where(eq(s.videoTakes.id, prior.takeId)).limit(1)
            : memoryState.videoTakes.filter(t => t.id === prior.takeId);
          const key = `take-${prior.takeId}.mp4`;
          if (take?.userId === userId && take.storyId === input.storyId && take.stableShotId === stableShotId &&
              take.model === "collaboration" && take.status === "available" && take.videoKey === key &&
              take.videoUrl === prior.videoUrl && await stat(path.join(localVideoDir(), key)).then(f => f.size > 0, () => false)) {
            return { version: row.version, takeId: prior.takeId };
          }
        }
      }
      const durationSec = segment.durationSec;
      const at = new Date();
      const take: Omit<s.VideoTake, "id"> = { storyId: input.storyId, userId, stableShotId, model: "collaboration", provider: "local",
        status: "available", prompt: "", sourceImageId: null, promptCompilationId: null, taskId: null, subtitle: null,
        durationSec, aspectRatio: meta.aspectRatio, errorMessage: null, parameterSnapshot: null, idempotencyKey: null,
        extractionCapability: "available", videoKey: null, videoUrl: null, createdAt: at, updatedAt: at };
      const takeId = sql ? Number((await sql.insert(s.videoTakes).values(take))[0].insertId) : nextMemoryId("videoTake");
      const key = `take-${takeId}.mp4`, url = `/api/videos/${key}`;
      const destination = path.join(localVideoDir(), key);
      await copyFile(rendered, destination, constants.COPYFILE_EXCL);
      createdFile = destination;
      const range = { storyId: input.storyId, userId, stableShotId, takeId, startSec: 0, endSec: durationSec, label: "好友剪辑", source: "manual" as const, createdAt: at, updatedAt: at };
      const rangeId = sql ? Number((await sql.insert(s.videoTakeRanges).values(range))[0].insertId) : nextMemoryId("videoTakeRange");
      const visual = placePeerVideo(items, (payload.overlays ?? []) as StoryTimelineOverlay[], input, placement, host, takeId, rangeId);
      const patch = { version: row.version + 1, updatedAt: at, items: encodeStoryTimelinePayload(appendVideoEditRevision({
        currentVersion: row.version, currentValue: row.items, next: { ...payload, ...visual }, previousStoryBody: story.body, nextStoryBody: story.body, savedAt: +at,
      })) };
      if (sql) {
        await sql.update(s.videoTakes).set({ videoKey: key, videoUrl: url }).where(eq(s.videoTakes.id, takeId));
        await sql.update(s.storyTimelines).set(patch).where(eq(s.storyTimelines.id, row.id));
      } else {
        const original = { ...row };
        rollback = () => {
          Object.assign(row, original);
          memoryState.videoTakes = memoryState.videoTakes.filter(t => t.id !== takeId);
          memoryState.videoTakeRanges = memoryState.videoTakeRanges.filter(r => r.id !== rangeId);
          undo.reverse().forEach(revert => revert());
        };
        memoryState.videoTakes.push({ ...take, id: takeId, videoKey: key, videoUrl: url });
        memoryState.videoTakeRanges.push({ ...range, id: rangeId });
        Object.assign(row, patch);
      }
      return { version: patch.version, takeId };
    }, () => rollback());
  } catch (error) {
    if (createdFile) await rm(createdFile, { force: true });
    throw error;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
