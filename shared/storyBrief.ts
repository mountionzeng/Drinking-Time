/**
 * 画风与画幅是每个发送包都必须带上的创作决定。
 *
 * 发送方（网页或小程序）可以把自己的 brief 放进请求；服务端只接受这里的枚举与长度，
 * 然后合并进 MEMORY.md 的「写作方向」一节。已经有同一行时不重复，缺行才升版本。
 */
export const STORY_BRIEF_RATIOS = ["1:1", "4:3", "3:4", "16:9", "9:16", "2:3", "3:2"] as const;
export type StoryBriefRatio = (typeof STORY_BRIEF_RATIOS)[number];
export type StoryBrief = { artStyle?: string; aspectRatio?: StoryBriefRatio };

export function normalizeStoryBrief(brief?: { artStyle?: unknown; aspectRatio?: unknown } | null): StoryBrief | undefined {
  const artStyle = typeof brief?.artStyle === "string" ? brief.artStyle.trim().slice(0, 80) : "";
  const aspectRatio = typeof brief?.aspectRatio === "string" &&
    (STORY_BRIEF_RATIOS as readonly string[]).includes(brief.aspectRatio)
    ? (brief.aspectRatio as StoryBriefRatio) : undefined;
  return artStyle || aspectRatio ? { ...(artStyle ? { artStyle } : {}), ...(aspectRatio ? { aspectRatio } : {}) } : undefined;
}

export function storyBriefLines(brief?: StoryBrief): string[] {
  return [brief?.artStyle ? "- 画风 · " + brief.artStyle : "",
    brief?.aspectRatio ? "- 画幅 · " + brief.aspectRatio : ""].filter(Boolean);
}

/** Returns the merged markdown and whether anything changed. */
export function mergeStoryBriefIntoMarkdown(markdown: string, brief: StoryBrief | undefined, title: string) {
  const lines = storyBriefLines(brief);
  if (!lines.length) return { markdown, changed: false };
  const before = new Set(markdown.split("\n").map(line => line.trim()).filter(Boolean));
  const missing = lines.filter(line => !before.has(line));
  if (!missing.length) return { markdown, changed: false };
  let next = markdown.trim() ? markdown : "# " + title.trim() + " · 故事记忆";
  if (/^## 写作方向$/m.test(next)) {
    next = next.replace(/^## 写作方向$/m, match => match + "\n\n" + missing.join("\n"));
  } else {
    const newline = next.indexOf("\n");
    next = newline >= 0
      ? next.slice(0, newline + 1) + "\n## 写作方向\n\n" + missing.join("\n") + next.slice(newline + 1)
      : next + "\n\n## 写作方向\n\n" + missing.join("\n");
  }
  return { markdown: next, changed: true };
}

/** Reads the brief a web story already carries, so any send includes it without a client round trip. */
export function storyBriefFromBody(body: unknown): StoryBrief | undefined {
  const root = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const direction = root.artDirection && typeof root.artDirection === "object" ? (root.artDirection as Record<string, unknown>) : {};
  const recipes = [direction.recipe, ...(Array.isArray(direction.recipeVersions) ? direction.recipeVersions : [])]
    .filter((recipe): recipe is Record<string, unknown> => Boolean(recipe && typeof recipe === "object"));
  const locked = recipes
    .filter(recipe => {
      const system = recipe.system && typeof recipe.system === "object" ? (recipe.system as Record<string, unknown>) : {};
      return Boolean(system.confirmedAt);
    })
    .sort((a, b) => Number(b.version || 0) - Number(a.version || 0))[0];
  const recipe = locked ?? recipes[0] ?? {};
  const system = recipe.system && typeof recipe.system === "object" ? (recipe.system as Record<string, unknown>) : {};
  const name = typeof system.name === "string" ? system.name : Array.isArray(recipe.style) && typeof recipe.style[0] === "string" ? recipe.style[0] : "";
  const ratio = system.aspectRatio ?? recipe.aspectRatio;
  return normalizeStoryBrief({ artStyle: name, aspectRatio: ratio });
}
