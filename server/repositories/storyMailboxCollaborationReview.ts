import { remapMailboxValue } from "../services/storyMailboxReferences";
import { replaceWorkspaceText } from "../services/workspaceChapter";
import { workspacePublishing, saveWorkspacePublishing } from "../services/workspacePublishing";
import { PublishingBodyConflictError } from "../services/publishingPersistence";
import { manuscriptRows } from "./bookWorkflow";
import { listChapters } from "./chapters";
import { canDeliverUpdate, collaborationSettings, setCollaborationSetting } from "./memorySpace";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, lt, or } from "drizzle-orm";
import { storyMailboxEntries as entries, type StoryMailboxEntry, type StoryMailboxHandoff, type StoryMailboxThread } from "../../drizzle/schema";
import { normalizePublishingDraftState } from "../../shared/publishingDraft";
import { refreshMailboxThread } from "./storyMailboxActions";
import { getDb, memoryState } from "./runtime";
import { mailboxGone, mailboxEntry, mailboxThreads, requireMailboxPair } from "./storyMailbox";
import { mailboxDigest, captureMailboxPackage, type MailboxPackage } from "./storyMailboxPackage";
import { DEFAULT_TIMELINE_TRANSFORM, DEFAULT_TIMELINE_VIDEO_EFFECTS, timelineMsToFrames, STORY_TIMELINE_FPS } from "../../shared/storyMaterial";
import { mailboxTimelineItems as timeline, mailboxVideoChanges, mailboxMediaChanges, changedPreviewSegment } from "./storyMailboxVideoTracks";
import { getMailboxHandoff, mailboxHandoffEnabled } from "./storyMailboxHandoff";
import { readStoryFinishedFilm, readVersionFilm } from "./storyFinishedFilm";
import { getStoryById } from "./stories";
import { getStoryTimeline } from "./timelines";
import { getStoryVideoTakeRanges, getStoryVideoTimelineSelections, getStoryVideoTakes } from "./videos";
import { collaborationAvatarFor } from "./storyMailboxAvatar";
import type { CollaborationVideoTrack } from "../../shared/collaborationVideoTrack";
import { peerAssetList } from "./storyMailboxPeerAssets";

async function joinedCollaborations(userId: number, matches: (thread: StoryMailboxThread) => boolean) {
  const threads = (await mailboxThreads(userId)).filter(thread => thread.copyStoryId !== null && matches(thread));
  const rows = await Promise.all(threads.map(async thread => {
    const origin = await mailboxEntry(userId, thread.id).catch(error => {
      if (error instanceof TRPCError && error.code === "NOT_FOUND") return null;
      throw error;
    });
    const collaboration = origin?.snapshot.collaboration;
    return origin && collaboration ? { thread, collaboration, origin } : null;
  }));
  return rows.filter(row => row !== null);
}

export function storyCollaborations(userId: number, storyId: number) {
  return joinedCollaborations(userId, thread => thread.senderId === userId
    ? thread.sourceStoryId === storyId : thread.copyStoryId === storyId);
}

export async function authoredCollaborations(userId: number, storyId: number) {
  return (await storyCollaborations(userId, storyId)).filter(({ thread }) => thread.senderId === userId);
}

export async function activeCollaboration(thread: Collaboration) {
  if (!mailboxHandoffEnabled() || thread.collaboration.revokedAt) return false;
  try {
    await requireMailboxPair(await getDb(), thread.thread.senderId, thread.thread.recipientId);
  } catch (error) {
    if (error instanceof TRPCError && error.code === "FORBIDDEN") return false;
    throw error;
  }
  const handoff = await getMailboxHandoff(thread.collaboration.handoffId);
  return Boolean(handoff?.confirmedAt && handoff.snapshot.shareCollaboration && handoff.shareHash === thread.collaboration.generation &&
    handoff.userId === thread.thread.senderId && handoff.sourceStoryId === thread.thread.sourceStoryId);
}

export async function activeVideoShare(pair:Collaboration) {
  return !pair.origin.snapshot.selection && await activeCollaboration(pair);
}

