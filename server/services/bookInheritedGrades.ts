import { createHash } from "node:crypto";
import type { BookGradeStep } from "../../shared/bookAdoptedOrder";
import { getGeneratedImageById } from "../repositories/images";
import { readOwnedImageBytes } from "./ownedImageBytes";
import { imageBytesForAsset } from "./editingTransitionWorkflow";
import { gradeToBookPalettes, readBookPalette } from "./bookPaletteContinuity";
import { matchBookImageTone, matchShotContinuity } from "./bookToneMatch";
import { transferImageColor } from "./colorTransfer";
import { gradeImageLuminance } from "./luminanceGrade";
import { storeImageBytes, type ImageGenCandidate } from "./imageGen";

type Owner = { storyId: number; userId: number };

async function referenceBytes(owner: Owner, id: number) {
  const image = await getGeneratedImageById(id);
  if (
    !image ||
    image.storyId !== owner.storyId ||
    image.userId !== owner.userId
  )
    throw Error("原单调色参考已变化，请重新定位参考图。");
  return (
    (await readOwnedImageBytes(image.imageUrl, owner.userId)) ??
    (await imageBytesForAsset(image.imageUrl))
  ).bytes;
}

export async function prepareBookGrades(owner: Owner, steps: BookGradeStep[]) {
  return Promise.all(
    steps.map(async step => {
      if (step.algorithm !== "book-palette-continuity-v1") return step;
      if (step.palettes?.length === step.refs.length) return step;
      const palettes = await Promise.all(
        step.refs.map(async id =>
          readBookPalette(await referenceBytes(owner, id))
        )
      );
      return { ...step, palettes };
    })
  );
}

export async function gradeBookCandidate(
  input: Uint8Array,
  recipe: BookGradeStep[],
  references: ReadonlyMap<number, Uint8Array>
) {
  let bytes = input;
  for (const step of recipe) {
    if (step.algorithm === "book-palette-continuity-v1") {
      if (!step.palettes?.length) throw Error("原单调色色样尚未读取。");
      bytes = await gradeToBookPalettes(
        step.palettes.map(p => ({ tones: p.tones, accent: p.accent })),
        bytes
      );
      continue;
    }
    const ref = references.get(step.refs[0]);
    if (!ref) throw Error("缺少原单调色步骤需要的参考图。");
    switch (step.algorithm) {
      case "luminance-hsl-v1":
        bytes = (
          await gradeImageLuminance(
            ref,
            bytes,
            [step.strength ?? "mid"],
            step.wholeFrame ? "whole-frame" : "highlights"
          )
        )[0].png;
        break;
      case "book-tone-lut-v1":
        bytes = await matchBookImageTone(ref, bytes);
        break;
      case "shot-continuity-curves-v1":
        bytes = await matchShotContinuity(ref, bytes);
        break;
      case "lab-banded-mkl-v1":
        bytes = (await transferImageColor(ref, bytes)).png;
        break;
    }
  }
  return bytes;
}

export async function applyBookGrades(
  owner: Owner,
  taskId: string,
  steps: BookGradeStep[],
  candidates: ImageGenCandidate[]
) {
  if (!steps.length) return candidates;
  const recipe = await prepareBookGrades(owner, steps);
  const references = new Map<number, Uint8Array>();
  for (const step of recipe) {
    if (
      step.algorithm !== "book-palette-continuity-v1" &&
      !references.has(step.refs[0])
    )
      references.set(step.refs[0], await referenceBytes(owner, step.refs[0]));
  }
  const result: ImageGenCandidate[] = [];
  for (const candidate of candidates) {
    const source =
      (await readOwnedImageBytes(candidate.imageUrl, owner.userId)) ??
      (await imageBytesForAsset(candidate.imageUrl));
    const bytes = await gradeBookCandidate(source.bytes, recipe, references);
    const key = createHash("sha256").update(taskId).update(bytes).digest("hex");
    const saved = await storeImageBytes(bytes, "image/png", {
      storageKey: "generated/book-grade-" + key + ".png",
    });
    if (!saved.imageUrl) throw Error("本轮调色图未保存，可按原回执恢复。");
    result.push({ ...candidate, imageUrl: saved.imageUrl, imageKey: saved.imageKey });
  }
  return result;
}
