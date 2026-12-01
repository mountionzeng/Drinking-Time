export type BookPageReading = {
  label: string;
  text: string;
  origin: "资料摘录" | "本机识字" | "待核对";
};

/** Owned local original. A page with a photograph can supply text and still serve as a picture. */
export type ArchivedBookPage = {
  url: string;
  label: string;
  page?: string;
  text: string;
  textPage: boolean;
};

export function archivedBookPages(body: unknown): ArchivedBookPage[] {
  const pages = (body as { bookPageReadings?: unknown } | null)?.bookPageReadings;
  return Array.isArray(pages) ? pages.filter((p): p is ArchivedBookPage =>
    p && typeof p.url === "string" && typeof p.label === "string" &&
    typeof p.text === "string" && typeof p.textPage === "boolean"
  ) : [];
}

/** Choose an existing sentence using the shot's own words. The full reading stays available. */
export function relevantPagePassage(text: string, context = "") {
  return matchPagePassage(text, context).passage;
}

/** The existing compact MEMORY.md excerpt budget, also used when a chapter cites a scan. */
export const SOURCE_EXCERPT_LENGTH = 260;

export function compactSourcePassage(text: string, passage: string) {
  const original = text.replace(/\s+/gu, " ").trim();
  const at = passage ? original.indexOf(passage.replace(/\s+/gu, " ").trim()) : -1;
  const start = at > 180 ? Math.max(0, at - 55) : 0;
  const end = start + SOURCE_EXCERPT_LENGTH;
  return (start ? "…" : "") + original.slice(start, end) + (end < original.length ? "…" : "");
}

export function matchPagePassage(text: string, context: string) {
  const sentences =
    text.trim().match(/[^。！？\n]+(?:[。！？]+[”’」』]?)?/gu) ?? [];
  if (!sentences.length) return { passage: text.trim(), score: 0 };
  const grams = new Set<string>();
  for (const word of context.match(/[\p{L}\p{N}]+/gu) ?? []) {
    for (let i = 1; i < word.length; i++) grams.add(word.slice(i - 1, i + 1));
  }
  let best = sentences[0]!,
    score = 0;
  for (const sentence of sentences) {
    let hits = 0;
    for (const gram of grams) if (sentence.includes(gram)) hits++;
    if (hits > score) {
      best = sentence;
      score = hits;
    }
  }
  return { passage: best.trim(), score };
}
