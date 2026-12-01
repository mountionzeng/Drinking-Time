import {
  bindBookFrame,
  compareFrameLevels,
  type FrameProbePair,
} from "../../shared/bookFrameBlocking";
import { stillVisualDescription } from "../../shared/stillVisualDescription";
import { getGeneratedImageById } from "../repositories/images";
import { readModuleImageTask } from "./bookModuleImageRecovery";
import { resolveBookModuleSource } from "./bookModuleSource";
import { imageBytesForAsset } from "./editingTransitionWorkflow";
import { locateLocalObjects } from "./localFrameRegions";

type Scope = {
  userId: number;
  storyId: number;
  chapterId: number;
  moduleId: string;
  taskId: string;
};
type Verdict = ReturnType<typeof compareFrameLevels>;
type Result = {
  axis?: "horizontal";
  pending: boolean;
  images: { id: number; verdict: Verdict }[];
};
const recent = new Map<string, { verdict: Verdict; expires: number }>();
let running = false;

async function inspect(
  scope: Scope,
  candidate: { imageId: number; imageUrl: string },
  pair: FrameProbePair,
  axis: "horizontal" | "vertical"
): Promise<Verdict> {
  const image = await getGeneratedImageById(candidate.imageId);
  if (
    !image ||
    image.userId !== scope.userId ||
    image.storyId !== scope.storyId ||
    candidate.imageUrl !== image.imageUrl
  )
    return "uncertain";
  const { bytes } = await imageBytesForAsset(image.imageUrl);
  const [upper, lower] = await locateLocalObjects(
    bytes,
    pair,
    JSON.stringify([scope.userId, scope.storyId])
  );
  return compareFrameLevels(upper, lower, axis);
}

/** Polling the open book reviews at most one more image. Long CPU work never delays delivery or insertion. */
export async function reviewBookFrameCandidates(scope: Scope): Promise<Result> {
  const task = await readModuleImageTask(scope);
  const result: Result = { pending: false, images: [] };
  if (!task || task.id !== scope.taskId || task.sourceChanged) return result;
  // Old receipts lack a frozen recipe. Compare them only to their still-current manuscript source.
  const recipe = task.mjRecipe;
  const legacy =
    recipe?.blockingPair === undefined && !recipe?.adjustment
      ? bindBookFrame(
          stillVisualDescription((await resolveBookModuleSource(scope)).source)
        )
      : undefined;
  const pair =
    recipe?.blockingPair !== undefined ? recipe.blockingPair : legacy?.pair;
  if (!pair) return result;
  const axis =
    (recipe?.blockingAxis ?? legacy?.axis) === "horizontal"
      ? "horizontal"
      : "vertical";
  if (axis === "horizontal") result.axis = axis;
  const candidates = [
    ...task.candidates,
    ...(task.secondOrder?.candidates ?? []),
  ];
  for (const c of candidates) {
    const key = JSON.stringify([
      scope.userId,
      scope.storyId,
      task.id,
      c.imageId,
      c.imageUrl,
      pair,
      axis,
    ]);
    const cached = recent.get(key);
    if (cached && cached.expires > Date.now()) {
      result.images.push({ id: c.imageId, verdict: cached.verdict });
      continue;
    }
    result.pending = true;
    if (running) continue;
    running = true;
    const save = (verdict: Verdict, ttl: number) => {
      if (recent.size >= 256) recent.delete(recent.keys().next().value!);
      recent.set(key, { verdict, expires: Date.now() + ttl });
    };
    void inspect(scope, c, pair, axis)
      .then(
        v => save(v, 60 * 60_000),
        () => save("uncertain", 60_000)
      )
      .finally(() => {
        running = false;
      });
  }
  return result;
}
