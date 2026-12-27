import type { SceneAnalysis } from "../../shared/sceneAnalysis";
import { confirmedShotScene } from "../../shared/shotSceneDirection";

export type StoryCharacter = {
  name: string;
  role: string;
  oneLiner: string;
  confirmed?: boolean;
  hasVisualRef?: boolean;
  portraitImageId?: number;
  matchedInShot?: boolean;
  fixedFactsSummary?: string;
};

export type StoryWorldContinuity = {
  characters: StoryCharacter[];
  eraAndSetting: string[];
  historicalEra: boolean;
  charactersOverridden: boolean;
  sceneOverridden: boolean;
};

const SCENE_OVERRIDE_RE =
  /换(?:个|成)?(?:场景|背景|地点|年代)|另(?:一个|外一个)(?:场景|地方|年代)|全新场景|切换到(?:现代|室内|海边)|现代(?:都市|城市|街景|办公室|教室|卧室|咖啡馆|地铁|高铁|机场)|写字楼|赛博朋克|科幻太空|外太空/u;

const CHARACTER_OVERRIDE_RE =
  /换(?:个|成)?(?:人|人物|主角|角色)|另(?:一个|外一个)(?:人|人物|角色)|新(?:人物|角色)|无关路人|陌生(?:人|男子|女子|女孩|少年|白领|路人|老人|小孩)|现代.{0,8}(?:女孩|少年|白领|路人|上班族|青年)/u;

const HISTORICAL_ERA_RE =
  /1[0-9]{3}年|民国|抗战|战争年代|古代|古装|清代|明代|唐代|宋代|近代/u;

const SETTING_KEYWORD_RE =
  /(?:1[0-9]{3}年[^\s，,。；;、]{0,10}|(?:西北|东北|西南|东南|城|西|东|南|北)?(?:城墙|城头|城垛|城角|城门|炮楼|县城|古镇|山村|巷子|街道|院子|森林|港口|城防|墙头|墙脚))/gu;

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function visualAssetCharacterFacts(body: Record<string, unknown>): Map<string, string> {
  const map = new Map<string, string>();
  const assets = record(body.visualAssets).assets;
  if (!Array.isArray(assets)) return map;
  for (const raw of assets) {
    const asset = record(raw);
    if (asset.kind !== "character") continue;
    const name = clean(asset.name);
    if (!name) continue;
    const versions = Array.isArray(asset.versions) ? asset.versions.map(record) : [];
    const latest =
      versions.findLast(v => v.status === "locked") ??
      versions[versions.length - 1];
    if (!latest) continue;
    const ff = record(latest.fixedFacts);
    const parts = [
      clean(ff.face),
      clean(ff.hair),
      clean(ff.outfit),
      Array.isArray(ff.accessories)
        ? ff.accessories.map(clean).filter(Boolean).join("、")
        : "",
    ].filter(Boolean);
    if (parts.length > 0) map.set(name, parts.join("；"));
  }
  return map;
}

function visualAssetSceneFacts(body: Record<string, unknown>): string[] {
  const out: string[] = [];
  const assets = record(body.visualAssets).assets;
  if (!Array.isArray(assets)) return out;
  for (const raw of assets) {
    const asset = record(raw);
    if (asset.kind !== "scene") continue;
    const name = clean(asset.name);
    const versions = Array.isArray(asset.versions) ? asset.versions.map(record) : [];
    const latest =
      versions.findLast(v => v.status === "locked") ??
      versions[versions.length - 1];
    const ff = record(latest?.fixedFacts);
    const parts = [
      name,
      clean(ff.architecture),
      clean(ff.layout),
      clean(ff.palette),
      clean(ff.props),
    ].filter(Boolean);
    if (parts.length > 0) out.push(parts.join("，"));
  }
  return out;
}