export async function receivedVideoBaseline(threadId: string, senderId: number) {
  const db = await getDb();
  if (!db) return memoryState.storyMailboxEntries.find(entry =>
    entry.threadId === threadId && entry.senderId === senderId && entry.kind === "received");
  const [baseline] = await db.select().from(entries).where(and(eq(entries.threadId, threadId),
    eq(entries.senderId, senderId), eq(entries.kind, "received"))).orderBy(asc(entries.createdAt), asc(entries.id)).limit(1);
  return baseline;
}

/** Read the peer's saved timeline directly. Text, asset copies and mailbox history stay out of this path. */
export async function currentVideoData(storyId: number, userId: number) {
  const [story, timeline, takes, selections, ranges] = await Promise.all([
    getStoryById(storyId, userId), getStoryTimeline(storyId, userId), getStoryVideoTakes(storyId, userId),
    getStoryVideoTimelineSelections(storyId, userId), getStoryVideoTakeRanges(storyId, userId),
  ]);
  return story ? { body: (story.body ?? {}) as MailboxPackage["body"], timeline,
    videos: takes.filter(take => take.status === "available" && take.videoUrl), selections, ranges } : null;
}

type Collaboration = Awaited<ReturnType<typeof storyCollaborations>>[number];

async function liveUpdates(pair:Collaboration,userId:number) {
  const peer = pair.thread.senderId===userId?pair.thread.recipientId:pair.thread.senderId;
  return await activeVideoShare(pair) && await canDeliverUpdate(pair.thread.id,peer,userId,await getDb());
}

export type CollaborationScopeKind =
  | "full"
  | "chapters"
  | "films"
  | "chapters_and_films";

export type CollaborationScopeSummary = {
  scopeKind: CollaborationScopeKind;
  grantedChapterIds: number[] | null;
  grantedFilmExportedAts: number[] | null;
  hasVideoAccess: boolean;
  hasRawMaterialAccess: boolean;
};

/** Single authoritative decoder for the scope carried by an origin collaboration snapshot. */
export function describeCollaborationScope(
  snapshot: Pick<
    MailboxPackage,
    "selection" | "peopleGrantedChapters" | "peopleGrantedFilms" | "body"
  >
): CollaborationScopeSummary {
  if (!snapshot.selection) {
    return {
      scopeKind: "full",
      grantedChapterIds: null,
      grantedFilmExportedAts: null,
      hasVideoAccess: true,
      hasRawMaterialAccess: true,
    };
  }
  const chapters = new Set<number>(snapshot.peopleGrantedChapters ?? []);
  if (!snapshot.peopleGrantedChapters) {
    for (const key of snapshot.selection.keys) {
      const match = /^(?:paragraph|illustration):(\d+):/.exec(key);
      if (match) chapters.add(Number(match[1]));
      else if (key.startsWith("legacy:")) chapters.add(0);
    }
  }
  const films = new Set<number>(snapshot.peopleGrantedFilms ?? []);
  if (!snapshot.peopleGrantedFilms) {
    const selected = new Set(snapshot.selection.keys);
    const body = snapshot.body ?? {};
    const timelineFilm = readStoryFinishedFilm(body.latestTimelineExport);
    if (
      timelineFilm &&
      selected.has(`export:${mailboxDigest(["timeline", timelineFilm.videoUrl])}`)
    ) {
      films.add(timelineFilm.createdAt);
    }
    const workflow = body.videoWorkflow as { versions?: unknown } | undefined;
    if (Array.isArray(workflow?.versions)) {
      for (const rawVersion of workflow.versions) {
        const version = rawVersion as { id?: unknown; exports?: unknown };
        if (!Array.isArray(version?.exports)) continue;
        for (const rawExport of version.exports) {
          const exp = rawExport as { id?: unknown; status?: unknown };
          if (exp?.status !== "ready") continue;
          const film = readVersionFilm(rawExport);
          if (
            film &&
            selected.has(`export:${mailboxDigest([version.id, exp.id])}`)
          ) {
            films.add(film.createdAt);
          }
        }
      }
    }
  }
  const grantedChapterIds = [...chapters].sort((a, b) => a - b);
  const grantedFilmExportedAts = [...films].sort((a, b) => a - b);
  const scopeKind: CollaborationScopeKind =
    grantedChapterIds.length && grantedFilmExportedAts.length
      ? "chapters_and_films"
      : grantedFilmExportedAts.length
        ? "films"
        : "chapters";
  return {
    scopeKind,
    grantedChapterIds,
    grantedFilmExportedAts,
    hasVideoAccess: false,
    hasRawMaterialAccess: false,
  };
}

