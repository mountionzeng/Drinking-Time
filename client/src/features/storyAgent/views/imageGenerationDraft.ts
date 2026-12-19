import { formatHumanFrameLabel, keyframesByImage } from "@shared/storyKeyframes";
import { STORY_CONTEXT_MARKER } from "@shared/storyArcTimeline";
import { displayShotCode } from '@shared/shotIdentity';
import type { StoryMaterialState } from '@shared/storyMaterial';
import type { ImageAsset } from '@shared/imageAsset';
import { shotRenderReferencesSchema, type ShotRenderReferences } from '@shared/shotImageRender';
import { shotRenderReferenceOptions, selectedReferenceKeys, type RenderReferenceOption } from './ShotImageRenderControl';

export type ComposerImage = RenderReferenceOption & { image?: ImageAsset };
export type ImageGenerationDraft = {
  instruction: string;
  references: ShotRenderReferences;
  referenceUrls?: string[];
  imageProvider?: "midjourney" | "gpt-image";
  gptImageQuality?: "medium" | "high";
  estimatedCny?: number;
};
export const referenceToken = (key: string) => `[[ref:${encodeURIComponent(key)}]]`;
export function promptParts(text: string): Array<{ text: string; key?: string }> {
  return text.split(/(\[\[ref:[^\]\n]+\]\])/g).filter(Boolean).map(part => {
    if (!part.startsWith('[[ref:')) return { text: part };
    try { return { text: part, key: decodeURIComponent(part.slice(6, -2)) }; }
    catch { return { text: part, key: '' }; }
  });
}
export function composerImages(material: StoryMaterialState, language: string): ComposerImage[] {
  const images = new Map<number, ImageAsset>();
  for (const image of [
    ...material.unassignedImages,
    ...material.shots.flatMap(shot => [...shot.imageVersions, ...(shot.relatedImages ?? []),
      ...(shot.currentImage ? [shot.currentImage] : []), ...(shot.imageGenerationReferences ?? []),
      ...(shot.imageGenerationReference ? [shot.imageGenerationReference] : [])]),
    ...(material.visualAssets?.images ?? []),
    ...(material.artSystemReference ? [material.artSystemReference.image] : []),
    ...(material.filmStyleReference?.image ? [material.filmStyleReference.image] : []),
    ...(material.warehouseImages ?? []),
  ]) {
    if (image.imageUrl && image.availability !== 'missing' && (!image.storyId || image.storyId === material.storyId)) images.set(image.id, image);
  }
  const zh = language.startsWith('zh');
  const families = keyframesByImage(material.keyframeFamilies);
  const shotCodes = new Map(material.shots.map(shot => [shot.stableShotId, displayShotCode(shot)]));
  function label(image: ImageAsset) {
    const frame = families.get(image.id);
    if (frame) return formatHumanFrameLabel(frame, image.id, language);
    const ids = image.libraryShotIds ?? (image.shotIdentity ? [image.shotIdentity] : []);
    const codes = ids.flatMap(id => shotCodes.has(id) ? [shotCodes.get(id)!] : []);
    const source = codes.length ? (zh ? '镜头 ' : 'Shot ') + codes.join(' / ') : (zh ? '仓库图片' : 'Library image');
    return source + ' · #' + image.id;
  }
  return [
    ...shotRenderReferenceOptions(material).filter(option => option.kind),
    ...Array.from(images.values()).sort((a, b) => b.id - a.id).map(image => ({
      key: `image:${image.id}`, imageId: image.id, imageUrl: image.imageUrl, image,
      label: label(image),
    })),
  ];
}
export function initialImagePrompt(instruction: string, refs: ShotRenderReferences): string {
  const tokens = selectedReferenceKeys(refs).map(referenceToken).join(' ');
  return [instruction.trim(), tokens].filter(Boolean).join('\n\n');
}
/** The editor's atoms are the complete selection. Deleting a final occurrence removes the reference. */
export function compileImageDraft(document: string, options: ComposerImage[], initial: ShotRenderReferences): ImageGenerationDraft {
  const parts = promptParts(document);
  const keys = [...new Set(parts.filter(part => part.key !== undefined).map(part => part.key!))];
  const selected = keys.map(key => {
    const option = options.find(item => item.key === key);
    if (!option) throw new Error('missing-reference');
    return option;
  });
  if (selected.length > 4) throw new Error('reference-limit');
  const assets: ShotRenderReferences['assets'] = {};
  const imageIds: number[] = [];
  for (const option of selected) {
    if (option.kind) {
      if (assets[option.kind]) throw new Error('duplicate-asset-kind');
      assets[option.kind] = { assetId: option.assetId!, versionId: option.versionId! };
    } else if (option.imageId) imageIds.push(option.imageId);
  }
  if (!parts.some(part => part.key === undefined && part.text.trim())) throw new Error('empty-prompt');
  const instruction = parts.map(part => {
    if (part.key === undefined) return part.text;
    const option = selected.find(item => item.key === part.key)!;
    return option.imageId ? `图${imageIds.indexOf(option.imageId) + 1}` : `「${option.label}」`;
  }).join('').trim();
  const manifest = imageIds.length ? `\n\n参考图片按图1至图${imageIds.length}的顺序提供，仅使用描述中要求的内容。` : '';
  if ((instruction + manifest).length > 2000) throw new Error('prompt-limit');
  return { instruction: instruction + manifest, references: shotRenderReferencesSchema.parse({
    imageIds, assets, instructionMode: 'composed', filmStyleVersion: initial.filmStyleVersion,
    ...(initial.imagePurpose && imageIds.length === 1 && imageIds[0] === initial.imageIds[0] && !Object.keys(assets).length
      ? { imagePurpose: initial.imagePurpose } : {}),
  }) };
}

