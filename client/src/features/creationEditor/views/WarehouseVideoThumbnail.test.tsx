import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { WarehouseVideoThumbnail } from "./WarehouseVideoThumbnail";
import { UiLanguageContext } from "@/features/uiLanguage/UiLanguage";
afterEach(() => vi.unstubAllGlobals());
it("keeps portrait/square/wide sources contained in the same compact preview", () => {
  vi.stubGlobal("React", React);
  for (const aspectRatio of ["9:16", "1:1", "16:9"]) {
    const html = renderToStaticMarkup(<WarehouseVideoThumbnail url="/video.mp4" label="Video" ready aspectRatio={aspectRatio} durationSec={14.5} onSelect={() => {}} />);
    expect(html).toContain("object-contain"); expect(html).toContain("h-[84px]"); expect(html).toContain("14.5s");
    expect(html).not.toContain("object-cover"); expect(html).not.toContain("h-56");
  }
});
it("does not present a failed render as a playable video", () => {
  vi.stubGlobal("React", React);
  const html = renderToStaticMarkup(<UiLanguageContext.Provider value={{ language: "en", setLanguage: () => {} }}>
    <WarehouseVideoThumbnail url={null} label="Video" ready={false} state="failed" onSelect={() => {}} />
  </UiLanguageContext.Provider>);
  expect(html).toContain("Failed"); expect(html).toContain('disabled=""'); expect(html).not.toContain("<video");
});

it("shows the actual failure on the card even without a playable URL", () => {
  vi.stubGlobal("React", React);
  const reason = "第 1 张输入图未通过 Vidu 审核（AuditSubmitIllegal）";
  const html = renderToStaticMarkup(<WarehouseVideoThumbnail url={null} label="视频" ready={false} state="failed"
    errorMessage={reason} onSelect={() => {}} />);
  expect(html).toContain(`>${reason}</span>`);
  expect(html).toContain('disabled=""');
});

it("references the full take from its icon and keeps frame reference on the expanded preview", () => {
  vi.stubGlobal("React", React);
  const whole = vi.fn(), frame = vi.fn();
  const actions = new Map<string, () => void>();
  const create = React.createElement;
  const spy = vi.spyOn(React, "createElement").mockImplementation(((type: any, props: any, ...children: any[]) => {
    if (type === "button") actions.set(props["aria-label"], props.onClick);
    return create(type, props, ...children);
  }) as typeof React.createElement);
  try {
    renderToStaticMarkup(<WarehouseVideoThumbnail url="/test.mp4" label="选中视频" ready onSelect={frame} onReferenceVideo={whole}/>);
    actions.get("选中视频")!();
    expect(whole).toHaveBeenCalledTimes(1);
    expect(frame).not.toHaveBeenCalled();
    expect([...actions.keys()]).toContain("引用视频当前帧 / Reference current frame");
  } finally { spy.mockRestore(); }
});

it("freezes the clicked source time before the click handler and never renders image operations", () => {
  vi.stubGlobal("React", React);
  const select = vi.fn(); const media = { currentTime: 2.375, readyState: 4, pause: vi.fn() };
  let down!: () => void; let click!: () => void;
  const create = React.createElement;
  const spy = vi.spyOn(React, "createElement").mockImplementation(((type: any, props: any, ...children: any[]) => {
    if (type === "video" && props.preload === "metadata") props.ref.current = media;
    if (type === "button" && props["aria-label"] === "Video") {down=props.onPointerDown;click=props.onClick;}
    return create(type, props, ...children);
  }) as typeof React.createElement);
  try {
    const html = renderToStaticMarkup(<WarehouseVideoThumbnail url="/video.mp4" label="Video" ready onSelect={select} />);
    down(); media.currentTime = 3; click();
    expect(select).toHaveBeenCalledWith(2.375); expect(media.pause).toHaveBeenCalled();
    expect(html).not.toMatch(/封面|插图|controls=/);
  } finally { spy.mockRestore(); }
});
