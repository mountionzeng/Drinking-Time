import { ENV } from "../_core/env";
import { runInference } from "../_core/inferenceOrchestrator";
import type { Message } from "../_core/llm";
import { normalize302BaseUrl } from "./api302Base";

const CJK_RE = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;

/** True when text contains CJK/Kana/Hangul characters that ElevenLabs sound-generation may read aloud as speech. */
export function hasCjkSpeechRisk(text: string): boolean {
  return CJK_RE.test(text);
}

const META_LABEL_PATTERNS = [
  /Focused synchronized sound effect;\s*no music or speech\.?/gi,
  /One focused,\s*production-ready synchronized sound effect;\s*no music and no speech\.?/gi,
  /Seamless loopable environmental ambience(?: only)?;\s*no music (?:or|and no) speech\.?/gi,
  /Clean mix-ready event\.?/gi,
  /Stable perspective\.?/gi,
  /\b(?:Duration|Mood|Sound|Direction|Scene|Action|Creator request|Emotional direction|Sound direction|On-screen action)\s*:\s*/gi,
];

function trimAtBoundary(value: string, maxChars: number): string {
  const clean = value.trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const floor = Math.floor(maxChars * 0.6);
  const cut = Math.max(
    slice.lastIndexOf("."),
    slice.lastIndexOf(","),
    slice.lastIndexOf(";"),
    slice.lastIndexOf(" ")
  );
  return (cut >= floor ? slice.slice(0, cut + 1) : slice).trim();
}

/**
 * Strip surrounding quotes, markdown ticks, and internal pipeline meta-labels
 * so ElevenLabs receives only plain acoustic Foley prose.
 */
export function sanitizeFoleyEnglishPrompt(raw: string, maxChars = 400): string {
  let text = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[`"“”‘’]/g, "")
    .trim();
  for (const pattern of META_LABEL_PATTERNS) {
    text = text.replace(pattern, " ");
  }
  text = text
    .replace(/\b\d+(?:\.\d+)?s\.\s*/gi, "")
    .replace(/\s+/g, " ")
    .replace(/^[.,;:\-\s]+/, "")
    .trim();
  return trimAtBoundary(text, maxChars);
}

async function translateToEnglishFoley(
  raw: string,
  kind: "sfx" | "ambience",
  durationSeconds: number,
  apiKey: string,
  baseUrl: string,
  timelineWindowSummary?: string
): Promise<string | null> {
  const normalizedBaseUrl = normalize302BaseUrl(baseUrl);
  const kindHint =
    kind === "ambience"
      ? "Describe a steady, continuous, seamless ambient soundscape."
      : "Describe the concrete sequence of real-world non-verbal sounds cleanly, including progression from start to finish.";
  const messages: Message[] = [
    {
      role: "system",
      content: `You are a film Foley and acoustic sound-effects designer writing a prompt for ElevenLabs Text-to-Sound-Effects v2.
Translate the user's sound description (target length ~${Math.max(0.5, durationSeconds).toFixed(1)} seconds) into ONE vivid, concrete, English-only physical acoustic description of the real-world non-verbal sounds to simulate (sound sources, materials, tempo/rhythm progression, distance, decay, acoustic space).
${kindHint}
Hard rules:
- Output ONLY plain English ASCII prose describing physical sounds (zero Chinese/CJK/Kana/Hangul characters).
- NEVER include spoken words, dialogue, narration, voice, chanting, singing, or music.
- NEVER include structural labels like Duration:, Mood:, Sound:, Scene:, Action:, Creator request:, quotes, or markdown.
- Ignore metadata tokens such as "未标 · 起势" or stage markers.
- Keep it concise and under 360 characters.`,
    },
    {
      role: "user",
      content: [
        raw,
        timelineWindowSummary
          ? `Concurrent timeline context (align timing, stops, and restraint with on-screen action and narration): ${timelineWindowSummary}`
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
    },
  ];
  const outcome = await runInference({
    useCase: "text",
    messages,
    candidates: {
      fallback302Model: "gpt-4o-mini",
      fallback302ApiKey: apiKey,
      fallback302BaseUrl: normalizedBaseUrl,
    },
    explicitCandidates: [
      {
        id: "302",
        label: "302",
        baseUrl: normalizedBaseUrl,
        chatCompletionsUrl: `${normalizedBaseUrl}/v1/chat/completions`,
        apiKey,
        model: "gpt-4o-mini",
      },
    ],
    maxTokens: 220,
    replaySafe: true,
    retryRejected: true,
    deadlineMs: 12_000,
  });
  const content = outcome.result.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim() || null;
  if (Array.isArray(content)) {
    const joined = content
      .map(p => (typeof p === "string" ? p : "text" in p ? p.text : ""))
      .join("")
      .trim();
    return joined || null;
  }
  return null;
}

/**
 * Compile any SFX/ambience description into a pure English Foley prompt safe
 * for ElevenLabs `sound-generation`. Returns `null` if CJK remains or compilation
 * fails, so callers MUST abort before calling the paid audio provider.
 */
export async function compileFoleySoundPrompt(input: {
  kind: "sfx" | "ambience";
  prompt: string;
  durationSeconds: number;
  timelineWindowSummary?: string;
  apiKey?: string;
  baseUrl?: string;
  translateFn?: (
    raw: string,
    kind: "sfx" | "ambience",
    durationSeconds: number
  ) => Promise<string | null>;
}): Promise<string | null> {
  const raw = input.prompt.trim();
  if (!raw) return null;

  if (!hasCjkSpeechRisk(raw)) {
    const clean = sanitizeFoleyEnglishPrompt(raw, 400);
    return clean && !hasCjkSpeechRisk(clean) ? clean : null;
  }

  const apiKey = (input.apiKey ?? ENV.api302Key).trim();
  const baseUrl = (input.baseUrl ?? ENV.api302BaseUrl).trim();
  let translated: string | null = null;
  try {
    translated = input.translateFn
      ? await input.translateFn(raw, input.kind, input.durationSeconds)
      : apiKey && baseUrl
        ? await translateToEnglishFoley(
            raw,
            input.kind,
            input.durationSeconds,
            apiKey,
            baseUrl,
            input.timelineWindowSummary
          )
        : null;
  } catch {
    return null;
  }
  if (!translated || hasCjkSpeechRisk(translated)) return null;
  const clean = sanitizeFoleyEnglishPrompt(translated, 400);
  if (!clean || hasCjkSpeechRisk(clean)) return null;
  return clean;
}
