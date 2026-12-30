import { createHmac, randomBytes } from "node:crypto";
import { and, eq, desc, count, isNotNull, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { ENV } from "../_core/env";
import * as s from "../../drizzle/schema";
import {
  getDb,
  memoryState,
  persistMemoryState,
  withLocalAggregateMutationLock,
} from "./runtime";
import {
  captureMailboxPackage,
  WEB_MAILBOX_MAX_BYTES,
  mailboxDigest,
  type MailboxSql,
} from "./storyMailboxPackage";
import { selectMailboxPackage } from "./storyMailboxSelection";
import type { MailboxSelection } from "../../shared/storyMailboxSelection";
import {
  retainMailboxAudio,
  discardMailboxAudio,
} from "../services/storyMailboxAudio";
import {
  retainMailboxVideos,
  discardMailboxVideos,
} from "../services/storyMailboxVideo";
import { validateMailboxReferences } from "../services/storyMailboxReferences";
import { joinedWebFriendInvites } from "./storyMailboxJoinedInvites";

export const mailboxHandoffEnabled = () =>
  process.env.WECHAT_MAILBOX_ENABLED === "true";
// Optional rollout gate for new receipts; existing receipts retain their owner checks.
export function mailboxHandoffCanCreate(userId: number) {
  if (!mailboxHandoffEnabled() || !Number.isSafeInteger(userId) || userId <= 0)
    return false;
  const configured = process.env.WECHAT_MAILBOX_ALLOWED_USER_IDS;
  if (configured === undefined) return true;
  const ids = configured.split(",").map(value => value.trim());
  if (
    ids.some(
      value => !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))
    )
  )
    return false;
  return ids.includes(String(userId));
}
export function handoffMac(value: string) {
  if (ENV.cookieSecret.length < 32)
    throw new Error("mailbox_handoff_not_configured");
  return createHmac("sha256", ENV.cookieSecret)
    .update(`mailbox-handoff:v1:${value}`)
    .digest("hex");
}
const unavailable = () =>
  new TRPCError({
    code: "NOT_FOUND",
    message: "这份来稿不可用 / Story unavailable",
  });
const conflict = () =>
  new TRPCError({
    code: "CONFLICT",
    message: "内容或接收账号有变化，请重新核对 / Content or recipient changed",
  });
const shareTokenFor = (row: s.StoryMailboxHandoff) =>
  Buffer.from(
    handoffMac(`share-token:${row.id}:${row.shareHash}`),
    "hex"
  ).toString("base64url");
const codeFor = (id: string) =>
  handoffMac(`qr:${id}`).slice(0, 28).toUpperCase();
async function transaction<T>(
  userId: number,
  work: (sql: MailboxSql | null) => Promise<T>
): Promise<T> {
  const db = await getDb();
  if (db)
    return db.transaction(async tx => {
      const users = await tx
        .select({ id: s.users.id })
        .from(s.users)
        .where(eq(s.users.id, userId))
        .for("update");
      if (!users.length) throw unavailable();
      return work(tx);
    });
  return withLocalAggregateMutationLock(async () => {
    const before = structuredClone({
      storyMailboxHandoffs: memoryState.storyMailboxHandoffs,
      storyMailboxWechatBindings: memoryState.storyMailboxWechatBindings,
    });
    try {
      const result = await work(null);
      await persistMemoryState();
      return result;
    } catch (error) {
      Object.assign(memoryState, before);
      throw error;
    }
  });
}
export async function getMailboxHandoff(id: string, sql?: MailboxSql | null) {
  const db = sql === undefined ? await getDb() : sql;
  const [row] = db
    ? await db
        .select()
        .from(s.storyMailboxHandoffs)
        .where(eq(s.storyMailboxHandoffs.id, id))
    : memoryState.storyMailboxHandoffs.filter(r => r.id === id);
  return row;
}
export async function mailboxWechatBinding(
  userId: number,
  sql?: MailboxSql | null
) {
  const db = sql === undefined ? await getDb() : sql;
  const [row] = db
    ? await db
        .select()
        .from(s.storyMailboxWechatBindings)
        .where(eq(s.storyMailboxWechatBindings.userId, userId))
    : memoryState.storyMailboxWechatBindings.filter(r => r.userId === userId);
  return row;
}
type HandoffInput = {
    storyId: number;
    selection?: MailboxSelection;
    fingerprint: string;
    requestId: string;
};

