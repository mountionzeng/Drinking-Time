import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { inspectStartEndFrameMetadata, type StartEndFrameMetadata, type StartEndFrameWarning } from "../../shared/startEndFrameConsistency";
import { localImagePathForUrl } from "./imageAssets";

type Frame = StartEndFrameMetadata & { imageUrl: string; createdAt?: string };
const SIZE = 64;

async function readPixels(imageUrl: string) {
  try {
    const file = localImagePathForUrl(imageUrl);
    const data = file ? await readFile(file) : /^data:image\/(?:png|jpeg|webp);base64,([a-z0-9+/=]+)$/i.exec(imageUrl)?.[1];
    if (!data) return null;
    return await sharp(typeof data === "string" ? Buffer.from(data, "base64") : data, { limitInputPixels: 24_000_000 })
      .rotate().resize(SIZE, SIZE, { fit: "fill" }).toColourspace("b-w").removeAlpha().raw().toBuffer();
  } catch {
    return null;
  }
}

export async function startEndFramePreflight(first: Frame, last: Frame, assets: readonly Frame[]): Promise<StartEndFrameWarning | null> {
  const metadata = inspectStartEndFrameMetadata(first, last, assets);
  if (metadata || first.id === last.id || first.imageUrl === last.imageUrl) return metadata;
  const [a, b] = await Promise.all([readPixels(first.imageUrl), readPixels(last.imageUrl)]);
  if (!a || !b || a.length !== SIZE ** 2 || b.length !== SIZE ** 2) return null;
  let upperMatches = 0;
  let upperEdges = 0;
  let lowerChanges = 0;
  for (let y = 1; y < SIZE; y++) {
    for (let x = 1; x < SIZE; x++) {
      const i = y * SIZE + x;
      const edge = (p: Buffer) => Math.abs(p[i] - p[i - 1]) + Math.abs(p[i] - p[i - SIZE]);
      const aEdge = edge(a);
      const bEdge = edge(b);
      if (y < 30 && Math.max(aEdge, bEdge) >= 24) {
        upperEdges++;
        if (Math.min(aEdge, bEdge) >= 16 && Math.abs(aEdge - bEdge) <= 20) upperMatches++;
      }
      if (y >= 35 && Math.abs(aEdge - bEdge) >= 28 && Math.abs(a[i] - b[i]) >= 24) lowerChanges++;
    }
  }
  if (upperEdges < 80 || upperMatches / upperEdges < 0.88 || lowerChanges / (29 * 63) < 0.18) return null;
  const suggested = (first.createdAt ?? "") > (last.createdAt ?? "") ? first : (first.createdAt ?? "") < (last.createdAt ?? "") ? last : first.id > last.id ? first : last;
  return { risk: "high-risk-static-mutation", suggestedImageId: suggested.id };
}

export const frameRiskMessage = (warning: StartEndFrameWarning) =>
  `首尾帧可能是同一机位改图前后，直接渲染容易变形。建议只用 #${warning.suggestedImageId} 运镜，或基于它补一张同场景机位。`;
