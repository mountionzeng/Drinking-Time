import { and, eq, isNotNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { accountIdentities } from "../../drizzle/schema";
import { localVideoDir } from "../services/videoMedia";
import { getDb, memoryState } from "./runtime";
import { handoffMac, getMailboxHandoff, readNativeMailbox } from "./storyMailboxHandoff";

export const MAX_MAILBOX_AVATAR_BASE64 = 44_000;

function avatarFile(handoffId: string, subject: string) {
  const key = handoffMac(`collaboration-avatar:${handoffId}:${subject}`);
  return path.join(path.dirname(localVideoDir()), "mailbox-avatars", `${key}.jpg`);
}

/** Explicit opt-in from the signed mini-program bridge, after validating this invitation. */
export async function saveCollaborationAvatar(subject: string, id: string, token: string | undefined, base64: string) {
  const authorize = async () => {
    const { row } = await readNativeMailbox(subject, id, token);
    if (!row.shareHash || !row.snapshot.shareCollaboration) throw new Error("mailbox_scope_changed");
    return row.shareHash;
  };
  const generation = await authorize();
  const image = sharp(Buffer.from(base64, "base64"), { limitInputPixels: 512 * 512, failOn: "error" });
  const { format } = await image.metadata();
  if (format !== "jpeg" && format !== "png" && format !== "webp") throw new Error("avatar_format_invalid");
  const bytes = await image.rotate().resize(96, 96, { fit: "cover" }).jpeg({ quality: 74 }).toBuffer();
  const target = avatarFile(id, subject);
  const temp = `${target}.${randomUUID()}.tmp`;
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  try {
    await writeFile(temp, bytes, { mode: 0o600, flag: "wx" });
    if (generation !== await authorize()) throw new Error("mailbox_scope_changed");
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function collaborationAvatarFor(handoffId: string, userId: number, isAuthor: boolean) {
  const handoff = await getMailboxHandoff(handoffId);
  if (!handoff) return;
  const db = await getDb();
  const identities = db
    ? await db.select({ subject: accountIdentities.subject }).from(accountIdentities)
        .where(and(eq(accountIdentities.userId, userId), eq(accountIdentities.provider, "wechat"), isNotNull(accountIdentities.verifiedAt)))
    : memoryState.accountIdentities.filter(row => row.userId === userId && row.provider === "wechat" && row.verifiedAt);
  const subjects = new Set([...identities.map(row => row.subject), ...(isAuthor && handoff.userId === userId ? [handoff.recipientSubject] : [])]);
  for (const subject of subjects) {
    if (!subject) continue;
    const bytes = await readFile(avatarFile(handoffId, subject)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (bytes) return `data:image/jpeg;base64,${bytes.toString("base64")}`;
  }
}
