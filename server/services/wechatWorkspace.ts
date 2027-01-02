import { and, eq, inArray, sql } from "drizzle-orm";
import { storyChapters } from "../../drizzle/schema";
import { getDb, memoryState } from "../repositories/runtime";
import {
  workspacePublishing,
  saveWorkspacePublishing,
} from "./workspacePublishing";
import {
  PublishingBodyConflictError,
  PublishingBodyValidationError,
} from "./publishingPersistence";
import { readStoryShotDrafts, readStoryFilmState } from "./storyFilmUpdate";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { chapterEnabled } from "../../shared/chapterStore";
import { replaceWorkspaceText, WorkspaceLayoutError } from "./workspaceChapter";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { timelineFramesToMs } from "../../shared/storyMaterial";
import { describeCollaborationClipChange } from "../../shared/collaborationVideoTrack";
import {
  listUserStorySummariesPage,
  getStoryById,
} from "../repositories/stories";
import { deleteStory } from "../repositories/storyLifecycle";
import { listChapters } from "../repositories/chapters";
import { getStoryTimeline } from "../repositories/timelines";
import { getStoryVideoTakes } from "../repositories/videos";
import {
  mailboxGone,
  mailboxEntry,
  mailboxThreads,
  markMailboxRead,
} from "../repositories/storyMailbox";
import { ownedStoryMedia } from "../repositories/storyMailboxPeerAssets";
import { placedVideos } from "../repositories/storyMailboxVideoTracks";
import {
  activeCollaboration,
  activeVideoShare,
  collaborationPreferences,
  changeCollaborationPreference,
  currentVideoData,
  describeCollaborationScope,
  storyCollaborations,
  mailboxCollaborationUpdates,
  mailboxPeerVideoTracks,
  refreshStoryCollaborations,
  reviewMailboxCollaboration,
  returnedFilm,
  adoptMailboxCollaborationChapter,
} from "../repositories/storyMailboxCollaborationReview";
import { adoptMailboxClip } from "../repositories/storyMailboxAdoptClip";
import { adoptPeerAsset } from "../repositories/storyMailboxAdoptAsset";
import {
  mailboxHandoffCanCreate,
  prepareWechatFriendInvite,
  revokeFriendInvite,
} from "../repositories/storyMailboxHandoff";
import { captureMailboxPackage } from "../repositories/storyMailboxPackage";
import { selectMailboxPackage } from "../repositories/storyMailboxSelection";
import { findNativeBookFilms, findNativeStory } from "../repositories/storyMailboxBookFilm";
import { readShelfCopy } from "../repositories/storyMailboxShelfCopy";
import {
  mailboxPublicOrigin,
  nativeMailboxDocument,
} from "./storyMailboxNativeView";
import {
  PeopleCollaborationError,
  selectionForScope,
  validateScopeRequest,
} from "./wechatPeopleCollaboration";
import { findWechatWalletOwner } from "./accountIdentity";
import { webStoryRef, webStoryNumber } from "./wechatStoryRef";
import { mediaUrlFor } from "./wechatWorkspaceMedia";
import { projectLegacyTimelineMedia } from "./legacyTimelineMedia";
import { editSubtitleTextForStory } from "./timelineSubtitleEditing";

