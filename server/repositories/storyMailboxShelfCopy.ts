import { timingSafeEqual } from "node:crypto";
import type { StoryMailboxHandoff } from "../../drizzle/schema";
import { getMailboxHandoff, handoffMac } from "./storyMailboxHandoff";

// The native book ID is a receipt for one recipient and one immutable delivery.
// It grants that recipient fresh URLs for the retained assets after revocation.
function receipt(subject: string, id: string, generation: string) {
  const signature = handoffMac(`native-shelf-copy:${subject}:${id}:${generation}`).slice(0, 32);
  return `story-received-${id}-${generation}${signature}`;
}

export function shelfCopyId(subject: string, row: StoryMailboxHandoff) {
  const scope = row.recipientSubject === subject ? "owner" : row.shareHash;
  const generation = handoffMac(`native-shelf-generation:${row.id}:${scope}`).slice(0, 12);
  return receipt(subject, row.id, generation);
}

export async function readShelfCopy(subject: string, storyId: string) {
  const match = /^story-received-([0-9a-f-]{36})-([0-9a-f]{12})[0-9a-f]{32}$/.exec(storyId);
  if (!match) return;
  const row = await getMailboxHandoff(match[1]);
  if (row?.confirmedAt && timingSafeEqual(Buffer.from(storyId), Buffer.from(receipt(subject, row.id, match[2])))) return row;
}
