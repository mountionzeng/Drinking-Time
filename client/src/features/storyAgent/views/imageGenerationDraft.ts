import { formatHumanFrameLabel, keyframesByImage, type ShotKeyframe } from "@shared/storyKeyframes";
import {
  STORY_CONTEXT_MARKER,
  defaultFrameRoleLabel,
  extractImageFrameDescription,
  formatShotFrameTag,
} from "@shared/storyArcTimeline";
import {
  analyzeFrameSpatialIntent,
  formatSpatialRelationsBlock,
  SPATIAL_RELATIONS_MARKER,
} from "@shared/shotSceneDirection";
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
  parentImageId?: number;
};
export type ImageGenerationDraft = {
  instruction: string;
  references: ShotRenderReferences;
  referenceUrls?: string[];
  parentImageId?: number;
  imageProvider?: "midjourney" | "gpt-image";
  gptImageQuality?: "medium" | "high";
  estimatedCny?: number;
  frames?: ImageGenerationFrameDraft[];
  rawFrameDocs?: string[];
  frameCount?: 1 | 2 | 3 | 4;
};

/**
 * Returns a shot's keyframe version families ordered by slot index (图1, 图2, ...).
 */
export function shotKeyframeFamiliesForShot(
  material: StoryMaterialState | null | undefined,
  stableShotId?: string | null
): ShotKeyframe[] {
  if (!material || !stableShotId) return [];
  const parseSlot = (code: string) => {
    const match = /^\d{2}(\d{2})$/.exec(code.trim());
    return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
  };
  return (material.keyframeFamilies ?? [])
    .filter(frame => frame.stableShotId === stableShotId && frame.versions.length > 0)
    .slice()
    .sort((a, b) => parseSlot(a.code) - parseSlot(b.code) || a.rootId - b.rootId);
}

/**
 * Switches a prompt doc's reference token for a given version family to `nextImageId`
 * without disturbing other unrelated reference tokens or user prose.
 */
export function replaceLeadReferenceInDoc(
  doc: string,
  nextImageId: number,
  familyVersionIds: readonly number[]
): string {
  const nextToken = referenceToken(`image:${nextImageId}`);
  const familySet = new Set(familyVersionIds);
  const parts = promptParts(doc);
  let replaced = false;
  let foundTarget = false;
  const out = parts
    .map(part => {
      if (!part.key?.startsWith("image:")) return part.text;
      const id = Number(part.key.slice(6));
      if (id === nextImageId) {
        if (foundTarget) return "";
        foundTarget = true;
        replaced = true;
        return nextToken;
      }
      if (familySet.has(id)) {
        if (replaced) return "";
        replaced = true;
        return nextToken;
      }
      return part.text;
    })
    .join("");
  if (replaced) return out.replace(/[ \t]{2,}/g, " ").trim();
  const trimmed = doc.trimStart();
  return trimmed ? `${nextToken} ${trimmed}` : nextToken;
}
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
    ...Array.from(images.values()).sort((a, b) => b.id - a.id).map(image => ({
      key: `image:${image.id}`, imageId: image.id, imageUrl: image.imageUrl, image,
      label: label(image),
    })),
    ...shotRenderReferenceOptions(material).filter(option => option.kind),
  ];
}
export function initialImagePrompt(instruction: string, refs: ShotRenderReferences): string {
  const tokens = selectedReferenceKeys(refs).map(referenceToken).join(' ');
  return [instruction.trim(), tokens].filter(Boolean).join('\n\n');
}
/**
 * Drops stale auto-seeded trailing reference chips (e.g. shot N-1's image
 * appended below the fold) once the user explicitly embeds inline image chips
 * in their sentence. Preserves trailing chips when no inline image chip exists
 * or when a trailing chip was newly added by the user.
 */
export function stripOrphanInitialTrailingChips(
  document: string,
  initialImageIds: readonly number[]
): string {
  if (!initialImageIds.length) return document;
  const initialSet = new Set(initialImageIds);
  const lines = document.split('\n');
  const isProseLine = (line: string) =>
    promptParts(line).some(part => part.key === undefined && part.text.trim().length > 0);
  const inlineImageIds = new Set<number>();
  for (const line of lines) {
    if (!isProseLine(line)) continue;
    for (const part of promptParts(line)) {
      if (part.key?.startsWith('image:')) {
        const id = Number(part.key.slice(6));
        if (Number.isInteger(id) && id > 0) inlineImageIds.add(id);
      }
    }
  }
  if (inlineImageIds.size === 0) return document;

  let end = lines.length;
  while (end > 0) {
    const line = lines[end - 1]!;
    if (!line.trim()) {
      end -= 1;
      continue;
    }
    if (isProseLine(line)) break;
    const chipParts = promptParts(line).filter(part => part.key !== undefined);
    const allOrphanInitial =
      chipParts.length > 0 &&
      chipParts.every(part => {
        if (!part.key?.startsWith('image:')) return false;
        const id = Number(part.key.slice(6));
        return Number.isInteger(id) && initialSet.has(id) && !inlineImageIds.has(id);
      });
    if (!allOrphanInitial) break;
    end -= 1;
  }
  if (end === lines.length) return document;
  while (end > 0 && !lines[end - 1]!.trim()) end -= 1;
  return lines.slice(0, end).join('\n');
}

