import { shotDirections, shotMediaDirections } from "./bookShotDocument";
import { readShotField } from "./bookShotFormat";

const ASSET_REF_RE = /\/api\/[\w./-]+/i;
const PLACEHOLDER_TEXTS = new Set([
  "新增镜头",
  "补充镜头",
  "未标",
  "手动添加，等待补充。",
  "手动添加的承接镜头。",
  "承接上一镜，等待补充画面任务。",
  "手动添加，等待补充导演理由。",
]);

function isPlaceholder(value: unknown): boolean {
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  return !trimmed || PLACEHOLDER_TEXTS.has(trimmed);
}

/** True when at least one non-empty line carries a canonical storyboard field label. */
export function isStructuredScriptText(scriptText: string): boolean {
  if (!scriptText.trim()) return false;
  return scriptText.split(/\r?\n/).some(line => Boolean(readShotField(line)));
}

/** Strip leading label prefix (e.g. `音效：`) while keeping optional `｜timing` note if any. */
function normalizeLabelledLine(line: string, fallbackPrefix: string): string {
  const trimmed = line.trim();
  if (!trimmed) return "";
  return readShotField(trimmed) ? trimmed : `${fallbackPrefix}${trimmed}`;
}

/**
 * Merge newly authored text-only `音效` / `音乐` lines onto an existing shot `sound`
 * string while preserving audio asset links (`有声书：... /api/...`, `音乐：... /api/...`)
 * and timing cues (`台词｜...`).
 */
export function mergeShotSoundText(
  existingSound: string,
  nextSfxOrMusicLines: readonly string[]
): string {
  const incoming = nextSfxOrMusicLines
    .map(line => line.trim())
    .filter(line => line && !ASSET_REF_RE.test(line));
  const incomingKinds = new Set<"sound" | "music">();
  for (const line of incoming) {
    const field = readShotField(line);
    if (field?.kind === "music") incomingKinds.add("music");
    else incomingKinds.add("sound");
  }

  const preserved: string[] = [];
  for (const raw of existingSound.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (ASSET_REF_RE.test(line)) {
      preserved.push(line);
      continue;
    }
    const field = readShotField(line);
    if (field?.kind === "sound" && incomingKinds.has("sound")) continue;
    if (field?.kind === "music" && incomingKinds.has("music")) continue;
    if (!field && incomingKinds.has("sound") && !/^台词|^旁白|^对白/.test(line)) {
      continue;
    }
    preserved.push(line);
  }

  const normalizedIncoming = incoming.map(line =>
    normalizeLabelledLine(line, "音效：")
  );
  const result: string[] = [];
  const seen = new Set<string>();
  for (const line of [...normalizedIncoming, ...preserved]) {
    const key = line.replace(/\s+/g, " ").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  return result.join("\n");
}

function textOnlySoundLines(sound: string): string[] {
  return sound
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !ASSET_REF_RE.test(line))
    .filter(line => {
      const field = readShotField(line);
      return field?.kind === "sound" || (!field && !/^台词|^旁白|^对白/.test(line));
    })
    .map(line => {
      const field = readShotField(line);
      return field?.kind === "sound" ? (field.inline || "").trim() : line;
    })
    .filter(Boolean);
}

/**
 * Produce clean storyboard-compatible text from shot fields. Audio asset URLs
 * are omitted so `scriptText` stays human-readable.
 */
export function buildStructuredShotScriptText(fields: {
  subject?: string;
  promptDraft?: string;
  videoPrompt?: string;
  dialogue?: string;
  sound?: string;
}): string {
  const lines: string[] = [];
  const title = fields.subject && !isPlaceholder(fields.subject) ? fields.subject.trim() : "";
  if (title) lines.push(title);

  const picture = fields.promptDraft?.trim() ?? "";
  if (picture) {
    lines.push(readShotField(picture) ? picture : `画面描述：${picture}`);
  }
  const motion = fields.videoPrompt?.trim() ?? "";
  if (motion) {
    lines.push(readShotField(motion) ? motion : `视频：${motion}`);
  }
  const dialogue = fields.dialogue?.trim() ?? "";
  if (dialogue) {
    lines.push(`台词：${dialogue}`);
  }
  const soundBody = fields.sound ? textOnlySoundLines(fields.sound).join("；") : "";
  if (soundBody) {
    lines.push(`音效：${soundBody}`);
  }
  return lines.join("\n");
}

const SECTION_PREFIX: Record<"picture" | "motion" | "sound" | "voice", string> = {
  picture: "画面描述：",
  motion: "视频：",
  sound: "音效：",
  voice: "台词：",
};

/**
 * Update or append one labelled section inside an already-structured `scriptText`
 * without disturbing unrelated sections or lines.
 */
