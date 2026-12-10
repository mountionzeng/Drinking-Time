import type { BookModuleImageTask, BookRetryReferences } from "../../shared/bookModuleImageTask";
import { squareBookImage } from "../../shared/bookImageFrame";
import { readModuleImageTask } from "./bookModuleImageRecovery";
import { resolveBookModuleSource } from "./bookModuleSource";
import { bookModuleVisualBasis } from "./bookModuleVisualBasis";

function originalReferences(task: BookModuleImageTask | null): BookRetryReferences | undefined {
  if (task?.creation?.references) return {...task.creation.references,
    ...(task.creation.rendering?.supportSketch && {gptSupportSketch:true as const})};
  const recipe = task?.mjRecipe;
  if (!recipe) return;
  return {
    characterImageId: recipe.characterImageId,
    ...(recipe.supportSketch && {gptSupportSketch:true as const}),
    sourceImageId: recipe.sourceImageId,
    sceneDetailImageId: recipe.sceneDetailImageId,
    sceneReferenceImageIds:
      recipe.sceneReferenceImageIds ??
      (recipe.sceneReferenceImageId ? [recipe.sceneReferenceImageId] : undefined),
    relatedImageIds: recipe.relatedImageIds,
    continuityImageIds: recipe.continuityImageIds,
    reference: recipe.reference,
    omitFilmStyleImage: recipe.styleImageId ? undefined : true,
  };
}

export async function bookPictureRetryBasis(input: {
  userId: number;
  storyId: number;
  chapterId: number;
  moduleId: string;
  attempt: { requestId: string; previousTaskId?: string };
}) {
  const { attempt, ...scope } = input;
  const [source, basis, original, latest] = await Promise.all([
    resolveBookModuleSource(scope),
    bookModuleVisualBasis(scope),
    readModuleImageTask(scope, attempt, true),
    readModuleImageTask(scope),
  ]);
  if (source.image) throw new Error("这个图位的文字已换成图片，请回书稿查看。");
  if (original?.shotModuleId && original.shotModuleId !== source.shotModuleId)
    throw new Error("原单图位所属镜头已变化，请回书稿核对。");
  const pending = (status?: string) => Boolean(status && status !== "failed" && status !== "succeeded");
  const references = originalReferences(original);
  return {
    originalTaskId: original?.id,
    originalDescription: original?.creation?.description,
    sourceChapter: source.sourceChapter,
    expectedText: source.source,
    description: basis?.shotPicture || original?.creation?.description || source.source,
    adjustment: original?.creation?.adjustment ?? original?.mjRecipe?.adjustment,
    basisHash: basis?.fingerprint,
    shotNo: basis?.shotNo,
    aspectRatio: basis?.aspectRatio ?? squareBookImage,
    legnextAvailable: !!basis?.legnextAvailable,
    styleImageId: references?.omitFilmStyleImage || references?.sourceImageId ? null : basis?.styleImageId,
    needsStyleCopy: !!basis?.needsCopy,
    hasOriginalReferences: !!references,
    references: references ?? { characterImageId: basis?.characterPicture?.imageId },
    previousTaskId: latest?.id,
    latestSucceeded: latest?.status === "succeeded" || latest?.secondOrder?.status === "succeeded",
    blocked:
      pending(latest?.status) ||
      pending(latest?.secondOrder?.status) ||
      pending(original?.status) ||
      original?.status === "succeeded",
    originalSucceeded: original?.status === "succeeded",
    previousRoute:
      original?.provider === "gpt-image"
        ? "gpt"
        : original?.providerTaskId
          ? original.providerTaskId.startsWith("legnext:")
            ? "legnext"
            : "302"
          : undefined,
  };
}
