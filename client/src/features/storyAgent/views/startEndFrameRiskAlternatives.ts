import { startEndFrameRiskChoices } from "@shared/startEndFrameConsistency";

type RiskEstimate = {
  consistencyWarning?: string | undefined;
  suggestedImageId?: number;
  firstFrame: { imageId: number; imageUrl: string };
  lastFrame: { imageId: number; imageUrl: string };
};

export type CostConfirmationAlternative = { label: string; action: () => void };

/** Two on-demand choices on the existing quote card; both reuse existing submit paths. */
export function startEndFrameRiskAlternatives(input: {
  estimate: RiskEstimate;
  singleImage: (frame: { imageId: number; imageUrl: string }) => void;
  sameSceneAngle: (imageId: number, instruction: string) => void;
}): CostConfirmationAlternative[] {
  const { estimate, singleImage, sameSceneAngle } = input;
  if (!estimate.consistencyWarning || !estimate.suggestedImageId) return [];
  const choices = startEndFrameRiskChoices({ risk: "high-risk-static-mutation", suggestedImageId: estimate.suggestedImageId });
  if (!choices) return [];
  const frame = [estimate.firstFrame, estimate.lastFrame].find(item => item.imageId === estimate.suggestedImageId);
  return [
    ...(frame?.imageUrl
      ? [{ label: choices.singleImageLabel, action: () => singleImage({ imageId: frame.imageId, imageUrl: frame.imageUrl }) }]
      : []),
    { label: choices.sameSceneAngleLabel, action: () => sameSceneAngle(estimate.suggestedImageId!, choices.sameSceneAngleInstruction) },
  ];
}
