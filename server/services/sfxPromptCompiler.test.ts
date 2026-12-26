import { describe, expect, it, vi } from "vitest";
import {
  compileFoleySoundPrompt,
  hasCjkSpeechRisk,
  sanitizeFoleyEnglishPrompt,
} from "./sfxPromptCompiler";

describe("sfxPromptCompiler", () => {
  it("detects CJK speech risk accurately", () => {
    expect(hasCjkSpeechRisk("Galloping horse hooves slowing to a stop")).toBe(false);
    expect(hasCjkSpeechRisk("蹄声由急到停")).toBe(true);
    expect(hasCjkSpeechRisk("horse hooves 未标 · 起势")).toBe(true);
  });

  it("passes pure English prompts through without calling translateFn", async () => {
    const translateFn = vi.fn();
    const out = await compileFoleySoundPrompt({
      kind: "sfx",
      prompt: "Focused synchronized sound effect; no music or speech. Duration: 10.0s. Sound: Crisp horse hooves slowing down on dirt, followed by a heavy horse exhale. Clean mix-ready event.",
      durationSeconds: 10,
      translateFn,
    });
    expect(translateFn).not.toHaveBeenCalled();
    expect(out).toBe("Crisp horse hooves slowing down on dirt, followed by a heavy horse exhale.");
    expect(hasCjkSpeechRisk(out ?? "")).toBe(false);
  });

  it("compiles Chinese SFX prompts into clean English Foley prose <= 400 chars", async () => {
    const translateFn = vi.fn().mockResolvedValue(
      `"Galloping horse hooves on packed dirt slowing rapidly to a stop, followed by one close heavy horse exhale and a gentle settle into silence."`
    );
    const out = await compileFoleySoundPrompt({
      kind: "sfx",
      prompt: "Focused synchronized sound effect; no music or speech. Duration: 10.0s. Sound: 蹄声由急到停。最后一蹄之后，听见马喘了一口气。. Mood: 未标 · 起势. Clean mix-ready event.",
      durationSeconds: 10,
      translateFn,
    });
    expect(translateFn).toHaveBeenCalledTimes(1);
    expect(out).toBe(
      "Galloping horse hooves on packed dirt slowing rapidly to a stop, followed by one close heavy horse exhale and a gentle settle into silence."
    );
    expect(out!.length).toBeLessThanOrEqual(400);
    expect(hasCjkSpeechRisk(out!)).toBe(false);
  });

  it("returns null when translation fails or still contains CJK", async () => {
    const stillCjk = await compileFoleySoundPrompt({
      kind: "sfx",
      prompt: "蹄声由急到停",
      durationSeconds: 5,
      translateFn: vi.fn().mockResolvedValue("Horse hooves 蹄声"),
    });
    expect(stillCjk).toBeNull();

    const failed = await compileFoleySoundPrompt({
      kind: "sfx",
      prompt: "蹄声由急到停",
      durationSeconds: 5,
      translateFn: vi.fn().mockResolvedValue(null),
    });
    expect(failed).toBeNull();

    expect(sanitizeFoleyEnglishPrompt("Sound: Wood door closes gently. Mood: calm.")).toBe(
      "Wood door closes gently. calm."
    );
  });
});
