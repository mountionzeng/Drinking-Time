import { formatHumanFrameLabel, keyframesByImage } from "@shared/storyKeyframes";
import {
  STORY_CONTEXT_MARKER,
  defaultFrameRoleLabel,
  extractImageFrameDescription,
  formatShotFrameTag,
} from "@shared/storyArcTimeline";
import { SPATIAL_RELATIONS_MARKER } from "@shared/shotSceneDirection";
import { displayShotCode } from '@shared/shotIdentity';
import type { StoryMaterialState } from '@shared/storyMaterial';
import type { ImageAsset } from '@shared/imageAsset';
import { shotRenderReferencesSchema, type ShotRenderReferences } from '@shared/shotImageRender';
import { shotRenderReferenceOptions, selectedReferenceKeys, type RenderReferenceOption } from './ShotImageRenderControl';

export type ComposerImage = RenderReferenceOption & { image?: ImageAsset };
export type ImageGenerationFrameDraft = {
  index: number;
  roleLabel: string;
  userDescription: string;
  instruction: string;
  references: ShotRenderReferences;
  referenceUrls?: string[];
};
export type ImageGenerationDraft = {
  instruction: string;
  references: ShotRenderReferences;
  referenceUrls?: string[];
  imageProvider?: "midjourney" | "gpt-image";
  gptImageQuality?: "medium" | "high";
  estimatedCny?: number;
  frames?: ImageGenerationFrameDraft[];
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

export function extractCleanUserFeedback(rawPrompt: string | null | undefined): string {
  return extractImageFrameDescription(rawPrompt);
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

function appendSectionBeforeManifest(
  instruction: string,
  sectionBlock: string | null | undefined,
  marker: string,
  maxLen = 2000,
): string {
  const cleanSection = sectionBlock?.trim();
  if (!cleanSection || instruction.includes(marker)) return instruction;
  const manifestMatch = MANIFEST_SUFFIX_RE.exec(instruction);
  const manifest = manifestMatch ? `\n\n${manifestMatch[0].trim()}` : '';
  const body = (manifestMatch ? instruction.slice(0, manifestMatch.index) : instruction).trim();
  const combined = `${body}\n\n${cleanSection}${manifest}`;
  if (combined.length <= maxLen) return combined;
  const budget = maxLen - body.length - manifest.length - 2;
  if (budget <= marker.length + 12) return instruction;
  return `${body}\n\n${cleanSection.slice(0, budget).trim()}${manifest}`;
}

export function appendStoryContextToInstruction(
  instruction: string,
  contextBlock?: string | null,
  maxLen = 2000,
): string {
  return appendSectionBeforeManifest(instruction, contextBlock, STORY_CONTEXT_MARKER, maxLen);
}

export function appendSpatialRelationsToInstruction(
  instruction: string,
  spatialBlock?: string | null,
  maxLen = 2000,
): string {
  return appendSectionBeforeManifest(instruction, spatialBlock, SPATIAL_RELATIONS_MARKER, maxLen);
}

export type MultiFrameCompileResult =
  | { ok: true; frames: ImageGenerationFrameDraft[] }
  | { ok: false; frameIndex: number; code: string };

export function compileMultiFrameImageDraft(input: {
  documents: readonly string[];
  options: ComposerImage[];
  initial: ShotRenderReferences;
  priorRounds?: readonly ImageRevisionRound[];
  carryPreviousFeedback?: boolean;
  storyContextBlock?: string | null;
  spatialRelationsBlock?: string | null;
  language?: string;
}): MultiFrameCompileResult {
  const language = input.language ?? "zh-CN";
  const zh = language.toLowerCase().startsWith("zh");
  const total = Math.max(1, Math.min(4, input.documents.length));
  const priorRounds = input.priorRounds ?? [];
  const carryPreviousFeedback = Boolean(input.carryPreviousFeedback);
  const frames: ImageGenerationFrameDraft[] = [];

  for (let i = 0; i < total; i += 1) {
    let compiled: ImageGenerationDraft;
    try {
      compiled = compileImageDraft(input.documents[i] ?? "", input.options, input.initial);
    } catch (cause) {
      return {
        ok: false,
        frameIndex: i,
        code: cause instanceof Error ? cause.message : "invalid",
      };
    }
    const roleLabel = defaultFrameRoleLabel(i, total, zh);
    const frameTag = formatShotFrameTag(i + 1, total, roleLabel);
    const manifestMatch = MANIFEST_SUFFIX_RE.exec(compiled.instruction);
    const manifest = manifestMatch ? `\n\n${manifestMatch[0].trim()}` : "";
    const rawBody = (
      manifestMatch ? compiled.instruction.slice(0, manifestMatch.index) : compiled.instruction
    ).trim();
    const userDescription = rawBody;
    const taggedBody = frameTag && !rawBody.startsWith("【分帧 ") ? `${frameTag}${rawBody}` : rawBody;
    const taggedInstruction = `${taggedBody}${manifest}`;
    const withCarryover =
      i === 0
        ? composeInstructionWithCarryover(taggedInstruction, priorRounds, carryPreviousFeedback, language)
        : taggedInstruction;
    const withStoryContext = input.storyContextBlock
      ? appendStoryContextToInstruction(withCarryover, input.storyContextBlock)
      : withCarryover;
    const finalInstruction = input.spatialRelationsBlock
      ? appendSpatialRelationsToInstruction(withStoryContext, input.spatialRelationsBlock)
      : withStoryContext;
    const referenceUrls = compiled.references.imageIds
      .map(id => input.options.find(img => img.key === `image:${id}`)?.imageUrl)
      .filter((url): url is string => Boolean(url));
    frames.push({
      index: i + 1,
      roleLabel,
      userDescription,
      instruction: finalInstruction,
      references: compiled.references,
      referenceUrls,
    });
  }

  return { ok: true, frames };
}

export type ParallelFrameRenderStatus = {
  index: number;
  roleLabel?: string;
  state: "running" | "done" | "error";
  imageId?: number;
  error?: string;
};

export function formatParallelFrameProgress(
  statuses: readonly ParallelFrameRenderStatus[],
  finished = false,
): string {
  const total = statuses.length;
  if (total === 0) return "";
  const doneItems = statuses.filter(s => s.state === "done");
  const errorItems = statuses.filter(s => s.state === "error");
  const itemText = (s: ParallelFrameRenderStatus) => {
    const label = `第 ${s.index} 张${s.roleLabel ? `（${s.roleLabel}）` : ""}`;
    if (s.state === "done") return `${label}${s.imageId ? `已完成 #${s.imageId}` : "已完成"}`;
    if (s.state === "error") return `${label}失败${s.error ? `（${s.error}）` : ""}`;
    return `${label}生成中`;
  };
  const summary = statuses.map(itemText).join(" · ");
  if (!finished) {
    return doneItems.length > 0 || errorItems.length > 0
      ? `${total} 张并行生成中（已完成 ${doneItems.length}/${total}）：${summary}`
      : `正在同时生成 ${total} 张图：${summary}`;
  }
  if (errorItems.length === 0) {
    return `已并行生成 ${doneItems.length} 张分帧（${doneItems.map(s => (s.imageId ? `#${s.imageId}` : `第 ${s.index} 张`)).join("、")}），已全部归属本镜并可供视频分析参考`;
  }
  if (doneItems.length === 0) {
    return `${total} 张并行生成全部失败：${summary}`;
  }
  return `已并行生成 ${doneItems.length}/${total} 张（其余失败已保留成功结果）：${summary}`;
}
