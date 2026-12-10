import type { BookModuleImageTask } from "./bookModuleImageTask";
import type { ImageAsset } from "./imageAsset";

export type BookGradeStep = {
  algorithm:
    | "book-palette-continuity-v1"
    | "book-tone-lut-v1"
    | "shot-continuity-curves-v1"
    | "luminance-hsl-v1"
    | "lab-banded-mkl-v1";
  refs: number[];
  strength?: "mid" | "full";
  wholeFrame?: boolean;
  palettes?: {
    tones: [number, number, number][];
    accent?: [number, number, number];
  }[];
};
type Image = Pick<
  ImageAsset,
  "id" | "generationType" | "parentImageId" | "prompt"
>;
type Task = Pick<
  BookModuleImageTask,
  | "status"
  | "chapterId"
  | "moduleId"
  | "provider"
  | "providerTaskId"
  | "candidates"
  | "mjRecipe"
  | "creation"
>;
function localGrade(image: Image): BookGradeStep | undefined {
  if (image.generationType !== "inpaint" || !image.parentImageId) return;
  const input = image.prompt ?? "";
  const parts =
    /^本地(?:调色：按图片|只调亮度（(中档|全档)）：按图片) ((?:#\d+、?)+) 的.+?（([^（）]+)，0 算力）· ([^\s]+)$/u.exec(
      input
    );
  if (!parts || Number(parts[4].split(":").at(-1)) !== image.parentImageId)
    return;
  const refs = Array.from(parts[2].matchAll(/#(\d+)/gu), m => Number(m[1]));
  const algorithm = parts[3];
  if (
    algorithm === "luminance-hsl-v1" &&
    parts[1] &&
    refs.length === 1 &&
    /^(?:book-)?luma:/u.test(parts[4])
  )
    return {
      algorithm,
      refs,
      strength: parts[1] === "全档" ? "full" : "mid",
      wholeFrame: parts[4].startsWith("book-luma:"),
    };
  if (
    algorithm === "book-palette-continuity-v1" &&
    parts[4] === "book-palette:" + refs.join("-") + ":" + image.parentImageId
  )
    return { algorithm, refs };
  if (
    refs.length === 1 &&
    parts[4].startsWith("color:") &&
    (algorithm === "book-tone-lut-v1" ||
      algorithm === "shot-continuity-curves-v1" ||
      algorithm === "lab-banded-mkl-v1")
  )
    return { algorithm, refs };
}

/** The placed image identifies its receipt, even after a chain of local grades. Another take in the gallery is not evidence. */
export function adoptedPictureOrder(
  imageId: number,
  images: readonly Image[],
  tasks: readonly Task[]
) {
  const byId = new Map(images.map(image => [image.id, image]));
  const grades: BookGradeStep[] = [];
  const seen = new Set<number>();
  let current = byId.get(imageId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const id = current.id;
    const task = tasks.find(
      t =>
        t.status === "succeeded" &&
        t.candidates.some(c => c.imageId === id) &&
        (t.mjRecipe || t.creation)
    );
    if (task)
      return {
        imageId,
        generationImageId: id,
        task,
        grades: [
          ...(task.mjRecipe?.grades ?? task.creation?.rendering?.grades ?? []),
          ...grades,
        ],
      };
    const step = localGrade(current);
    if (!step || !current.parentImageId) break;
    grades.unshift(step);
    current = byId.get(current.parentImageId);
  }
  return { imageId, generationImageId: current?.id, task: undefined, grades };
}
