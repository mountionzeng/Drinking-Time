/**
 * image.local-color-transfer 的执行器：本机 Lab 调色。
 * 不读环境变量、不调用供应商、不发任何网络请求；出错就把原因交回，不改走其他档位。
 */
import { transferImageColor } from "../../colorTransfer";
import { restoreImageDetails } from "../../restoreImageDetails";
import { matchBookImageTone, matchShotContinuity } from "../../bookToneMatch";
import { gradeToBookPalettes } from "../../bookPaletteContinuity";
import { matchBookInk } from "../../bookInkTexture";
import type { LocalColorTransferRenderInput, LocalColorTransferResult } from "../types";

export async function runLocalColorTransfer(input: LocalColorTransferRenderInput): Promise<LocalColorTransferResult> {
  try {
    if (input.photoRetouch) {
      const {retouchPhoto}=await import("../../photoRetouch");
      return {status:"ok",mode:"tone",png:Buffer.from(await retouchPhoto(input.referenceBytes,input.targetBytes,input.photoRetouch))};
    }
    if (input.restoreDetails) return {status:"ok",mode:"tone",png:await restoreImageDetails(input.referenceBytes,input.targetBytes,input.restoreDetails)};
    if (input.matchTone === "ink") return {status:"ok",mode:"tone",png:await matchBookInk(input.inkReferences ?? [],input.targetBytes)};
    if(input.referencePalettes) return {status:"ok",mode:"tone",png:await gradeToBookPalettes(input.referencePalettes,input.targetBytes)};
    if (input.matchTone==="continuity") return {status:"ok",mode:"tone",png:await matchShotContinuity(input.referenceBytes,input.targetBytes)};
    if (input.matchTone) return {status:"ok",mode:"tone",png:await matchBookImageTone(input.referenceBytes,input.targetBytes)};
    const result = await transferImageColor(input.referenceBytes, input.targetBytes);
    return { status: "ok", ...result };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "本地调色失败" };
  }
}