const book = {
  ref: z.string().regex(/^story-web-[1-9]\d{0,14}-[a-f0-9]{32}$/),
};
const anyStoryRef = z.string().regex(/^story-[a-z0-9-]{1,100}$/);
const entry = { ...book, entryId: z.string().uuid() };
const version = z.number().int().nonnegative();
const request = z.discriminatedUnion("op", [
  z.object({ op: z.literal("shelf"), offset: version.optional() }).strict(),
  z
    .object({
      op: z.literal("sendContext"),
      ref: anyStoryRef,
      view: z.enum(["contents", "chapter", "film"]).optional(),
      chapterId: version.optional(),
      exportedAt: z.number().int().positive().optional(),
    })
    .strict(),
  z
    .object({
      op: z.literal("createWebInvite"),
      ref: anyStoryRef,
      mode: z.enum(["edit", "view"]).optional(),
      scopeKind: z
        .enum(["full", "chapters", "films", "chapters_and_films"])
        .optional(),
      chapterIds: z.array(version).max(30).optional(),
      filmExportedAts: z
        .array(z.number().int().positive().safe())
        .max(30)
        .optional(),
      requireApproval: z.boolean().optional(),
      requestId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      op: z.literal("revokeWebInvite"),
      ref: anyStoryRef,
      inviteId: z.string().uuid(),
    })
    .strict(),
  z.object({ ...book, op: z.literal("read") }).strict(),
  z.object({ ...book, op: z.literal("delete") }).strict(),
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
          (await activeCollaboration(pair)) ? pair.thread.id : null
        )
      )
    ).filter(Boolean)
  );
}