function positiveImageId(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function visualAssetCharacterPortraits(body: Record<string, unknown>): Map<string, number> {
  const map = new Map<string, number>();
  const assets = record(body.visualAssets).assets;
  if (!Array.isArray(assets)) return map;
  for (const raw of assets) {
    const asset = record(raw);
    if (asset.kind !== "character") continue;
    const name = clean(asset.name);
    if (!name) continue;
    const versions = Array.isArray(asset.versions) ? asset.versions.map(record) : [];
    const pickIdentityId = (v: Record<string, unknown> | undefined): number | undefined => {
      if (!v || !Array.isArray(v.references)) return undefined;
      const hit = v.references
        .map(record)
        .find(r => r.role === "character-identity" && positiveImageId(r.imageId));
      return hit ? positiveImageId(hit.imageId) : undefined;
    };
    const portraitId =
      pickIdentityId(versions.find(v => clean(v.id) && v.id === asset.portraitVersionId)) ??
      pickIdentityId(versions.findLast(v => v.status === "locked")) ??
      pickIdentityId(versions.findLast(v => pickIdentityId(v) !== undefined));
    if (portraitId) map.set(name, portraitId);
  }
  return map;
}

const PORTRAIT_META_LINE_RE =
  /^(?:创作另一位人物|单人定妆|图\d+提供|单幅静帧|Hand-drawn|暖色墨线插画|手绘墨线|橙暖光|纸上墨线|--ar\b)/iu;

export function extractPortraitVisualSummary(prompt: string | null | undefined): string {
  const lines = clean(prompt)
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (PORTRAIT_META_LINE_RE.test(line)) continue;
    const cleaned = line
      .replace(/\s*--[a-z]+\s+\S+/gi, "")
      .replace(/^[^，,]{1,8}[，,]\s*19\d{2}年.*$/u, "")
      .trim();
    if (!cleaned || cleaned.length < 4) continue;
    return cleaned.length <= 120 ? cleaned : `${cleaned.slice(0, 117).trim()}...`;
  }
  return "";
}

function storyCharacters(
  body: unknown,
  limit = 8,
  portraitDescriptions?: Record<number, string>
): StoryCharacter[] {
  const obj = record(body);
  const assetFacts = visualAssetCharacterFacts(obj);
  const assetPortraits = visualAssetCharacterPortraits(obj);
  const rawList = Array.isArray(obj.characters) ? obj.characters : [];
  const merged: StoryCharacter[] = [];
  const seenNames = new Set<string>();

  const resolveFacts = (
    name: string,
    oneLiner: string,
    portraitImageId?: number
  ): string | undefined => {
    const existing = assetFacts.get(name);
    if (existing) return existing;
    if (!oneLiner && portraitImageId && portraitDescriptions?.[portraitImageId]) {
      const extracted = extractPortraitVisualSummary(portraitDescriptions[portraitImageId]);
      if (extracted) return extracted;
    }
    return undefined;
  };

  for (const raw of rawList) {
    const character = record(raw);
    const name = clean(character.name);
    const role = clean(character.role);
    const oneLiner = clean(character.oneLiner);
    const outfitRefId = positiveImageId(record(character.outfitReference).imageId);
    const identityRefId = positiveImageId(character.identityImageId);
    const portraitImageId = assetPortraits.get(name) ?? outfitRefId ?? identityRefId;
    const fixedFactsSummary = resolveFacts(name, oneLiner, portraitImageId);
    if (!name && !oneLiner && !fixedFactsSummary && !portraitImageId) continue;
    const key = name || oneLiner;
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    merged.push({
      name: name || "recurring character",
      role,
      oneLiner,
      confirmed: Boolean(character.confirmedAt),
      hasVisualRef: Boolean(portraitImageId),
      ...(portraitImageId ? { portraitImageId } : {}),
      ...(fixedFactsSummary ? { fixedFactsSummary } : {}),
    });
  }

  const assetNames = new Set<string>([...assetFacts.keys(), ...assetPortraits.keys()]);
  for (const name of assetNames) {
    if (seenNames.has(name)) continue;
    seenNames.add(name);
    const portraitImageId = assetPortraits.get(name);
    const fixedFactsSummary = resolveFacts(name, "", portraitImageId);
    merged.push({
      name,
      role: "",
      oneLiner: "",
      confirmed: Boolean(assetFacts.has(name)),
      hasVisualRef: Boolean(portraitImageId),
      ...(portraitImageId ? { portraitImageId } : {}),
      ...(fixedFactsSummary ? { fixedFactsSummary } : {}),
    });
  }

  merged.sort((a, b) => {
    const score = (c: StoryCharacter) =>
      (c.hasVisualRef ? 8 : 0) +
      (c.confirmed ? 4 : 0) +
      (c.fixedFactsSummary ? 4 : 0) +
      (c.oneLiner ? 2 : 0) +
      (c.role ? 1 : 0);
    return score(b) - score(a);
  });

  return merged.slice(0, limit);
}

export function collectStoryCharacterPortraitIds(body: unknown, limit = 6): number[] {
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const character of storyCharacters(body, 8)) {
    const id = character.portraitImageId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= limit) break;
  }
  return ids;
}

function characterMatchesText(character: StoryCharacter, text: string): boolean {
  if (!text) return false;
  if (character.name && character.name !== "recurring character" && text.includes(character.name)) {
    return true;
  }
  if (/守军|敌军|敌人/.test(text) && /伪军|守军|伪警备/.test(`${character.name}${character.role}`)) {
    return true;
  }
  if (/士兵|战士|我军|部队|勇士/.test(text) && /战士|队员|新二团/.test(`${character.name}${character.role}`)) {
    return true;
  }
  return false;
}

