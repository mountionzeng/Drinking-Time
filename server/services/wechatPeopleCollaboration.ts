import { randomBytes, randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as s from "../../drizzle/schema";
import { chapterPackageLines } from "../../shared/chapterPackage";
import { normalizePublishingDraftState } from "../../shared/publishingDraft";
import type { MailboxSelection } from "../../shared/storyMailboxSelection";
import { createKeyedSerialLock } from "../utils/keyedSerialLock";
import { findWechatWalletOwner } from "./accountIdentity";
import {
  discardMailboxAudio,
  retainMailboxAudio,
} from "./storyMailboxAudio";
import { clearPendingShelfCopy, linkShelfCopy } from "./storyMailboxLinkedCopy";
import {
  discardMailboxVideos,
  retainMailboxVideos,
} from "./storyMailboxVideo";
import { validateMailboxReferences } from "./storyMailboxReferences";
import { webStoryNumber, webStoryRef } from "./wechatStoryRef";
import {
  getDb,
  memoryState,
  persistMemoryState,
  withLocalAggregateMutationLock,
} from "../repositories/runtime";
import { getStoryById } from "../repositories/stories";
import {
  collaborationSettings,
  peopleGrantWatermark,
  recordPeopleGrantWatermark,
} from "../repositories/memorySpace";
import { readStoryFinishedFilm, readVersionFilm } from "../repositories/storyFinishedFilm";
import {
  mailboxGone,
  requireMailboxPair,
  withMailboxPair,
} from "../repositories/storyMailbox";
import {
  collaborationInvite,
  desktopCollaborationPath,
} from "../repositories/storyMailboxCollaboration";
import {
  activeCollaboration,
  describeCollaborationScope,
  receivedVideoBaseline,
  storyCollaborations,
  type CollaborationScopeKind,
  type CollaborationScopeSummary,
} from "../repositories/storyMailboxCollaborationReview";
import {
  getMailboxHandoff,
  handoffMac,
  mailboxHandoffCanCreate,
} from "../repositories/storyMailboxHandoff";
import { joinMailboxCollaboration } from "../repositories/storyMailboxImport";
import {
  WEB_MAILBOX_MAX_BYTES,
  captureMailboxPackage,
  mailboxDigest,
  type MailboxPackage,
} from "../repositories/storyMailboxPackage";
import { selectMailboxPackage } from "../repositories/storyMailboxSelection";

export class PeopleCollaborationError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "PeopleCollaborationError";
  }
}

