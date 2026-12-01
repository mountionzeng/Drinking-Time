import { and, desc, eq, isNotNull, notExists, or, sql } from "drizzle-orm";
import { accountIdentities as identities, storyMailboxEntries as entries, storyMailboxHandoffs as invites,
  storyMailboxContacts as contacts } from "../../drizzle/schema";
import { getDb, memoryState } from "./runtime";

/** Only a recipient who actually joined the current QR generation may reopen it in their own WeChat. */
export async function joinedWebFriendInvites(subject: string, id?: string) {
  const db = await getDb();
  if (db) return db.select({ id: invites.id, title: entries.title, createdAt: invites.createdAt })
    .from(identities)
    .innerJoin(entries, and(eq(entries.recipientId, identities.userId), eq(entries.id, entries.threadId), isNotNull(entries.receivedStoryId)))
    .innerJoin(invites, and(
      eq(invites.userId, entries.senderId), eq(invites.sourceStoryId, entries.sourceStoryId),
      eq(invites.id, sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${entries.snapshot}, '$.collaboration.handoffId'))`),
      eq(invites.shareHash, sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${entries.snapshot}, '$.collaboration.generation'))`)))
    .where(and(eq(identities.provider, "wechat"), eq(identities.subject, subject), isNotNull(identities.verifiedAt),
      id ? eq(invites.id, id) : undefined, sql`JSON_EXTRACT(${invites.snapshot}, '$.webFriendInvite') = true`,
      sql`JSON_EXTRACT(${invites.snapshot}, '$.shareCollaboration') = true`,
      notExists(db.select({ one: sql`1` }).from(contacts).where(and(isNotNull(contacts.removedAt), or(
        and(eq(contacts.ownerId, entries.senderId), eq(contacts.peerId, entries.recipientId)),
        and(eq(contacts.ownerId, entries.recipientId), eq(contacts.peerId, entries.senderId))))))))
    .orderBy(desc(invites.createdAt)).limit(id ? 1 : 200);
  const user = memoryState.accountIdentities.find(i => i.provider === "wechat" && i.subject === subject && i.verifiedAt);
  if (!user) return [];
  return memoryState.storyMailboxEntries.flatMap(entry => {
    if (entry.recipientId !== user.userId || entry.id !== entry.threadId || !entry.receivedStoryId) return [];
    const origin = entry.snapshot.collaboration;
    if (!origin || (id && id !== origin.handoffId)) return [];
    const row = memoryState.storyMailboxHandoffs.find(r => r.id === origin.handoffId);
    if (!row?.snapshot.webFriendInvite || !row.snapshot.shareCollaboration || row.shareHash !== origin.generation ||
        row.userId !== entry.senderId || row.sourceStoryId !== entry.sourceStoryId) return [];
    if (memoryState.storyMailboxContacts.some(c => c.removedAt && (
      (c.ownerId === user.userId && c.peerId === row.userId) || (c.peerId === user.userId && c.ownerId === row.userId)))) return [];
    return [{ id: row.id, title: entry.title, createdAt: row.createdAt }];
  });
}