async function verifiedInviteSubject(userId: number, db: MailboxSql | null) {
  const rows = db
    ? await db.select({ subject: s.accountIdentities.subject }).from(s.accountIdentities)
        .where(and(eq(s.accountIdentities.userId, userId), eq(s.accountIdentities.provider, "wechat"), isNotNull(s.accountIdentities.verifiedAt)))
    : memoryState.accountIdentities.filter(row => row.userId === userId && row.provider === "wechat" && row.verifiedAt);
  return rows.length === 1 && /^shiguang:[a-f0-9]{64}$/.test(rows[0].subject) ? rows[0].subject : null;
}

type FriendInviteMode = "view" | "edit";
export function webFriendProof(row: Pick<s.StoryMailboxHandoff, "id" | "shareHash">) {
  return handoffMac(`web-friend-invitation:${row.id}:${row.shareHash}`);
}

function friendInviteSummary(row: s.StoryMailboxHandoff) {
  if (!row.snapshot.webFriendInvite || !row.shareHash) throw unavailable();
  return { id: row.id, title: row.snapshot.title, mode: row.snapshot.shareCollaboration ? "edit" as const : "view" as const,
    path: `/collaborate/${row.id}/${webFriendProof(row)}`, createdAt: row.createdAt.toISOString() };
}

export async function prepareWechatFriendInvite(userId: number, input: HandoffInput & { mode: FriendInviteMode }) {
  if (!mailboxHandoffCanCreate(userId)) throw unavailable();
  const { mode, ...scope } = input;
  const { id } = await storeHandoff(userId, scope, mode);
  const row = await getMailboxHandoff(id);
  if (!row || row.userId !== userId) throw unavailable();
  return friendInviteSummary(row);
}