function deterministicUuid(seed: string) {
  const hex = handoffMac(seed);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const peopleCollabLocks = createKeyedSerialLock<string>();

/** Serialize grant/revoke mutations per (owner, story, peer) in-process and across workers. */
async function withPeopleCollaborationLock<T>(
  ownerUserId: number,
  storyId: number,
  peerHash: string,
  work: () => Promise<T>
): Promise<T> {
  const lockKey = `${ownerUserId}:${storyId}:${peerHash}`;
  return peopleCollabLocks.run(lockKey, async () => {
    const db = await getDb();
    const uri = process.env.DATABASE_URL?.trim();
    if (!db || !uri) return work();
    const connection = await mysql.createConnection(uri);
    try {
      const [rows] = await connection.execute<mysql.RowDataPacket[]>(
        "SELECT GET_LOCK(SHA2(CONCAT(DATABASE(), ':people-collab:', ?), 256), 10) AS acquired",
        [lockKey]
      );
      if (Number(rows[0]?.acquired) !== 1) {
        throw new PeopleCollaborationError(
          409,
          "collaboration_busy",
          "该协作者的权限正在更新中，请稍后重试。"
        );
      }
      return await work();
    } finally {
      await connection.end().catch(() => {});
    }
  });
}

function peopleGrantFingerprint(input: {
  invitationId: string;
  scopeKind: CollaborationScopeKind;
  chapterIds: number[] | null;
  filmExportedAts: number[] | null;
}) {
  return mailboxDigest({
    invitationId: input.invitationId,
    scopeKind: input.scopeKind,
    chapterIds: input.chapterIds ?? [],
    filmExportedAts: input.filmExportedAts ?? [],
  });
}

function peerSubjectHash(peerSubject: string) {
  return handoffMac("peer:" + peerSubject);
}

function pilotUserIds(): Set<string> | null {
  const raw = process.env.STORY_WEB_PEOPLE_USER_IDS;
  if (raw === undefined || !raw.trim()) return null;
  const ids = raw
    .split(",")
    .map(value => value.trim())
    .filter(value => /^[1-9]\d*$/.test(value));
  return new Set(ids);
}

async function resolveOwnedStory(ownerSubject: string, storyRef: string) {
  const ownerUserId = await findWechatWalletOwner(ownerSubject, true);
  if (!ownerUserId)
    throw new PeopleCollaborationError(
      403,
      "owner_unlinked",
      "故事主人尚未绑定已验证的微信账号。"
    );
  const storyId = webStoryNumber(ownerSubject, ownerUserId, storyRef);
  if (!storyId) throw mailboxGone();
  const story = await getStoryById(storyId, ownerUserId);
  if (!story) throw mailboxGone();
  return { ownerUserId, storyId, story };
}

export type RequestedScopeInput = {
  scopeKind: CollaborationScopeKind;
  chapterIds?: number[];
  filmExportedAts?: number[];
};

function normalizeIdList(values?: readonly number[]): number[] {
  return [...new Set(values ?? [])].sort((a, b) => a - b);
}

export function validateScopeRequest(input: RequestedScopeInput): {
  scopeKind: CollaborationScopeKind;
  chapterIds: number[] | null;
  filmExportedAts: number[] | null;
} {
  const hasChapters = Boolean(input.chapterIds?.length);
  const hasFilms = Boolean(input.filmExportedAts?.length);
  if (input.scopeKind === "full") {
    if (hasChapters || hasFilms) {
      throw new PeopleCollaborationError(
        400,
        "invalid_scope_combination",
        "完整共创授权不能同时指定章节或成片子集，请改用对应范围类型。"
      );
    }
    return { scopeKind: "full", chapterIds: null, filmExportedAts: null };
  }
  if (input.scopeKind === "chapters") {
    if (!hasChapters || hasFilms) {
      throw new PeopleCollaborationError(
        400,
        "invalid_chapter_scope",
        "按章节授权时请只选择有效章节，不要附带成片版本。"
      );
    }
    return {
      scopeKind: "chapters",
      chapterIds: normalizeIdList(input.chapterIds),
      filmExportedAts: null,
    };
  }
  if (input.scopeKind === "films") {
    if (!hasFilms || hasChapters) {
      throw new PeopleCollaborationError(
        400,
        "invalid_film_scope",
        "按成片授权时请只选择指定成片版本，不要附带文章章节。"
      );
    }
    return {
      scopeKind: "films",
      chapterIds: null,
      filmExportedAts: normalizeIdList(input.filmExportedAts),
    };
  }
  if (!hasChapters || !hasFilms) {
    throw new PeopleCollaborationError(
      400,
      "invalid_scope_combination",
      "同时授权文章与成片时，请至少选择一个章节和一个指定成片版本。"
    );
  }
  return {
    scopeKind: "chapters_and_films",
    chapterIds: normalizeIdList(input.chapterIds),
    filmExportedAts: normalizeIdList(input.filmExportedAts),
  };
}

function scopesEqual(
  current: CollaborationScopeSummary,
  requested: {
    scopeKind: CollaborationScopeKind;
    chapterIds: number[] | null;
    filmExportedAts: number[] | null;
  }
): boolean {
  if (current.scopeKind !== requested.scopeKind) return false;
  if (requested.scopeKind === "full") return true;
  return (
    JSON.stringify(current.grantedChapterIds ?? []) ===
      JSON.stringify(requested.chapterIds ?? []) &&
    JSON.stringify(current.grantedFilmExportedAts ?? []) ===
      JSON.stringify(requested.filmExportedAts ?? [])
  );
}

export function selectionForScope(
  pkg: MailboxPackage,
  storyId: number,
  requested: {
    scopeKind: CollaborationScopeKind;
    chapterIds: number[] | null;
    filmExportedAts: number[] | null;
  }
): MailboxSelection | undefined {
  if (requested.scopeKind === "full") return undefined;
  const keys: string[] = [];

  if (requested.chapterIds?.length) {
    const liveChapters = pkg.chapters.filter(
      c =>
        !c.blocks.manuscriptArchived &&
        (c.blocks.manuscriptKind ?? "text") === "text"
    );
    if (requested.chapterIds.includes(0)) {
      if (liveChapters.length || requested.chapterIds.some(id => id !== 0)) {
        throw new PeopleCollaborationError(
          400,
          "invalid_chapter_scope",
          "当前故事已有正文章节，请按实际章节选择开放范围。"
        );
      }
      const p = normalizePublishingDraftState(pkg.body.publishing);
      const body = p.drafts[p.activePlatform]?.content.body ?? "";
      for (const line of chapterPackageLines(body))
        keys.push(`legacy:${mailboxDigest(line)}`);
    } else {
      for (const chapterId of requested.chapterIds) {
        const chapter = liveChapters.find(c => c.id === chapterId);
        if (!chapter) {
          throw new PeopleCollaborationError(
            400,
            "invalid_chapter_scope",
            "所选章节不存在或已不可用，请刷新后重试。"
          );
        }
        const lines = chapterPackageLines(chapter.blocks.body);
        lines.forEach((text, index) => {
          const blockId = chapter.blocks.blockIds[index];
          const keyId =
            blockId &&
            chapter.blocks.blockIds.filter(k => k === blockId).length === 1
              ? blockId
              : `legacy-${mailboxDigest(text)}`;
          keys.push(`paragraph:${chapter.id}:${keyId}`);
        });
        for (const illustration of chapter.blocks.illustrations) {
          keys.push(
            `illustration:${chapter.id}:${mailboxDigest(illustration.key)}`
          );
        }
      }
    }
  }

  if (requested.filmExportedAts?.length) {
    const timelineFilm = readStoryFinishedFilm(
      pkg.body.latestTimelineExport,
      storyId
    );
    const workflow = pkg.body.videoWorkflow as { versions?: unknown } | undefined;
    const versions = Array.isArray(workflow?.versions)
      ? workflow.versions
      : [];
    for (const exportedAt of requested.filmExportedAts) {
      const matchedKeys: string[] = [];
      if (timelineFilm && timelineFilm.createdAt === exportedAt) {
        matchedKeys.push(
          `export:${mailboxDigest(["timeline", timelineFilm.videoUrl])}`
        );
      }
      for (const rawVersion of versions) {
        const version = rawVersion as { id?: unknown; exports?: unknown };
        if (!Array.isArray(version?.exports)) continue;
        for (const rawExport of version.exports) {
          const exp = rawExport as { id?: unknown; status?: unknown };
          if (exp?.status !== "ready") continue;
          const film = readVersionFilm(rawExport, storyId);
          if (film && film.createdAt === exportedAt) {
            matchedKeys.push(
              `export:${mailboxDigest([version.id, exp.id])}`
            );
          }
        }
      }
      if (!matchedKeys.length) {
        throw new PeopleCollaborationError(
          400,
          "invalid_film_scope",
          "所选成片版本不存在或已不可用，请刷新后重试。"
        );
      }
      keys.push(...matchedKeys);
    }
  }

  const uniqueKeys = [...new Set(keys)].sort();
  if (!uniqueKeys.length) {
    throw new PeopleCollaborationError(
      409,
      "empty_scope",
      "所选范围暂时没有可分享的正文、插图或成片版本。"
    );
  }
  return { version: 1, keys: uniqueKeys };
}

async function listOwnerHandoffsForStory(ownerUserId: number, storyId: number) {
  const db = await getDb();
  if (db) {
    return db
      .select()
      .from(s.storyMailboxHandoffs)
      .where(
        and(
          eq(s.storyMailboxHandoffs.userId, ownerUserId),
          eq(s.storyMailboxHandoffs.sourceStoryId, storyId),
          isNotNull(s.storyMailboxHandoffs.confirmedAt)
        )
      );
  }
  return memoryState.storyMailboxHandoffs.filter(
    row =>
      row.userId === ownerUserId &&
      row.sourceStoryId === storyId &&
      Boolean(row.confirmedAt)
  );
}

async function verifiedWechatSubjectsByUser(userIds: readonly number[]) {
  const uniqueIds = [...new Set(userIds)];
  const map = new Map<number, string>();
  if (!uniqueIds.length) return map;
  const db = await getDb();
  const rows = db
    ? await db
        .select({
          userId: s.accountIdentities.userId,
          subject: s.accountIdentities.subject,
        })
        .from(s.accountIdentities)
        .where(
          and(
            inArray(s.accountIdentities.userId, uniqueIds),
            eq(s.accountIdentities.provider, "wechat"),
            isNotNull(s.accountIdentities.verifiedAt)
          )
        )
    : memoryState.accountIdentities.filter(
        row =>
          uniqueIds.includes(row.userId) &&
          row.provider === "wechat" &&
          Boolean(row.verifiedAt)
      );
  for (const row of rows) {
    if (!map.has(row.userId) && /^shiguang:[a-f0-9]{64}$/.test(row.subject)) {
      map.set(row.userId, row.subject);
    }
  }
  return map;
}

async function findActivePeerCollaboration(
  ownerUserId: number,
  storyId: number,
  peerUserId: number
) {
  const pairs = await storyCollaborations(ownerUserId, storyId);
  const active: typeof pairs = [];
  for (const pair of pairs) {
    const otherId =
      pair.thread.senderId === ownerUserId
        ? pair.thread.recipientId
        : pair.thread.senderId;
    if (otherId !== peerUserId) continue;
    if (await activeCollaboration(pair)) active.push(pair);
  }
  if (!active.length) return null;
  // When a peer upgraded from films-only to full project while preserving the old films copy,
  // prefer the active full collaboration (and latest createdAt on ties) so it is never shadowed.
  active.sort((a, b) => {
    const aFull = a.origin.snapshot.selection ? 0 : 1;
    const bFull = b.origin.snapshot.selection ? 0 : 1;
    return bFull - aFull || b.thread.createdAt.getTime() - a.thread.createdAt.getTime();
  });
  return active[0];
}

async function revokePeerCollaborationsInternal(input: {
  ownerUserId: number;
  storyId: number;
  peerSubject: string;
  peerUserId: number | null;
}) {
  const peerHash = peerSubjectHash(input.peerSubject);
  const db = await getDb();
  const handoffs = await listOwnerHandoffsForStory(
    input.ownerUserId,
    input.storyId
  );
  // Only revoke single-peer handoffs issued for this peer. Never revoke a
  // shared web QR handoff here, otherwise other collaborators on it would break.
  const targetHandoffs = handoffs.filter(
    row =>
      Boolean(row.shareHash) && row.snapshot.peoplePeerSubjectHash === peerHash
  );
  let revokedHandoffs = 0;
  let clearedPending = 0;
  for (const row of targetHandoffs) {
    const nextSnapshot = { ...row.snapshot };
    delete nextSnapshot.shareCollaboration;
    delete nextSnapshot.filmShareGeneration;
    if (db) {
      await db
        .update(s.storyMailboxHandoffs)
        .set({ shareHash: null, snapshot: nextSnapshot })
        .where(eq(s.storyMailboxHandoffs.id, row.id));
    } else {
      await withLocalAggregateMutationLock(async () => {
        const local = memoryState.storyMailboxHandoffs.find(
          item => item.id === row.id
        );
        if (local)
          Object.assign(local, { shareHash: null, snapshot: nextSnapshot });
        await persistMemoryState();
      });
    }
    revokedHandoffs++;
    clearedPending += await clearPendingShelfCopy(input.peerSubject, row.id);
  }

  let revokedThreads = 0;
  if (input.peerUserId) {
    const pairs = (
      await storyCollaborations(input.ownerUserId, input.storyId)
    ).filter(pair => {
      const otherId =
        pair.thread.senderId === input.ownerUserId
          ? pair.thread.recipientId
          : pair.thread.senderId;
      return otherId === input.peerUserId && !pair.collaboration.revokedAt;
    });
    const revokedAt = new Date().toISOString();
    for (const pair of pairs) {
      await withMailboxPair(input.ownerUserId, input.peerUserId, async sql => {
        const [origin] = sql
          ? await sql
              .select()
              .from(s.storyMailboxEntries)
              .where(eq(s.storyMailboxEntries.id, pair.thread.id))
              .for("update")
          : memoryState.storyMailboxEntries.filter(
              item => item.id === pair.thread.id
            );
        const current = origin?.snapshot.collaboration;
        if (!origin || !current || current.revokedAt) return;
        const nextSnapshot = {
          ...origin.snapshot,
          collaboration: {
            ...current,
            generation: "revoked:" + randomBytes(8).toString("hex"),
            revokedAt,
          },
        };
        if (sql) {
          await sql
            .update(s.storyMailboxEntries)
            .set({ snapshot: nextSnapshot })
            .where(eq(s.storyMailboxEntries.id, origin.id));
        } else {
          origin.snapshot = nextSnapshot;
        }
        revokedThreads++;
      });
    }
  }
  return { revokedThreads, revokedHandoffs, clearedPending };
}

export async function inspectPeopleCollaboration(
  ownerSubject: string,
  input: { storyId: string; peerSubject?: string }
) {
  const { ownerUserId, storyId } = await resolveOwnedStory(
    ownerSubject,
    input.storyId
  );
  const db = await getDb();

  // Whole-story mode: let the mini-program recognize all existing web
  // collaborators without guessing by name or duplicating invitations.
  if (!input.peerSubject) {
    const pairs = await storyCollaborations(ownerUserId, storyId);
    const activePairs = (
      await Promise.all(
        pairs.map(async pair => ((await activeCollaboration(pair)) ? pair : null))
      )
    ).filter((pair): pair is NonNullable<typeof pair> => pair !== null);
    const peerIds = activePairs.map(pair =>
      pair.thread.senderId === ownerUserId
        ? pair.thread.recipientId
        : pair.thread.senderId
    );
    const subjectByUser = await verifiedWechatSubjectsByUser(peerIds);
    const activeHandoffIds = new Set(
      activePairs.map(pair => pair.collaboration.handoffId)
    );
    const collaborators = await Promise.all(
      activePairs.map(async pair => {
        const peerId =
          pair.thread.senderId === ownerUserId
            ? pair.thread.recipientId
            : pair.thread.senderId;
        const peerSubject = subjectByUser.get(peerId) ?? null;
        const peerEntry =
          pair.thread.senderId === ownerUserId
            ? await receivedVideoBaseline(pair.thread.id, peerId)
            : pair.origin;
        const handoff = await getMailboxHandoff(pair.collaboration.handoffId);
        const scope = describeCollaborationScope(pair.origin.snapshot);
        const peerHashForRow =
          (peerSubject ? peerSubjectHash(peerSubject) : null) ??
          handoff?.snapshot.peoplePeerSubjectHash ??
          null;
        const watermark = peerHashForRow
          ? await peopleGrantWatermark(
              ownerUserId,
              `${storyId}:${peerHashForRow}`,
              db
            )
          : null;
        return {
          state: "active" as const,
          alreadyCollaborating: true,
          role: "author" as const,
          authorName: peerEntry?.authorName || "朋友",
          peerSubject,
          threadId: pair.thread.id,
          handoffId: pair.collaboration.handoffId,
          ...scope,
          ...(watermark?.version ? { grantVersion: watermark.version } : {}),
          ...(watermark ? { grantState: watermark.state } : {}),
          ...(peerSubject && pair.thread.copyStoryId
            ? { copyRef: webStoryRef(peerSubject, peerId, pair.thread.copyStoryId) }
            : {}),
          desktopEditPath:
            (handoff && peerSubject
              ? desktopCollaborationPath(handoff, peerSubject)
              : undefined) ||
            (pair.thread.copyStoryId
              ? `/?storyId=${pair.thread.copyStoryId}`
              : undefined),
          preferences: {
            owner: await collaborationSettings(ownerUserId, pair.thread.id, db),
            peer: await collaborationSettings(peerId, pair.thread.id, db),
          },
        };
      })
    );
    const handoffs = await listOwnerHandoffsForStory(ownerUserId, storyId);
    const pending = await Promise.all(
      handoffs
        .filter(
          row =>
            Boolean(row.shareHash) &&
            row.snapshot.shareCollaboration === true &&
            Boolean(row.snapshot.peoplePeerSubjectHash) &&
            !activeHandoffIds.has(row.id)
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(async row => {
          const watermark = row.snapshot.peoplePeerSubjectHash
            ? await peopleGrantWatermark(
                ownerUserId,
                `${storyId}:${row.snapshot.peoplePeerSubjectHash}`,
                db
              )
            : null;
          return {
            state: "pending_web_login" as const,
            alreadyCollaborating: false,
            role: "author" as const,
            authorName: "待登录协作者",
            peerSubject: row.snapshot.peoplePeerSubject ?? null,
            handoffId: row.id,
            ...describeCollaborationScope(row.snapshot),
            ...(watermark?.version ? { grantVersion: watermark.version } : {}),
            ...(watermark ? { grantState: watermark.state } : {}),
          };
        })
    );
    return {
      status: "ok" as const,
      linked: true,
      collaborators: [...collaborators, ...pending],
    };
  }

  if (ownerSubject === input.peerSubject) {
    throw new PeopleCollaborationError(
      403,
      "self_collaboration_forbidden",
      "不能与自己建立协作者关系。"
    );
  }
  const peerHash = peerSubjectHash(input.peerSubject);
  const watermark = await peopleGrantWatermark(
    ownerUserId,
    `${storyId}:${peerHash}`,
    db
  );
  const watermarkFields = {
    ...(watermark?.version ? { grantVersion: watermark.version } : {}),
    ...(watermark ? { grantState: watermark.state } : {}),
  };
  const peerUserId = await findWechatWalletOwner(input.peerSubject, true);
  if (peerUserId) {
    const pair = await findActivePeerCollaboration(
      ownerUserId,
      storyId,
      peerUserId
    );
    if (pair && pair.thread.copyStoryId) {
      const handoff = await getMailboxHandoff(pair.collaboration.handoffId);
      const scope = describeCollaborationScope(pair.origin.snapshot);
      return {
        status: "ok" as const,
        linked: true,
        peerLinked: true,
        active: true,
        alreadyCollaborating: true,
        role: "author" as const,
        ...scope,
        ...watermarkFields,
        threadId: pair.thread.id,
        handoffId: pair.collaboration.handoffId,
        copyRef: webStoryRef(
          input.peerSubject,
          peerUserId,
          pair.thread.copyStoryId
        ),
        desktopEditPath:
          (handoff && desktopCollaborationPath(handoff, input.peerSubject)) ||
          `/?storyId=${pair.thread.copyStoryId}`,
        preferences: {
          owner: await collaborationSettings(ownerUserId, pair.thread.id, db),
          peer: await collaborationSettings(peerUserId, pair.thread.id, db),
        },
      };
    }
  }
  const handoffs = await listOwnerHandoffsForStory(ownerUserId, storyId);
  const pendingRow = handoffs
    .filter(
      row =>
        Boolean(row.shareHash) &&
        row.snapshot.shareCollaboration === true &&
        row.snapshot.peoplePeerSubjectHash === peerHash
    )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (pendingRow) {
    return {
      status: "ok" as const,
      linked: true,
      peerLinked: Boolean(peerUserId),
      active: false,
      pendingWebLogin: true,
      alreadyCollaborating: false,
      role: "author" as const,
      ...describeCollaborationScope(pendingRow.snapshot),
      ...watermarkFields,
      handoffId: pendingRow.id,
      desktopEditPath: desktopCollaborationPath(pendingRow, input.peerSubject),
    };
  }
  return {
    status: "ok" as const,
    linked: true,
    peerLinked: Boolean(peerUserId),
    active: false,
    pendingWebLogin: false,
    alreadyCollaborating: false,
    ...watermarkFields,
  };
}

export async function syncPeopleCollaboration(
  ownerSubject: string,
  input: {
    storyId: string;
    peerSubject: string;
    invitationId: string;
    invitationStatus: "approved" | "pending" | "revoked";
    role: "author" | "reader";
    scopeKind: CollaborationScopeKind;
    chapterIds?: number[];
    filmExportedAts?: number[];
    allowScopeUpdate?: boolean;
    grantVersion?: number;
  }
) {
  if (ownerSubject === input.peerSubject) {
    throw new PeopleCollaborationError(
      403,
      "self_collaboration_forbidden",
      "不能邀请自己加入同一篇故事的协作。"
    );
  }
  if (input.invitationStatus !== "approved") {
    throw new PeopleCollaborationError(
      403,
      "invitation_not_approved",
      "请先由主笔在「人物」批准这次邀请后再接通网页协作。"
    );
  }
  if (input.role !== "author") {
    throw new PeopleCollaborationError(
      403,
      "read_only_grant",
      "只读授权不能创建网页协作副本或获得编辑权限。"
    );
  }
  const requested = validateScopeRequest(input);
  const { ownerUserId, storyId } = await resolveOwnedStory(
    ownerSubject,
    input.storyId
  );
  if (!mailboxHandoffCanCreate(ownerUserId)) {
    throw new PeopleCollaborationError(
      403,
      "collaboration_disabled",
      "当前账号暂未开放网页共创同步。"
    );
  }
  const peerHash = peerSubjectHash(input.peerSubject);
  const watermarkKey = `${storyId}:${peerHash}`;
  const requestedFingerprint = peopleGrantFingerprint({
    invitationId: input.invitationId,
    ...requested,
  });
  return withPeopleCollaborationLock(ownerUserId, storyId, peerHash, async () => {
  const currentWatermark = await peopleGrantWatermark(
    ownerUserId,
    watermarkKey,
    await getDb()
  );
  if (currentWatermark && currentWatermark.version > 0 && input.grantVersion === undefined) {
    throw new PeopleCollaborationError(
      409,
      "stale_grant_version",
      "该协作关系已启用 grantVersion 版本保护，缺少版本号的旧请求不能修改或恢复权限。"
    );
  }
  if (input.grantVersion !== undefined && currentWatermark) {
    if (
      input.grantVersion < currentWatermark.version ||
      (input.grantVersion === currentWatermark.version &&
        currentWatermark.state === "revoked")
    ) {
      throw new PeopleCollaborationError(
        409,
        "stale_grant_version",
        "本次授权请求版本已过期，已拒绝覆盖更新后的协作状态。"
      );
    }
    if (
      input.grantVersion === currentWatermark.version &&
      currentWatermark.state === "active"
    ) {
      const fingerprintMismatch = Boolean(
        currentWatermark.grantFingerprint &&
          currentWatermark.grantFingerprint !== requestedFingerprint
      );
      const invitationMismatch = Boolean(
        !currentWatermark.grantFingerprint &&
          currentWatermark.invitationId &&
          currentWatermark.invitationId !== input.invitationId
      );
      if (fingerprintMismatch || invitationMismatch) {
        throw new PeopleCollaborationError(
          409,
          "grant_version_conflict",
          "相同 grantVersion 不能携带不同的授权范围或邀请内容，请递增版本号后重试。"
        );
      }
    }
  }
  const persistActiveWatermark = async () => {
    const recorded = await recordPeopleGrantWatermark(
      ownerUserId,
      watermarkKey,
      {
        version: input.grantVersion,
        state: "active",
        invitationId: input.invitationId,
        grantFingerprint: requestedFingerprint,
        reason: "synced",
      }
    );
    if (!recorded.accepted) {
      throw new PeopleCollaborationError(
        409,
        recorded.reason,
        recorded.reason === "grant_version_conflict"
          ? "相同 grantVersion 不能携带不同的授权范围或邀请内容，请递增版本号后重试。"
          : "本次授权请求版本已过期，已拒绝覆盖更新后的协作状态。"
      );
    }
    return recorded.watermark.version > 0
      ? recorded.watermark.version
      : undefined;
  };
  const peerUserId = await findWechatWalletOwner(input.peerSubject, true);
  let needsScopeUpdate = false;
  let preservePriorFilmsCopy = false;

  if (peerUserId) {
    const pilot = pilotUserIds();
    if (pilot && !pilot.has(String(peerUserId))) {
      throw new PeopleCollaborationError(
        403,
        "not_in_pilot",
        "对方网页账号暂未在当前共创试点范围内。"
      );
    }
    try {
      await requireMailboxPair(await getDb(), ownerUserId, peerUserId);
    } catch (error) {
      if (error instanceof TRPCError && error.code === "FORBIDDEN") {
        throw new PeopleCollaborationError(
          403,
          "contact_removed",
          "双方已停止联系，请先恢复关系后再开启协作。"
        );
      }
      throw error;
    }
    const existing = await findActivePeerCollaboration(
      ownerUserId,
      storyId,
      peerUserId
    );
    if (existing && existing.thread.copyStoryId) {
      const currentScope = describeCollaborationScope(existing.origin.snapshot);
      if (scopesEqual(currentScope, requested)) {
        const grantVersion = await persistActiveWatermark();
        const handoff = await getMailboxHandoff(
          existing.collaboration.handoffId
        );
        return {
          status: "ok" as const,
          state: "active" as const,
          repeated: true,
          alreadyCollaborating: true,
          scopeUpdated: false,
          role: "author" as const,
          ...currentScope,
          ...(grantVersion !== undefined ? { grantVersion } : {}),
          handoffId: existing.collaboration.handoffId,
          threadId: existing.thread.id,
          copyRef: webStoryRef(
            input.peerSubject,
            peerUserId,
            existing.thread.copyStoryId
          ),
          desktopEditPath:
            (handoff && desktopCollaborationPath(handoff, input.peerSubject)) ||
            `/?storyId=${existing.thread.copyStoryId}`,
        };
      }
      if (!input.allowScopeUpdate) {
        throw new PeopleCollaborationError(
          409,
          "scope_mismatch",
          "已有协作授权范围不同，请由主笔在「人物」确认变更。"
        );
      }
      needsScopeUpdate = true;
      preservePriorFilmsCopy =
        currentScope.scopeKind === "films" && requested.scopeKind === "full";
    }
  } else {
    const handoffs = await listOwnerHandoffsForStory(ownerUserId, storyId);
    const pendingRow = handoffs
      .filter(
        row =>
          Boolean(row.shareHash) &&
          row.snapshot.shareCollaboration === true &&
          row.snapshot.peoplePeerSubjectHash === peerHash
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    if (pendingRow) {
      const currentScope = describeCollaborationScope(pendingRow.snapshot);
      if (scopesEqual(currentScope, requested)) {
        const grantVersion = await persistActiveWatermark();
        await linkShelfCopy(input.peerSubject, pendingRow);
        return {
          status: "ok" as const,
          state: "pending_web_login" as const,
          repeated: true,
          alreadyCollaborating: false,
          scopeUpdated: false,
          role: "author" as const,
          ...currentScope,
          ...(grantVersion !== undefined ? { grantVersion } : {}),
          handoffId: pendingRow.id,
          desktopEditPath: desktopCollaborationPath(
            pendingRow,
            input.peerSubject
          ),
        };
      }
      if (!input.allowScopeUpdate) {
        throw new PeopleCollaborationError(
          409,
          "scope_mismatch",
          "已有待生效协作范围不同，请由主笔在「人物」确认变更。"
        );
      }
      needsScopeUpdate = true;
    }
  }

  // Validate and build the replacement snapshot BEFORE revoking the previous
  // grant so an invalid scope or oversized package leaves existing access intact.
  const fullPkg = await captureMailboxPackage(storyId, ownerUserId);
  const selection = selectionForScope(fullPkg, storyId, requested);
  const pkg = selectMailboxPackage(fullPkg, selection);
  if (Buffer.byteLength(JSON.stringify(pkg)) > WEB_MAILBOX_MAX_BYTES) {
    throw new PeopleCollaborationError(
      413,
      "payload_too_large",
      "故事内容超过 12 MiB，请缩小开放范围后再同步。"
    );
  }
  validateMailboxReferences(pkg);

  const scopeSig =
    requested.scopeKind === "full"
      ? "full"
      : `${requested.scopeKind}:${mailboxDigest(selection?.keys ?? [])}`;
  let handoffId = needsScopeUpdate
    ? randomUUID()
    : deterministicUuid(
        `people-collab-handoff:${ownerUserId}:${storyId}:${input.peerSubject}:${input.invitationId}:${scopeSig}`
      );
  let row = needsScopeUpdate ? undefined : await getMailboxHandoff(handoffId);
  if (row && (!row.shareHash || row.snapshot.shareCollaboration !== true)) {
    // Previous handoff with the same deterministic key was revoked. When the
    // owner explicitly approves a scope update, issue a fresh handoff ID.
    if (input.allowScopeUpdate) {
      row = undefined;
      handoffId = randomUUID();
    } else {
      throw new PeopleCollaborationError(
        403,
        "invitation_revoked",
        "这份协作邀请已被撤销，请重新发起邀请。"
      );
    }
  }
  if (
    row &&
    (row.userId !== ownerUserId ||
      row.sourceStoryId !== storyId ||
      row.snapshot.peoplePeerSubjectHash !== peerHash)
  ) {
    throw new PeopleCollaborationError(
      409,
      "invitation_conflict",
      "这条协作邀请与已有记录冲突，请刷新核对。"
    );
  }

  let previousRevokedThreads = 0;
  let previousRevokedHandoffs = 0;
  const staged: string[] = [];
  const videoStaged: string[] = [];
  let repeated = Boolean(row);

  if (!row) {
    try {
      const snapshot = await retainMailboxVideos(
        await retainMailboxAudio(pkg, staged),
        storyId,
        videoStaged
      );
      if (needsScopeUpdate && !preservePriorFilmsCopy) {
        const revoked = await revokePeerCollaborationsInternal({
          ownerUserId,
          storyId,
          peerSubject: input.peerSubject,
          peerUserId,
        });
        previousRevokedThreads = revoked.revokedThreads;
        previousRevokedHandoffs = revoked.revokedHandoffs;
      }
      const now = new Date();
      const created: s.StoryMailboxHandoff = {
        id: handoffId,
        userId: ownerUserId,
        sourceStoryId: storyId,
        codeHash: handoffMac(`people-collab-code:${handoffId}`),
        requestHash: mailboxDigest({
          ownerUserId,
          storyId,
          peerHash,
          invitationId: input.invitationId,
          scopeSig,
          ...(needsScopeUpdate ? { handoffId } : {}),
        }),
        recipientSubject: ownerSubject,
        snapshot: {
          ...snapshot,
          shareCollaboration: true,
          peopleInvitationId: input.invitationId,
          peoplePeerSubject: input.peerSubject,
          peoplePeerSubjectHash: peerHash,
          ...(requested.chapterIds
            ? { peopleGrantedChapters: requested.chapterIds }
            : {}),
          ...(requested.filmExportedAts
            ? { peopleGrantedFilms: requested.filmExportedAts }
            : {}),
        },
        shareHash: randomBytes(32).toString("hex"),
        createdAt: now,
        expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        confirmedAt: now,
      };
      const db = await getDb();
      if (db) {
        await db.insert(s.storyMailboxHandoffs).values(created);
        row = created;
      } else {
        await withLocalAggregateMutationLock(async () => {
          const existingLocal = memoryState.storyMailboxHandoffs.find(
            item => item.id === handoffId
          );
          if (existingLocal) {
            row = existingLocal;
            repeated = true;
            return;
          }
          memoryState.storyMailboxHandoffs.push(created);
          row = created;
          await persistMemoryState();
        });
      }
    } catch (error) {
      await discardMailboxAudio(staged);
      await discardMailboxVideos(videoStaged);
      throw error;
    }
  }

  const verifiedRow = row!;
  const invite = collaborationInvite(verifiedRow, input.peerSubject);
  const desktopEditPath = desktopCollaborationPath(
    verifiedRow,
    input.peerSubject
  );
  if (!invite || !desktopEditPath) {
    throw new PeopleCollaborationError(
      403,
      "invitation_revoked",
      "无法签发协作入口，请重新发起邀请。"
    );
  }
  const scopeSummary = describeCollaborationScope(verifiedRow.snapshot);
  if (peerUserId) {
    const joined = await joinMailboxCollaboration(peerUserId, invite);
    const active = await findActivePeerCollaboration(
      ownerUserId,
      storyId,
      peerUserId
    );
    const grantVersion = await persistActiveWatermark();
    return {
      status: "ok" as const,
      state: "active" as const,
      repeated: needsScopeUpdate ? false : repeated || joined.repeated,
      alreadyCollaborating: false,
      scopeUpdated: needsScopeUpdate,
      ...(needsScopeUpdate
        ? { previousRevokedThreads, previousRevokedHandoffs }
        : {}),
      role: "author" as const,
      ...scopeSummary,
      ...(grantVersion !== undefined ? { grantVersion } : {}),
      handoffId: verifiedRow.id,
      ...(active ? { threadId: active.thread.id } : {}),
      copyRef: webStoryRef(input.peerSubject, peerUserId, joined.storyId),
      desktopEditPath,
    };
  }
  await linkShelfCopy(input.peerSubject, verifiedRow);
  const grantVersion = await persistActiveWatermark();
  return {
    status: "ok" as const,
    state: "pending_web_login" as const,
    repeated: needsScopeUpdate ? false : repeated,
    alreadyCollaborating: false,
    scopeUpdated: needsScopeUpdate,
    ...(needsScopeUpdate
      ? { previousRevokedThreads, previousRevokedHandoffs }
      : {}),
    role: "author" as const,
    ...scopeSummary,
    ...(grantVersion !== undefined ? { grantVersion } : {}),
    handoffId: verifiedRow.id,
    desktopEditPath,
  };
  });
}

export async function revokePeopleCollaboration(
  ownerSubject: string,
  input: {
    storyId: string;
    peerSubject: string;
    invitationId?: string;
    grantVersion?: number;
    reason?: "revoked" | "left" | "demoted_to_reader";
  }
) {
  if (ownerSubject === input.peerSubject) {
    throw new PeopleCollaborationError(
      403,
      "self_collaboration_forbidden",
      "不能撤销本人对原故事的拥有权。"
    );
  }
  const { ownerUserId, storyId } = await resolveOwnedStory(
    ownerSubject,
    input.storyId
  );
  const peerHash = peerSubjectHash(input.peerSubject);
  const watermarkKey = `${storyId}:${peerHash}`;
  return withPeopleCollaborationLock(ownerUserId, storyId, peerHash, async () => {
  const currentWatermark = await peopleGrantWatermark(
    ownerUserId,
    watermarkKey,
    await getDb()
  );
  if (
    currentWatermark &&
    currentWatermark.version > 0 &&
    input.grantVersion === undefined
  ) {
    throw new PeopleCollaborationError(
      409,
      "stale_grant_version",
      "该协作关系已启用 grantVersion 版本保护，缺少版本号的旧撤权请求不能修改当前状态。"
    );
  }
  if (
    input.grantVersion !== undefined &&
    currentWatermark &&
    input.grantVersion < currentWatermark.version
  ) {
    throw new PeopleCollaborationError(
      409,
      "stale_grant_version",
      "本次撤权请求版本已过期，已保留更新后的协作状态。"
    );
  }
  const peerUserId = await findWechatWalletOwner(input.peerSubject, true);
  const reason = input.reason ?? "revoked";
  const { revokedThreads, revokedHandoffs, clearedPending } =
    await revokePeerCollaborationsInternal({
      ownerUserId,
      storyId,
      peerSubject: input.peerSubject,
      peerUserId,
    });

  // Post-revoke verification: never claim success or persist a revoked watermark
  // if this peer still holds an active collaboration thread or single-peer handoff.
  const remainingThread = peerUserId
    ? await findActivePeerCollaboration(ownerUserId, storyId, peerUserId)
    : null;
  const remainingHandoffs = (
    await listOwnerHandoffsForStory(ownerUserId, storyId)
  ).filter(
    row =>
      Boolean(row.shareHash) && row.snapshot.peoplePeerSubjectHash === peerHash
  );
  if (remainingThread || remainingHandoffs.length > 0) {
    throw new PeopleCollaborationError(
      409,
      "revoke_incomplete",
      "未能撤销该协作者的活跃权限，请重试。"
    );
  }

  const totalRevoked = revokedThreads + revokedHandoffs + clearedPending;
  const alreadyRevoked = totalRevoked === 0;
  const sameRevokedWatermark = Boolean(
    currentWatermark?.state === "revoked" &&
      (input.grantVersion === undefined ||
        input.grantVersion === currentWatermark.version)
  );
  let effectiveVersion = currentWatermark?.version || undefined;
  if (!(alreadyRevoked && sameRevokedWatermark)) {
    const recorded = await recordPeopleGrantWatermark(
      ownerUserId,
      watermarkKey,
      {
        version: input.grantVersion,
        state: "revoked",
        invitationId: input.invitationId,
        reason,
      }
    );
    if (!recorded.accepted) {
      throw new PeopleCollaborationError(
        409,
        recorded.reason,
        "本次撤权请求版本已过期，已保留更新后的协作状态。"
      );
    }
    effectiveVersion =
      recorded.watermark.version > 0 ? recorded.watermark.version : undefined;
  }

  return {
    status: "ok" as const,
    alreadyRevoked,
    revokedThreads,
    revokedHandoffs,
    clearedPending,
    reason:
      alreadyRevoked && sameRevokedWatermark
        ? (currentWatermark?.reason ?? reason)
        : reason,
    ...(effectiveVersion !== undefined ? { grantVersion: effectiveVersion } : {}),
    copyPreserved: true,
    mediaUrlMaxLifetimeMinutes: {
      workspaceMedia: 10,
      bookFilm: 20,
      nativeClip: 5,
    },
  };
  });
}
