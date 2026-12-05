import { compositionQuote } from "./bookImageComposition";

export type ArchivedPreviewRoute = "legnext" | "302" | "gpt";
export type ArchivedPreviewOffer = {
  rootId: string;
  failedId: string;
  version: number;
  shotNo: number;
  brief: string;
  adjustments: string[];
};
export function archivedPreviewQuote(
  offer: ArchivedPreviewOffer,
  adjustment: string,
  route: ArchivedPreviewRoute
) {
  const instructions = [...offer.adjustments, adjustment.trim()].filter(
    Boolean
  );
  return compositionQuote(
    [{ id: offer.rootId, text: offer.brief }],
    instructions,
    false,
    route === "gpt" ? "gpt-image" : "midjourney"
  );
}
