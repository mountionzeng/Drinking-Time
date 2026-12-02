import { bindBookFrame, frameActionGuidance, frameSetting } from "../../shared/bookFrameBlocking";
import { storyCharactersForBook } from "../../shared/bookCharacters";
import { stillVisualDescription } from "../../shared/stillVisualDescription";
import { storyEmotion } from "./creationEmotion";
import type { RenderContext } from "./renderGate";

type StoryImage = NonNullable<RenderContext["storyImage"]>;
type PictureBasis = {
  aspectRatio: string;
  shotNo?: number;
  stableShotId?: string;
  confirmedCast?: string[];
  placementPicture?: string;
  sceneFacts?: string;
  separatePicture?: boolean;
};

function canonicalPictureNames(text: string, body: StoryImage["body"]) {
  const names = new Map<string, string>();
  for (const person of storyCharactersForBook(body.characters)) {
    names.set(person.name, person.name);
    for (const alias of person.aliases ?? []) {
      if (!names.has(alias)) names.set(alias, person.name);
    }
  }
  if (![...names].some(([name, canonical]) => name !== canonical)) return text;
  const alternatives = [...names.keys()].sort((a, b) => b.length - a.length).map(name => {
    const literal = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return /^[a-z0-9]/i.test(name) ? `(?<![a-z0-9])${literal}(?![a-z0-9])` : literal;
  });
  return text.replace(new RegExp(alternatives.join("|"), "gu"), name => names.get(name) ?? name);
}

/** Both the read-only prompt link and the order use the same shot and story memory. */
export function bookPicturePromptContext(body: StoryImage["body"], memory: StoryImage["memory"],
  basis: PictureBasis, chapterId: number, description: string, reference?: string, useShotSource = false): RenderContext {
  const picture = canonicalPictureNames(stillVisualDescription(description), body);
  const setting = frameSetting(picture);
  const layout = bindBookFrame(picture) ?? (!setting && basis.placementPicture && bindBookFrame(canonicalPictureNames(basis.placementPicture, body)));
  const source = [picture, layout ? layout.prompt : frameActionGuidance(picture)].filter(Boolean).join("\n");
  const staging = setting ? "" : canonicalPictureNames([!basis.separatePicture && !layout && (basis.sceneFacts || memory.staging), reference].filter(Boolean).join("\n"), body);
  return {
    prompt: picture, outputPurpose: "story-frame",
    creationEmotion: storyEmotion(body, {chapterId: String(chapterId), shotId: basis.stableShotId || undefined}),
    storyImage: { body, memory: {...memory, staging: ""}, source, staging, compact:true, descriptionFirst:true,
      shot:{shotNo:basis.shotNo, shotId:basis.stableShotId || undefined}, aspectRatio:basis.aspectRatio,
      confirmedCast:basis.confirmedCast, useShotSource },
  };
}

export function bookMjFramePrompt(prompt: string, sourceImage: boolean, monochrome = false) {
  if (sourceImage) return /黑白|灰阶|单色|\b(?:black.and.white|grayscale|monochrome)\b/iu.test(prompt) ? prompt + " --no color" : prompt;
  return prompt + " --no text, lettering, typography, captions, borders, frames" + (monochrome ? ", color" : "");
}