function characterLine(character: StoryCharacter): string {
  const role = character.role ? `, ${character.role}` : "";
  const noteParts = [character.oneLiner, character.fixedFactsSummary].filter(Boolean);
  const note = noteParts.length > 0 ? `: ${noteParts.join("；")}` : "";
  return `${character.name}${role}${note}`;
}

function compactCharacterVisual(character: StoryCharacter): string {
  const visual = character.fixedFactsSummary || character.oneLiner || character.role;
  if (!visual) return character.name;
  const cleaned = visual
    .replace(/^共用装束[：:]\s*/u, "")
    .replace(/\s+/g, " ")
    .trim();
  return `${character.name} (${cleaned})`;
}

export function resolveStoryWorldContinuity(params: {
  body: unknown;
  shot?: Record<string, unknown>;
  shotNo?: number;
  promptText?: string;
  explicitInstruction?: string;
  portraitDescriptions?: Record<number, string>;
  strictUserMentionsOnly?: boolean;
}): StoryWorldContinuity {
  const body = record(params.body);
  const shot = params.shot ?? {};
  const userText = [params.explicitInstruction, params.promptText]
    .map(clean)
    .filter(Boolean)
    .join("\n");
  const currentText = params.strictUserMentionsOnly
    ? userText
    : [
        params.explicitInstruction,
        params.promptText,
        shot.subject,
        shot.scriptText,
        shot.dialogue,
        shot.action,
        shot.location,
        shot.sceneReference,
      ]
        .map(clean)
        .filter(Boolean)
        .join("\n");

  const sceneOverridden = SCENE_OVERRIDE_RE.test(userText);
  const charactersOverridden = CHARACTER_OVERRIDE_RE.test(userText);

  const allCharacters = storyCharacters(body, 8, params.portraitDescriptions);
  let characters: StoryCharacter[] = [];
  if (!charactersOverridden && allCharacters.length > 0) {
    const matched = allCharacters
      .filter(c => characterMatchesText(c, currentText))
      .map(c => ({ ...c, matchedInShot: true }));
    if (params.strictUserMentionsOnly) {
      characters = matched;
    } else {
      const confirmedWithLook = allCharacters.filter(
        c => c.hasVisualRef || c.fixedFactsSummary || (c.confirmed && c.oneLiner)
      );
      const merged: StoryCharacter[] = [];
      const seen = new Set<string>();
      const maxChars = Math.max(4, Math.min(5, matched.length + 1));
      for (const c of [...matched, ...confirmedWithLook, ...allCharacters]) {
        if (seen.has(c.name)) continue;
        seen.add(c.name);
        merged.push(c);
        if (merged.length >= maxChars) break;
      }
      characters = merged;
    }
  }

  const settingTokens = new Set<string>();
  const addSetting = (val: unknown) => {
    const s = clean(val);
    if (s) settingTokens.add(s);
  };

  if (!sceneOverridden && !params.strictUserMentionsOnly) {
    addSetting(shot.location);
    addSetting(shot.sceneReference);
    if (Object.keys(shot).length > 0) {
      addSetting(confirmedShotScene(body, shot));
    }
    for (const sceneFact of visualAssetSceneFacts(body)) {
      addSetting(sceneFact);
    }
    for (const c of allCharacters) {
      const eraMatch = c.role.match(/^([^，,。；;]{2,16})[，,]/u);
      if (eraMatch && eraMatch[1] && HISTORICAL_ERA_RE.test(eraMatch[1])) {
        settingTokens.add(eraMatch[1].trim());
      } else if (HISTORICAL_ERA_RE.test(c.role)) {
        const snippet = c.role.slice(0, 20).trim();
        if (snippet) settingTokens.add(snippet);
      }
    }

    const shots = Array.isArray(body.shots) ? body.shots.map(record) : [];
    const targetNo =
      typeof params.shotNo === "number" && params.shotNo > 0
        ? params.shotNo
        : typeof shot.shotNo === "number"
          ? shot.shotNo
          : undefined;
    const neighborShots = targetNo
      ? shots.filter(s => {
          const n = Number(s.shotNo);
          return Number.isFinite(n) && [targetNo - 2, targetNo - 1, targetNo + 1].includes(n);
        })
      : shots.slice(0, 3);
    for (const nShot of neighborShots) {
      addSetting(nShot.location);
      addSetting(nShot.sceneReference);
      addSetting(confirmedShotScene(body, nShot));
    }

    const settingScanText = [
      currentText,
      ...neighborShots.flatMap(s => [clean(s.subject), clean(s.scriptText), clean(s.dialogue)]),
    ]
      .filter(Boolean)
      .join(" ");
    for (const match of settingScanText.matchAll(SETTING_KEYWORD_RE)) {
      const token = (match[0] ?? "").trim();
      if (token.length >= 2) settingTokens.add(token);
      if (settingTokens.size >= 8) break;
    }
  }

  const eraAndSetting = params.strictUserMentionsOnly
    ? []
    : Array.from(settingTokens).slice(0, 6);
  const historicalEra =
    !params.strictUserMentionsOnly &&
    !sceneOverridden &&
    (eraAndSetting.some(t => HISTORICAL_ERA_RE.test(t)) ||
      allCharacters.some(c => HISTORICAL_ERA_RE.test(c.role)));

  return {
    characters,
    eraAndSetting,
    historicalEra,
    charactersOverridden,
    sceneOverridden,
  };
}