export async function collaborationPreferences(userId:number,storyId:number) {
  const db=await getDb();
  const choices=await Promise.all((await storyCollaborations(userId,storyId)).map(async pair=>{
    if(!await activeCollaboration(pair))return null;
    const {thread,origin}=pair;
    const peer=thread.senderId===userId ? await receivedVideoBaseline(thread.id,thread.recipientId) : origin;
    if (!peer) return null;
    const scope = describeCollaborationScope(origin.snapshot);
    return {
      threadId:thread.id,
      receivedFilms: thread.recipientId === userId && thread.copyStoryId === storyId
        ? (scope.grantedFilmExportedAts ?? []).filter(at =>
            Boolean(origin.snapshot.videoFiles[`/api/videos/export-${thread.sourceStoryId}-${at}.mp4`]))
        : [],
      authorName:peer.authorName,
      scopeKind: scope.scopeKind,
      grantedChapterIds: scope.grantedChapterIds,
      grantedFilmExportedAts: scope.grantedFilmExportedAts,
      hasVideoAccess: scope.hasVideoAccess,
      hasRawMaterialAccess: scope.hasRawMaterialAccess,
      ...await collaborationSettings(userId,thread.id,db),
    };
  }));
  return choices.filter(item=>item!==null);
}

export async function changeCollaborationPreference(userId:number,storyId:number,
    input:{threadId:string;field:"push"|"receive";enabled:boolean}) {
  const pair=(await storyCollaborations(userId,storyId)).find(p=>p.thread.id===input.threadId);
  if(!pair||!await activeCollaboration(pair))throw mailboxGone();
  return setCollaborationSetting(userId,input.threadId,input.field,input.enabled);
}

async function peerVideoData(participant: Collaboration, userId: number, allowArchived = true) {
  const { thread, origin } = participant;
  const peerIsOwner = thread.senderId !== userId;
  const peerId = peerIsOwner ? thread.senderId : thread.recipientId;
  const baseline = peerIsOwner ? origin : await receivedVideoBaseline(thread.id, peerId);
  if (!baseline) return;
  const active = await liveUpdates(participant,userId);
  const live = active ? await currentVideoData(peerIsOwner ? thread.sourceStoryId : thread.copyStoryId!, peerId) : null;
  const useLive = live && await liveUpdates(participant,userId);
  if (!useLive && !allowArchived) return;
  const archived = useLive ? null : await lastContribution(thread.id, peerId);
  const latest = useLive ? live : archived?.snapshot;
  if (!latest) return;
  return { baseline: baseline.snapshot, latest, authorName: archived?.authorName ?? baseline.authorName, peerId, peerIsOwner, live: Boolean(useLive) };
}

// A separate, explicit send from the joined copy back to its original author.
// Never look at the collaborator's live timeline or their unsent exports.
function allowsReturnedFilmScope(
  snapshot: Pick<
    MailboxPackage,
    "selection" | "peopleGrantedChapters" | "peopleGrantedFilms" | "body"
  >
) {
  const scope = describeCollaborationScope(snapshot);
  return scope.scopeKind === "full" || Boolean(scope.grantedFilmExportedAts?.length);
}

