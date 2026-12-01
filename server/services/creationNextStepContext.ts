import { displayShotCode } from "../../shared/shotIdentity";
import type { CreationGapItem, CreationGapInput, CreationVideoGaps, ShotPictureState } from "../../shared/creationNextStep";
import {
  applyCreationNextStepToReply,
  conversationPursuesStoryFilm,
  creationNextStep,
  missingPicturesForShot,
  shouldAskCreationNextStep,
} from "../../shared/creationNextStep";
import { getStoryById } from "../repositories/stories";
import { readBookVideoSource } from "./bookVideoSource";
import { getStoryMaterialState } from "./storyMaterials";
import { bookShotPictures } from "./bookShotPictures";

export type ShotGapView = {
  stableShotId?: string;
  shotNo?: number;
  cueCode?: string | null;
  action?: string | null;
  videoStart?: string | null;
  videoEnd?: string | null;
  durationSec?: number | null;
};

function shotLabel(shot: { stableShotId?: string; shotNo?: number; cueCode?: string | null }): string {
  return `第 ${displayShotCode({
    cueCode: shot.cueCode,
    shotNo: shot.shotNo,
  })} 镜`;
}

export function shotPicturesFromStoryBody(body: unknown): ShotPictureState[] {
  const record = body && typeof body === "object" && !Array.isArray(body)
    ? body as Record<string, unknown>
    : {};
  const shots = Array.isArray(record.shots) ? record.shots : [];
  return shots.flatMap((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const shot = raw as Record<string, unknown>;
    const shotNo = typeof shot.shotNo === "number" && Number.isFinite(shot.shotNo)
      ? shot.shotNo
      : index + 1;
    const shotId = typeof shot.stableShotId === "string" && shot.stableShotId.trim()
      ? shot.stableShotId.trim()
      : typeof shot.shotIdentity === "string" && shot.shotIdentity.trim()
        ? shot.shotIdentity.trim()
        : undefined;
    return [{
      shotId,
      shotNo,
      cueCode: typeof shot.cueCode === "string" ? shot.cueCode : null,
      generationParams: shot.generationParams,
    }];
  });
}

export function gapsFromSources(input: {
  bookPictures?: Array<{
    chapterId: number; moduleId: string; videoShotId?: string | null; choices: readonly unknown[];
    pageUrl?: string | null; currentUrl?: string | null; hasVideo?: boolean;
    plan?: Array<{ number: number; adopted: boolean; hasCandidates: boolean }>;
  }>;
  book?: { missingImages?: number; missingMusic?: number } | null;
  materialShots?: Array<{
    stableShotId: string;
    shotNo: number;
    cueCode?: string | null;
    currentImage: unknown;
    currentVideo: unknown;
  }>;
  currentShots?: ShotGapView[];
  shotPictures?: ShotPictureState[];
}): Omit<CreationGapInput, "pursuingStoryFilm"> {
  const missingImages: CreationGapItem[] = [];
  const pendingPictureChoices: CreationGapItem[] = [];
  if (input.bookPictures?.length) {
    for (const [index, row] of input.bookPictures.entries()) {
      const id = row.videoShotId ?? `book-shot-${row.chapterId}-${row.moduleId}`;
      const label = shotLabel({ shotNo: index + 1 });
      if (row.plan?.length) {
        for (const picture of row.plan) {
          if (picture.adopted) continue;
          const pending = picture.hasCandidates ? pendingPictureChoices : missingImages;
          pending.push({ id: `${id}:${picture.number}`, label: `${label}第 ${picture.number} 张` });
        }
      } else if (!row.currentUrl && !row.pageUrl && !row.hasVideo) {
        const pending = row.choices.length ? pendingPictureChoices : missingImages;
        pending.push({ id, label });
      }
    }
  } else if (input.materialShots?.length) {
    for (const shot of input.materialShots) {
      if (!shot.currentImage && !shot.currentVideo) {
        missingImages.push({ id: shot.stableShotId, label: shotLabel(shot) });
      }
    }
  }
  const bookImageCount = input.book?.missingImages ?? 0;
  const missingImageCount = input.bookPictures?.length || input.materialShots?.length ? missingImages.length : bookImageCount;
  const missingMusic = input.book ? input.book.missingMusic ?? 0 : null;

  const videoGaps: CreationVideoGaps = {
    missingShotAction: [],
    missingStartEndFrames: [],
    missingDuration: [],
  };
  for (const shot of input.currentShots ?? []) {
    const item = { id: shot.stableShotId, label: shotLabel(shot) };
    if (!String(shot.action ?? "").trim()) videoGaps.missingShotAction!.push(item);
    if (!String(shot.videoStart ?? "").trim() || !String(shot.videoEnd ?? "").trim()) {
      videoGaps.missingStartEndFrames!.push(item);
    }
    if (shot.durationSec != null && !(shot.durationSec > 0)) videoGaps.missingDuration!.push(item);
  }

  const shotPictures = input.shotPictures ?? [];
  return {
    missingImages,
    missingImageCount,
    pendingPictureChoices,
    hasFilmPlan: Boolean(input.bookPictures?.length || input.materialShots?.length || input.currentShots?.length),
    missingMusic,
    videoGaps,
    missingShotPictures: shotPictures.flatMap(shot => missingPicturesForShot(shot)),
  };
}

