import {
  workspacePublishing,
  saveWorkspacePublishing,
} from "./workspacePublishing";
import {
  PublishingBodyConflictError,
  PublishingBodyValidationError,
} from "./publishingPersistence";
import { readStoryShotDrafts } from "./storyFilmUpdate";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { chapterEnabled } from "../../shared/chapterStore";
import { replaceWorkspaceText, WorkspaceLayoutError } from "./workspaceChapter";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { timelineFramesToMs } from "../../shared/storyMaterial";
import {
  listUserStorySummariesPage,
  getStoryById,
} from "../repositories/stories";
import { listChapters } from "../repositories/chapters";
import { getStoryTimeline } from "../repositories/timelines";
import {
  mailboxGone,
  mailboxEntry,
  markMailboxRead,
} from "../repositories/storyMailbox";
import { ownedStoryMedia } from "../repositories/storyMailboxPeerAssets";
import { placedVideos } from "../repositories/storyMailboxVideoTracks";
import {
  activeVideoShare,
  collaborationPreferences,
  changeCollaborationPreference,
  currentVideoData,
  storyCollaborations,
  mailboxCollaborationUpdates,
  mailboxPeerVideoTracks,
  refreshStoryCollaborations,
  reviewMailboxCollaboration,
  adoptMailboxCollaborationChapter,
} from "../repositories/storyMailboxCollaborationReview";
import { adoptMailboxClip } from "../repositories/storyMailboxAdoptClip";
import { adoptPeerAsset } from "../repositories/storyMailboxAdoptAsset";
import { findWechatWalletOwner } from "./accountIdentity";
import { webStoryRef, webStoryNumber } from "./wechatStoryRef";
import { mediaUrlFor } from "./wechatWorkspaceMedia";
import { projectLegacyTimelineMedia } from "./legacyTimelineMedia";
import { editSubtitleTextForStory } from "./timelineSubtitleEditing";

const book = {
  ref: z.string().regex(/^story-web-[1-9]\d{0,14}-[a-f0-9]{32}$/),
};
const entry = { ...book, entryId: z.string().uuid() };
const version = z.number().int().nonnegative();
const request = z.discriminatedUnion("op", [
  z.object({ op: z.literal("shelf"), offset: version.optional() }).strict(),
  z.object({ ...book, op: z.literal("read") }).strict(),
  z.object({ ...book, op: z.literal("chapter"), chapterId: version }).strict(),
  z
    .object({
      ...book,
      op: z.literal("write"),
      chapterId: version,
      version,
      scope: z.string().length(64).optional(),
      text: z.string().max(12000),
    })
    .strict(),
  z.object({ ...book, op: z.literal("media") }).strict(),
  z
    .object({
      ...book,
      op: z.literal("subtitle"),
      cueId: z.string().min(1).max(250),
      version,
      textRevision: version,
      text: z.string().trim().min(1).max(2000),
    })
    .strict(),
  z.object({ ...book, op: z.literal("updates") }).strict(),
  z.object({ ...book, op: z.literal("unread") }).strict(),
  z
    .object({
      ...book,
      op: z.literal("prefs"),
      threadId: z.string().uuid(),
      field: z.enum(["push", "receive"]),
      enabled: z.boolean(),
    })
    .strict(),
  z.object({ ...entry, op: z.literal("review") }).strict(),
  z.object({ ...entry, op: z.literal("dismiss") }).strict(),
  z
    .object({
      ...entry,
      op: z.literal("adopt"),
      chapterId: version,
      version,
      scope: z.string().length(64).optional(),
    })
    .strict(),
  z
    .object({
      ...book,
      op: z.literal("place"),
      threadId: z.string().uuid(),
      clipId: z.string().min(1).max(512),
      revision: z.string().regex(/^[0-9a-f]{64}$/),
      version,
    })
    .strict(),
]);
export const workspaceRequest = z
  .object({ action: z.literal("workspace"), command: request })
  .strict();
const conflict = () => ({ status: "conflict" as const });
const ok = { status: "ok" as const };

