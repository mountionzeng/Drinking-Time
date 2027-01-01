import { readStoryFinishedFilm, readVersionFilm } from "../repositories/storyFinishedFilm";
import type { StoryMailboxHandoff } from "../../drizzle/schema";
import { normalizePublishingDraftState } from "../../shared/publishingDraft";
import { chapterMediaUrl, isChapterMediaKey } from "../chapterMediaStore";
import { handoffMac } from "../repositories/storyMailboxHandoff";
import { mailboxRecord } from "../repositories/storyMailboxPackage";
import { frozenExportStoryboard } from "./videoStoryboardManuscript";

const rows = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.map(mailboxRecord) : [];
export function mailboxPublicOrigin() {
  const u = new URL(
    process.env.WECHAT_MAILBOX_PUBLIC_ORIGIN || "https://www.drinkingtime.top"
  );
  if (u.protocol !== "https:" || u.username || u.password || u.pathname !== "/")
    throw new Error("mailbox_origin_invalid");
  return u.origin;
}
function safeUrl(value: unknown) {
  if (typeof value !== "string") return undefined;
  try {
    const u = new URL(value, mailboxPublicOrigin());
    return u.protocol === "https:" && !u.username && !u.password
      ? u.toString()
      : undefined;
  } catch {
    return undefined;
  }
}
export function nativeMailboxMedia(row: StoryMailboxHandoff) {
  const pkg = row.snapshot;
  const timeline = readStoryFinishedFilm(pkg.body.latestTimelineExport, row.sourceStoryId);
  // Append final exports after takes to preserve indexes in signed URLs issued by earlier versions.
  const exported = rows(mailboxRecord(pkg.body.videoWorkflow).versions).flatMap(v =>
    rows(v.exports).filter(e => e.status === "ready")
      .map(e => {
        const film = readVersionFilm(e, row.sourceStoryId);
        return { kind: "video" as const, label: String(v.name || pkg.title), url: String(e.videoUrl),
          file: pkg.videoFiles[String(e.videoUrl)], completedAt: film?.createdAt ?? (Number(e.createdAt) || 0),
          shotRanges: film?.shotRanges, storyboard: frozenExportStoryboard(pkg.body, v, e) };
      })
  );
  return [
    ...pkg.videos.map(v => ({
      kind: "video" as const,
      label: `#${v.id}`,
      url: v.videoUrl || "",
      file: pkg.videoFiles[v.videoUrl || ""],
    })),
    ...exported,
    ...pkg.audio.map(a => ({
      kind: "audio" as const,
      label: a.displayName,
      url: "",
      file: a.storageKey,
      format: a.formatName,
    })),
    ...(timeline ? [{ kind: "video" as const, label: pkg.title, url: timeline.videoUrl,
      file: pkg.videoFiles[timeline.videoUrl], completedAt: timeline.createdAt, shotRanges: timeline.shotRanges, storyboard: timeline.storyboard }] : []),
  ];
}
export function nativeFinishedMediaIndex(entries: ReturnType<typeof nativeMailboxMedia>) {
  return entries.reduce((best, entry, index) => {
    if (!entry.file || !("completedAt" in entry) || typeof entry.completedAt !== "number") return best;
    const previous = entries[best];
    return !previous || !("completedAt" in previous) || entry.completedAt > Number(previous.completedAt) ? index : best;
  }, -1);
}

export function nativeMailboxText(pkg: StoryMailboxHandoff["snapshot"]) {
  const p = normalizePublishingDraftState(pkg.body.publishing);
  const chapters = pkg.chapters
    .filter(
      c =>
        !c.blocks.manuscriptArchived &&
        (c.blocks.manuscriptKind ?? "text") === "text"
    )
    .map(c => ({ title: c.title, text: c.blocks.body }));
  if (!chapters.length && p.drafts[p.activePlatform]?.content.body)
    chapters.push({
      title: pkg.title,
      text: p.drafts[p.activePlatform]!.content.body,
    });
  for (const c of pkg.chapters) if (!c.blocks.manuscriptArchived && c.blocks.manuscriptKind === "storyboard" && c.blocks.receivedVideoStoryboard)
    chapters.push({ title: "分镜 · " + c.title, text: c.blocks.body });
  return { title: pkg.title, chapters };
}

export function nativeMailboxDocument(row: StoryMailboxHandoff, mine: boolean, viewerUserId?: number) {
  const pkg = row.snapshot;
  const { chapters } = nativeMailboxText(pkg);
  const images = [
    ...pkg.images.map(i => safeUrl(i.imageUrl)),
    ...pkg.chapters.flatMap(c =>
      c.blocks.illustrations.map(i =>
        isChapterMediaKey(i.key) ? safeUrl(chapterMediaUrl(i.key)) : undefined
      )
    ),
  ].filter((v): v is string => Boolean(v));
  const expires = Date.now() + 20 * 60 * 1000;
  const viewer = !mine && Number.isSafeInteger(viewerUserId) && (viewerUserId as number) > 0
    ? (viewerUserId as number)
    : undefined;
  const entries = nativeMailboxMedia(row);
  const filmIndex = nativeFinishedMediaIndex(entries);
  const media = entries.flatMap((m, index) => {
    const tokenScope = viewer ? `:u=${viewer}` : "";
    const viewerQuery = viewer ? `&u=${viewer}` : "";
    const url = m.file
      ? `${mailboxPublicOrigin()}/api/mailbox-native-media/${row.id}/${index}?e=${expires}${viewerQuery}&token=${handoffMac(`media:${row.id}:${index}:${expires}:${row.shareHash ?? "private"}${tokenScope}`)}`
      : safeUrl(m.url);
    return url ? [{ kind: m.kind, label: m.label, url, ...(index === filmIndex ? { finished: true as const,
      ...("completedAt" in m && m.completedAt ? { exportedAt: m.completedAt } : {}),
      ...("shotRanges" in m && m.shotRanges ? { shotRanges: m.shotRanges } : {}) } : {}) }] : [];
  });
  const memory = pkg.memory && typeof pkg.memory.markdown === "string"
    ? { version: Number(pkg.memory.version) || 1, markdown: String(pkg.memory.markdown),
        added: Array.isArray(pkg.memory.added) ? pkg.memory.added.slice(0, 200) : [],
        removed: Array.isArray(pkg.memory.removed) ? pkg.memory.removed.slice(0, 200) : [] }
    : undefined;
  return {
    id: row.id,
    title: pkg.title,
    mine,
    chapters,
    images,
    media,
    ...(memory ? { memory } : {}),
    shared: Boolean(row.shareHash),
    ...(mine && row.snapshot.filmShareGeneration ? { filmShared: true as const } : {}),
    createdAt: row.createdAt.toISOString(),
  };
}
