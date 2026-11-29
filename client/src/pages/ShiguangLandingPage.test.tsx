import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import ShiguangLandingPage, { MakerChoiceLinks, makerEntryUrl } from "./ShiguangLandingPage";

afterEach(() => vi.unstubAllGlobals());

describe("ShiguangLandingPage", () => {
  it("presents the confirmed welcome story, product film, and maker choice", () => {
    const html = renderToStaticMarkup(<ShiguangLandingPage />);

    expect(html).toContain("有些事说不清楚");
    expect(html).toContain("打开就能用，可以先从这里开始");
    expect(html).toContain("用网页把故事做成影像");
    expect(html).toContain("打开小程序就能用");
    expect(html).toContain("看看拾光");
    expect(html).toContain("用三分钟，看它如何把一段感受做成影像。");
    expect(html).toContain("/shiguang/landing/product-film.mp4");
    expect(html).toContain("/shiguang/landing/product-film-poster.jpg");
    expect(html).not.toContain("product-film-en-square");
    expect(html).not.toContain("shiguang-en-manifesto");
    expect(html).not.toContain("poster-en-placeholder");
    expect(html).not.toContain("poster-en-3s");
    expect(html).toContain('class="shiguang-film-play"');
    const filmChunk = html.slice(html.indexOf("shiguang-film"), html.indexOf("shiguang-flow"));
    expect(filmChunk).toContain("/shiguang/landing/product-film.mp4");
    expect(filmChunk).not.toContain("autoplay");
    expect(filmChunk).not.toContain("loop");
    expect(filmChunk).not.toContain("controls");
    expect(html).toContain("/shiguang/landing/bird.png");
    expect(html).toContain("拾光Ai");
    expect(html).toContain("进入拾光制作网页");
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(2);
    expect(html.match(/<video/g)).toHaveLength(3);
    expect(html.match(/controls=""/g)).toHaveLength(2);
    expect(html).toContain("点开小忆，随时记录情绪");
    expect(html).toContain("剪辑时间线与图文排版操作演示");
    expect(html).toContain("/shiguang/landing/mobile-demo.mp4");
    expect(html).toContain("/shiguang/landing/desktop-demo.mp4");
    expect(html).not.toContain("在手机上开头");
    expect(html).not.toContain("在电脑上继续");
    expect(html).not.toContain("手机版");
    expect(html).not.toContain("电脑版");
    expect(html).not.toContain("手机端");
    expect(html).not.toContain("电脑端");
    expect(html).not.toContain("wechat-trial-qr");
    expect(html).not.toContain("体验版");
    expect(html).not.toContain("11 月 19 日");
    expect(html).not.toContain("mountion.cn");
    expect(html).not.toContain("shiguang-note-ui");
    expect(html).not.toContain("shiguang-storyboard-ui");
    expect(html).not.toContain("shiguang-hero-art");
    expect(html).not.toContain("/shiguang/landing/book-edges.png");
    expect(html).not.toContain("/shiguang/landing/curved-branch.png");
    expect(html).not.toContain("/shiguang/landing/story-paper.png");
  });

  it("renders an English page with five-element artwork and the same structure", () => {
    vi.stubGlobal("window", { location: { search: "?lang=en", pathname: "/welcome" } });
    const html = renderToStaticMarkup(<ShiguangLandingPage />);

    expect(html).toContain("Nature changes.");
    expect(html).toContain("So do we.");
    expect(html).toContain("They won’t tell you who you are.");
    expect(html).toContain("Open it and start here");
    expect(html).toContain("WeChat mini program");
    expect(html).toContain("Turn your story into a film on the web");
    expect(html).toContain("A look at Shiguang");
    expect(html).toContain("Watch how a feeling becomes a film.");
    expect(html).not.toContain("three minutes");
    expect(html).not.toContain("Three minutes");
    expect(html).not.toContain("用三分钟");
    expect(html).toContain("/shiguang/landing/product-film-en-square.mp4");
    expect(html).toContain("/shiguang/landing/product-film-en-square-poster.jpg");
    expect(html).toContain("shiguang-film-stage--square");
    expect(html).not.toContain("shiguang-film-stage--contain");
    expect(html).not.toContain("poster-en-placeholder");
    expect(html).not.toContain("shiguang-en-manifesto-68s.mp4");
    expect(html).not.toContain('src="/shiguang/landing/product-film.mp4"');
    expect(html).not.toContain("poster-en-3s");
    expect(html).toContain("拾光Ai");
    expect(html).not.toContain("Phone");
    expect(html).not.toContain("Computer");
    expect(html).not.toContain("ON YOUR PHONE");
    expect(html).not.toContain("ON YOUR COMPUTER");
    expect(html).not.toContain("wechat-trial-qr");
    expect(html).not.toContain("Trial");
    expect(html).not.toContain("shiguang-note-ui");
    expect(html).not.toContain("shiguang-storyboard-ui");
    expect(html.match(/<video/g)).toHaveLength(3);
    expect(html).toContain("/shiguang/landing/nayin-mobile-demo.mp4");
    expect(html).toContain("/shiguang/landing/nayin-desktop-demo.mp4");
    expect(html).toContain("Nayin: timeline editing and page layout");
    expect(html).not.toContain('src="/shiguang/landing/mobile-demo.mp4"');
    expect(html).not.toContain("family");
    expect(html).toContain("shiguang-landing--en");
    expect(html.match(/THE FIVE ELEMENTS/g)).toHaveLength(1);
    expect(html).toContain("aria-current=\"page\">EN");
    expect(html).not.toContain("English version coming soon");
  });


  it("offers the confirmed maker choice: Apple App coming soon, web entry, official minicode", () => {
    const zh = renderToStaticMarkup(<MakerChoiceLinks english={false} />);
    expect(zh).toContain("苹果 App");
    expect(zh).toContain("正在制作");
    expect(zh).toContain("关联苹果手表录音");
    expect(zh).toContain("shiguang-choice-soon");
    expect(zh).toContain("aria-disabled");
    expect(zh).toContain("制作美丽的私人影像");
    expect(zh).toContain('href="/editing"');
    expect(zh).toContain("微信小程序");
    expect(zh).toContain("微信扫一扫，即可使用");
    expect(zh).toContain("/shiguang/landing/shiguang-wechat-minicode-official.png");
    expect(zh).not.toContain("体验版");
    expect(zh).not.toContain("wechat-trial-qr");
    expect(zh).not.toContain("App Store");

    const en = renderToStaticMarkup(<MakerChoiceLinks english={true} />);
    expect(en).toContain("Apple App");
    expect(en).toContain("Coming soon");
    expect(en).toContain("WeChat mini program");
    expect(en).toContain("Scan with WeChat to start");
    expect(en).toContain('href="/editing?visualTheme=nayin"');
    expect(en).not.toContain("Trial");
    expect(en).not.toContain("wechat-trial-qr");
  });

  it("selects Nayin only for the English maker entry", () => {
    expect(makerEntryUrl("/m", true)).toBe("/m?visualTheme=nayin");
    expect(makerEntryUrl("/editing", false)).toBe("/editing");
  });
});
