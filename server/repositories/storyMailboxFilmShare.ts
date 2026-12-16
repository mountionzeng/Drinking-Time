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
import { mergeStoryBriefIntoMarkdown, normalizeStoryBrief, STORY_BRIEF_RATIOS } from "../../shared/storyBrief";

const shareLifetime = 7 * 24 * 60 * 60 * 1000;
const positive = z.number().int().positive();
const ratioSchema = z.enum(STORY_BRIEF_RATIOS);
const briefSchema = z.object({ a: z.string().trim().min(1).max(80).optional(), r: ratioSchema.optional() }).strict();
const proofSchema = z.union([
  z.object({ book: positive, owner: positive, stamp: positive, until: positive, s: z.string().regex(/^[a-f0-9]{24}$/).optional(), b: briefSchema.optional() }).strict(),
  z.object({ mailbox: z.string().uuid(), index: z.number().int().nonnegative(), owner: z.boolean(), until: positive, s: z.string().regex(/^[a-f0-9]{24}$/).optional(), b: briefSchema.optional() }).strict(),
]);
type Proof = z.infer<typeof proofSchema>;

function issue(data: Proof, generation: string) {
  const value = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${value}.${handoffMac(`film-share-v1:${value}:${generation}`)}`;
}

export const nativeFilmProofPattern = /^[A-Za-z0-9_-]{12,220}\.[a-f0-9]{64}$/;

type Brief = z.infer<typeof briefSchema>;
function normalizeBrief(brief?: { artStyle?: string; aspectRatio?: string }): Brief | undefined {
  const normalized = normalizeStoryBrief(brief);
  return normalized ? { ...(normalized.artStyle ? { a: normalized.artStyle } : {}),
    ...(normalized.aspectRatio ? { r: normalized.aspectRatio } : {}) } : undefined;
}

function mergeBrief(base: { version: number; markdown: string; added: string[]; removed: string[] } | undefined,
  brief: { a?: string; r?: string } | undefined, title: string) {
  const normalized = brief ? normalizeStoryBrief({ artStyle: brief.a, aspectRatio: brief.r }) : undefined;
  if (!normalized) return base;
  const beforeText = base?.markdown?.trim() ? base.markdown : "";
  const merged = mergeStoryBriefIntoMarkdown(beforeText, normalized, title);
  if (!merged.changed) return base;
  const before = new Set((base?.markdown ?? "").split("\n").map(line => line.trim()).filter(Boolean));
  const after = new Set(merged.markdown.split("\n").map(line => line.trim()).filter(Boolean));
  return { version: (base?.version ?? 0) + 1, markdown: merged.markdown,
    added: [...after].filter(line => !before.has(line)),
    removed: [...before].filter(line => !after.has(line)) };
}

export async function prepareNativeFilmShare(subject: string, input: ({ storyId: string; exportedAt: number } | { id: string; token?: string }) & { withStoryboard?: boolean; brief?: { artStyle?: string; aspectRatio?: string } }) {
  const until = Date.now() + shareLifetime;
  const brief = normalizeBrief(input.brief);
  const bundle = (pages?: FilmStoryboardPage[]) => ({ ...(input.withStoryboard && pages?.length ? { s: mailboxDigest(pages).slice(0, 24) } : {}),
    ...(brief ? { b: brief } : {}) });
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

function publicMemory(value: unknown) {
  const raw = value as { version?: unknown; markdown?: unknown; added?: unknown; removed?: unknown } | undefined;
  if (!raw || typeof raw.markdown !== "string" || !raw.markdown.trim()) return undefined;
  return {
    version: Number(raw.version) || 1,
    markdown: raw.markdown,
    added: Array.isArray(raw.added) ? raw.added.filter((line): line is string => typeof line === "string").slice(0, 200) : [],
    removed: Array.isArray(raw.removed) ? raw.removed.filter((line): line is string => typeof line === "string").slice(0, 200) : [],
  };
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
    if (film) {
      const existing = (story?.body as Record<string, unknown> | undefined)?.storyMemoryMarkdown;
      const memory = publicMemory(mergeBrief(existing ? { version: 1, markdown: String(existing), added: [], removed: [] } : undefined,
        data.b, String(story?.title || "")));
      return { file: bookFilmFile(data.book, film.createdAt), shotRanges: film.shotRanges,
        storyboard: manuscript(film.storyboard), ...(memory ? { memory } : {}) };
    }
    return;
  }
  const row = await getMailboxHandoff(data.mailbox);
  if (!row?.confirmedAt) return;
  const generation = data.owner ? row.snapshot.filmShareGeneration : row.shareHash;
  if (!generation || !authorized(generation)) return;
  const media = nativeMailboxMedia(row)[data.index];
  if (media?.kind !== "video" || !("completedAt" in media) ||
      !media.file || !/^mailbox-[a-f0-9-]+\.(mp4|webm|mov)$/.test(media.file)) return;
  const memory = publicMemory(mergeBrief(row.snapshot.memory, data.b, String(row.snapshot.title || "")));
  return { file: path.join(localVideoDir(), media.file), shotRanges: media.shotRanges, storyboard: manuscript(media.storyboard), mailbox: row, ...(memory ? { memory } : {}) };
}

export async function readNativeFilmShare(proof: string, subject: string) {
  const film = await resolveNativeFilmShare(proof);
  if (!film) throw new Error("film_unavailable");
  await access(film.file);
  // A film card alone never grants a manuscript. Only a separate existing
  // story permission may take this viewer back into that invitation.
  let saveSource: string | undefined;
  const mailbox = "mailbox" in film ? film.mailbox : undefined;
  if (mailbox) {
    if (mailbox.recipientSubject === subject) saveSource = mailbox.id;
    else if (mailbox.snapshot.webFriendInvite && mailbox.snapshot.shareCollaboration) {
      const access = await readNativeMailbox(subject, mailbox.id).catch(() => undefined);
      if (access) saveSource = access.row.id;
    }
  }
  return { film: { url: `${mailboxPublicOrigin()}/api/mailbox-native-media/film-share/${proof}`, shotRanges: film.shotRanges,
    ...(film.storyboard ? { storyboard: film.storyboard } : {}),
    ...(film.memory ? { memory: film.memory } : {}) },
    ...(saveSource ? { saveSource } : {}) };
}