export async function storyFriendInvites(userId: number, storyId: number) {
  if (!mailboxHandoffEnabled()) return [];
  const db = await getDb();
  if (!db) return memoryState.storyMailboxHandoffs.filter(r => r.userId === userId && r.sourceStoryId === storyId && r.snapshot.webFriendInvite && r.shareHash)
    .slice().reverse().map(friendInviteSummary);
  const table = s.storyMailboxHandoffs;
  const rows = await db.select({ id: table.id, shareHash: table.shareHash, createdAt: table.createdAt,
    title: sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${table.snapshot}, '$.title'))`,
    mode: sql<FriendInviteMode>`IF(JSON_EXTRACT(${table.snapshot}, '$.shareCollaboration') = true, 'edit', 'view')`,
  }).from(table).where(and(eq(table.userId, userId), eq(table.sourceStoryId, storyId), isNotNull(table.shareHash),
    sql`JSON_EXTRACT(${table.snapshot}, '$.webFriendInvite') = true`));
  // At most 200 invitations per owner. Sorting the projection here avoids
  // MySQL filesort carrying the multi-MiB snapshot into its sort buffer.
  rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return rows.map(row => ({ id: row.id, title: row.title, mode: row.mode, createdAt: row.createdAt.toISOString(),
    path: `/collaborate/${row.id}/${webFriendProof(row)}` }));
}

export async function revokeFriendInvite(userId: number, storyId: number, id: string) {
  return transaction(userId, async db => {
    const row = await getMailboxHandoff(id, db);
    if (!row || row.userId !== userId || row.sourceStoryId !== storyId || !row.snapshot.webFriendInvite) throw unavailable();
    const alreadyRevoked = !row.shareHash;
    const snapshot = { ...row.snapshot };
    delete snapshot.shareCollaboration;
    delete snapshot.filmShareGeneration;
    if (db) await db.update(s.storyMailboxHandoffs).set({ shareHash: null, snapshot }).where(eq(s.storyMailboxHandoffs.id, id));
    else Object.assign(row, { shareHash: null, snapshot });
    return { alreadyRevoked };
  });
}

export function createMailboxHandoff(userId: number, input: HandoffInput) {
  return storeHandoff(userId, input);
}

async function storeHandoff(
  userId: number,
  input: HandoffInput,
  friendInvite?: FriendInviteMode
) {
  const staged: string[] = [],
    videoStaged: string[] = [];
  try {
    return await transaction(userId, async sql => {
      const author = friendInvite ? await verifiedInviteSubject(userId, sql) : null;
      const requestHash = mailboxDigest({ userId, ...input, ...(friendInvite ? { friendInvite } : {}) });
      const old = await getMailboxHandoff(input.requestId, sql);
      if (old) {
        if (old.userId !== userId || old.requestHash !== requestHash)
          throw conflict();
        if (!old.confirmedAt && old.expiresAt.getTime() <= Date.now())
          throw conflict();
        return {
          id: old.id,
          code: codeFor(old.id),
          expiresAt: old.expiresAt,
          confirmed: Boolean(old.confirmedAt),
        };
      }
      const [total] = sql
        ? await sql
            .select({ n: count() })
            .from(s.storyMailboxHandoffs)
            .where(eq(s.storyMailboxHandoffs.userId, userId))
        : [
            {
              n: memoryState.storyMailboxHandoffs.filter(
                r => r.userId === userId
              ).length,
            },
          ];
      if (total.n >= 200)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "小程序来稿已达容量 / Mini-program inbox is full",
        });
      const pkg = selectMailboxPackage(
        await captureMailboxPackage(input.storyId, userId, sql),
        input.selection
      );
      if (pkg.fingerprint !== input.fingerprint) throw conflict();
      // A web invitation shares storage with native receipts, but never sends
      // the editor snapshot through the mini-program receipt channel.
      const maxBytes = friendInvite ? WEB_MAILBOX_MAX_BYTES : 900 * 1024;
      if (Buffer.byteLength(JSON.stringify(pkg)) > maxBytes)
        throw new TRPCError({
          code: "PAYLOAD_TOO_LARGE",
          message: friendInvite
            ? "网页邀请内容超过 12 MiB，请选择更少内容"
            : "本次小程序来稿过大，请选择更少内容 / Select fewer parts for this mini-program receipt",
        });
      validateMailboxReferences(pkg);
      const snapshot = await retainMailboxVideos(
        await retainMailboxAudio(pkg, staged),
        input.storyId,
        videoStaged
      );
      const now = new Date(),
        id = input.requestId,
        code = codeFor(id);
      const row: s.StoryMailboxHandoff = {
        id,
        userId,
        sourceStoryId: input.storyId,
        codeHash: friendInvite ? handoffMac(`friend-invite:${id}`) : handoffMac(`code:${code}`),
        requestHash,
        recipientSubject: author,
        snapshot: friendInvite ? { ...snapshot, webFriendInvite: true, ...(friendInvite === "edit" ? { shareCollaboration: true } : {}) } : snapshot,
        shareHash: friendInvite ? randomBytes(32).toString("hex") : null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 120000),
        confirmedAt: friendInvite ? now : null,
      };
      if (sql) await sql.insert(s.storyMailboxHandoffs).values(row);
      else memoryState.storyMailboxHandoffs.push(row);
      return { id, code, expiresAt: row.expiresAt, confirmed: Boolean(row.confirmedAt) };
    });
  } catch (error) {
    await discardMailboxAudio(staged);
    await discardMailboxVideos(videoStaged);
    throw error;
  }
}
export async function previewMailboxHandoff(subject: string, code: string) {
  const db = await getDb(),
    codeHash = handoffMac(`code:${code}`);
  const [row] = db
    ? await db
        .select()
        .from(s.storyMailboxHandoffs)
        .where(eq(s.storyMailboxHandoffs.codeHash, codeHash))
    : memoryState.storyMailboxHandoffs.filter(r => r.codeHash === codeHash);
  if (!row || row.expiresAt.getTime() <= Date.now() || row.confirmedAt)
    throw unavailable();
  const binding = await mailboxWechatBinding(row.userId);
  if (binding && binding.subject !== subject) throw conflict();
  return row;
}
/** Trusted subject is injected only by the signed cloud bridge. No login/wallet identity is moved. */
export async function confirmMailboxHandoff(subject: string, code: string) {
  const db = await getDb(),
    codeHash = handoffMac(`code:${code}`);
  const [initial] = db
    ? await db
        .select()
        .from(s.storyMailboxHandoffs)
        .where(eq(s.storyMailboxHandoffs.codeHash, codeHash))
    : memoryState.storyMailboxHandoffs.filter(r => r.codeHash === codeHash);
  if (!initial) throw unavailable();
  return transaction(initial.userId, async sql => {
    const row = await getMailboxHandoff(initial.id, sql);
    if (!row) throw unavailable();
    if (row.confirmedAt) {
      if (row.recipientSubject !== subject) throw unavailable();
      return { id: row.id, repeated: true };
    }
    if (row.expiresAt.getTime() <= Date.now()) throw unavailable();
    const binding = await mailboxWechatBinding(row.userId, sql);
    if (binding && binding.subject !== subject) throw conflict();
    if (!binding) {
      const value = { userId: row.userId, subject, createdAt: new Date() };
      if (sql) await sql.insert(s.storyMailboxWechatBindings).values(value);
      else memoryState.storyMailboxWechatBindings.push(value);
    }
    const patch = { recipientSubject: subject, confirmedAt: new Date() };
    if (sql)
      await sql
        .update(s.storyMailboxHandoffs)
        .set(patch)
        .where(eq(s.storyMailboxHandoffs.id, row.id));
    else Object.assign(row, patch);
    return { id: row.id, repeated: false };
  });
}
export async function listNativeMailbox(subject: string) {
  const db = await getDb();
  const rows = db
    ? await db
        .select({
          id: s.storyMailboxHandoffs.id,
          title: sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${s.storyMailboxHandoffs.snapshot}, '$.title'))`,
          createdAt: s.storyMailboxHandoffs.createdAt,
        })
        .from(s.storyMailboxHandoffs)
        .where(eq(s.storyMailboxHandoffs.recipientSubject, subject))
        .orderBy(desc(s.storyMailboxHandoffs.createdAt))
        .limit(200)
    : memoryState.storyMailboxHandoffs
        .filter(r => r.recipientSubject === subject)
        .slice(-200)
        .reverse()
        .map(r => ({
          id: r.id,
          title: r.snapshot.title,
          createdAt: r.createdAt,
        }));
  const joined = await joinedWebFriendInvites(subject);
  return [...rows, ...joined].sort((a, b) => +b.createdAt - +a.createdAt).slice(0, 200).map(r => ({
    id: r.id,
    title: r.title,
    createdAt: r.createdAt.toISOString(),
  }));
}
export async function readNativeMailbox(
  subject: string,
  id: string,
  token?: string
) {
  const row = await getMailboxHandoff(id);
  if (!row?.confirmedAt) throw unavailable();
  if (row.recipientSubject !== subject) {
    if (token) {
      if (!row.shareHash || handoffMac(`compare:${shareTokenFor(row)}`) !== handoffMac(`compare:${token}`)) throw unavailable();
    } else if (!row.snapshot.webFriendInvite || !(await joinedWebFriendInvites(subject, id)).length) throw unavailable();
  }
  return { row, mine: row.recipientSubject === subject };
}
export async function shareNativeMailbox(
  subject: string,
  id: string,
  revoke = false,
  collaboration = false
) {
  const initial = await getMailboxHandoff(id);
  if (!initial) throw unavailable();
  return transaction(initial.userId, async sql => {
    const row = await getMailboxHandoff(id, sql);
    if (!row?.confirmedAt || row.recipientSubject !== subject)
      throw unavailable();
    // Reopening the share sheet keeps existing friend links valid. Explicit revoke
    // clears the generation; a later share gets a fresh, independently signed token.
    const previousMode = row.snapshot.shareCollaboration === true;
    const nextMode = !revoke && collaboration;
    const snapshot = { ...row.snapshot };
    if (revoke) delete snapshot.filmShareGeneration;
    if (nextMode) snapshot.shareCollaboration = true;
    else delete snapshot.shareCollaboration;
    const patch = {
      snapshot,
      shareHash: revoke
        ? null
        : ((previousMode === nextMode ? row.shareHash : null) ??
          handoffMac(`generation:${randomBytes(32).toString("hex")}`)),
    };
    const token = patch.shareHash ? shareTokenFor({ ...row, ...patch }) : null;
    if (sql)
      await sql
        .update(s.storyMailboxHandoffs)
        .set(patch)
        .where(eq(s.storyMailboxHandoffs.id, id));
    else Object.assign(row, patch);
    return { token };
  });
}

/** A movie card has its own permission and never enables story or editing access. */
export async function beginNativeMailboxFilmShare(subject: string, id: string) {
  const existing = await getMailboxHandoff(id);
  if (!existing?.confirmedAt || existing.recipientSubject !== subject) throw unavailable();
  return transaction(existing.userId, async sql => {
    const row = await getMailboxHandoff(id, sql);
    if (!row?.confirmedAt || row.recipientSubject !== subject) throw unavailable();
    if (row.snapshot.filmShareGeneration) return row.snapshot.filmShareGeneration;
    const generation = randomBytes(32).toString("hex");
    const snapshot = { ...row.snapshot, filmShareGeneration: generation };
    if (sql) await sql.update(s.storyMailboxHandoffs).set({ snapshot }).where(eq(s.storyMailboxHandoffs.id, id));
    else row.snapshot = snapshot;
    return generation;
  });
}
