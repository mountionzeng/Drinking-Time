import type { BookFrameComposition } from "./bookFrameComposition";
import type { ImageAsset } from "./imageAsset";
import type { BookModuleImageTask } from "./bookModuleImageTask";

/** Native Midjourney units. The amount of stylistic variation is independent of story facts. */
export type BookFrameParameters = {
  stylize?: number;
  chaos?: number;
  raw?: boolean;
  seed?: number;
  weird?: number;
  stop?: number;
  tile?: boolean;
  styleWeight?: number;
  characterWeight?: number;
  imageWeight?: number;
  sourceImageId?: number;
};
type Recorded = Omit<BookFrameParameters,"sourceImageId">;

export function recordedBookFrameParameters(
  prompt: string
): Recorded | undefined {
  const read = (pattern: RegExp, limit: number) => {
    const value = pattern.exec(prompt)?.[1];
    return value !== undefined && Number(value) <= limit
      ? Number(value)
      : undefined;
  };
  const stylize = read(/(?:^|\s)--(?:stylize|s)\s+(\d{1,4})(?=\s|$)/iu, 1000);
  const chaos = read(/(?:^|\s)--(?:chaos|c)\s+(\d{1,3})(?=\s|$)/iu, 100);
  const raw = /(?:^|\s)--(?:raw|style\s+raw)(?=\s|$)/iu.test(prompt);
  const values: Recorded = {};
  if (stylize !== undefined) values.stylize = stylize;
  if (chaos !== undefined) values.chaos = chaos;
  if (raw) values.raw = true;
  if (/(?:^|\s)--tile(?=\s|$)/iu.test(prompt)) values.tile = true;
  for (const [key, pattern, max] of [
    ["seed", /(?:^|\s)--seed\s+(\d{1,10})(?=\s|$)/iu, 4294967295],
    ["weird", /(?:^|\s)--(?:weird|w)\s+(\d{1,4})(?=\s|$)/iu, 3000],
    ["stop", /(?:^|\s)--stop\s+(\d{1,3})(?=\s|$)/iu, 100],
    ["styleWeight", /(?:^|\s)--sw\s+(\d{1,4})(?=\s|$)/iu, 1000],
    ["characterWeight", /(?:^|\s)--ow\s+(\d{1,4})(?=\s|$)/iu, 1000],
    ["imageWeight", /(?:^|\s)--iw\s+(\d+(?:\.\d+)?)(?=\s|$)/iu, 3],
  ] as const) {
    const value = read(pattern, max);
    if (value !== undefined && (key !== "stop" || value >= 10)) values[key] = value;
  }
  return Object.keys(values).length ? values : undefined;
}

/** A local grade changes pixels, but its parent still identifies the actual generation receipt. */
export function adoptedBookFrameParameters(
  examples: readonly { imageId: number; chapterId: number }[],
  images: readonly Pick<
    ImageAsset,
    "id" | "parentImageId" | "prompt" | "generationType"
  >[],
  receipts: readonly Pick<
    BookModuleImageTask,
    "status" | "chapterId" | "candidates" | "mjRecipe"
  >[]
) {
  const byId = new Map(images.map(image => [image.id, image]));
  for (const example of examples) {
    let image = byId.get(example.imageId);
    while (image) {
      const id = image.id;
      const receipt = receipts.find(
        task =>
          task.chapterId === example.chapterId &&
          task.status === "succeeded" &&
          task.mjRecipe &&
          task.candidates.some(candidate => candidate.imageId === id)
      )?.mjRecipe;
      const values =
        receipt?.frameParameters ??
        recordedBookFrameParameters(receipt?.prompt ?? "") ??
        recordedBookFrameParameters(image.prompt ?? "");
      if (values) return { id: example.imageId, values };
      if (
        image.generationType !== "inpaint" ||
        !/^本地(?:调色|只调亮度)/u.test(image.prompt ?? "") ||
        !image.parentImageId ||
        image.parentImageId >= id
      )
        break;
      image = byId.get(image.parentImageId);
    }
  }
}

export function bookFrameParameters(
  plan: BookFrameComposition | undefined,
  prior?: { id: number; values: Recorded },
  hasAdoptedArt = false
): BookFrameParameters {
  if (prior) return {...prior.values, sourceImageId: prior.id};
  const precise = Boolean(
    plan && ["descent", "contact", "reaction", "detail"].includes(plan.coverage)
  );
  return {
    stylize: precise || hasAdoptedArt ? 35 : 85,
    chaos: precise ? 0 : hasAdoptedArt ? 2 : 5,
    raw: precise,
  };
}

export function withBookFrameParameters(
  prompt: string,
  parameters: BookFrameParameters
) {
  // Strip aliases before emitting the resolved values once, keeping image references and canvas settings separate.
  const cleaned = prompt
    .replace(
      /(?:^|\s)--(?:stylize|s|chaos|c|seed|weird|w|stop|sw|ow|iw)\s+\d+(?:\.\d+)?(?=\s|$)|(?:^|\s)--(?:tile|raw|style\s+raw)(?=\s|$)/giu,
      ""
    )
    .trim();
  return [
    cleaned,
    parameters.raw && "--raw",
    parameters.stylize !== undefined && "--stylize " + parameters.stylize,
    parameters.chaos !== undefined && "--chaos " + parameters.chaos,
    parameters.seed !== undefined && "--seed " + parameters.seed,
    parameters.weird !== undefined && "--weird " + parameters.weird,
    parameters.stop !== undefined && "--stop " + parameters.stop,
    parameters.tile && "--tile",
  ]
    .filter(Boolean)
    .join(" ");
}