/** Read only text and known atomic references; pasted markup is never submitted. */
export function readImagePrompt(root: Node): string {
  const walk = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent ?? '';
    if (node.nodeType !== 1) return '';
    const element = node as HTMLElement;
    if (element.hasAttribute('data-ref-key')) {
      const token = referenceToken(element.getAttribute('data-ref-key')!);
      return element.dataset.regionNote ? token + ' ' + element.dataset.regionNote : token;
    }
    if (element.tagName === 'BR') return '\n';
    const text = children(node);
    return /^(DIV|P)$/.test(element.tagName) ? text + '\n' : text;
  };
  const children = (node: Node) => Array.from(node.childNodes).reduce((result, child) => {
    const block = child.nodeType === 1 && /^(DIV|P)$/.test((child as Element).tagName);
    return result + (block && result && !result.endsWith('\n') ? '\n' : '') + walk(child);
  }, '');
  return children(root).replace(/\u00a0/g, ' ').replace(/\n+$/, '');
}

export type ImageRevisionRound = {
  imageId: number;
  versionLabel: string;
  feedback: string;
};

const MANIFEST_SUFFIX_RE =
  /\n*参考图片按图1至图\d+的顺序提供[，,]?\s*仅使用描述中要求的内容[。.]?\s*$/;
const CARRYOVER_MARKER_RE =
  /(?:^|\n)(?:本轮新增修改要求|New changes for this round)[：:]\s*\n/;