async function liveVideoPeers(userId: number, storyId: number) {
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

type UpdateContentType = "text" | "video" | "subtitle" | "audio" | "image";

function letterContentTypes(
  changes: readonly { kind?: string }[],
  trackClips: readonly { kind: string }[],
  filmOnly = false
): UpdateContentType[] {
  const found = new Set<UpdateContentType>();
  for (const change of changes) {
    const kind = change?.kind;
    if (!filmOnly && (kind === "text" || kind === "chapters" || kind === "chapterVersions"))
      found.add("text");
    else if (kind === "videos" || kind === "videoVersions" || kind === "timelineItems" || kind === "exports")
      found.add("video");
    else if (kind === "audio") found.add("audio");
    else if (kind === "images") found.add("image");
  }
  for (const clip of trackClips) {
    if (clip.kind === "video") found.add("video");
    else if (clip.kind === "subtitle") found.add("subtitle");
    else if (clip.kind === "audio") found.add("audio");
    else if (clip.kind === "image") found.add("image");
  }
  return [...found];
}

function summarizeLetter(
  letter: { joined: boolean; filmOnly?: boolean; changes: readonly { kind?: string }[] },
  trackClips: readonly { summary: string; kind: string; change: string }[]
): string {
  const meaningfulClip = trackClips.find(clip => clip.change !== "removed") ?? trackClips[0];
  if (meaningfulClip) return meaningfulClip.summary;
  if (letter.joined) return "加入了协作";
  if (!letter.filmOnly) {
    const hasText = letter.changes.some(c =>
      c.kind === "text" || c.kind === "chapters" || c.kind === "chapterVersions"
    );
    if (hasText) return "更新了章节内容";
  }
  const hasVideo = letter.changes.some(c =>
    c.kind === "videos" || c.kind === "videoVersions" || c.kind === "timelineItems" || c.kind === "exports"
  );
  if (hasVideo || letter.filmOnly) return "更新了剪辑内容";
  return "保存了新版本";
}

export interface ReturnedPeerFilm {
  threadId: string;
  clipId: string;
  revision: string;
  authorName: string;
  durationSec: number;
  createdAt: number;
  note?: string;
  url: string;
}

export async function listReturnedPeerFilms(
  subject: string,
  userId: number,
  storyId: number
): Promise<ReturnedPeerFilm[]> {
  const [pairs, preferences, db] = await Promise.all([
    storyCollaborations(userId, storyId),
    collaborationPreferences(userId, storyId),
    getDb(),
  ]);
  const allowedAll = new Set(preferences.map(item => item.threadId));
  const allowedVideo = new Set(
    preferences.filter(item => item.hasVideoAccess).map(item => item.threadId)
  );
  const url = mediaUrlFor(subject, userId, storyId);
  const out: ReturnedPeerFilm[] = [];
  for (const pair of pairs) {
    if (!allowedAll.has(pair.thread.id) || allowedVideo.has(pair.thread.id)) continue;
    const sent = await returnedFilm(pair, userId, storyId, db);
    if (!sent) continue;
    const durationSec = Math.round(sent.segment.durationSec * 10) / 10;
    const note = sent.note.trim().slice(0, 300);
    out.push({
      threadId: pair.thread.id,
      clipId: sent.id,
      revision: sent.revision,
      authorName: sent.authorName,
      durationSec,
      createdAt: sent.createdAt,
      ...(note ? { note } : {}),
      url: url(sent, pair.thread.id),
    });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
}

async function updates(subject: string, userId: number, storyId: number) {
  await refreshStoryCollaborations(userId, storyId);
  const [letters, video, timeline] = await Promise.all([
    mailboxCollaborationUpdates(userId, storyId),
    mailboxPeerVideoTracks(userId, storyId),
    getStoryTimeline(storyId, userId),
  ]);
  const preferences = await collaborationPreferences(userId, storyId);
  const allowedAll = new Set(preferences.map(item => item.threadId));
  const allowedVideo = new Set(
    preferences.filter(item => item.hasVideoAccess).map(item => item.threadId)
  );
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
    .filter(track => allowedVideo.has(track.id))
    .map(track => ({
      id: track.id,
      authorName: track.authorName,
      assets:
        track.assets?.map(item => ({ ...item, url: url(item, track.id) })) ??
        [],
      clips: track.clips.map(clip => {
        const clipUrl =
          clip.revision && !clip.mediaKind
            ? url({ id: clip.id, revision: clip.revision }, track.id)
            : clip.ownAudioId
              ? audioUrls.get("asset:audio:" + clip.ownAudioId)
              : peerSound(track, clip.audioAssetId);
        const canAdopt = Boolean(
          clip.revision &&
            clip.change !== "removed" &&
            clip.mediaKind !== "image"
        );
        const adoptUnavailableReason = canAdopt
          ? undefined
          : clip.change === "removed"
            ? "对方已移除此片段，不能直接采用。"
            : clip.mediaKind === "image"
              ? "图片片段请在网页编辑器中处理。"
              : "当前片段暂不支持在手机直接采用，请在网页处理。";
        return {
          id: clip.id,
          shotNo: clip.shotNo,
          change: clip.change,
          kind: clip.mediaKind ?? "video",
          label: clip.label,
          revision: clip.revision,
          summary: describeCollaborationClipChange(clip),
          startMs: timelineFramesToMs(clip.startFrame),
          durationMs: timelineFramesToMs(clip.durationFrames),
          sourceStart: clip.audioEdit
            ? timelineFramesToMs(clip.audioEdit.sourceInFrame) / 1000
            : undefined,
          sourceEnd: clip.audioEdit
            ? timelineFramesToMs(clip.audioEdit.sourceOutFrame) / 1000
            : undefined,
          url: clipUrl,
          canPreview: Boolean(clipUrl),
          canAdopt,
          ...(adoptUnavailableReason ? { adoptUnavailableReason } : {}),
        };
      }),
    }));
  const returned = await listReturnedPeerFilms(subject, userId, storyId);
  const canAdoptReturned = Array.isArray(timeline?.items) && timeline.items.some(item => item?.included !== false);
  const returnedTracks = returned.map(item => {
    const summary = "回传了成片 · " + item.durationSec.toFixed(1) + " 秒";
    return {
      id: item.threadId,
      authorName: item.authorName,
      assets: [],
      clips: [{
        id: item.clipId,
        revision: item.revision,
        kind: "video",
        change: "added",
        startMs: 0,
        durationMs: Math.round(item.durationSec * 1000),
        label: summary,
        summary,
        url: item.url,
        canPreview: true,
        canAdopt: canAdoptReturned,
        ...(!canAdoptReturned ? { adoptUnavailableReason: "请先在自己的剪辑里放入一个镜头。" } : {}),
      }],
    };
  });
  const allTracks = [...tracks, ...returnedTracks];
  const trackByThread = new Map(allTracks.map(track => [track.id, track]));
  return {
    ...ok,
    tracks: allTracks,
    preferences,
    version: timeline?.version ?? 0,
    letters: letters
      .filter(item => allowedAll.has(item.threadId))
      .map(item => {
        const trackClips = trackByThread.get(item.threadId)?.clips ?? [];
        return {
          ...item,
          contentTypes: letterContentTypes(
            item.changes as { kind?: string }[],
            trackClips,
            item.filmOnly
          ),
          summary: summarizeLetter(
            {
              joined: item.joined,
              filmOnly: item.filmOnly,
              changes: item.changes as { kind?: string }[],
            },
            trackClips
          ),
        };
      }),
  };
}

async function resolveOwnedStoryRef(
  subject: string,
  userId: number,
  ref: string
): Promise<
  | { kind: "received_copy" }
  | { kind: "native_unlinked" }
  | { kind: "owned"; storyId: number; sourceKind: "web" | "native_linked" }
> {
  if (ref.startsWith("story-received-")) return { kind: "received_copy" };
  if (ref.startsWith("story-web-")) {
    const storyId = webStoryNumber(subject, userId, ref);
    if (!storyId) throw mailboxGone();
    return { kind: "owned", storyId, sourceKind: "web" };
  }
  const native = await findNativeStory(subject, ref);
  if (!native || native.userId !== userId) return { kind: "native_unlinked" };
  return { kind: "owned", storyId: native.storyId, sourceKind: "native_linked" };
}

async function createWebInviteFor(
  subject: string,
  userId: number,
  input: Extract<z.infer<typeof request>, { op: "createWebInvite" }>
) {
  if (input.requireApproval) {
    return {
      status: "invalid" as const,
      error: "approval_required_unsupported",
      message:
        "网页邀请链接为持链生效，不支持公开审批，不会自动降级为无需审批链接，请改用微信内邀请或取消「需批准」。",
    };
  }
  if (!input.mode) {
    return {
      status: "invalid" as const,
      error: "mode_required",
      message: "创建网页邀请链接必须明确指定访问模式（view 或 edit）。",
    };
  }
  if (!input.scopeKind) {
    return {
      status: "invalid" as const,
      error: "scope_required",
      message:
        "创建网页邀请链接必须明确指定授权范围（full / chapters / films / chapters_and_films），不会默认开放全部故事和原始素材。",
    };
  }
  const resolved = await resolveOwnedStoryRef(subject, userId, input.ref);
  if (resolved.kind === "received_copy") {
    return {
      status: "invalid" as const,
      error: "received_copy_forbidden",
      message: "收到的独立副本不能生成原故事的网页邀请链接。",
    };
  }
  if (resolved.kind === "native_unlinked") {
    return {
      status: "invalid" as const,
      error: "story_not_linked",
      message: "这篇故事尚未同步到网页，无法生成网页邀请链接。",
    };
  }
  if (!mailboxHandoffCanCreate(userId)) {
    return {
      status: "disabled" as const,
      error: "web_invite_disabled",
      message: "当前账号暂未开放网页邀请链接。",
    };
  }
  const story = await getStoryById(resolved.storyId, userId);
  if (!story) throw mailboxGone();
  const mode = input.mode;
  try {
    const requested = validateScopeRequest({
      scopeKind: input.scopeKind,
      chapterIds: input.chapterIds,
      filmExportedAts: input.filmExportedAts,
    });
    const fullPkg = await captureMailboxPackage(resolved.storyId, userId);
    const selection = selectionForScope(fullPkg, resolved.storyId, requested);
    const pkg = selectMailboxPackage(fullPkg, selection);
    const invite = await prepareWechatFriendInvite(userId, {
      storyId: resolved.storyId,
      selection,
      fingerprint: pkg.fingerprint,
      requestId: input.requestId,
      mode,
    });
    const scope = describeCollaborationScope({
      selection,
      body: pkg.body,
      ...(requested.chapterIds
        ? { peopleGrantedChapters: requested.chapterIds }
        : {}),
      ...(requested.filmExportedAts
        ? { peopleGrantedFilms: requested.filmExportedAts }
        : {}),
    });
    const { grantedChapterIds, grantedFilmExportedAts, ...scopeFlags } = scope;
    return {
      ...ok,
      id: invite.id,
      url: mailboxPublicOrigin() + invite.path,
      path: invite.path,
      title: invite.title,
      mode: invite.mode,
      scopeKind: scopeFlags.scopeKind,
      ...(grantedChapterIds !== null ? { grantedChapterIds } : {}),
      ...(grantedFilmExportedAts !== null ? { grantedFilmExportedAts } : {}),
      hasVideoAccess: invite.mode === "edit" && scopeFlags.hasVideoAccess,
      hasRawMaterialAccess: scopeFlags.hasRawMaterialAccess,
      createdAt: invite.createdAt,
    };
  } catch (error) {
    if (error instanceof PeopleCollaborationError) {
      return {
        status: "invalid" as const,
        error: error.code,
        message: error.message,
      };
    }
    if (
      error instanceof TRPCError &&
      (error.code === "PAYLOAD_TOO_LARGE" || error.code === "BAD_REQUEST")
    ) {
      return {
        status: "invalid" as const,
        error:
          error.code === "PAYLOAD_TOO_LARGE"
            ? "payload_too_large"
            : "invalid_invite",
        message: error.message,
      };
    }
    throw error;
  }
}

async function revokeWebInviteFor(
  subject: string,
  userId: number,
  input: Extract<z.infer<typeof request>, { op: "revokeWebInvite" }>
) {
  const resolved = await resolveOwnedStoryRef(subject, userId, input.ref);
  if (resolved.kind === "received_copy") {
    return {
      status: "invalid" as const,
      error: "received_copy_forbidden",
      message: "收到的独立副本没有可撤销的网页邀请链接。",
    };
  }
  if (resolved.kind === "native_unlinked") {
    return {
      status: "invalid" as const,
      error: "story_not_linked",
      message: "这篇故事尚未同步到网页，无法撤销网页邀请链接。",
    };
  }
  try {
    const revoked = await revokeFriendInvite(
      userId,
      resolved.storyId,
      input.inviteId
    );
    return { ...ok, id: input.inviteId, alreadyRevoked: revoked.alreadyRevoked };
  } catch (error) {
    if (error instanceof TRPCError && error.code === "NOT_FOUND") {
      return {
        status: "invalid" as const,
        error: "invite_not_found",
        message: "这条网页邀请链接不存在或不属于当前故事。",
      };
    }
    throw error;
  }
}

async function sendContextFor(
  subject: string,
  userId: number,
  input: Extract<z.infer<typeof request>, { op: "sendContext" }>
) {
  const defaultScope =
    input.view === "chapter"
      ? ("chapter" as const)
      : input.view === "film"
        ? ("film" as const)
        : ("book" as const);
  const resolved = await resolveOwnedStoryRef(subject, userId, input.ref);
  if (resolved.kind === "received_copy") {
    const row = await readShelfCopy(subject, input.ref);
    if (!row) throw mailboxGone();
    const doc = nativeMailboxDocument(row, row.recipientSubject === subject);
    const film = doc.media.find(item => item.kind === "video" && item.finished);
    return {
      ...ok,
      linked: true,
      sourceKind: "received_copy" as const,
      ref: input.ref,
      title: doc.title,
      defaultScope,
      scopes: {
        chapters: doc.chapters.map((chapter, index) => ({
          id: index + 1,
          key: `chapter-received-${index + 1}`,
          title: chapter.title,
          version: 1,
        })),
        films: film?.exportedAt
          ? [
              {
                createdAt: film.exportedAt,
                key: `chapter-film-${film.exportedAt}`,
                durationSec: (film.shotRanges?.at(-1)?.endMs ?? 0) / 1000,
                shotCount: film.shotRanges?.length ?? 0,
                editable: false,
              },
            ]
          : [],
      },
      hasUnrenderedEdits: false,
      collaborators: [],
      actions: {
        inviteCollaborate: {
          available: false,
          reason: "这是收到的独立副本，不能直接邀请他人加入原故事。",
        },
        webInviteLink: {
          available: false,
          supportsPublicApproval: false,
          reason: "独立副本不支持生成原故事网页邀请。",
        },
        shareFilm: film
          ? { available: true }
          : { available: false, reason: "当前副本没有可转发的成片。" },
        showcaseCard: {
          available: false,
          reason: "受限来源副本暂不支持公开展示图。",
        },
      },
    };
  }
  if (resolved.kind === "native_unlinked") {
    return {
      ...ok,
      linked: false,
      sourceKind: "native_unlinked" as const,
      ref: input.ref,
      defaultScope,
      scopes: { chapters: [], films: [] },
      hasUnrenderedEdits: false,
      collaborators: [],
      actions: {
        inviteCollaborate: {
          available: false,
          reason: "这篇故事尚未同步到网页，请继续使用小程序本地邀请。",
        },
        webInviteLink: {
          available: false,
          supportsPublicApproval: false,
          reason: "网页共创未关联该故事，请隐藏网页二维码和链接。",
        },
        shareFilm: {
          available: false,
          reason: "当前没有可转发的网页成片。",
        },
        showcaseCard: { available: true },
      },
    };
  }
  const { storyId, sourceKind } = resolved;
  const story = await getStoryById(storyId, userId);
  if (!story) throw mailboxGone();
  const [chapterRows, films, filmState, timeline, takes, prefs, letters] =
    await Promise.all([
      chapterEnabled() ? listChapters(storyId, userId, "text") : Promise.resolve([]),
      findNativeBookFilms(subject, input.ref),
      readStoryFilmState({ userId, storyId, filmCreatedAt: input.exportedAt }),
      getStoryTimeline(storyId, userId),
      getStoryVideoTakes(storyId, userId),
      collaborationPreferences(userId, storyId),
      mailboxCollaborationUpdates(userId, storyId),
    ]);
  let chapters: Array<{
    id: number;
    key: string;
    title: string;
    version: number;
    scope?: string;
  }> = chapterRows.map(c => ({
    id: c.id,
    key: `chapter-web-${c.id}`,
    title: c.title,
    version: c.version,
  }));
  if (!chapters.length) {
    const draft = await workspacePublishing(userId, storyId);
    if (draft.text.trim()) {
      chapters = [
        {
          id: draft.id,
          key: `chapter-web-${draft.scope.slice(0, 40)}`,
          title: draft.title,
          version: draft.version,
          scope: draft.scope,
        },
      ];
    }
  }
  const availableFilmTimes = new Set(films.map(film => film.createdAt));
  const filmVersions = (filmState?.versions ?? [])
    .filter(v => availableFilmTimes.has(v.createdAt))
    .map(v => ({
      createdAt: v.createdAt,
      key: `chapter-film-${v.createdAt}`,
      durationSec: v.durationSec,
      shotCount: v.shotCount,
      editable: v.editable,
    }));
  const latestFilm = filmVersions[0];
  const hasTimeline = Array.isArray(timeline?.items) && timeline.items.length > 0;
  const fullProjectAvailable = Boolean(
    (hasTimeline && takes.some(take => take.status === "available" && take.videoUrl)) ||
      prefs.some(peer => peer.scopeKind === "full")
  );
  const hasUnrenderedEdits = Boolean(
    hasTimeline &&
      (!latestFilm ||
        (timeline?.updatedAt instanceof Date ? timeline.updatedAt.getTime() : 0) >
          latestFilm.createdAt)
  );
  const unreadThreads = new Set(
    letters.filter(letter => !letter.seen).map(letter => letter.threadId)
  );
  const collaborators = prefs.map(peer => ({
    threadId: peer.threadId,
    authorName: peer.authorName,
    role: "author" as const,
    scopeKind: peer.scopeKind,
    grantedChapterIds: peer.grantedChapterIds,
    grantedFilmExportedAts: peer.grantedFilmExportedAts,
    hasVideoAccess: peer.hasVideoAccess,
    hasRawMaterialAccess: peer.hasRawMaterialAccess,
    push: peer.push,
    receive: peer.receive,
    hasUnreadUpdates: unreadThreads.has(peer.threadId),
  }));
  const hasContent = chapters.length > 0 || filmVersions.length > 0;
  const webLinkEnabled = mailboxHandoffCanCreate(userId);
  return {
    ...ok,
    linked: true,
    sourceKind,
    ref: webStoryRef(subject, userId, storyId),
    title: story.title || "未命名故事",
    defaultScope,
    ...(input.chapterId !== undefined &&
    chapters.some(chapter => chapter.id === input.chapterId)
      ? { selectedChapterId: input.chapterId }
      : {}),
    ...(input.exportedAt !== undefined &&
    filmVersions.some(film => film.createdAt === input.exportedAt)
      ? { selectedFilmCreatedAt: input.exportedAt }
      : {}),
    scopes: {
      chapters,
      films: filmVersions,
    },
    hasUnrenderedEdits,
    fullProjectAvailable,
    collaborators,
    actions: {
      inviteCollaborate: hasContent
        ? { available: true }
        : { available: false, reason: "请先保存至少一个章节或成片后再发起邀请。" },
      webInviteLink: webLinkEnabled
        ? { available: true, supportsPublicApproval: false }
        : {
            available: false,
            supportsPublicApproval: false,
            reason: "当前账号暂未开放网页邀请链接，请先隐藏网页二维码和链接。",
          },
      shareFilm: filmVersions.length > 0
        ? { available: true }
        : { available: false, reason: "还没有可转发的成片。" },
      showcaseCard: hasContent
        ? { available: true }
        : { available: false, reason: "还没有可展示的正文或成片内容。" },
    },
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
    const storyIds = page.stories.map(s => s.id);
    const nativeByStory = new Map<number, string>();
    const collabStoryIds = new Set<number>();
    if (storyIds.length) {
      const [db, threads] = await Promise.all([getDb(), mailboxThreads(userId)]);
      for (const t of threads) {
        if (t.copyStoryId === null) continue;
        collabStoryIds.add(t.senderId === userId ? t.sourceStoryId : t.copyStoryId);
      }
      if (db) {
        const rows = await db
          .select({
            storyId: storyChapters.storyId,
            nativeStoryId: sql<string | null>`JSON_UNQUOTE(JSON_EXTRACT(${storyChapters.blocks}, '$.wechatImport.storyId'))`,
          })
          .from(storyChapters)
          .where(and(eq(storyChapters.userId, userId), inArray(storyChapters.storyId, storyIds)));
        for (const row of rows) {
          if (row.nativeStoryId && /^story-[a-z0-9-]{1,100}$/.test(row.nativeStoryId) && !nativeByStory.has(row.storyId)) {
            nativeByStory.set(row.storyId, row.nativeStoryId);
          }
        }
      } else {
        for (const ch of memoryState.storyChapters) {
          const nid = ch.blocks.wechatImport?.storyId;
          if (ch.userId === userId && storyIds.includes(ch.storyId) && nid && /^story-[a-z0-9-]{1,100}$/.test(nid) && !nativeByStory.has(ch.storyId)) {
            nativeByStory.set(ch.storyId, nid);
          }
        }
      }
    }
    const books = await Promise.all(
      page.stories.map(async s => {
        const nativeStoryId = nativeByStory.get(s.id);
        let peerUpdates: Array<{ authorName: string; summary: string; savedAt: string; filmSec?: number }> = [];
        if (collabStoryIds.has(s.id)) {
          const [peers, returned, prefs] = await Promise.all([
            mailboxCollaborationUpdates(userId, s.id),
            listReturnedPeerFilms(subject, userId, s.id),
            collaborationPreferences(userId, s.id),
          ]);
          const allowedAll = new Set(prefs.map(item => item.threadId));
          const returnedByThread = new Map(returned.map(item => [item.threadId, item]));
          const seenThreads = new Set<string>();
          peerUpdates = peers
            .filter(item => allowedAll.has(item.threadId))
            .map(item => {
              seenThreads.add(item.threadId);
              const rf = returnedByThread.get(item.threadId);
              const summary = rf
                ? `回传了成片 · ${rf.durationSec.toFixed(1)} 秒`
                : summarizeLetter(
                    { joined: item.joined, filmOnly: item.filmOnly, changes: item.changes as { kind?: string }[] },
                    []
                  );
              return {
                authorName: rf?.authorName ?? item.authorName,
                summary,
                savedAt: rf ? new Date(rf.createdAt).toISOString() : item.savedAt,
                ...(rf ? { filmSec: rf.durationSec } : {}),
              };
            });
          for (const rf of returned) {
            if (seenThreads.has(rf.threadId)) continue;
            peerUpdates.push({
              authorName: rf.authorName,
              summary: `回传了成片 · ${rf.durationSec.toFixed(1)} 秒`,
              savedAt: new Date(rf.createdAt).toISOString(),
              filmSec: rf.durationSec,
            });
          }
          peerUpdates = peerUpdates
            .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
            .slice(0, 5);
        }
        return {
          ref: webStoryRef(subject, userId, s.id),
          title: s.title || "未命名故事",
          updatedAt: s.updatedAt instanceof Date ? s.updatedAt.toISOString() : "",
          ...(nativeStoryId ? { nativeStoryId } : {}),
          ...(peerUpdates.length ? { peerUpdates } : {}),
        };
      })
    );
    return {
      ...ok,
      nextOffset: page.nextOffset,
      books,
    };
  }
  if (input.op === "sendContext") return sendContextFor(subject, userId, input);
  if (input.op === "createWebInvite")
    return createWebInviteFor(subject, userId, input);
  if (input.op === "revokeWebInvite")
    return revokeWebInviteFor(subject, userId, input);
  const storyId = webStoryNumber(subject, userId, input.ref);
  if (!storyId) throw mailboxGone();
  const story = await getStoryById(storyId, userId);
  if (!story) throw mailboxGone();
  if (input.op === "delete") {
    await deleteStory(storyId, userId);
    return ok;
  }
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
    const peers = input.clipId.startsWith("returned-film:") ? livePeers : liveVideoPeers;
    if (!(await peers(userId, storyId)).has(input.threadId))
      throw mailboxGone();
    const placement = {
      storyId,
      threadId: input.threadId,
      clipId: input.clipId,
      revision: input.revision,
      expectedVersion: input.version,
      layer: 0,
    };
    if (/^(audio|subtitle|asset):/.test(input.clipId)) {
      const adopted = await adoptPeerAsset(userId, { ...placement, startFrame: 0 });
      return { ...ok, version: adopted.version, assetId: adopted.assetId };
    }
    const adopted = await adoptMailboxClip(userId, placement);
    return { ...ok, version: adopted.version, takeId: adopted.takeId };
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
    const reviewed = await reviewMailboxCollaboration(
      userId,
      storyId,
      item.id
    );
    return { ...ok, ...reviewed };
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