export function formatStoryWorldContinuityBlock(
  continuity: StoryWorldContinuity,
  style: "instruction" | "midjourney"
): string {
  const hasSetting = !continuity.sceneOverridden && continuity.eraAndSetting.length > 0;
  const hasChars = !continuity.charactersOverridden && continuity.characters.length > 0;
  if (!hasSetting && !hasChars) return "";

  if (style === "midjourney") {
    const parts: string[] = [];
    if (hasSetting) parts.push(continuity.eraAndSetting.join(", "));
    if (hasChars) {
      parts.push(continuity.characters.slice(0, 3).map(compactCharacterVisual).join(", "));
    }
    const text = parts.join(", ").replace(/\s+/g, " ").trim();
    return text.length <= 260 ? text : `${text.slice(0, 257).trim()}...`;
  }

  const lines = ["【全片人物与场景默认继承（未明确切换新人物/新场景时必须沿用）】"];
  if (hasSetting) {
    lines.push(`时代与场景基准：${continuity.eraAndSetting.join("；")}`);
  }
  if (hasChars) {
    lines.push(`人物与装束规范：${continuity.characters.map(characterLine).join("；")}`);
    if (continuity.characters.length >= 2) {
      lines.push(
        "角色身份与空间分区定位：画面同时出现多个阵营或角色时，必须按各自所在空间区域分别套用对应角色的服装与帽型，严禁把一方军装/帽型混穿到另一方身上。"
      );
    }
  }
  lines.push(
    "Keep established period architecture, costumes, and recurring character identities from earlier shots unless explicitly replaced."
  );
  return lines.join("\n");
}

export function midjourneyEraNegativeTerms(continuity: StoryWorldContinuity): string[] {
  if (!continuity.historicalEra || continuity.sceneOverridden) return [];
  return [
    "modern clothing",
    "contemporary buildings",
    "sci-fi",
    "cyborg",
    "futuristic armor",
  ];
}

export function buildCharacterContinuityBlock(params: {
  body: unknown;
  hasCharacterReference?: boolean;
  sceneAnalysis?: SceneAnalysis;
}): string {
  const characters = storyCharacters(params.body, 6);
  if (!params.hasCharacterReference && characters.length === 0) return "";

  const lines = [
    "Character continuity across all generated shots:",
    "Keep the same recurring human identity whenever the story's main person appears.",
    "Preserve face shape, apparent age, hairstyle, hair color, outfit silhouette, and signature accessories from shot to shot; only change pose, expression, camera angle, and lighting.",
  ];

  if (params.hasCharacterReference) {
    lines.push(
      "Use the story character reference image as the source of truth for face, hair, clothing silhouette, and overall identity."
    );
  }

  if (characters.length > 0) {
    lines.push(`Character bible: ${characters.map(characterLine).join(" | ")}`);
  }

  if (params.sceneAnalysis?.needsCharacterAnchor === false) {
    lines.push(
      "If this shot is an empty, object-only, or location-only shot, do not introduce the recurring person unless the prompt explicitly asks for them."
    );
  } else {
    lines.push(
      "If the prompt mentions the protagonist, main character, user, candidate, or a recurring person, treat them as this same character."
    );
  }

  return lines.join("\n");
}

export function withCharacterContinuityPrompt(
  prompt: string,
  body: unknown,
  options: {
    hasCharacterReference?: boolean;
    sceneAnalysis?: SceneAnalysis;
  } = {}
): string {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt || cleanPrompt.includes("Character continuity across all generated shots:")) {
    return cleanPrompt;
  }
  const block = buildCharacterContinuityBlock({
    body,
    hasCharacterReference: options.hasCharacterReference,
    sceneAnalysis: options.sceneAnalysis,
  });
  return block ? `${cleanPrompt}\n${block}` : cleanPrompt;
}
