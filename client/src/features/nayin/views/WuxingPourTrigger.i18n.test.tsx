import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { UiLanguageProvider } from "@/features/uiLanguage/UiLanguage";
import { WuxingPourTrigger } from "./WuxingPourReveal";
import type { NayinElement } from "@/features/nayin/nayin";

function stubLanguage(language: string | null) {
  vi.stubGlobal("React", React);
  vi.stubGlobal("window", {
    localStorage: {
      getItem: () => language,
      setItem: () => {},
      removeItem: () => {},
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
}

function render(element: NayinElement, open: boolean) {
  return renderToStaticMarkup(
    React.createElement(
      UiLanguageProvider,
      null,
      React.createElement(WuxingPourTrigger, {
        element,
        open,
        onToggle: () => {},
        contentId: "about",
      })
    )
  );
}

describe("WuxingPourTrigger labels follow the UI language", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("keeps the Chinese labels in zh", () => {
    stubLanguage("zh");
    expect(render("metal", false)).toContain('aria-label="倒一杯看看"');
    expect(render("metal", true)).toContain('aria-label="收起介绍"');
  });

  it("uses English labels for every element and for the open state", () => {
    stubLanguage("en");
    const expected: Record<NayinElement, string> = {
      metal: "Pour a cup",
      wood: "Steep a cup",
      water: "Pop in a straw",
      fire: "Lift the lid",
      earth: "Twist it open",
    };
    for (const [element, label] of Object.entries(expected)) {
      const html = render(element as NayinElement, false);
      expect(html).toContain(`aria-label="${label}"`);
      expect(html).not.toMatch(/aria-label="[^"]*[一-鿿]/);
    }
    expect(render("metal", true)).toContain('aria-label="Hide introduction"');
  });
});
