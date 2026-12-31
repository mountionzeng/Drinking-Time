import type {
  VideoTake as DbVideoTake,
  VideoTakeRange as DbVideoTakeRange,
  VideoTimelineSelection as DbVideoTimelineSelection,
} from "../../drizzle/schema";
import type {
  VideoTakeAsset,
  VideoTakeRange,
  VideoTimelineSelection,
} from "../../shared/videoAsset";
import { reviewedBookSequenceFailure } from "../../shared/bookMotionModels";
import { resolveCameraSequenceSegmentSlot } from "./shotVideoSequence";
import {
  getStoryById,
  getStoryVideoTakeRanges,
  getStoryVideoTakes,
  getStoryVideoTimelineSelections,
} from "../db";

function toIso(value: Date): string {
  return value.toISOString();
}

const MAX_SNAPSHOT_DEPTH = 8;
const MAX_SNAPSHOT_STRING_LENGTH = 4096;

function sanitizeSnapshotString(key: string, value: string): string {
  if (/^data:image\//i.test(value)) return "[source-image]";
  if (/image|url/i.test(key) && (value.length > 200 || /^data:/i.test(value))) {
    return "[source-image]";
  }
  if (value.length > 200) {
    const compact = value.replace(/\s+/g, "");
    if (compact.length > 200 && /^[A-Za-z0-9+/=]+$/.test(compact)) {
      return "[omitted-large-payload]";
    }
  }
  if (value.length > MAX_SNAPSHOT_STRING_LENGTH) return "[omitted-large-payload]";
  return value;
}

function sanitizeSnapshotValue(
  key: string,
  value: unknown,
  depth = 0
): unknown {
  if (typeof value === "string") return sanitizeSnapshotString(key, value);
  if (value == null || typeof value !== "object") return value;
  if (depth >= MAX_SNAPSHOT_DEPTH) return "[omitted-deep-payload]";
  if (Array.isArray(value)) {
    return value.map(item => sanitizeSnapshotValue(key, item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [subKey, subVal] of Object.entries(value as Record<string, unknown>)) {
    out[subKey] = sanitizeSnapshotValue(subKey, subVal, depth + 1);
  }
  return out;
}

function safeSnapshot(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const safe: Record<string, unknown> = {};
  if (typeof record.generationState === "string") safe.generationState = record.generationState;
  if (record.assemblyFailed === true) safe.assemblyFailed = true;
  for (const key of [
    "provider",
    "model",
    "durationSec",
    "aspectRatio",
    "submitUrl",
    "submittedParameters",
    "sourceImageId",
    "previousReferenceImageId",
    "previousReferenceShotNo",
    "nextReferenceImageId",
    "nextReferenceShotNo",
    "motion",
    "taskId",
    "generatedAt",
    "resultSelectionRule",
    "sourceTakeId",
    "conformMode",
    "requestedMode",
    "sourceAspectRatio",
    "targetAspectRatio",
    "targetWidth",
    "targetHeight",
  ]) {
    if (record[key] !== undefined) {
      safe[key] =
        key === "submittedParameters"
          ? sanitizeSnapshotValue(key, record[key])
          : record[key];
    }
  }
  if (record.kind === "book-picture-cut-preview" && typeof record.atSec === "number" &&
      Number.isFinite(record.atSec) && Array.isArray(record.sourceImageIds) &&
      record.sourceImageIds.length === 2 && record.sourceImageIds.every(id => Number.isSafeInteger(id) && id > 0)) {
    safe.atSec = record.atSec;
    safe.sourceImageIds = record.sourceImageIds;
  }
  if (record.kind === "warehouse-image-sequence" && record.bookCut && typeof record.bookCut === "object") {
    const {chapterId,moduleId,revision,onlySegment,fromSelection,edit} = record.bookCut as Record<string,unknown>;
    if (typeof chapterId === "number" && Number.isSafeInteger(chapterId) && chapterId > 0 &&
        typeof moduleId === "string" && moduleId.length > 0 && moduleId.length <= 100) {
      const request = (revision as {request?: unknown} | undefined)?.request;
      const feedback = typeof request === "string" ? request.trim().slice(0, 1000) : "";
      const cut = record.segmentSeconds;
      const change = edit as {turnId?:string;keepFromTakeId?:number} | undefined;
      const whole = !onlySegment || Boolean(change?.keepFromTakeId);
      const ids = change ? record.bookImageIds : record.imageIds;
      if (fromSelection === true && whole && !record.reusedFromTakeId && Array.isArray(ids) &&
          ids.length >= 2 && ids.length <= 5 && ids.every(id => Number.isSafeInteger(id) && id > 0)) {
        safe.selectedBookImageIds = ids;
        if(typeof record.bookPlanRoot==="string" && /^[a-f0-9-]{36}$/iu.test(record.bookPlanRoot)) safe.bookPlanRoot=record.bookPlanRoot;
        if (typeof cut==="number" && Number.isInteger(cut) && cut>0 && cut<=8) safe.bookCutSecond=cut;
        if (change?.turnId) safe.bookEditTurnId=change.turnId;
      }
      safe.bookCut = {chapterId,moduleId, ...(feedback && { feedback }),
        ...(!whole && onlySegment===2 && typeof cut==="number" && Number.isInteger(cut) && cut>0 && cut<=8 ? {offsetSec:cut} : {})};
    }
  }
  if (record.kind === "shot-start-end" && typeof record.sequenceParentTakeId === "number" &&
      Number.isSafeInteger(record.sequenceParentTakeId) && record.sequenceParentTakeId > 0)
    safe.sequenceParentTakeId = record.sequenceParentTakeId;
  // The warehouse locates a placed copy using the original Take's identity.
  if (typeof record.reusedFromTakeId === "number" &&
      Number.isSafeInteger(record.reusedFromTakeId) && record.reusedFromTakeId > 0)
    safe.reusedFromTakeId = record.reusedFromTakeId;
  return safe;
}

function projectRange(range: DbVideoTakeRange): VideoTakeRange {
  return {
    id: range.id,
    takeId: range.takeId,
    storyId: range.storyId,
    userId: range.userId,
    stableShotId: range.stableShotId,
    startSec: range.startSec,
    endSec: range.endSec,
    label: range.label,
    source: range.source,
    createdAt: toIso(range.createdAt),
    updatedAt: toIso(range.updatedAt),
  };
}

function projectSelection(
  selection: DbVideoTimelineSelection
): VideoTimelineSelection {
  return {
    id: selection.id,
    storyId: selection.storyId,
    userId: selection.userId,
    stableShotId: selection.stableShotId,
    takeId: selection.takeId,
    rangeId: selection.rangeId,
    selectionType: selection.selectionType,
    createdAt: toIso(selection.createdAt),
    updatedAt: toIso(selection.updatedAt),
  };
}

function projectTake(
  take: DbVideoTake,
  rangesByTake: ReadonlyMap<number, VideoTakeRange[]>,
  selectedByShot: ReadonlyMap<string, VideoTimelineSelection>,
  takesById: ReadonlyMap<number, DbVideoTake>,
  allTakes: readonly DbVideoTake[]
): VideoTakeAsset {
  const selection = selectedByShot.get(take.stableShotId);
  let snapshot = safeSnapshot(take.parameterSnapshot);
  if (take.status === "failed" && typeof snapshot?.sequenceParentTakeId === "number") {
    const parent = takesById.get(snapshot.sequenceParentTakeId);
    if (!parent || !reviewedBookSequenceFailure(parent)) snapshot.sequenceRetryUnavailable = true;
  }
  const segmentSlot = resolveCameraSequenceSegmentSlot(allTakes, take);
  if (segmentSlot) {
    snapshot = snapshot ? { ...snapshot } : {};
    snapshot.sequenceParentTakeId = segmentSlot.parentTakeId;
    snapshot.sequenceSegmentIndex = segmentSlot.segmentIndex;
    snapshot.sequenceSegmentCount = segmentSlot.segmentCount;
    snapshot.sequenceOffsetSec = segmentSlot.offsetSec;
  }
  return {
    id: take.id,
    storyId: take.storyId,
    userId: take.userId,
    stableShotId: take.stableShotId,
    sourceImageId: take.sourceImageId,
    promptCompilationId: take.promptCompilationId,
    promptFreshness: "legacy",
    status: take.status,
    taskId: take.taskId,
    provider: take.provider,
    model: take.model,
    prompt: take.prompt,
    subtitle: take.subtitle,
    durationSec: take.durationSec,
    aspectRatio: take.aspectRatio,
    videoKey: take.videoKey,
    videoUrl: take.videoUrl,
    errorMessage: take.errorMessage,
    parameterSnapshot: snapshot,
    extractionCapability: take.extractionCapability,
    createdAt: toIso(take.createdAt),
    updatedAt: toIso(take.updatedAt),
    ranges: rangesByTake.get(take.id) ?? [],
    selectedRangeId: selection?.takeId === take.id ? selection.rangeId : null,
    selectedSelectionType:
      selection?.takeId === take.id ? selection.selectionType : null,
    isTimelineSelected: selection?.takeId === take.id,
    isStale: false,
    staleReasons: [],
  };
}

export async function getStoryVideoAssets(
  storyId: number,
  userId: number
): Promise<VideoTakeAsset[]> {
  const story = await getStoryById(storyId, userId);
  if (!story) return [];

  const [takes, ranges, selections] = await Promise.all([
    getStoryVideoTakes(storyId, userId),
    getStoryVideoTakeRanges(storyId, userId),
    getStoryVideoTimelineSelections(storyId, userId),
  ]);
  const rangesByTake = new Map<number, VideoTakeRange[]>();
  for (const range of ranges.map(projectRange)) {
    const group = rangesByTake.get(range.takeId) ?? [];
    group.push(range);
    rangesByTake.set(range.takeId, group);
  }
  const selectedByShot = new Map(
    selections
      .map(projectSelection)
      .map(selection => [selection.stableShotId, selection])
  );

  const takesById = new Map(takes.map(take => [take.id, take]));
  return takes.map(take => projectTake(take, rangesByTake, selectedByShot, takesById, takes));
}
