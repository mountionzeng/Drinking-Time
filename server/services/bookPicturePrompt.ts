import { bindBookFrame, frameActionGuidance, frameSetting } from "../../shared/bookFrameBlocking";
import { storyCharactersForBook } from "../../shared/bookCharacters";
import { stillVisualDescription } from "../../shared/stillVisualDescription";
import { storyEmotion } from "./creationEmotion";
import type { RenderContext } from "./renderGate";
import { withMidjourneyNegativeTerms } from "./render/adapters/midjourney302";
import { withBookFrameParameters, type BookFrameParameters } from "../../shared/bookFrameParameters";

type StoryImage = NonNullable<RenderContext["storyImage"]>;
type PictureBasis = {
  exposure?:StoryImage["exposure"];
  aspectRatio: string;
  shotNo?: number;
  stableShotId?: string;
  confirmedCast?: string[];
  placementPicture?: string;
  sceneFacts?: string;
  continuityText?: string;
  matchUses?: string[];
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
  const matchUses=basis.matchUses?.map(use=>`匹配的内容参考：${use}。`).join("\n");
  const source = [picture, basis.continuityText, matchUses, layout ? layout.prompt : frameActionGuidance(picture)].filter(Boolean).join("\n");
  const staging = setting ? "" : canonicalPictureNames([!basis.separatePicture && !layout && (basis.sceneFacts || memory.staging), reference].filter(Boolean).join("\n"), body);
  return {
    prompt: picture, outputPurpose: "story-frame",
    creationEmotion: storyEmotion(body, {chapterId: String(chapterId), shotId: basis.stableShotId || undefined}),
    storyImage: { body, memory: {...memory, staging: ""}, source, staging, exposure:basis.exposure, compact:true, descriptionFirst:true,
      shot:{shotNo:basis.shotNo, shotId:basis.stableShotId || undefined}, aspectRatio:basis.aspectRatio,
      confirmedCast:basis.confirmedCast, useShotSource },
  };
}

export function bookMjFramePrompt(prompt: string, sourceImage: boolean, monochrome = false, artNegatives: readonly string[] = [], frameNegatives: readonly string[] = [], frameParameters?:BookFrameParameters, approvedArt?:string, adjustment?:string) {
  if (!sourceImage && approvedArt) {
    const art = approvedArt.replace(/https?:\/\/\S+|--[a-z][\w-]*(?:\s+(?!--)\S+)?/giu,"").trim();
    if (art && !prompt.includes(art)) {
      const flag = prompt.search(/(?:^|\s)--[a-z]/iu);
      const end = flag < 0 ? prompt.length : flag;
      prompt = prompt.slice(0,end) + "\n已确认的美术设定（本张原文明确改动的项目按本张）：\n" + art + prompt.slice(end);
    }
  }
  if (!sourceImage && adjustment && !prompt.includes(adjustment)) prompt = "本轮指定修改：" + adjustment + "\n" + prompt;
  const terms = sourceImage ? [] : ["text", "lettering", "typography", "captions", "borders", "frames", ...frameNegatives];
  if (sourceImage ? /黑白|灰阶|单色|\b(?:black.and.white|grayscale|monochrome)\b/iu.test(prompt) : monochrome)
    terms.push("color");
  // Only apply this medium constraint when the current shot inherits it from its art recipe.
  if (artNegatives.some(term => /^(?:摄影写实|写实摄影|照片写实|photography|photorealism|photorealistic)$/iu.test(term.trim())))
    terms.push("photography", "photorealism");
  const result=terms.length ? withMidjourneyNegativeTerms(prompt, terms) : prompt;
  return frameParameters && !sourceImage ? withBookFrameParameters(result,frameParameters) : result;
}
