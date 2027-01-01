import { and, eq, isNotNull } from "drizzle-orm";
import { accountIdentities, pendingMailboxCopies as pending, type StoryMailboxHandoff } from "../../drizzle/schema";
import { getDb, memoryState, persistMemoryState, withLocalAggregateMutationLock } from "../repositories/runtime";
import { handoffMac } from "../repositories/storyMailboxHandoff";
import { requireMailboxPair } from "../repositories/storyMailbox";
import { collaborationInvite } from "../repositories/storyMailboxCollaboration";
import { existingCollaboratorCopy, joinMailboxCollaboration } from "../repositories/storyMailboxImport";
import { captureMailboxPackage, mailboxDigest } from "../repositories/storyMailboxPackage";
import { selectMailboxPackage } from "../repositories/storyMailboxSelection";
import { readShelfCopy, shelfCopyId } from "../repositories/storyMailboxShelfCopy";
import { nativeMailboxDocument, nativeMailboxText } from "./storyMailboxNativeView";

async function verifiedRecipient(subject: string) {
  const db = await getDb();
  const [identity] = db
    ? await db.select({ userId: accountIdentities.userId, subject: accountIdentities.subject })
        .from(accountIdentities).where(and(eq(accountIdentities.provider, "wechat"),
          eq(accountIdentities.subject, subject), isNotNull(accountIdentities.verifiedAt))).limit(1)
    : memoryState.accountIdentities.filter(i => i.provider === "wechat" && i.subject === subject && i.verifiedAt);
  return identity?.subject === subject ? identity.userId : undefined;
}

async function setPending(subjectHash: string, storyId: string, save: boolean) {
  const db = await getDb();
  if (db) {
    if (save) await db.insert(pending).values({ subjectHash, storyId }).onDuplicateKeyUpdate({ set: { storyId } });
    else await db.delete(pending).where(and(eq(pending.subjectHash, subjectHash), eq(pending.storyId, storyId)));
    return;
  }
  await withLocalAggregateMutationLock(async () => {
    const before = memoryState.pendingMailboxCopies;
    const next = before.filter(p => p.subjectHash !== subjectHash || p.storyId !== storyId);
    if (save) next.push({ subjectHash, storyId });
    memoryState.pendingMailboxCopies = next;
    try { await persistMemoryState(); }
    catch (error) { memoryState.pendingMailboxCopies = before; throw error; }
  });
}

export async function clearPendingShelfCopy(subject: string, handoffId: string) {
  const subjectHash = handoffMac("pending-shelf:" + subject);
  const prefix = `story-received-${handoffId}-`;
  const db = await getDb();
  const rows = db
    ? await db.select().from(pending).where(eq(pending.subjectHash, subjectHash))
    : memoryState.pendingMailboxCopies.filter(p => p.subjectHash === subjectHash);
  const matched = rows.filter(row => row.storyId.startsWith(prefix));
  for (const row of matched) await setPending(subjectHash, row.storyId, false);
  return matched.length;
}

export async function resumeShelfCopies(subject: string) {
  const subjectHash = handoffMac("pending-shelf:" + subject);
  const db = await getDb();
  const receipts = db ? await db.select().from(pending).where(eq(pending.subjectHash, subjectHash)).limit(20)
    : memoryState.pendingMailboxCopies.filter(p => p.subjectHash === subjectHash).slice(0, 20);
  if (!receipts.length) return;
  const userId = await verifiedRecipient(subject);
  if (!userId) return;
  for (const { storyId } of receipts) {
    try {
      const row = await readShelfCopy(subject, storyId);
      if (row && row.userId !== userId && shelfCopyId(subject, row) === storyId) {
        const invite = collaborationInvite(row, subject);
        if (invite) await joinMailboxCollaboration(userId, invite);
      }
      await setPending(subjectHash, storyId, false);
    } catch { console.warn("[mailbox] receipt deferred"); }
  }
}

export async function linkShelfCopy(subject: string, row: StoryMailboxHandoff) {
  const invite = collaborationInvite(row, subject);
  if (!invite) throw new Error("mailbox_scope_changed");
  const userId = await verifiedRecipient(subject);
  if (!userId) {
    await setPending(handoffMac("pending-shelf:" + subject), shelfCopyId(subject, row), true);
    // Login may have committed between the lookup and the insert.
    if (await verifiedRecipient(subject)) await resumeShelfCopies(subject);
  } else if (userId !== row.userId) await joinMailboxCollaboration(userId, invite);
}

export async function savedShelfDocument(subject: string, row: StoryMailboxHandoff,
  storyId: string, view?: "source") {
  const original = nativeMailboxDocument(row, false);
  // A receipt survives revocation, but can never follow a later invitation.
  if (storyId === shelfCopyId(subject, row) && collaborationInvite(row, subject)) {
    const userId = await verifiedRecipient(subject);
    const db = await getDb();
    const copyId = userId && await existingCollaboratorCopy(row, userId);
    if (userId && copyId) {
      const own = await captureMailboxPackage(copyId, userId).then(nativeMailboxText).catch(() => null);
      if (own) {
        try {
          await requireMailboxPair(db, userId, row.userId);
          const source = await captureMailboxPackage(row.sourceStoryId, row.userId);
          const current = nativeMailboxText(selectMailboxPackage(source, row.snapshot.selection, false));
          const sourceVersion = { baseline: mailboxDigest(nativeMailboxText(row.snapshot)), current: mailboxDigest(current) };
          return { ...original, ...(view ? current : own), sourceVersion };
        } catch (error) {
          if (view) throw error;
          return { ...original, ...own };
        }
      }
    }
  }
  if (view) throw new Error("mailbox_unavailable");
  return original;
}
