import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { access } from "node:fs/promises";
import { z } from "zod";
import { localVideoDir } from "../services/videoMedia";
import { mailboxPublicOrigin, nativeFinishedMediaIndex, nativeMailboxMedia } from "../services/storyMailboxNativeView";
import { bookFilmFile, findNativeBookFilm, finishedExports } from "./storyMailboxBookFilm";
import { beginNativeMailboxFilmShare, getMailboxHandoff, handoffMac, readNativeMailbox } from "./storyMailboxHandoff";
import { getStoryById } from "./stories";
import { readShelfCopy, shelfCopyId } from "./storyMailboxShelfCopy";
import { mailboxDigest } from "./storyMailboxPackage";
import type { FilmStoryboardPage } from "../../shared/storyFinishedFilm";

const shareLifetime = 7 * 24 * 60 * 60 * 1000;
const positive = z.number().int().positive();
const proofSchema = z.union([
  z.object({ book: positive, owner: positive, stamp: positive, until: positive, s: z.string().regex(/^[a-f0-9]{24}$/).optional() }).strict(),
  z.object({ mailbox: z.string().uuid(), index: z.number().int().nonnegative(), owner: z.boolean(), until: positive, s: z.string().regex(/^[a-f0-9]{24}$/).optional() }).strict(),
]);
type Proof = z.infer<typeof proofSchema>;

function issue(data: Proof, generation: string) {
  const value = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${value}.${handoffMac(`film-share-v1:${value}:${generation}`)}`;
}

export const nativeFilmProofPattern = /^[A-Za-z0-9_-]{12,220}\.[a-f0-9]{64}$/;

export async function prepareNativeFilmShare(subject: string, input: ({ storyId: string; exportedAt: number } | { id: string; token?: string }) & { withStoryboard?: boolean }) {
  const until = Date.now() + shareLifetime;
  const bundle = (pages?: FilmStoryboardPage[]) => input.withStoryboard && pages?.length ? { s: mailboxDigest(pages).slice(0, 24) } : {};
  if ("storyId" in input) {
    const film = await findNativeBookFilm(subject, input.storyId, input.exportedAt);
    if (film) return { proof: issue({ book: film.storyId, owner: film.userId, stamp: film.createdAt, until, ...bundle(film.storyboard) }, "linked-book") };
    if (input.storyId.startsWith("story-received-")) {
      const row = await readShelfCopy(subject, input.storyId);
      const entries = row ? nativeMailboxMedia(row) : [];
      const index = nativeFinishedMediaIndex(entries);
      const entry = entries[index];
      if (!row || !entry || !("completedAt" in entry) || entry.completedAt !== input.exportedAt ||
          shelfCopyId(subject, row) !== input.storyId)
        throw new Error("film_unavailable");
      const owner = row.recipientSubject === subject;
      const generation = owner ? await beginNativeMailboxFilmShare(subject, row.id) : row.shareHash;
      if (!generation) throw new Error("film_unavailable");
      return { proof: issue({ mailbox: row.id, index, owner, until, ...bundle(entry.storyboard) }, generation) };
    }
    throw new Error("film_unavailable");
  }
  const { row, mine } = await readNativeMailbox(subject, input.id, input.token);
  const entries = nativeMailboxMedia(row);
  const index = nativeFinishedMediaIndex(entries);
  if (index < 0) throw new Error("film_unavailable");
  const generation = mine ? await beginNativeMailboxFilmShare(subject, row.id) : row.shareHash;
  if (!generation) throw new Error("film_unavailable");
  const entry = entries[index];
  return { proof: issue({ mailbox: row.id, index, owner: mine, until, ...bundle("storyboard" in entry ? entry.storyboard : undefined) }, generation) };
}

export async function resolveNativeFilmShare(proof: string) {
  if (!nativeFilmProofPattern.test(proof)) return;
  const [value, signature] = proof.split(".");
  let data: Proof;
  try { data = proofSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString())); }
  catch { return; }
  const now = Date.now();
  if (data.until <= now || data.until > now + shareLifetime) return;
  const manuscript = (pages?: FilmStoryboardPage[]) => data.s && pages?.length && mailboxDigest(pages).slice(0, 24) === data.s
    ? pages.map(({ title, text }) => ({ title, text })) : undefined;
  const authorized = (generation: string) => timingSafeEqual(
    Buffer.from(handoffMac(`film-share-v1:${value}:${generation}`), "hex"), Buffer.from(signature, "hex"));
  if ("book" in data) {
    if (!authorized("linked-book")) return;
    const story = await getStoryById(data.book, data.owner);
    const film = finishedExports(story?.body, data.book).find(candidate => candidate.createdAt === data.stamp);
    if (film) return { file: bookFilmFile(data.book, film.createdAt), shotRanges: film.shotRanges, storyboard: manuscript(film.storyboard) };
    return;
  }
  const row = await getMailboxHandoff(data.mailbox);
  if (!row?.confirmedAt) return;
  const generation = data.owner ? row.snapshot.filmShareGeneration : row.shareHash;
  if (!generation || !authorized(generation)) return;
  const media = nativeMailboxMedia(row)[data.index];
  if (media?.kind !== "video" || !("completedAt" in media) ||
      !media.file || !/^mailbox-[a-f0-9-]+\.(mp4|webm|mov)$/.test(media.file)) return;
  return { file: path.join(localVideoDir(), media.file), shotRanges: media.shotRanges, storyboard: manuscript(media.storyboard), mailbox: row };
}

export async function readNativeFilmShare(proof: string, subject: string) {
  const film = await resolveNativeFilmShare(proof);
  if (!film) throw new Error("film_unavailable");
  await access(film.file);
  // A film card alone never grants a manuscript. Only a separate existing
  // story permission may take this viewer back into that invitation.
  let saveSource: string | undefined;
  if (film.mailbox) {
    if (film.mailbox.recipientSubject === subject) saveSource = film.mailbox.id;
    else if (film.mailbox.snapshot.webFriendInvite && film.mailbox.snapshot.shareCollaboration) {
      const access = await readNativeMailbox(subject, film.mailbox.id).catch(() => undefined);
      if (access) saveSource = access.row.id;
    }
  }
  return { film: { url: `${mailboxPublicOrigin()}/api/mailbox-native-media/film-share/${proof}`, shotRanges: film.shotRanges,
    ...(film.storyboard ? { storyboard: film.storyboard } : {}) },
    ...(saveSource ? { saveSource } : {}) };
}