/** The editor's atoms are the complete selection. Deleting a final occurrence removes the reference. */
export function compileImageDraft(document: string, options: ComposerImage[], initial: ShotRenderReferences): ImageGenerationDraft {
  const effectiveDoc = stripOrphanInitialTrailingChips(document, initial.imageIds);
  const parts = promptParts(effectiveDoc);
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

const SYSTEM_IMAGE_METADATA_PROMPT_RE =
  /^(?:视频参考帧\s*\/\s*Video\s+reference|时间线抽帧\s*[·:]|本地调色[：:]|本地只调亮度|本地画风匹配[：:]|外部导入[：:])/i;

export function extractCleanUserFeedback(rawPrompt: string | null | undefined): string {
  const trimmed = (rawPrompt ?? '').trim();
  if (!trimmed || SYSTEM_IMAGE_METADATA_PROMPT_RE.test(trimmed)) return '';
  return extractImageFrameDescription(trimmed);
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
  const needsRecomposePrecedence = analyzeFrameSpatialIntent(body).recomposeRequired;
  const header = zh
    ? '历史修改要求（请继续保留未改动的设定）：\n'
    : 'Previous revision notes (preserve unless overridden below):\n';
  const currentLabel = zh
    ? needsRecomposePrecedence
      ? '\n\n本轮新增修改要求（如改变了景别、机位、距离或人物动作状态，一律以本轮为准，覆写历史构图）：\n'
      : '\n\n本轮新增修改要求：\n'
    : needsRecomposePrecedence
      ? '\n\nNew changes for this round (override historical framing, camera angle, distance, or actions wherever changed):\n'
      : '\n\nNew changes for this round:\n';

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
  includeSpatialGuidance?: boolean;
  confirmedScene?: string | null;
  userSpatialNote?: string | null;
  storyDialogue?: string | null;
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
    const hasFrameRefImages = compiled.references.imageIds.length > 0;
    const anyPriorFrameHasRefs = frames.some(prev => prev.references.imageIds.length > 0);
    const suppressDialogueInjection = hasFrameRefImages || (i > 0 && anyPriorFrameHasRefs);
    const frameSpatialBlock =
      input.spatialRelationsBlock !== undefined
        ? input.spatialRelationsBlock
        : input.includeSpatialGuidance !== false
          ? formatSpatialRelationsBlock({
              confirmedScene: input.confirmedScene,
              userSpatialNote: input.userSpatialNote,
              sourceText: [suppressDialogueInjection ? undefined : input.storyDialogue, userDescription].filter(Boolean).join("\n"),
            })
          : "";
    const finalInstruction = frameSpatialBlock
      ? appendSpatialRelationsToInstruction(withStoryContext, frameSpatialBlock)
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

export type SavedImageComposerDraft = {
  version: 1;
  updatedAt: number;
  frameCount: 1 | 2 | 3 | 4;
  frameDocs: string[];
  spatialNote?: string;
  provider?: "midjourney" | "gpt-image";
  gptQuality?: "medium" | "high";
  userPickedModel?: boolean;
  carryPreviousFeedback?: boolean;
  includeStoryContext?: boolean;
  includeSpatialGuidance?: boolean;
};

const EDITABLE_CARRYOVER_RE =
  /(?:^|\n)(?:本轮新增修改要求|New changes for this round)(?:[（(][^）)]*[)）])?[：:]\s*\n/;
const EDITABLE_MANIFEST_GLOBAL_RE =
  /\n*参考图片按图1至图\d+的顺序提供[，,]?\s*仅使用描述中要求的内容[。.]?(?=\s|$)/g;
const EDITABLE_FRAME_TAG_RE = /^【分帧\s+\d+\/\d+(?:\s*·\s*[^】]+)?】\s*/;
const EDITABLE_BOILERPLATE_PREFIX_RE =
  /^(?:本次只修改图片 #\d+[（(][^）)]*[)）][：:]\s*|在候选图 #\d+\s*基础上修改画面[（(][^）)]*[)）][：:]\s*)/;
const BARE_REF_LINE_RE = /^图\d+(?:\s+图\d+)*$/;

function normalizeFrameCount(n: unknown): 1 | 2 | 3 | 4 {
  const num = Number(n);
  if (num === 2 || num === 3 || num === 4) return num;
  return 1;
}

function normalizeFrameDocs(docs: unknown): string[] {
  const list = Array.isArray(docs) ? docs : [];
  return [0, 1, 2, 3].map(idx => (typeof list[idx] === "string" ? list[idx]! : ""));
}

/**
 * Strips compiled metadata (nested carryover, story context, spatial rules,
 * manifest footers, frame tags, bare "图1 图2" lines) when seeding the editable
 * prompt box while preserving user text, newlines, and `[[ref:...]]` tokens.
 */
export function sanitizeEditablePromptSeed(raw: string | null | undefined): string {
  if (!raw) return "";
  let text = raw
    .trim()
    .replace(new RegExp(`\\n*${STORY_CONTEXT_MARKER}[\\s\\S]*$`), "")
    .replace(new RegExp(`\\n*${SPATIAL_RELATIONS_MARKER}[\\s\\S]*$`), "")
    .replace(/\n*【渲染前信息包】[\s\S]*$/, "")
    .replace(EDITABLE_MANIFEST_GLOBAL_RE, "")
    .trim();
  for (let i = 0; i < 6; i += 1) {
    const match = EDITABLE_CARRYOVER_RE.exec(text);
    if (!match) break;
    text = text.slice(match.index + match[0].length).trim();
  }
  text = text.replace(EDITABLE_FRAME_TAG_RE, "").trim();
  text = text.replace(EDITABLE_BOILERPLATE_PREFIX_RE, "").trim();
  const lines = text
    .split("\n")
    .filter(line => !BARE_REF_LINE_RE.test(line.trim()));
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function composerDraftStorageKey(
  storyId: number | null | undefined,
  stableShotId: string | null | undefined,
  fallbackLabel?: string,
  candidateEditImageId?: number | null,
): string | null {
  if (!storyId || storyId <= 0) return null;
  const scope = (stableShotId?.trim() || fallbackLabel?.trim() || "");
  if (!scope) return null;
  if (candidateEditImageId && candidateEditImageId > 0) {
    return `dt:image-composer-draft:${storyId}:${scope}:edit-${candidateEditImageId}`;
  }
  return `dt:image-composer-draft:${storyId}:${scope}`;
}

function defaultStorage(): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function loadImageComposerDraft(
  key: string | null,
  storage?: Pick<Storage, "getItem">,
): SavedImageComposerDraft | null {
  if (!key) return null;
  const target = storage ?? defaultStorage();
  if (!target) return null;
  try {
    const raw = target.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedImageComposerDraft> | null;
    if (!parsed || parsed.version !== 1) return null;
    const frameCount = normalizeFrameCount(parsed.frameCount);
    const frameDocs = normalizeFrameDocs(parsed.frameDocs);
    const spatialNote = typeof parsed.spatialNote === "string" ? parsed.spatialNote : undefined;
    const hasContent =
      frameDocs.some(doc => doc.trim().length > 0) ||
      Boolean(spatialNote && spatialNote.trim().length > 0);
    if (!hasContent) return null;
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
      frameCount,
      frameDocs,
      ...(spatialNote !== undefined ? { spatialNote } : {}),
      ...(parsed.provider === "midjourney" || parsed.provider === "gpt-image"
        ? { provider: parsed.provider }
        : {}),
      ...(parsed.gptQuality === "medium" || parsed.gptQuality === "high"
        ? { gptQuality: parsed.gptQuality }
        : {}),
      ...(typeof parsed.userPickedModel === "boolean"
        ? { userPickedModel: parsed.userPickedModel }
        : {}),
      ...(typeof parsed.carryPreviousFeedback === "boolean"
        ? { carryPreviousFeedback: parsed.carryPreviousFeedback }
        : {}),
      ...(typeof parsed.includeStoryContext === "boolean"
        ? { includeStoryContext: parsed.includeStoryContext }
        : {}),
      ...(typeof parsed.includeSpatialGuidance === "boolean"
        ? { includeSpatialGuidance: parsed.includeSpatialGuidance }
        : {}),
    };
  } catch {
    return null;
  }
}

export function saveImageComposerDraft(
  key: string | null,
  draft: Omit<SavedImageComposerDraft, "version" | "updatedAt">,
  storage?: Pick<Storage, "setItem">,
): SavedImageComposerDraft | null {
  if (!key) return null;
  const target = storage ?? defaultStorage();
  if (!target) return null;
  const frameCount = normalizeFrameCount(draft.frameCount);
  const frameDocs = normalizeFrameDocs(draft.frameDocs);
  const activeDocs = frameDocs.slice(0, frameCount);
  const hasContent =
    activeDocs.some(doc => doc.trim().length > 0) ||
    Boolean(draft.spatialNote && draft.spatialNote.trim().length > 0);
  if (!hasContent) return null;
  const record: SavedImageComposerDraft = {
    version: 1,
    updatedAt: Date.now(),
    frameCount,
    frameDocs,
    ...(draft.spatialNote !== undefined ? { spatialNote: draft.spatialNote } : {}),
    ...(draft.provider ? { provider: draft.provider } : {}),
    ...(draft.gptQuality ? { gptQuality: draft.gptQuality } : {}),
    ...(typeof draft.userPickedModel === "boolean"
      ? { userPickedModel: draft.userPickedModel }
      : {}),
    ...(typeof draft.carryPreviousFeedback === "boolean"
      ? { carryPreviousFeedback: draft.carryPreviousFeedback }
      : {}),
    ...(typeof draft.includeStoryContext === "boolean"
      ? { includeStoryContext: draft.includeStoryContext }
      : {}),
    ...(typeof draft.includeSpatialGuidance === "boolean"
      ? { includeSpatialGuidance: draft.includeSpatialGuidance }
      : {}),
  };
  try {
    target.setItem(key, JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

const RECENT_WAREHOUSE_LIMIT = 24;

export function recentWarehouseStorageKey(storyId: number | null | undefined): string | null {
  if (!storyId || storyId <= 0) return null;
  return `dt.imageComposer.recentWarehouse.v1:${storyId}`;
}

export function loadRecentWarehouseKeys(
  storyId: number | null | undefined,
  storage?: Pick<Storage, "getItem">
): string[] {
  const key = recentWarehouseStorageKey(storyId);
  if (!key) return [];
  const target = storage ?? defaultStorage();
  if (!target) return [];
  try {
    const raw = target.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.filter((item): item is string => typeof item === "string" && item.length > 0))
    ).slice(0, RECENT_WAREHOUSE_LIMIT);
  } catch {
    return [];
  }
}

export function recordRecentWarehouseKeys(
  storyId: number | null | undefined,
  keys: readonly string[],
  storage?: Pick<Storage, "getItem" | "setItem">
): string[] {
  const storageKey = recentWarehouseStorageKey(storyId);
  const existing = loadRecentWarehouseKeys(storyId, storage);
  const incoming = keys.filter(k => typeof k === "string" && k.length > 0);
  const merged = Array.from(new Set([...incoming, ...existing])).slice(0, RECENT_WAREHOUSE_LIMIT);
  if (storageKey) {
    const target = storage ?? defaultStorage();
    try {
      target?.setItem(storageKey, JSON.stringify(merged));
    } catch {
      // Ignore quota / unavailable storage.
    }
  }
  return merged;
}

function extractWarehouseImageId(item: { key: string; imageId?: number }): number {
  if (typeof item.imageId === "number" && Number.isFinite(item.imageId) && item.imageId > 0) {
    return item.imageId;
  }
  const match = /^image:(\d+)$/.exec(item.key);
  return match ? Number(match[1]) : 0;
}

export function sortWarehouseImagesForComposer<
  T extends { key: string; imageId?: number; kind?: string }
>(
  images: readonly T[],
  input: {
    referencedOrderByKey: ReadonlyMap<string, number>;
    recentKeys: readonly string[];
    freshImageIds?: ReadonlySet<number>;
  }
): T[] {
  const recentRank = new Map<string, number>();
  let maxRecentImageId = 0;
  input.recentKeys.forEach((key, idx) => {
    if (!recentRank.has(key)) recentRank.set(key, idx);
    const id = extractWarehouseImageId({ key });
    if (id > maxRecentImageId) maxRecentImageId = id;
  });
  return images
    .map((item, originalIndex) => {
      const refOrder = input.referencedOrderByKey.get(item.key);
      const recentIdx = recentRank.get(item.key);
      const imageId = extractWarehouseImageId(item);
      const isFresh =
        Boolean(imageId > 0 && input.freshImageIds?.has(imageId)) ||
        Boolean(maxRecentImageId > 0 && imageId > maxRecentImageId);
      const isStaticAsset = Boolean(item.kind);
      const tier =
        refOrder !== undefined
          ? 0
          : isFresh
            ? 1
            : recentIdx !== undefined
              ? 2
              : !isStaticAsset
                ? 3
                : 4;
      const rank =
        tier === 0
          ? refOrder!
          : tier === 1 || tier === 3
            ? -imageId
            : tier === 2
              ? recentIdx!
              : originalIndex;
      return { item, tier, rank, originalIndex };
    })
    .sort((a, b) => a.tier - b.tier || a.rank - b.rank || a.originalIndex - b.originalIndex)
    .map(entry => entry.item);
}
