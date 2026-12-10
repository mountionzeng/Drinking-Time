import { inlineChatParts } from "./inlineChatImages";

export type PrintCleanup = { text: boolean; border: boolean };

const remove = "(?:不要(?:有|出现|保留)?|不需要|去除|去掉|删除|删掉|移除|擦掉|擦除|裁掉|去)";
const qualifier = "(?:这张图(?:片)?的|图[上中]的?|图片的|画面的|外面的|所有的?|任何|这些)";
const removalClause = new RegExp(
  "^(?:请|麻烦|帮我|把|将|也|都)*" + qualifier + "*(" + remove + ")?" + qualifier + "*" +
  "(文字|题字|字样|字|边框|纸边|外框)(?:都)?(" + remove + ")?$", "u"
);

/** Leave mixed painting, placement, and preservation instructions to their existing handlers. */
export function printCleanupIntent(words: string): PrintCleanup | undefined {
  if (!words || words.length > 500) return;
  const clauses = words
    .replace(/\s+/gu, "")
    .replace(/[。！!]+$/u, "")
    .split(/(?:[，,、；;。]|以及|并且|同时|也(?=不|去|删|移|擦)|和|及)+/u)
    .map(s => s.trim())
    .filter(Boolean);
  const result = { text: false, border: false };
  let hasVerb = false;
  for (const clause of clauses) {
    const match = removalClause.exec(clause);
    if (!match) return;
    hasVerb ||= Boolean(match[1] || match[3]);
    if (match[2].includes("字")) result.text = true;
    else result.border = true;
  }
  return hasVerb ? result : undefined;
}

/** Keep region annotations and instructions mentioning other kinds of media in their own workflows. */
export function chatPrintCleanupRequest(
  draft: string,
  selectedIds: readonly number[]
) {
  let parts;
  try {
    parts = inlineChatParts(draft);
  } catch {
    return;
  }
  const inline = [
    ...new Set(parts.flatMap(part => (part.imageId ? [part.imageId] : []))),
  ];
  const targets = inline.length ? inline : selectedIds;
  if (targets.length !== 1) return;
  const instruction = parts
    .filter(part => !part.imageId)
    .map(part => part.text)
    .join("")
    .trim();
  const edit = printCleanupIntent(instruction);
  if (edit) return { imageId: targets[0], instruction, edit };
}