export async function returnedFilm(
  pair: Collaboration, owner: number, storyId: number,
  db: import("./storyMailbox").MailboxSql | null
) {
  const {thread, collaboration} = pair;
  const copy = thread.copyStoryId;
  if (!copy || thread.senderId !== owner || thread.sourceStoryId !== storyId ||
      !mailboxHandoffEnabled() || collaboration.revokedAt ||
      !allowsReturnedFilmScope(pair.origin.snapshot)) return;
  const [original] = db ? await db.select().from(entries).where(eq(entries.id, thread.id))
    : memoryState.storyMailboxEntries.filter(e => e.id === thread.id);
  const grant = original?.snapshot.collaboration;
  if (!grant || grant.revokedAt || original.receivedStoryId !== copy ||
      grant.handoffId !== collaboration.handoffId || grant.generation !== collaboration.generation) return;
  const live = await getMailboxHandoff(grant.handoffId, db);
  if (!live?.confirmedAt || !live.snapshot.shareCollaboration || live.shareHash !== grant.generation ||
      live.userId !== owner || live.sourceStoryId !== storyId ||
      !allowsReturnedFilmScope(live.snapshot) ||
      !await canDeliverUpdate(thread.id, thread.recipientId, owner, db)) return;
  await requireMailboxPair(db, owner, thread.recipientId);
  const [sent] = db ? await db.select().from(entries).where(and(
    eq(entries.senderId, thread.recipientId), eq(entries.recipientId, owner),
    eq(entries.sourceStoryId, copy), eq(entries.kind, "sent")
  )).orderBy(desc(entries.createdAt), desc(entries.id)).limit(1)
    : memoryState.storyMailboxEntries.filter(e => e.senderId === thread.recipientId &&
        e.recipientId === owner && e.sourceStoryId === copy && e.kind === "sent")
      .sort((a,b) => +b.createdAt - +a.createdAt || b.id.localeCompare(a.id));
  if (!sent || sent.createdAt < thread.createdAt || sent.snapshot.collaboration) return;
  const pkg = sent.snapshot;
  const film = readStoryFinishedFilm(pkg.body.latestTimelineExport, copy);
  if (!film || (pkg.selection && !pkg.selection.keys.includes("export:" + mailboxDigest(["timeline", film.videoUrl])))) return;
  const file = pkg.videoFiles[film.videoUrl];
  if (!file || !/^mailbox-[a-f0-9-]{36}\.mp4$/.test(file)) return;
  const id = "returned-film:" + sent.id;
  const revision = mailboxDigest([thread.id, id, film.videoUrl, file, film.durationSec]);
  const frames = timelineMsToFrames(film.durationSec * 1000);
  return {
    id, revision, authorName: sent.authorName,
    note: typeof sent.note === "string" ? sent.note : "",
    createdAt: sent.createdAt.getTime(),
    placement: {revision, start: 0, frames, shot: id, existed: false},
    segment: { file, startSec: 0, sourceDurationSec: film.durationSec, durationSec: film.durationSec,
      effects: DEFAULT_TIMELINE_VIDEO_EFFECTS, transform: DEFAULT_TIMELINE_TRANSFORM,
      aspectRatio: null, shotNo: 0, stableShotId: id },
  };
}

export async function mailboxPeerVideoPreview(userId: number, storyId: number, threadId: string, clipId: string, expectedRevision?: string) {
  const participant = (await storyCollaborations(userId, storyId)).find(row => row.thread.id === threadId);
  if (!participant) return;
  if (clipId.startsWith("returned-film:")) {
    const returned = await returnedFilm(participant, userId, storyId, await getDb());
    return returned?.id === clipId && returned.revision === expectedRevision ? returned.segment : undefined;
  }
  const video = await peerVideoData(participant, userId, false);
  if (!video) return;
  if (expectedRevision && mailboxVideoChanges(video.baseline, video.latest, true).find(clip => clip.id === clipId)?.revision !== expectedRevision)
    throw new TRPCError({ code: "CONFLICT", message: "好友的片段已更新，请重新查看后再拖入。" });
  return changedPreviewSegment(video.baseline, video.latest, clipId);
}

async function nativeVideoCollaborations(row: StoryMailboxHandoff, viewerId: number, threadId?: string) {
  if (!row.confirmedAt || !row.shareHash || !row.snapshot.shareCollaboration || row.snapshot.selection) return [];
  const participants = await joinedCollaborations(viewerId, thread =>
    (!threadId || thread.id === threadId) && thread.senderId === row.userId && thread.sourceStoryId === row.sourceStoryId);
  return participants.filter(({ collaboration }) => collaboration.handoffId === row.id && collaboration.generation === row.shareHash);
}

export async function nativeMailboxVideoChanges(row: StoryMailboxHandoff, viewerId: number) {
  const participants = await nativeVideoCollaborations(row, viewerId);
  const tracks = await Promise.all(participants.map(async participant => {
    const video = await peerVideoData(participant, viewerId, false);
    if (!video) return null;
    const clips = mailboxVideoChanges(video.baseline, video.latest);
    return { id: participant.thread.id, authorName: video.authorName, clips };
  }));
  const active = tracks.filter(track => track !== null);
  return { joined: active.length > 0, tracks: active.filter(track => track.clips.length > 0) };
}