export async function reviewCreationGaps(input: Parameters<typeof collectCreationGaps>[0], confirmedFilm = false) {
  const gaps = await collectCreationGaps(input);
  if (!gaps.hasFilmPlan && !confirmedFilm) return null;
  const nextStep = creationNextStep({ ...gaps, pursuingStoryFilm: true });
  return nextStep && { reply: nextStep.question, nextStep };
}

export async function collectCreationGaps(input: {
  storyId?: number;
  userId: number;
  currentShots?: ShotGapView[];
}): Promise<Omit<CreationGapInput, "pursuingStoryFilm">> {
  const { storyId, userId, currentShots } = input;
  if (!storyId) return gapsFromSources({ currentShots });
  const [book, pictures, story] = await Promise.all([
    readBookVideoSource({ storyId, userId }).catch(() => null),
    bookShotPictures({ storyId, userId }).catch(() => undefined),
    getStoryById(storyId, userId).catch(() => null),
  ]);
  const material = pictures?.length ? null : await getStoryMaterialState(storyId, userId).catch(() => null);
  return gapsFromSources({ book, bookPictures: pictures, materialShots: material?.shots, currentShots,
    shotPictures: shotPicturesFromStoryBody(story?.body) });
}

export async function attachCreationNextStep<T extends { reply: string }>(input: {
  result: T;
  message: string;
  history?: Array<{ role: string; content: string }>;
  confirmedIntent?: { purpose?: string | null } | null;
  hasInProgressFilmTask?: boolean;
  storyId?: number;
  userId: number;
  currentShots?: ShotGapView[];
}): Promise<T & { nextStep?: ReturnType<typeof applyCreationNextStepToReply>["nextStep"] }> {
  const pursuing = conversationPursuesStoryFilm({
    message: input.message,
    history: input.history,
    confirmedIntent: input.confirmedIntent,
    hasInProgressFilmTask: input.hasInProgressFilmTask,
  });
  if (!shouldAskCreationNextStep({ pursuingStoryFilm: pursuing, source: "chat", message: input.message })) {
    return input.result;
  }
  const gaps = await collectCreationGaps({
    storyId: input.storyId,
    userId: input.userId,
    currentShots: input.currentShots,
  });
  const applied = applyCreationNextStepToReply({
    reply: input.result.reply,
    message: input.message,
    history: input.history,
    confirmedIntent: input.confirmedIntent,
    hasInProgressFilmTask: input.hasInProgressFilmTask,
    gaps,
  });
  return {
    ...input.result,
    reply: applied.reply,
    ...(applied.nextStep ? { nextStep: applied.nextStep } : {}),
  };
}
