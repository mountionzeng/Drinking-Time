import { useEffect, useRef } from "react";
import { applyCreationNextStepToReceipt } from "@shared/creationNextStep";
import {
  extractCreativeDecisions,
  inheritedDecisionsForShot,
} from "@shared/storyCreativeMemory";
import { storySpineStore } from "../spine/storySpine";
import { registerVisualProductionChat } from "../visualProductionChatBridge";
import { executeVisualProduction, type ProductionShot } from "./visualProductionWorkflow";
import type { MotionField } from "@shared/visualProductionChat";

type Input = {
  storyId?: number | null;
  shots: ProductionShot[];
  selectedShotNo?: number | null;
  referenceImageIds?: number[];
  save: (shot: ProductionShot, field: "promptDraft" | "videoPrompt", value: string) => Promise<void>;
  saveFields?: (shot: ProductionShot, fields: Partial<Record<MotionField, string>>) => Promise<void>;
  render: (shot: ProductionShot, kind: "image" | "video", instruction: string, referenceImageIds?: number[]) => Promise<string>;
  adopt: (shot: ProductionShot, asset: { imageId?: number; takeId?: number; timeline: boolean }) => Promise<void>;
};

export function useVisualProductionWorkflow(input: Input) {
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    const storyId = input.storyId;
    if (!storyId) return;
    let mounted = true;
    const unregister = registerVisualProductionChat(storyId, request => {
      const scope = storySpineStore.getState();
      const captured = latest.current;
      return executeVisualProduction(request, {
        ...captured,
        inheritedDecisionsForShot: shot =>
          inheritedDecisionsForShot(
            extractCreativeDecisions({
              turns: storySpineStore.getState().messages ?? [],
            }),
            {
              shotNo: shot.shotNo,
              shotId: shot.stableShotId,
              cueCode: shot.cueCode,
            }
          ),
        isCurrent: () => mounted && latest.current.storyId === storyId &&
          storySpineStore.getState().activeStoryId === storyId &&
          storySpineStore.getState().storyScopeEpoch === scope.storyScopeEpoch &&
          storySpineStore.getState().storyLoadEpoch === scope.storyLoadEpoch,
      }).then(receipt => {
        const current = storySpineStore.getState();
        if (!mounted || current.activeStoryId !== storyId || latest.current.storyId !== storyId ||
            current.storyScopeEpoch !== scope.storyScopeEpoch || current.storyLoadEpoch !== scope.storyLoadEpoch) return receipt;
        const shots = latest.current.shots;
        const history = (storySpineStore.getState().messages ?? []).map(message => ({
          role: message.role,
          content: message.content,
        }));
        return applyCreationNextStepToReceipt({
          receipt,
          history,
          shotPictures: shots.map(shot => ({
            shotId: shot.stableShotId,
            shotNo: shot.shotNo,
            cueCode: shot.cueCode,
            generationParams: shot.generationParams,
            imageIds: shot.imageIds,
          })),
          gaps: {
            missingImages: shots
              .filter(shot => !shot.imageIds.length && !shot.takeIds.length)
              .map(shot => ({
                id: shot.stableShotId,
                label: `第 ${shot.cueCode || String(shot.shotNo).padStart(2, "0")} 镜`,
              })),
            missingMusic: null,
          },
        }).receipt;
      });
    });
    return () => { mounted = false; unregister(); };
  }, [input.storyId]);
}