async function media(subject: string, userId: number, storyId: number) {
  const [data, files] = await Promise.all([
    currentVideoData(storyId, userId),
    ownedStoryMedia(storyId, userId),
  ]);
  if (!data) throw mailboxGone();
  const url = mediaUrlFor(subject, userId, storyId);
  const assets = files.map(({ id, kind, label, revision }) => ({
    id,
    kind,
    label,
    url: url({ id, revision }),
  }));
  const cuts = [...placedVideos(data).values()]
    .sort((a, b) => a.startFrame - b.startFrame)
    .map(clip => ({
      id: clip.id,
      shot: clip.shotNo,
      startMs: timelineFramesToMs(clip.startFrame),
      durationMs: timelineFramesToMs(clip.durationFrames),
      sourceStart: clip.source.startSec ?? 0,
      sourceEnd: clip.source.endSec,
      url: assets.find(a => a.id === "asset:video:" + clip.source.takeId)?.url,
    }));
  const raw = data.timeline?.extensions?.subtitleTracks;
  const subtitles =
    raw == null
      ? projectLegacyTimelineMedia(data.body).subtitleState
      : normalizeSubtitleState(raw);
  const cues = subtitles.tracks.flatMap(t =>
    t.cues.map(({ id, text, textRevision, startFrame, durationFrames }) => ({
      id,
      text,
      textRevision,
      readOnly: raw == null,
      startMs: timelineFramesToMs(startFrame),
      durationMs: timelineFramesToMs(durationFrames),
    }))
  );
  const shots = readStoryShotDrafts(data.body).map(
    ({ shotNo, title, scriptText, dialogue }) => ({
      shotNo,
      title,
      scriptText,
      dialogue,
    })
  );
  return {
    ...ok,
    assets,
    cuts,
    cues,
    shots,
    version: data.timeline?.version ?? 0,
  };
}

async function livePeers(userId: number, storyId: number) {
  const pairs = await storyCollaborations(userId, storyId);
  return new Set(
    (
      await Promise.all(
        pairs.map(async pair =>
          (await activeVideoShare(pair)) ? pair.thread.id : null
        )
      )
    ).filter(Boolean)
  );
}

async function updates(subject: string, userId: number, storyId: number) {
  await refreshStoryCollaborations(userId, storyId);
  const [letters, video, timeline] = await Promise.all([
    mailboxCollaborationUpdates(userId, storyId),
    mailboxPeerVideoTracks(userId, storyId),
    getStoryTimeline(storyId, userId),
  ]);
  const preferences = await collaborationPreferences(userId, storyId);
  const allowed = new Set(preferences.map(item => item.threadId));
  const url = mediaUrlFor(subject, userId, storyId);
  const ownAudio = video.tracks.some(t => t.clips.some(c => c.ownAudioId))
    ? await ownedStoryMedia(storyId, userId)
    : [];
  const audioUrls = new Map(
    ownAudio.filter(a => a.kind === "audio").map(a => [a.id, url(a)])
  );
  const peerSound = (track: (typeof video.tracks)[number], id?: string) => {
    const sound =
      id && track.assets?.find(item => item.id === id && item.kind === "audio");
    return sound ? url(sound, track.id) : undefined;
  };
  const tracks = video.tracks
    .filter(track => allowed.has(track.id))
    .map(track => ({
      id: track.id,
      authorName: track.authorName,
      assets:
        track.assets?.map(item => ({ ...item, url: url(item, track.id) })) ??
        [],
      clips: track.clips.map(clip => ({
        id: clip.id,
        change: clip.change,
        kind: clip.mediaKind ?? "video",
        label: clip.label,
        revision: clip.revision,
        startMs: timelineFramesToMs(clip.startFrame),
        durationMs: timelineFramesToMs(clip.durationFrames),
        sourceStart: clip.audioEdit
          ? timelineFramesToMs(clip.audioEdit.sourceInFrame) / 1000
          : undefined,
        sourceEnd: clip.audioEdit
          ? timelineFramesToMs(clip.audioEdit.sourceOutFrame) / 1000
          : undefined,
        url:
          clip.revision && !clip.mediaKind
            ? url({ id: clip.id, revision: clip.revision }, track.id)
            : clip.ownAudioId
              ? audioUrls.get("asset:audio:" + clip.ownAudioId)
              : peerSound(track, clip.audioAssetId),
      })),
    }));
  return {
    ...ok,
    tracks,
    preferences,
    version: timeline?.version ?? 0,
    letters: letters.filter(item => allowed.has(item.threadId)),
  };
}

