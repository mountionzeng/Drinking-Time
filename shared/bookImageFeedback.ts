const editHeader = "Compose one new image from the supplied reference images.\n图1 is the base: its aspect ratio and overall composition carry over unless the user asks otherwise.\nTake from each reference only what the user names below; do not borrow anything else from them.\n\n";

// Earlier single-image book edits kept the author's exact words twice in this template.
// Recover only a verbatim match; never present renderer instructions as a user message.
export function historicalBookImageFeedback(prompt:string) {
  if (!prompt.startsWith(editHeader)) return;
  const end=prompt.indexOf("\nCharacter continuity across all generated shots:",editHeader.length);
  if (end<0) return;
  const text=prompt.slice(editHeader.length,end);
  if (text && text.length<=2000 && prompt.slice(end).includes("【用户持续要求】"+text+"。这些要求必须完整落实")) return text;
}

type ImageEditHistoryRow = {
  id: number;
  imageUrl: string;
  prompt: string | null;
  parentImageId: number | null;
  generationType: string;
  createdAt: Date | string;
};

function readRemixHistory(prompt: string) {
  const header = "参考图清单（按顺序对应发给你的图片）：\n";
  const requestMarker = "\n\n用户要求（原话，严格执行）：\n";
  const endMarker = "\n\n只按上面这句话决定从每张图里取什么。";
  const manifest = prompt.startsWith(editHeader) ? editHeader.length : 0;
  if (!prompt.startsWith(header, manifest)) return;
  const request = prompt.indexOf(requestMarker, manifest + header.length);
  if (request < 0) return;
  const base = prompt.slice(manifest + header.length, request).split("\n", 1)[0];
  const source = /^图1（底图）＝[^\n]*（图片 #(\d+)）$/u.exec(base);
  if (!source) return;
  const start = request + requestMarker.length;
  const end = prompt.indexOf(endMarker, start);
  const instruction = end < 0 ? "" : prompt.slice(start, end).trim();
  const sourceImageId = Number(source[1]);
  if (instruction && instruction.length <= 2000 && Number.isSafeInteger(sourceImageId) && sourceImageId > 0)
    return { sourceImageId, instruction };
}

/** An original shows its later edits. An edited image also shows how it was reached. */
export function bookImageEditHistory(images: readonly ImageEditHistoryRow[], imageId: number) {
  const ids = new Set(images.map(image => image.id));
  if (!ids.has(imageId)) return [];
  const edits = images.flatMap(image => {
    if (image.generationType !== "inpaint" || !image.prompt || !image.imageUrl) return [];
    const remix = readRemixHistory(image.prompt);
    const instruction = remix?.instruction ?? historicalBookImageFeedback(image.prompt);
    const source = image.parentImageId ?? remix?.sourceImageId;
    const sourceImageId = source && ids.has(source) && source !== image.id ? source : null;
    if (!instruction && !sourceImageId) return [];
    return [{
      imageId: image.id, imageUrl: image.imageUrl, sourceImageId, instruction: instruction ?? null,
      createdAt: new Date(image.createdAt).getTime(),
    }];
  });

  const included = new Set([imageId]);
  const byResult = new Map(edits.map(edit => [edit.imageId, edit]));
  for (let id = byResult.get(imageId)?.sourceImageId; id && !included.has(id); id = byResult.get(id)?.sourceImageId) {
    included.add(id);
  }

  // Follow descendants from this image only. Sibling alternatives are not part of its edits.
  const children = new Map<number, number[]>();
  for (const { imageId: result, sourceImageId: source } of edits) {
    if (source == null) continue;
    const results = children.get(source) ?? [];
    results.push(result);
    children.set(source, results);
  }
  const visited = new Set([imageId]);
  for (const id of visited) {
    for (const result of children.get(id) ?? []) {
      visited.add(result);
      included.add(result);
    }
  }
  return edits.filter(edit => included.has(edit.imageId))
    .sort((a, b) => b.createdAt - a.createdAt || b.imageId - a.imageId);
}
