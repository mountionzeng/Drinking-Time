export const BOOK_MODULE_IMAGE_TASKS_KEY = "bookModuleImageTasks";

export type BookModuleImageTarget = { chapterId: number; moduleId: string };
export type BookModuleImageCandidate = { imageId: number; imageUrl: string; candidateIndex?: number };
export type BookRetryReferences = Pick<BookMjRecipe, "characterImageId" | "sourceImageId" | "sceneReferenceImageIds" | "sceneDetailImageId" | "reference" | "relatedImageIds" | "continuityImageIds"> & {
  omitFilmStyleImage?: true;
  gptCharacterImageIds?: number[];
  gptSupportSketch?: true;
};
/** Approved input and owned reference identities, without provider URLs. */
export type BookMjRecipe = {
  prompt: string;
  grades?: import("./bookAdoptedOrder").BookGradeStep[];
  artDirection?: string;
  artVersion?: number;
  adoptedStyleImageId?: number;
  relatedRoles?: {imageId:number; kind:"content" | "style"; use:string; autoUse?:"scene" | "outfit" | "object"; shotProp?:true}[];
  framing?: { shotSize:string; focalLength:string; blocking:string };
  characterWeight?: number;
  styleWeight?: number;
  frameParameters?: import("./bookFrameParameters").BookFrameParameters;
  imageWeight?: number;
  aspectRatio?: string;
  suspended?: { instrument: string; cargo: string };
  receiving?: import("./bookFrameComposition").BookFrameComposition["receiving"];
  supportSketch?: import("./bookSupportSketch").BookSupportSketch;
  canvas?: {width:number; height:number};
  /** Older paired receipts use the vertical axis. */
  blockingAxis?: "horizontal";
  /** null means that this round has no reliably distinguishable pair. */
  blockingPair?: [string, string] | null;
  basisHash?: string;
  copyImageId?: number;
  styleImageId?: number;
  characterImageId?: number;
  sourceImageId?: number;
  /** Older orders recorded only one scene reference. */
  sceneReferenceImageId?: number;
  sceneReferenceImageIds?: number[];
  /** For this inherited scene, prefer an isolated backdrop sample when one can be located. */
  sceneDetailImageId?: number;
  reference?: import("./bookRenderReference").BookRenderReference;
  relatedImageIds?: number[];
  continuityImageIds?: number[];
  adjustment?: string;
  estimatedCny: number;
};
export type SecondMjQuote = { gateway: "302" | "legnext"; estimatedCny: number; totalCny: number; imageIds: number[] };

/** Recover the two subjects only from the explicit descent relation emitted on older receipts. */
export function suspendedBookSubjects(recipe?: BookMjRecipe) {
  if (!recipe || recipe.sourceImageId || recipe.adjustment) return;
  if (recipe.suspended) return recipe.suspended;
  if (!recipe.prompt?.includes("本张停在接触之前。")) return;
  const match = /[，。]([^，。；\s]{1,12})承载送下的这一批([^，。；\s]{1,24})。/u.exec(recipe.prompt);
  return match ? { instrument: match[1], cargo: match[2] } : undefined;
}
/** Read the location from the frozen rendering instructions, including existing receipts. */
export function upperVacancyInBookImage(recipe?: BookMjRecipe) {
  if (!recipe?.prompt || recipe.sourceImageId || recipe.adjustment) return;
  return /(?:^|[。\s])(墙头|墙顶|垛口|城垛|墙上|屋顶|楼顶|楼上)(?:只露出建筑本身，边缘轮廓完整清晰|无人露面，其他位置的人物和本张写明的物件按原文入画)/u.exec(recipe.prompt)?.[1];
}
export type BookModuleImageTask = BookModuleImageTarget & {
  shotModuleId?: string;
  creation?: { description: string; adjustment?: string; previousTaskId?: string; references?: BookRetryReferences;
    rendering?: Pick<BookMjRecipe, "grades" | "artDirection" | "framing" | "canvas" | "aspectRatio" | "artVersion" | "relatedRoles" | "adoptedStyleImageId" | "supportSketch"> };
  composition?: import('./bookImageComposition').BookImageComposition;
  id: string;
  createdAt?: number;
  acceptedAt?: number;
  mjRecipe?: BookMjRecipe;
  billingOperationId?: string | null;
  requestId: string;
  sourceHash: string;
  provider: "midjourney" | "gpt-image";
  status: "preparing" | "accepted" | "unknown" | "failed" | "succeeded";
  providerTaskId?: string;
  error?: string;
  candidates: BookModuleImageCandidate[];
};
export type BookModuleImageTaskView = BookModuleImageTask & {
  inserted: boolean;
  sourceChanged: boolean;
  referenceImageIds?: number[];
  secondQuote?: SecondMjQuote;
  secondOrder?: Pick<BookModuleImageTask, "id" | "status" | "error" | "candidates"> & { gateway: SecondMjQuote["gateway"] };
};