export async function nativeMailboxVideoPreview(row: StoryMailboxHandoff, viewerId: number, threadId: string, clipId: string) {
  const [participant] = await nativeVideoCollaborations(row, viewerId, threadId);
  if (!participant) return;
  const video = await peerVideoData(participant, viewerId, false);
  if (video) return changedPreviewSegment(video.baseline, video.latest, clipId);
}

export async function mailboxPeerAssetPreview(userId: number, storyId: number, threadId: string, assetId: string, revision: string) {
  const match = (await storyCollaborations(userId, storyId)).find(row => row.thread.id === threadId);
  if (!match || !match.thread.copyStoryId || !await liveUpdates(match,userId)) return;
  const author = userId === match.thread.senderId;
  const peerId = author ? match.thread.recipientId : match.thread.senderId;
  const peerStory = author ? match.thread.copyStoryId : match.thread.sourceStoryId;
  const base = author ? await receivedVideoBaseline(threadId, peerId) : match.origin;
  if (!base || !await getStoryById(peerStory, peerId)) return;
  const asset = (await peerAssetList(peerStory, peerId, base.snapshot)).find(a => a.id === assetId && a.revision === revision);
  return asset && await liveUpdates(match,userId) ? asset : undefined;
}

export async function mailboxPeerVideoTracks(userId: number, storyId: number) {
  const participants = await storyCollaborations(userId, storyId);
  const peers = new Set<number>();
  const rows = await Promise.all(participants.map(async participant => {
    const { thread, origin, collaboration } = participant;
    const peerId = thread.senderId === userId ? thread.recipientId : thread.senderId;
    if (origin.snapshot.selection || collaboration.revokedAt || peers.has(peerId)) return null;
    peers.add(peerId);
    const video = await peerVideoData(participant, userId);
    if (!video) return null;
    const assets = video.live ? await peerAssetList(video.peerIsOwner ? thread.sourceStoryId : thread.copyStoryId!, peerId, video.baseline) : [];
    const mine = video.live && video.peerIsOwner && video.baseline.audio.length
      ? (await receivedVideoBaseline(thread.id, userId))?.snapshot.audio : origin.snapshot.audio;
    const common = video.live ? sharedAudioIds(video.baseline.audio, mine ?? []) : undefined;
    const clips = [...mailboxVideoChanges(video.baseline, video.latest, video.live), ...mailboxMediaChanges(video.baseline, video.latest, assets, video.live, common)]
      .sort((a, b) => a.startFrame - b.startFrame);
    if (!clips.length && !assets.length) return null;
    if (video.live && !await liveUpdates(participant,userId)) return null;
    const avatarUrl = await collaborationAvatarFor(collaboration.handoffId, peerId, video.peerIsOwner);
    return { id: thread.id, authorName: video.authorName, ...(video.peerIsOwner ? { isStoryAuthor: true as const } : {}), avatarUrl, clips, ...(assets.length ? { assets: assets.map(({ id, kind, label, revision }) => ({ id, kind, label, revision })) } : {}) } satisfies CollaborationVideoTrack;
  }));
  return { hasPeers: peers.size > 0, tracks: rows.filter(row => row !== null) };
}

