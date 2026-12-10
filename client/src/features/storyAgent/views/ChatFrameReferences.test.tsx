import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { UiLanguageContext } from "@/features/uiLanguage/UiLanguage";
import { ChatFrameReferences } from "./ChatFrameReferences";
import { PausedFrameBadge } from "./PausedFrameBadge";
import { CHAT_CHIP_SEEK_EVENT } from "@/features/creationEditor/frameNavigation";
import { storyboardShotFrameImages } from "./storyboardReviewModel";
import type { CreationEditorShot } from "@/features/creationEditor/types";

it("shows a selectable source frame with shot/time and English copy, without adoption controls", () => {
  vi.stubGlobal("React", React);
  const frame = { storyId: 7, stableShotId: "third", shotNo: 3, imageId: 55, imageUrl: "/api/images/ref.png", takeId: 10, timelineFrame: 616, shotTimeSec: 2.1667, sourceTimeSec: 4.1667 };
  const html = renderToStaticMarkup(<UiLanguageContext.Provider value={{language:"en",setLanguage:()=>{}}}><ChatFrameReferences frames={[frame]} storyId={7} onSelect={()=>{}} selectedImageId={55}/></UiLanguageContext.Provider>);
  expect(html).toContain("Shot 03"); expect(html).toContain("2.17"); expect(html).toContain('aria-pressed="true"'); expect(html).not.toContain("替换"); expect(html).not.toContain("视频参考帧");
  const foreign = renderToStaticMarkup(<ChatFrameReferences frames={[frame]} storyId={8} onSelect={()=>{}}/>);
  expect(foreign).toContain('disabled=""');
  vi.unstubAllGlobals();
});

it("does not turn video references into implicit first/last frames; explicit use still works", () => {
  const shot = { shotNo: 3, stableShotId: "third", imageVersions: [{id:55,imageUrl:"/api/images/ref.png",referenceOnly:true,shotNo:3,isCurrent:false}], generationParams:"{}" } as CreationEditorShot;
  expect(storyboardShotFrameImages(shot)).toEqual([]);
  shot.generationParams=JSON.stringify({storyboardFrameRoles:{firstImageId:null,lastImageId:null,referenceImageIds:[55]}});
  expect(storyboardShotFrameImages(shot).map(image=>image.id)).toEqual([55]);
});

it("keeps paused references collapsed with exact provenance and fully English labels", () => {
  vi.stubGlobal("React", React);
  const frame={storyId:7,stableShotId:"third",shotNo:3,imageId:99,imageUrl:"/api/images/ref.png",origin:"paused-preview" as const,timelineVersion:16,timelineFrame:90,sourceTimeSec:3,shotTimeSec:3};
  const html=renderToStaticMarkup(<UiLanguageContext.Provider value={{language:"en",setLanguage:()=>{}}}><ChatFrameReferences frames={[frame]} storyId={7} onSelect={()=>{}} /></UiLanguageContext.Provider>);
  expect(html).toContain("<details");expect(html).not.toContain('open=""');expect(html).toContain("Referenced frame");expect(html).toContain("Timeline revision");expect(html).not.toContain("引用画面");
  vi.unstubAllGlobals();
});

it("keeps expanded paused frame card clickable to seek even without onSelect, and dispatches dt:chat-chip-seek", () => {
  vi.stubGlobal("React", React);
  const frame = {
    storyId: 7,
    stableShotId: "third",
    shotNo: 3,
    imageId: 99,
    imageUrl: "/api/images/ref.png",
    origin: "paused-preview" as const,
    timelineVersion: 16,
    timelineFrame: 90,
    sourceTimeSec: 3,
    shotTimeSec: 3,
  };
  const html = renderToStaticMarkup(
    <UiLanguageContext.Provider value={{ language: "zh", setLanguage: () => {} }}>
      <PausedFrameBadge frame={frame} expanded />
    </UiLanguageContext.Provider>
  );
  // Expanded pinned card in composer must NOT be disabled — clicking it jumps to that frame.
  expect(html).not.toContain('disabled=""');
  expect(html).toContain("跳转到这一帧");

  const target = new EventTarget();
  vi.stubGlobal("window", target);
  const dispatched: Array<{ type: string; detail: unknown }> = [];
  target.addEventListener(CHAT_CHIP_SEEK_EVENT, event => {
    dispatched.push({ type: event.type, detail: (event as CustomEvent).detail });
  });
  try {
    let summaryClick: (() => void) | undefined;
    let buttonClick: (() => void) | undefined;
    const walk = (node: any) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      if (node.type === "summary" && typeof node.props?.onClick === "function") summaryClick = node.props.onClick;
      if (node.type === "button" && typeof node.props?.onClick === "function") buttonClick = node.props.onClick;
      if (node.props?.children) walk(node.props.children);
    };
    function Capture() {
      walk(PausedFrameBadge({ frame }));
      return null;
    }
    renderToStaticMarkup(
      <UiLanguageContext.Provider value={{ language: "zh", setLanguage: () => {} }}>
        <Capture />
      </UiLanguageContext.Provider>
    );
    expect(summaryClick).toBeTypeOf("function");
    expect(buttonClick).toBeTypeOf("function");
    summaryClick?.();
    buttonClick?.();
    expect(dispatched).toHaveLength(2);
    expect(dispatched[0]).toEqual({
      type: CHAT_CHIP_SEEK_EVENT,
      detail: {
        imageId: 99,
        atMs: 3000,
        timelineFrame: 90,
        stableShotId: "third",
        shotTimeSec: 3,
      },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("renders distinct caption text beside each icon when one message has multiple frame references", () => {
  vi.stubGlobal("React", React);
  const frames = [
    {
      storyId: 7,
      stableShotId: "shot-1",
      shotNo: 1,
      imageId: 201,
      imageUrl: "/api/images/f1.png",
      origin: "paused-preview" as const,
      timelineVersion: 16,
      timelineFrame: 90,
      sourceTimeSec: 3,
      shotTimeSec: 3,
      caption: "背景城墙暗一点",
    },
    {
      storyId: 7,
      stableShotId: "shot-2",
      shotNo: 2,
      imageId: 202,
      imageUrl: "/api/images/f2.png",
      origin: "paused-preview" as const,
      timelineVersion: 16,
      timelineFrame: 450,
      sourceTimeSec: 5,
      shotTimeSec: 5,
      caption: "人物表情柔和一点",
    },
  ];
  try {
    const html = renderToStaticMarkup(
      <UiLanguageContext.Provider value={{ language: "zh", setLanguage: () => {} }}>
        <ChatFrameReferences frames={frames} storyId={7} onSelect={() => {}} />
      </UiLanguageContext.Provider>
    );
    expect(html.match(/data-testid="paused-frame-reference"/g)).toHaveLength(2);
    expect(html.match(/data-testid="paused-frame-caption"/g)).toHaveLength(2);
    expect(html).toContain("背景城墙暗一点");
    expect(html).toContain("人物表情柔和一点");
    expect(frames[0].caption).not.toBe(frames[1].caption);

    const thumbHtml = renderToStaticMarkup(
      <UiLanguageContext.Provider value={{ language: "zh", setLanguage: () => {} }}>
        <ChatFrameReferences frames={frames} storyId={7} showThumbnails onSelect={() => {}} />
      </UiLanguageContext.Provider>
    );
    expect(thumbHtml).toContain("背景城墙暗一点");
    expect(thumbHtml).toContain("人物表情柔和一点");
  } finally {
    vi.unstubAllGlobals();
  }
});