const BOILERPLATE_PREFIX_RE =
  /^(?:本次只修改图片 #\d+[（(][^）)]*[)）][：:]\s*|在候选图 #\d+\s*基础上修改画面[（(][^）)]*[)）][：:]\s*)/;

const STORY_CONTEXT_SUFFIX_RE = new RegExp(`\\n*${STORY_CONTEXT_MARKER}[\\s\\S]*$`);

export function extractCleanUserFeedback(rawPrompt: string | null | undefined): string {
  if (!rawPrompt) return '';
  let text = rawPrompt.trim().replace(MANIFEST_SUFFIX_RE, '').replace(STORY_CONTEXT_SUFFIX_RE, '').trim();
  const markerMatch = CARRYOVER_MARKER_RE.exec(text);
  if (markerMatch) {
    text = text.slice(markerMatch.index + markerMatch[0].length).trim();
  }
  text = text.replace(BOILERPLATE_PREFIX_RE, '').trim();
  if (!text || text === '本地只调亮度' || text === '视频参考帧') return '';
  if (/^图\d+(?:\s+图\d+)*$/.test(text)) return '';
  return text;
}

function collectMaterialImages(material: StoryMaterialState | null | undefined): Map<number, ImageAsset> {
  const images = new Map<number, ImageAsset>();
  if (!material) return images;
  for (const image of [
    ...material.unassignedImages,
    ...material.shots.flatMap(shot => [
      ...shot.imageVersions,
      ...(shot.relatedImages ?? []),
      ...(shot.currentImage ? [shot.currentImage] : []),
      ...(shot.imageGenerationReferences ?? []),
      ...(shot.imageGenerationReference ? [shot.imageGenerationReference] : []),
    ]),
    ...(material.visualAssets?.images ?? []),
    ...(material.artSystemReference ? [material.artSystemReference.image] : []),
    ...(material.filmStyleReference ? [material.filmStyleReference.image] : []),
    ...(material.warehouseImages ?? []),
  ]) {
    if (image && (!material.storyId || !image.storyId || image.storyId === material.storyId)) {
      images.set(image.id, image);
    }
  }
  return images;
}

export function extractImageRevisionHistory(
  material: StoryMaterialState | null | undefined,
  imageId: number | null | undefined,
  language = 'zh-CN',
): ImageRevisionRound[] {
  if (!material || !imageId) return [];
  const images = collectMaterialImages(material);
  const families = keyframesByImage(material.keyframeFamilies);
  const chain: ImageAsset[] = [];
  const visited = new Set<number>();
  let cursorId: number | null | undefined = imageId;
  while (cursorId && !visited.has(cursorId) && chain.length < 20) {
    visited.add(cursorId);
    const img = images.get(cursorId);
    if (!img) break;
    chain.push(img);
    cursorId = img.parentImageId;
  }
  chain.reverse();
  const rounds: ImageRevisionRound[] = [];
  for (const img of chain) {
    const feedback = extractCleanUserFeedback(img.prompt);
    if (!feedback) continue;
    if (rounds.length > 0 && rounds[rounds.length - 1].feedback === feedback) continue;
    const frame = families.get(img.id);
    rounds.push({
      imageId: img.id,
      versionLabel: frame ? formatHumanFrameLabel(frame, img.id, language) : `#${img.id}`,
      feedback,
    });
  }
  return rounds;
}

export function composeInstructionWithCarryover(
  currentInstruction: string,
  priorRounds: readonly ImageRevisionRound[],
  carryPreviousFeedback: boolean,
  language = 'zh-CN',
  maxLen = 2000,
): string {
  if (!carryPreviousFeedback || priorRounds.length === 0) return currentInstruction;
  const manifestMatch = MANIFEST_SUFFIX_RE.exec(currentInstruction);
  const manifest = manifestMatch ? `\n\n${manifestMatch[0].trim()}` : '';
  const body = (manifestMatch
    ? currentInstruction.slice(0, manifestMatch.index)
    : currentInstruction
  ).trim();
  const zh = language.toLowerCase().startsWith('zh');
  const header = zh
    ? '历史修改要求（请继续保留未改动的设定）：\n'
    : 'Previous revision notes (preserve unless overridden below):\n';
  const currentLabel = zh ? '\n\n本轮新增修改要求：\n' : '\n\nNew changes for this round:\n';

  // Keep the most recent rounds first if total length exceeds maxLen.
  const entries = priorRounds.map((round, index) => `${index + 1}. [${round.versionLabel}] ${round.feedback}`);
  for (let start = 0; start < entries.length; start++) {
    const historyBlock = entries.slice(start).join('\n');
    const combined = `${header}${historyBlock}${currentLabel}${body}${manifest}`;
    if (combined.length <= maxLen) return combined;
  }
  return `${body}${manifest}`;
}

export function appendStoryContextToInstruction(
  instruction: string,
  contextBlock?: string | null,
  maxLen = 2000,
): string {
  const cleanCtx = contextBlock?.trim();
  if (!cleanCtx || instruction.includes(STORY_CONTEXT_MARKER)) return instruction;
  const manifestMatch = MANIFEST_SUFFIX_RE.exec(instruction);
  const manifest = manifestMatch ? `\n\n${manifestMatch[0].trim()}` : '';
  const body = (manifestMatch ? instruction.slice(0, manifestMatch.index) : instruction).trim();
  const combined = `${body}\n\n${cleanCtx}${manifest}`;
  if (combined.length <= maxLen) return combined;
  const budget = maxLen - body.length - manifest.length - 2;
  if (budget <= STORY_CONTEXT_MARKER.length + 12) return instruction;
  return `${body}\n\n${cleanCtx.slice(0, budget).trim()}${manifest}`;
}