async function run(
  subject: string,
  userId: number,
  input: z.infer<typeof request>
) {
  if (input.op === "shelf") {
    const page = await listUserStorySummariesPage(
      userId,
      input.offset ?? 0,
      60
    );
    return {
      ...ok,
      nextOffset: page.nextOffset,
      books: page.stories.map(s => ({
        ref: webStoryRef(subject, userId, s.id),
        title: s.title || "未命名故事",
        updatedAt: s.updatedAt instanceof Date ? s.updatedAt.toISOString() : "",
      })),
    };
  }
  const storyId = webStoryNumber(subject, userId, input.ref);
  if (!storyId) throw mailboxGone();
  const story = await getStoryById(storyId, userId);
  if (!story) throw mailboxGone();
  if (input.op === "media") return media(subject, userId, storyId);
  if (input.op === "subtitle") {
    const timeline = await getStoryTimeline(storyId, userId);
    if ((timeline?.version ?? 0) !== input.version) return conflict();
    const result = await editSubtitleTextForStory({
      userId,
      storyId,
      cueId: input.cueId,
      text: input.text,
      expectedTextRevision: input.textRevision,
      operation: {
        editorSessionEpoch: "wechat-" + userId,
        operationId: randomUUID(),
      },
    });
    return result.status === "ok"
      ? ok
      : result.errorKind === "conflict"
        ? conflict()
        : { status: "invalid" as const };
  }
  if (input.op === "updates") return updates(subject, userId, storyId);
  if (input.op === "unread") {
    await refreshStoryCollaborations(userId, storyId);
    const unread = (await mailboxCollaborationUpdates(userId, storyId)).filter(
      letter => !letter.seen
    );
    if (!unread.length) return { ...ok, unread: false };
    const allowed = await livePeers(userId, storyId);
    return {
      ...ok,
      unread: unread.some(letter => allowed.has(letter.threadId)),
    };
  }
  if (input.op === "prefs") {
    await changeCollaborationPreference(userId, storyId, input);
    return ok;
  }
  if (input.op === "place") {
    if (!(await livePeers(userId, storyId)).has(input.threadId))
      throw mailboxGone();
    const placement = {
      storyId,
      threadId: input.threadId,
      clipId: input.clipId,
      revision: input.revision,
      expectedVersion: input.version,
      layer: 0,
    };
    if (/^(audio|subtitle|asset):/.test(input.clipId))
      await adoptPeerAsset(userId, { ...placement, startFrame: 0 });
    else await adoptMailboxClip(userId, placement);
    return ok;
  }
  const chapters = () =>
    chapterEnabled()
      ? listChapters(storyId, userId, "text")
      : Promise.resolve([]);
  if (input.op === "read") {
    const rows = await chapters();
    if (!rows.length) {
      const { id, title, version, scope } = await workspacePublishing(
        userId,
        storyId
      );
      return {
        ...ok,
        title: story.title,
        chapters: [{ id, title, version, scope }],
      };
    }
    return {
      ...ok,
      title: story.title,
      chapters: rows.map(c => ({
        id: c.id,
        title: c.title,
        version: c.version,
      })),
    };
  }
  if (input.op === "chapter" || input.op === "write") {
    if (input.chapterId === 0) {
      if ((await chapters()).length) return conflict();
      if (input.op === "write")
        return {
          ...ok,
          ...(await saveWorkspacePublishing(userId, storyId, input)),
        };
      const { title, version, text, scope } = await workspacePublishing(
        userId,
        storyId
      );
      return { ...ok, title, version, text, scope };
    }
    if (!chapterEnabled()) return { status: "disabled" as const };
    const row = (await chapters()).find(c => c.id === input.chapterId);
    if (!row) throw mailboxGone();
    if (input.op === "chapter")
      return {
        ...ok,
        text: row.blocks.body,
        version: row.version,
        title: row.title,
      };
    const saved = await replaceWorkspaceText(
      row,
      input.text,
      input.version,
      "wechat-edit"
    );
    return { ...ok, version: saved.version };
  }
  const item = await mailboxEntry(userId, input.entryId);
  if (
    item.recipientId !== userId ||
    !(await livePeers(userId, storyId)).has(item.threadId)
  )
    throw mailboxGone();
  if (input.op === "review") {
    const { chapters } = await reviewMailboxCollaboration(
      userId,
      storyId,
      item.id
    );
    return { ...ok, chapters };
  }
  if (input.op === "adopt") {
    if (input.chapterId > 0 && !chapterEnabled())
      return { status: "disabled" as const };
    return {
      ...ok,
      ...(await adoptMailboxCollaborationChapter(
        userId,
        storyId,
        item.id,
        input.chapterId,
        input.version,
        input.scope
      )),
    };
  }
  await markMailboxRead(userId, item.senderId, [item.id]);
  return ok;
}

export async function executeWorkspace(
  subject: string,
  command: z.infer<typeof request>
) {
  const userId = await findWechatWalletOwner(subject, true);
  if (!userId) return { status: "unlinked" as const };
  try {
    return await run(subject, userId, command);
  } catch (error) {
    if (error instanceof WorkspaceLayoutError)
      return { status: "layout" as const };
    if (error instanceof PublishingBodyConflictError) return conflict();
    if (error instanceof PublishingBodyValidationError)
      return { status: "invalid" as const };
    if (error instanceof TRPCError && error.code === "CONFLICT")
      return conflict();
    throw error;
  }
}
