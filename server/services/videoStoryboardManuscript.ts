import { createHash } from "node:crypto";
import type { ManuscriptContent, ManuscriptReference, ManuscriptVersion } from "../../shared/bookWorkflow";
import { readBookShotChapter } from "../../shared/bookShotDocument";
import { readBookImage } from "../../shared/bookImageBlock";
import { readBookAudio } from "../../shared/bookAudioBlock";
import { validWritingStyle } from "../../shared/bookWritingStyle";
import { readFilmStoryboard, type FilmStoryboardPage } from "../../shared/storyFinishedFilm";

type Chapter = ManuscriptContent & { id?: number };
type Shot = { stableShotId?: string; shotIdentity?: string; shotNo?: number; publishingVideo?: {
  draftShotId?: string; sourceModuleIds?: string[];
} };

// Embedded assets have separate sharing permissions. Preserve the author's prose and line breaks.
function manuscriptText(text: string) {
  return text.split("\n").filter(line => !readBookImage(line.trim()) && !readBookAudio(line.trim())).join("\n").trim();
}

/** Index only shot-owned modules. A shot number is a display position and cannot identify a live chapter. */
export function videoStoryboardReader(chapters: readonly Chapter[], rawShots: unknown, edition?: string) {
  const shots: Shot[] = Array.isArray(rawShots) ? rawShots : [];
  const formal = new Map(shots.filter(Boolean).map(shot => [shot.stableShotId || shot.shotIdentity, shot]));
  const byBinding = new Map<string, Array<Omit<FilmStoryboardPage, "shotId">>>();
  const bind = (keys: string[], id: string, title: string, source: string) => {
    const text = manuscriptText(source);
    if (!text) return;
    const page = { id, title, text };
    for (const key of new Set(keys)) {
      const group = byBinding.get(key);
      if (group) group.push(page);
      else byBinding.set(key, [page]);
    }
  };
  for (const [index, chapter] of chapters.entries()) {
    const { blocks } = chapter;
    if (!blocks || typeof blocks.body !== "string" || blocks.manuscriptArchived ||
        (!edition && blocks.manuscriptKind !== "storyboard")) continue;
    const origin = blocks.shotTextOrigin?.shotId;
    const chapterKey = edition ? [edition, index] : [chapter.id];
    const pageId = (module: string) => createHash("sha256").update(JSON.stringify([...chapterKey, module])).digest("hex");
    const imported = blocks.receivedVideoStoryboard;
    if (imported) {
      if (imported.take) bind(["shot:" + imported.shotId], imported.id, chapter.title, blocks.body);
      continue;
    }
    const rows = blocks.writingStyle;
    if (rows && !validWritingStyle(blocks.body, rows)) continue;
    const document = rows ? readBookShotChapter({ id: chapter.id ?? 0, blocks }) : null;
    if (!document?.shots.length) {
      if (origin) bind(["shot:" + origin], pageId(origin), chapter.title, blocks.body);
      continue;
    }
    for (const shot of document.shots) {
      const keys = [];
      if (chapter.id !== undefined) keys.push("draft:" + shot.id);
      if (origin && document.shots.length === 1) keys.push("shot:" + origin);
      const lines: string[] = [];
      rows!.forEach((row, i) => {
        if (document.nodes.get(row.id)?.shot !== shot.moduleId) return;
        keys.push(edition ? "module:" + row.id : "module:" + chapter.id + ":" + row.id);
        lines.push(document.texts[i]);
      });
      bind(keys, pageId(shot.moduleId), shot.title.trim() || chapter.title, lines.join("\n"));
    }
  }
  return (shotId: string): FilmStoryboardPage[] => {
    const links = formal.get(shotId)?.publishingVideo;
    const sourceIds = Array.isArray(links?.sourceModuleIds) ? links.sourceModuleIds.filter(id => typeof id === "string") : [];
    const keys = ["shot:" + shotId, "draft:" + (links?.draftShotId || shotId),
      ...sourceIds.map(id => "module:" + (edition ? id.replace(/^\d+:/, "") : id))];
    const matches = new Map<string, Omit<FilmStoryboardPage, "shotId">>();
    for (const key of keys) {
      const pages = byBinding.get(key);
      if (pages?.length === 1) matches.set(pages[0].id, pages[0]);
    }
    if (matches.size !== 1) return [];
    return [...matches.values()].map(page => ({ ...page, shotId }));
  };
}

/** Resolve only the manuscript edition recorded on this video version and the shots in this export. */
export function frozenExportStoryboard(body: Record<string, unknown>, version: Record<string, unknown>, record: Record<string, unknown>) {
  const stored = readFilmStoryboard(record.storyboard);
  if (stored) return stored;
  const ref = version.manuscriptSource as ManuscriptReference | undefined;
  if (ref?.kind !== "storyboard" || !Array.isArray(record.shotRanges) || !Array.isArray(version.shots)) return [];
  const versions = (body.bookWorkflow as { versions?: ManuscriptVersion[] } | undefined)?.versions;
  const manuscript = Array.isArray(versions) && versions.find(v => v.kind === "storyboard" && v.id === ref.id && v.number === ref.number);
  if (!manuscript || !Array.isArray(manuscript.chapters)) return [];
  const read = videoStoryboardReader(manuscript.chapters, version.shots, manuscript.id);
  const shots: Shot[] = version.shots;
  const result = new Map<string, FilmStoryboardPage>();
  for (const no of new Set(record.shotRanges.map(range => range?.shotNo))) {
    const matches = shots.filter(shot => shot?.shotNo === no);
    const id = matches.length === 1 && (matches[0].stableShotId || matches[0].shotIdentity);
    if (id) for (const page of read(id)) result.set(page.id, page);
  }
  return [...result.values()];
}
