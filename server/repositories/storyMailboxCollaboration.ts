import { and, eq, isNotNull } from "drizzle-orm";
import { timingSafeEqual } from "node:crypto";
import { accountIdentities, type StoryMailboxHandoff } from "../../drizzle/schema";
import type { MailboxCollaborationInvite } from "../../shared/mailboxCollaboration";
import { getDb, memoryState } from "./runtime";
import { type MailboxSql, mailboxGone } from "./storyMailbox";
import { getMailboxHandoff, handoffMac, mailboxHandoffEnabled, webFriendProof } from "./storyMailboxHandoff";

function proofFor(row: StoryMailboxHandoff, subject: string) {
  return handoffMac(`desktop-collaboration:${row.id}:${row.shareHash}:${subject}`);
}

export function collaborationInvite(row: StoryMailboxHandoff, subject: string) {
  if (!row.shareHash || !row.snapshot.shareCollaboration || !row.confirmedAt || row.recipientSubject === subject) return;
  return { id: row.id, proof: proofFor(row, subject) };
}

export function desktopCollaborationPath(row: StoryMailboxHandoff, subject: string) {
  const invite = collaborationInvite(row, subject);
  if (invite) return `/collaborate/${invite.id}/${invite.proof}`;
}

function matchesWebFriendInvite(row: StoryMailboxHandoff | undefined, proof: string) {
  if (!mailboxHandoffEnabled() || !row?.snapshot.webFriendInvite || !row.confirmedAt || !row.shareHash) return false;
  const provided = Buffer.from(proof, "hex");
  return provided.length === 32 && timingSafeEqual(provided, Buffer.from(webFriendProof(row), "hex"));
}

export async function webFriendInvitation(input: MailboxCollaborationInvite) {
  const row = await getMailboxHandoff(input.id);
  return row && matchesWebFriendInvite(row, input.proof) ? row : null;
}

/** The friend must use the verified WeChat identity that opened the mini-program invitation. */
export async function authorizeMailboxCollaboration(userId: number, input: MailboxCollaborationInvite, sql?: MailboxSql | null) {
  const db = sql === undefined ? await getDb() : sql;
  const row = await getMailboxHandoff(input.id, db);
  if (!mailboxHandoffEnabled() || !row?.shareHash || !row.snapshot.shareCollaboration || !row.confirmedAt || row.userId === userId)
    throw mailboxGone();
  if (matchesWebFriendInvite(row, input.proof)) return { row, generation: row.shareHash };
  const identities = db
    ? await db.select({ subject: accountIdentities.subject }).from(accountIdentities)
        .where(and(eq(accountIdentities.userId, userId), eq(accountIdentities.provider, "wechat"), isNotNull(accountIdentities.verifiedAt)))
    : memoryState.accountIdentities.filter(i => i.userId === userId && i.provider === "wechat" && Boolean(i.verifiedAt));
  const expected = Buffer.from(input.proof, "hex");
  if (expected.length !== 32 || !identities.some(({ subject }) =>
    subject !== row.recipientSubject && timingSafeEqual(expected, Buffer.from(proofFor(row, subject), "hex"))
  )) throw mailboxGone();
  return { row, generation: row.shareHash };
}
