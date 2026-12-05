export const BOOK_MODULE_IMAGE_TASKS_KEY = "bookModuleImageTasks";

export type BookModuleImageTarget = { chapterId: number; moduleId: string };
export type BookModuleImageCandidate = { imageId: number; imageUrl: string };
export type BookRetryReferences = Pick<BookMjRecipe, "characterImageId" | "sourceImageId" | "sceneReferenceImageIds" | "reference" | "relatedImageIds" | "continuityImageIds"> & {
  omitFilmStyleImage?: true;
  gptCharacterImageIds?: number[];
};
/** Approved input and owned reference identities, without provider URLs. */
export type BookMjRecipe = {
  prompt: string;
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
  reference?: import("./bookRenderReference").BookRenderReference;
  relatedImageIds?: number[];
  continuityImageIds?: number[];
  adjustment?: string;
  estimatedCny: number;
};
export type SecondMjQuote = { gateway: "302" | "legnext"; estimatedCny: number; totalCny: number; imageIds: number[] };
export type BookModuleImageTask = BookModuleImageTarget & {
  shotModuleId?: string;
  creation?: { description: string; adjustment?: string; previousTaskId?: string; references?: BookRetryReferences };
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