export function updateStructuredScriptSection(
  scriptText: string,
  section: "picture" | "motion" | "sound" | "voice",
  nextValue: string
): string {
  const cleanValue = nextValue.trim();
  const formattedLine = cleanValue
    ? readShotField(cleanValue)?.kind === section
      ? cleanValue
      : `${SECTION_PREFIX[section]}${cleanValue}`
    : "";

  const lines = scriptText.split(/\r?\n/);
  const output: string[] = [];
  let inTarget = false;
  let replaced = false;

  for (const raw of lines) {
    const line = raw.trim();
    const field = line ? readShotField(line) : undefined;
    if (field) {
      if (field.kind === section) {
        inTarget = true;
        if (!replaced && formattedLine) {
          output.push(formattedLine);
          replaced = true;
        }
        continue;
      }
      inTarget = false;
      output.push(raw);
      continue;
    }
    if (inTarget) {
      // Skip continuation lines that belonged to the old section value.
      if (line && !/^!\[/.test(line) && !/^(?:#{1,6}\s|\*\*)/.test(line)) {
        continue;
      }
      inTarget = false;
    }
    output.push(raw);
  }

  if (!replaced && formattedLine) {
    output.push(formattedLine);
  }
  return output.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function extractDialogueFromStructuredScript(scriptText: string): string {
  const lines: string[] = [];
  let inVoice = false;
  for (const raw of scriptText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      inVoice = false;
      continue;
    }
    const field = readShotField(line);
    if (field) {
      if (field.kind === "voice") {
        inVoice = !field.inline;
        if (field.inline) lines.push(field.inline);
      } else {
        inVoice = false;
      }
      continue;
    }
    if (inVoice && !/^!\[/.test(line)) {
      lines.push(line);
    }
  }
  return lines.join("\n").trim();
}

function firstTitleLine(scriptText: string): string {
  const first = scriptText
    .split(/\r?\n/)
    .map(l => l.trim())
    .find(Boolean);
  if (!first || readShotField(first) || /^!\[/.test(first)) return "";
  return first.length <= 48 ? first : "";
}

/**
 * Derive coupled text-version and prompt-version updates for one shot patch.
 * Explicit caller keys in `patch` ALWAYS win and are never overwritten.
 */
export function deriveDualVersionShotPatch(
  beforeShot: Record<string, unknown>,
  patch: Record<string, string>
): Record<string, string> {
  const next: Record<string, string> = { ...patch };
  const has = (key: string) => Object.prototype.hasOwnProperty.call(patch, key);
  const str = (key: string) =>
    typeof beforeShot[key] === "string" ? String(beforeShot[key]) : "";

  if (has("scriptText")) {
    const nextScript = patch.scriptText;
    const beforeScript = str("scriptText");
    if (isStructuredScriptText(nextScript)) {
      const dirs = shotDirections(nextScript);
      const media = shotMediaDirections(dirs, "");
      const title = firstTitleLine(nextScript);
      const oldTitle = firstTitleLine(beforeScript);
      if (
        title &&
        !has("subject") &&
        (isPlaceholder(beforeShot.subject) || beforeShot.subject === oldTitle)
      ) {
        next.subject = title;
      }
      if (media.picture && !has("promptDraft")) {
        next.promptDraft = media.picture;
      }
      if (media.video && !has("videoPrompt")) {
        next.videoPrompt = media.video;
      }
      if (dirs.motion.length > 0 && !has("cameraMove")) {
        next.cameraMove = dirs.motion.join("\n");
      }
      if ((dirs.sound.length > 0 || dirs.music.length > 0) && !has("sound")) {
        next.sound = mergeShotSoundText(str("sound"), [...dirs.sound, ...dirs.music]);
      }
      const dialogue = extractDialogueFromStructuredScript(nextScript);
      if (dialogue && !has("dialogue")) {
        next.dialogue = dialogue;
      }
    } else if (nextScript.trim() && nextScript.trim() !== beforeScript.trim()) {
      if (!has("promptDraft")) {
        next.promptDraft = nextScript.trim();
      }
      const beforeVideo = str("videoPrompt").trim();
      if (
        !has("videoPrompt") &&
        (!beforeVideo || beforeVideo === beforeScript.trim() || beforeVideo === str("promptDraft").trim())
      ) {
        next.videoPrompt = nextScript.trim();
      }
    }
    return next;
  }

  // Case B: scriptText was NOT directly edited.
  if (
    !has("promptDraft") &&
    (has("subject") || has("action") || has("location") || has("timeLight")) &&
    isPlaceholder(beforeShot.promptDraft)
  ) {
    const parts = [
      next.subject ?? str("subject"),
      next.location ?? str("location"),
      next.timeLight ?? str("timeLight"),
      next.action ?? str("action"),
    ]
      .map(p => p.trim())
      .filter(p => p && !isPlaceholder(p));
    if (parts.length > 0) {
      next.promptDraft = parts.join("，");
    }
  }

  if (
    !has("videoPrompt") &&
    has("cameraMove") &&
    str("videoPrompt").trim() !== "" &&
    str("videoPrompt").trim() === str("cameraMove").trim()
  ) {
    next.videoPrompt = next.cameraMove;
  }

  const beforeScript = str("scriptText");
  if (isStructuredScriptText(beforeScript)) {
    let updatedScript = beforeScript;
    if (has("promptDraft")) {
      updatedScript = updateStructuredScriptSection(updatedScript, "picture", next.promptDraft);
    }
    if (has("videoPrompt")) {
      updatedScript = updateStructuredScriptSection(updatedScript, "motion", next.videoPrompt);
    }
    if (has("sound")) {
      const sfxBody = textOnlySoundLines(next.sound).join("；");
      updatedScript = updateStructuredScriptSection(updatedScript, "sound", sfxBody);
    }
    if (has("dialogue")) {
      updatedScript = updateStructuredScriptSection(updatedScript, "voice", next.dialogue);
    }
    if (updatedScript !== beforeScript) {
      next.scriptText = updatedScript;
    }
  }

  return next;
}
