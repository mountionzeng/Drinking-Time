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
import { bookObjectName } from "./bookPictureRelations";
import { suspendedBookSubjects, upperVacancyInBookImage } from "../../shared/bookModuleImageTask";
import type { BookMjRecipe } from "../../shared/bookModuleImageTask";
import sharp from "sharp";
import { assessHandoffRegions } from "../../shared/bookHandoff";

type Scope = {
  userId: number;
  storyId: number;
  chapterId: number;
  moduleId: string;
  taskId: string;
};
type Verdict = ReturnType<typeof compareFrameLevels> | "instrument-low" | "check-contact" | "upper-person" | "upper-unresolved";
type Inspection = { verdict: Verdict; handoffEvidence?: ReturnType<typeof assessHandoffRegions>; detected?: string[]; size?: {width:number;height:number}; sizeMismatch?: boolean };
type Result = {
  axis?: "horizontal";
  vacantUpperPlace?: string;
  suspended?: { instrument: string; cargo: string };
  receiving?: BookMjRecipe["receiving"];
  pending: boolean;
  images: ({id:number} & Inspection)[];
};
const recent = new Map<string, { inspection: Inspection; expires: number }>();
let running = false;

async function inspect(
  scope: Scope,
  candidate: { imageId: number; imageUrl: string },
  pair: FrameProbePair,
  axis: "horizontal" | "vertical" | "suspended" | "receiving" | "vacancy",
  recipe?: BookMjRecipe
): Promise<Inspection> {
  const image = await getGeneratedImageById(candidate.imageId);
  if (
    !image ||
    image.userId !== scope.userId ||
    image.storyId !== scope.storyId ||
    candidate.imageUrl !== image.imageUrl
  )
    return {verdict:"uncertain"};
  const { bytes } = await imageBytesForAsset(image.imageUrl);
  if (axis === "vacancy") {
    const image = sharp(bytes).rotate();
    const {width,height} = (await image.metadata()).autoOrient;
    const upper = await image.extract({left:0,top:0,width,height:Math.max(1, Math.floor(height / 2))}).png().toBuffer();
    const regions = await locateLocalObjects(upper, pair, JSON.stringify([scope.userId,scope.storyId]));
    return {verdict:regions.some(boxes => boxes.length > 0) ? "upper-person" : "upper-unresolved"};
  }
  const handoff=recipe?.receiving;
  if (axis==="receiving" && handoff) {
    const labels=[handoff.instrument,handoff.cargo,"人物","手",...(handoff.atWallFoot ? ["城墙"] : [])];
    const prompts=[...pair,"person","hand",...(handoff.atWallFoot ? ["brick wall"] : [])];
    const size=(await sharp(bytes).metadata().catch(()=>undefined))?.autoOrient;
    const boxes=await locateLocalObjects(bytes,prompts,JSON.stringify([scope.userId,scope.storyId]));
    // Older orders still have their submitted words. Use the named actor's gesture only,
    // never a newly edited manuscript or a stray "hands" in the style text.
    const requiredHands = handoff.support?.handCount ?? (recipe.prompt?.includes(handoff.receiver + "伸出双手，托住") ? 2 : undefined);
    return {verdict:"check-contact",handoffEvidence:assessHandoffRegions(boxes[0],boxes[1],boxes[3],requiredHands),
      detected:labels.filter((_,i)=>boxes[i]?.length), ...(size && {size}),
      ...(size && recipe.canvas && {sizeMismatch:size.width!==recipe.canvas.width || size.height!==recipe.canvas.height})};
  }
  const [upper, lower] = await locateLocalObjects(
    bytes,
    pair,
    JSON.stringify([scope.userId, scope.storyId])
  );
  if (axis === "suspended") {
    if (upper.length && upper.every(box => box[1] > 0.65)) return {verdict:"instrument-low"};
    // Bounding boxes can flag a missing subject, but cannot certify contact or a suspended load.
    return {verdict:upper.length && lower.length ? "check-contact" : "uncertain"};
  }
  return {verdict:compareFrameLevels(upper, lower, axis === "horizontal" ? "horizontal" : "vertical")};
}

/** Polling the open book reviews at most one more image. Long CPU work never delays delivery or insertion. */
export async function reviewBookFrameCandidates(scope: Scope): Promise<Result> {
  const task = await readModuleImageTask(scope);
  const result: Result = { pending: false, images: [] };
  if (!task || task.id !== scope.taskId || task.sourceChanged) return result;
  // Old receipts lack a frozen recipe. Compare them only to their still-current manuscript source.
  const recipe = task.mjRecipe;
  const suspended = suspendedBookSubjects(recipe);
  const receiving = recipe?.receiving;
  const vacantUpperPlace = upperVacancyInBookImage(recipe);
  const legacy =
    !vacantUpperPlace && !suspended && !receiving && recipe?.blockingPair === undefined && !recipe?.adjustment
      ? bindBookFrame(
          stillVisualDescription((await resolveBookModuleSource(scope)).source)
        )
      : undefined;
  const subjects=receiving ?? suspended;
  const pair: FrameProbePair | null | undefined = vacantUpperPlace ? ["person","human head"] : subjects
    ? [bookObjectName(subjects.instrument), bookObjectName(subjects.cargo)]
    : recipe?.blockingPair !== undefined ? recipe.blockingPair : legacy?.pair;
  if (!pair) return result;
  const axis = vacantUpperPlace ? "vacancy" : receiving ? "receiving" : suspended ? "suspended" :
    (recipe?.blockingAxis ?? legacy?.axis) === "horizontal"
      ? "horizontal"
      : "vertical";
  if (vacantUpperPlace) result.vacantUpperPlace = vacantUpperPlace;
  if (axis === "horizontal") result.axis = axis;
  if (suspended) result.suspended = suspended;
  if (receiving) result.receiving = receiving;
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
      receiving, recipe?.canvas,
    ]);
    const cached = recent.get(key);
    if (cached && cached.expires > Date.now()) {
      result.images.push({ id: c.imageId, ...cached.inspection });
      continue;
    }
    result.pending = true;
    if (running) continue;
    running = true;
    const save = (inspection: Inspection, ttl: number) => {
      if (recent.size >= 256) recent.delete(recent.keys().next().value!);
      recent.set(key, { inspection, expires: Date.now() + ttl });
    };
    void inspect(scope, c, pair, axis,recipe)
      .then(
        v => save(v, 60 * 60_000),
        () => save({verdict:"uncertain"}, 60_000)
      )
      .finally(() => {
        running = false;
      });
  }
  return result;
}