async function lastContribution(threadId: string, senderId: number, before?: StoryMailboxEntry) {
  const db = await getDb();
  if (db) {
    const [result] = await db.select().from(entries).where(and(eq(entries.threadId, threadId), eq(entries.senderId, senderId),
      before && or(lt(entries.createdAt, before.createdAt), and(eq(entries.createdAt, before.createdAt), lt(entries.id, before.id)))))
      .orderBy(desc(entries.createdAt), desc(entries.id)).limit(1);
    return result;
  }
  return memoryState.storyMailboxEntries.filter(row => row.threadId === threadId && row.senderId === senderId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
    .find(row => !before || row.createdAt < before.createdAt || (+row.createdAt === +before.createdAt && row.id < before.id));
}

export async function refreshStoryCollaborations(userId: number, storyId: number) {
  for (const { thread } of await storyCollaborations(userId, storyId)) {
    try { await refreshMailboxThread(userId, thread.id); }
    catch (error) {
      if (!(error instanceof TRPCError && error.code === "FORBIDDEN")) throw error;
    }
  }
}

export async function mailboxCollaborationUpdates(userId: number, storyId: number, handoffId?: string) {
  const pairs = (await storyCollaborations(userId, storyId)).filter(
    p => !p.collaboration.revokedAt && (!handoffId || p.collaboration.handoffId === handoffId)
  );
  const updates = await Promise.all(pairs.map(async ({ thread, origin }) => {
    if(!await canDeliverUpdate(thread.id,thread.senderId===userId?thread.recipientId:thread.senderId,userId,await getDb()))return null;
    const latest = await lastContribution(thread.id, thread.senderId === userId ? thread.recipientId : thread.senderId);
    if (!latest || latest.kind === "sent") return null;
    return { threadId: thread.id, entryId: latest.id, authorName: latest.authorName, savedAt: latest.createdAt.toISOString(),
      filmOnly: describeCollaborationScope(origin.snapshot).scopeKind === "films",
      changes: latest.changes, joined: latest.kind === "received", seen: Boolean(latest.readAt) };
  }));
  return updates.filter(update => update !== null);
}

function chapterText(pkg: MailboxPackage) {
  const chapters = manuscriptRows(pkg.chapters, "text").filter(c => !c.blocks.shotTextOrigin);
  if (chapters.length) return chapters.map(c => ({ id: c.id, title: c.title, text: c.blocks.body }));
  const p = normalizePublishingDraftState(pkg.body.publishing);
  const text = p.drafts[p.activePlatform]?.content.body;
  return text ? [{ id: 0, title: pkg.title, text }] : [];
}

// The two initial snapshots retain the same envelope keys, even though local asset IDs differ.
type AudioRefs = readonly Pick<MailboxPackage["audio"][number], "id" | "storageKey">[];
export function sharedAudioIds(peer: AudioRefs, mine: AudioRefs) {
  const own = new Map(mine.map(asset => [asset.storageKey, asset.id]));
  const audio = new Map<number, number>();
  for (const asset of peer) {
    const id = own.get(asset.storageKey);
    if (asset.storageKey && id !== undefined) audio.set(asset.id, id);
  }
  return audio;
}

export function rebindChapterAudio(body: string, storyId: number, userId: number, peer: AudioRefs, mine: AudioRefs) {
  return remapMailboxValue(body, { audio: sharedAudioIds(peer, mine), images: new Map(), videos: new Map(), ranges: new Map() },
    storyId, userId, "章节音频") as string;
}

async function peerChapterMap(userId: number, storyId: number, entry: StoryMailboxEntry) {
  const match = (await storyCollaborations(userId, storyId)).find(p => p.thread.id === entry.threadId);
  if (!match || match.collaboration.revokedAt || entry.recipientId !== userId) throw mailboxGone();
  const author = match.thread.senderId === userId;
  if (entry.senderId !== (author ? match.thread.recipientId : match.thread.senderId)) throw mailboxGone();
  const mapping = new Map<number, number>();
  for (const [source, copy] of Object.entries(match.collaboration.chapters ?? {})) {
    if (author) mapping.set(copy, Number(source));
    else mapping.set(Number(source), copy);
  }
  return { mapping, match, author };
}

export async function reviewMailboxCollaboration(userId: number, storyId: number, entryId: string) {
  const entry = await mailboxEntry(userId, entryId);
  const { mapping: localChapters, match } = await peerChapterMap(userId, storyId, entry);
  const filmOnly = describeCollaborationScope(match.origin.snapshot).scopeKind === "films";
  const returned = filmOnly ? await returnedFilm(match, userId, storyId, await getDb()) : undefined;
  const previous = await lastContribution(entry.threadId, entry.senderId, entry);
  const mine = await captureMailboxPackage(storyId, userId);

  const was = previous ? chapterText(previous.snapshot) : chapterText(entry.snapshot);
  const now = chapterText(entry.snapshot);
  const ownerChapters = chapterText(mine);
  const rows = manuscriptRows(mine.chapters, "text");
  const draft = !rows.length && now.some(c=>c.id===0) ? await workspacePublishing(userId,storyId) : null;
  const changed = [...new Set([...now.map(c => c.id), ...was.map(c => c.id)])].flatMap(id => {
    const before = was.find(c => c.id === id), after = now.find(c => c.id === id);
    if (before?.title === after?.title && before?.text === after?.text) return [];
    const ownerId = id === 0 ? 0 : localChapters.get(id);
    const ownerText = id===0 ? draft?.text : ownerChapters.find(chapter => chapter.id === ownerId)?.text;
    const version = !after?.text.trim() ? undefined : id===0 ? draft?.version : rows.find(row=>row.id===ownerId)?.version;
    return [{ id, localId: ownerId, removed: !after, title: after?.title ?? before?.title ?? "",
      version, scope:id===0?draft?.scope:undefined,
      before: before?.text ?? "", after: after?.text ?? "", ...(ownerText !== undefined ? { mine: ownerText } : {}) }];
  }).slice(0, 30);

  const priorShots = previous ? timeline(previous.snapshot) : timeline(entry.snapshot);
  const friendShots = timeline(entry.snapshot);
  const describe = (items: ReturnType<typeof timeline>, old?: ReturnType<typeof timeline>) => {
    let cursor = 0;
    return items.map((item, index) => {
      const start = (item.timelineStartFrame ?? cursor) / STORY_TIMELINE_FPS;
      const duration = (item.durationFrames ?? Math.round(item.plannedDurationMs * STORY_TIMELINE_FPS / 1000)) / STORY_TIMELINE_FPS;
      if (item.included) cursor = Math.round((start + duration) * STORY_TIMELINE_FPS);
      const earlier = old?.find(row => row.stableShotId === item.stableShotId);
      const change = old && (!earlier || mailboxDigest(earlier) !== mailboxDigest(item));
      return { number: index + 1, start, duration, included: item.included, change: Boolean(change) };
    }).slice(0, 300);
  };
  return {
    authorName: entry.authorName, savedAt: entry.createdAt.toISOString(), changes: entry.changes,
    filmOnly,
    returnedFilmSeconds: returned?.segment.durationSec,
    chapters: changed,
    timeline: { mine: describe(timeline(mine)), friend: describe(friendShots, priorShots),
      removed: priorShots.flatMap((shot, index) => friendShots.some(next => next.stableShotId === shot.stableShotId) ? [] : [index + 1]) },
  };
}

/**
 * 双方均可采用对方改过的一章。只写当前用户自己的章节，并保留被替换前的正文为一个版本；
 * 好友副本、协作快照和剪辑线都不动。
 */
export async function adoptMailboxCollaborationChapter(userId: number, storyId: number, entryId: string, friendChapterId: number, expectedVersion?: number, scope?:string) {
  const entry = await mailboxEntry(userId, entryId);
  const { mapping: localChapters, match, author } = await peerChapterMap(userId, storyId, entry);
  const incoming = chapterText(entry.snapshot).find(chapter => chapter.id === friendChapterId);
  if (!incoming?.text.trim() || !await activeCollaboration(match) ||
      !await canDeliverUpdate(entry.threadId, entry.senderId, userId, await getDb())) throw mailboxGone();
  // Older browser tabs do not identify the local version the user reviewed.
  // Never substitute today's version for a missing token.
  if (expectedVersion === undefined)
    throw new TRPCError({ code: "CONFLICT", message: "请刷新网页，重新核对本人版本后再采用。" });
  const rows = await listChapters(storyId,userId,"text");
  let body = incoming.text;
  if (body.includes("/api/story-audio")) {
    const receipt = await receivedVideoBaseline(match.thread.id, match.thread.recipientId);
    if (!receipt) throw mailboxGone();
    const original = match.origin.snapshot.audio;
    const copy = receipt.snapshot.audio;
    body = rebindChapterAudio(body, storyId, userId, author ? copy : original, author ? original : copy);
  }
  if (friendChapterId===0) {
    if(match.origin.snapshot.selection)throw mailboxGone();
    try {
      if (!rows.length && scope) {
        return await saveWorkspacePublishing(userId,storyId,{text:body,version:expectedVersion,scope,preservePreviousVersion:true});
      }
    } catch(error) {
      if (!(error instanceof PublishingBodyConflictError)) throw error;
    }
    throw new TRPCError({code:"CONFLICT",message:"当前发布稿已变，请重新对比。"});
  }
  const chapter = rows.find(row=>row.id===localChapters.get(friendChapterId));
  if (!chapter) throw mailboxGone();
  const saved = await replaceWorkspaceText(chapter, body, expectedVersion, "adopt-collaboration");
  return { chapterId: saved.id, version: saved.version, title: saved.title };
}
