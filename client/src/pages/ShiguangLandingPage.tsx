import * as Dialog from "@radix-ui/react-dialog";
import React, { useEffect, useRef, useState } from "react";
import WuxingDrinkIcon from "@/features/nayin/views/WuxingDrinkIcon";
import type { NayinElement } from "@/features/nayin/nayin";
import "./ShiguangLandingPage.css";
import "./ink-wash.css";
import { mountInkWash } from "./ink-wash";

const MOBILE_MAKER_URL = "/m";
const DESKTOP_MAKER_URL = "/editing";
const NAYIN_ENTRY = "?visualTheme=nayin";
const MINIPROGRAM_FILM_SRC = "/shiguang/landing/miniprogram-product-film.mp4";
const MINIPROGRAM_FILM_POSTER_SRC = "/shiguang/landing/miniprogram-product-film-poster.jpg";
const PRODUCT_FILM_ZH_SRC = "/shiguang/landing/product-film.mp4";
const PRODUCT_FILM_ZH_POSTER_SRC = "/shiguang/landing/product-film-poster.jpg";
const PRODUCT_FILM_EN_SRC = "/shiguang/landing/product-film-en-square.mp4";
const PRODUCT_FILM_EN_POSTER_SRC = "/shiguang/landing/product-film-en-square-poster.jpg";
const WECHAT_MINICODE_SRC = "/shiguang/landing/shiguang-wechat-minicode-official.png";

export function makerEntryUrl(baseUrl: string, english: boolean) {
  return english ? `${baseUrl}${NAYIN_ENTRY}` : baseUrl;
}

const ELEMENTS: { key: NayinElement; label: string }[] = [
  { key: "metal", label: "Metal" },
  { key: "wood", label: "Wood" },
  { key: "water", label: "Water" },
  { key: "fire", label: "Fire" },
  { key: "earth", label: "Earth" },
];

function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12h13M14 7l5 5-5 5" />
    </svg>
  );
}

function AppleAppIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="7" y="5" width="10" height="14" rx="2.5" />
      <path d="M10 2.5h4M10 21.5h4" />
    </svg>
  );
}

function MiniProgramIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4.5" y="4.5" width="15" height="15" rx="3.5" />
      <path d="M8 10h8M8 14h5" />
    </svg>
  );
}

function DesktopIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2.5" y="3.5" width="19" height="13" rx="2" />
      <path d="M8 20h8M12 16.5V20" />
    </svg>
  );
}

function Wordmark({ href = "#top" }: { english?: boolean; href?: string }) {
  return (
    <a className="shiguang-wordmark" href={href} aria-label="Drinking Time">
      <span>Drinking Time</span>
    </a>
  );
}

function ScreenRecording({ kind, english = false }: { kind: "mobile" | "desktop"; english?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const base = `/shiguang/landing/${english ? "nayin-" : ""}${kind}-demo`;
  const label = english
    ? (kind === "mobile" ? "Nayin: open a conversation and capture a feeling" : "Nayin: timeline editing and page layout")
    : (kind === "mobile" ? "点开小忆，随时记录情绪" : "剪辑时间线与图文排版操作演示");

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPlayback = () => {
      if (preference.matches) videoRef.current?.pause();
      else void videoRef.current?.play().catch(() => {});
    };
    syncPlayback();
    preference.addEventListener("change", syncPlayback);
    return () => preference.removeEventListener("change", syncPlayback);
  }, [base]);

  return (
    <div className={`shiguang-recording shiguang-recording--${kind}`}>
      <video key={base} ref={videoRef} controls aria-label={label} muted loop playsInline preload="metadata" poster={`${base}-poster.jpg`}>
        <source src={`${base}.mp4`} type="video/mp4" />
      </video>
      <img src={`${base}-poster.jpg`} alt="" loading="lazy" />
    </div>
  );
}

function MiniProgramProductFilm() {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const start = () => {
    const stage = stageRef.current;
    const video = videoRef.current;
    if (!stage || !video) return;
    stage.classList.add("is-playing");
    video.setAttribute("controls", "");
    void video.play().catch(() => {});
  };

  return (
    <div className="shiguang-recording shiguang-recording--mobile shiguang-recording--click" ref={stageRef}>
      <video
        ref={videoRef}
        className="shiguang-recording-video"
        poster={MINIPROGRAM_FILM_POSTER_SRC}
        preload="metadata"
        playsInline
        width={1080}
        height={1920}
        aria-label="拾光小程序产品片"
      >
        <source src={MINIPROGRAM_FILM_SRC} type="video/mp4" />
      </video>
      <button className="shiguang-film-play" type="button" aria-label="播放产品片" onClick={start}>
        <span className="shiguang-film-play-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M9 7.2v9.6L18 12z" /></svg>
        </span>
      </button>
    </div>
  );
}

function ProductFilm({ english }: { english: boolean }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const start = () => {
    const stage = stageRef.current;
    const video = videoRef.current;
    if (!stage || !video) return;
    stage.classList.add("is-playing");
    video.setAttribute("controls", "");
    void video.play().catch(() => {});
  };

  return (
    <section className="shiguang-film" id="film" aria-labelledby="film-title">
      <div className="shiguang-film-copy">
        <h2 className="shiguang-film-title" id="film-title">{english ? "A look at Drinking Time" : "看看拾光"}</h2>
        <p>
          {english
            ? "Watch how a feeling becomes a film."
            : "用三分钟，看它如何把一段感受做成影像。"}
        </p>
      </div>
      <div className={`shiguang-film-stage${english ? " shiguang-film-stage--square" : ""}`} ref={stageRef}>
        <video
          ref={videoRef}
          className="shiguang-film-video"
          poster={english ? PRODUCT_FILM_EN_POSTER_SRC : PRODUCT_FILM_ZH_POSTER_SRC}
          preload="metadata"
          playsInline
          width={1080}
          height={english ? 1080 : 1920}
          aria-label={english ? "Shiguang product film" : "拾光产品片"}
        >
          <source src={english ? PRODUCT_FILM_EN_SRC : PRODUCT_FILM_ZH_SRC} type="video/mp4" />
        </video>
        <button className="shiguang-film-play" type="button" aria-label={english ? "Play product film" : "播放产品片"} onClick={start}>
          <span className="shiguang-film-play-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M9 7.2v9.6L18 12z" /></svg>
          </span>
        </button>
      </div>
    </section>
  );
}


export function MakerChoiceLinks({ english }: { english: boolean }) {
  return (
    <div className="shiguang-choice-links">
      <div className="shiguang-choice-soon" aria-disabled="true">
        <AppleAppIcon />
        <span>
          <strong>{english ? "Apple App" : "苹果 App"}<span className="shiguang-choice-badge">{english ? "Coming soon" : "正在制作"}</span></strong>
          <small>
            {english
              ? "Pair with Apple Watch to record what happens each day. Record throughout the day, mark a moment, and we'll help you gather the day's context."
              : "关联苹果手表录音，记下每天的事；全天录音，一键标注，帮你把一天的上下文整理起来。"}
          </small>
        </span>
      </div>
      <a href={makerEntryUrl(DESKTOP_MAKER_URL, english)} className="shiguang-choice-web">
        <DesktopIcon />
        <span><strong>{english ? "Web" : "网页"}</strong><small>{english ? "Make a beautiful personal film." : "制作美丽的私人影像"}</small></span>
        <ArrowIcon />
      </a>
      <section className="shiguang-choice-wechat" aria-label={english ? "WeChat mini program" : "微信小程序"}>
        <div>
          <strong>{english ? "WeChat mini program" : "微信小程序"}</strong>
          <p>{english ? "Scan with WeChat to start" : "微信扫一扫，即可使用"}</p>
        </div>
        <img
          className="shiguang-choice-minicode"
          src={WECHAT_MINICODE_SRC}
          width={132}
          height={132}
          alt={english ? "Scan with WeChat to open the Shiguang mini program" : "微信扫一扫，进入拾光小程序"}
        />
      </section>
    </div>
  );
}

export default function ShiguangLandingPage() {
  const languagePath =
    typeof window !== "undefined" && window.location.pathname
      ? window.location.pathname
      : "/welcome";
  const english = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("lang") === "en";
  const [makerChoiceOpen, setMakerChoiceOpen] = useState(false);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  const openMakerChoice = (event: React.MouseEvent<HTMLButtonElement>) => {
    lastTriggerRef.current = event.currentTarget;
    setMakerChoiceOpen(true);
  };

  useEffect(() => {
    const previousTitle = document.title;
    document.title = english ? "Shiguang Ai" : "拾光Ai";
    return () => {
      document.title = previousTitle;
    };
  }, [english]);

  const landingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (english) return;
    const root = landingRef.current;
    if (!root) return;
    return mountInkWash(root);
  }, [english]);

  return (
    <Dialog.Root open={makerChoiceOpen} onOpenChange={setMakerChoiceOpen}>
    <div ref={landingRef} className={`shiguang-landing${english ? " shiguang-landing--en" : " shiguang-landing--ink"}`} lang={english ? "en" : "zh-CN"}>
      {!english && <canvas className="shiguang-ink" aria-hidden="true" />}
      <header className="shiguang-nav">
        <Wordmark />
        <nav aria-label={english ? "Page navigation" : "页面导航"}>
          <a href="#story">{english ? "Our idea" : "我们的想法"}</a>
          <a href="#flow">{english ? "How it works" : "怎么使用"}</a>
          <div className="shiguang-language-switch" role="group" aria-label={english ? "Page language" : "页面语言"}>
            <a className={!english ? "shiguang-language-current" : ""} href={languagePath} lang="zh-CN" aria-current={!english ? "page" : undefined}>中文</a>
            <a className={english ? "shiguang-language-current" : ""} href={`${languagePath}?lang=en`} lang="en" aria-current={english ? "page" : undefined}>EN</a>
          </div>
        </nav>
      </header>

      <main id="top">
        <section className="shiguang-hero" aria-labelledby="shiguang-title">
          <div className="shiguang-hero-copy">
            <p className="shiguang-kicker">{english ? "AN ANCIENT LANGUAGE FOR CHANGE" : "把日常里一闪而过的感受，轻轻留下来"}</p>
            <h1 id="shiguang-title">
              {english ? "Nature changes." : "有些事说不清楚，"}
              <span>{english ? "So do we." : "但值得被留下来。"}</span>
            </h1>
            <p className="shiguang-intro">
              {english
                ? "Rooted in the ancient Chinese philosophy of Nayin and the Five Elements, five visual worlds invite you to notice the seasons around you and the feelings within. They won’t tell you who you are. They offer a gentler way to see what is changing."
                : "从一次聊天、一个念头，或某个还没说清楚的小情绪开始。拾光陪你把它慢慢写成故事，再做成只属于你的私人影像。"}
            </p>
            <div className="shiguang-actions">
              <button className="shiguang-primary" type="button" aria-haspopup="dialog" onClick={openMakerChoice}>
                {english ? "Start creating" : "开始制作"} <ArrowIcon />
              </button>
              <a className="shiguang-secondary" href="#flow">{english ? "See how it works" : "先看看怎么用"}</a>
            </div>
            <p className="shiguang-entry-note">{english ? "No labels. No right way to feel." : "不必先想好主题，也不需要会写故事或剪片。"}</p>
          </div>
          {english && (
            <div className="shiguang-elements" aria-hidden="true">
              <p>THE FIVE ELEMENTS</p>
              <div>{ELEMENTS.map(({ key, label }) => <span key={key}><WuxingDrinkIcon element={key} size={58} /><small>{label}</small></span>)}</div>
            </div>
          )}
        </section>

        <section className="shiguang-manifesto" id="story" aria-labelledby="manifesto-title">
          <p className="shiguang-section-number">{english ? "01 · A WAY TO NOTICE" : "01 · 为什么做拾光"}</p>
          <h2 id="manifesto-title">
            {english ? "A season outside." : "当你觉得自己的感受被淹没，"}
            <span>{english ? "A feeling within." : "来拾光坐一会儿。"}</span>
          </h2>
          <p>
            {english
              ? "In ancient Chinese thought, the Five Elements offer a language for the way nature moves and changes. We bring that language into five visual spaces—not to define your feelings, but to help you make room for them."
              : "她会陪你走进一个更辽阔、更安静的世界。在那里，人类文明积累下来的所有艺术，都可以回应你此刻细微的情绪。以此为起点，创作属于自己的小短篇。轻松一点，快乐一点，也日常一点。"}
          </p>
        </section>

        <ProductFilm english={english} />

        <section className="shiguang-flow" id="flow" aria-labelledby="flow-title">
          <div className="shiguang-flow-heading">
            <p className="shiguang-section-number">{english ? "02 · FROM FEELING TO FILM" : "02 · 从思绪到影像"}</p>
            <h2 id="flow-title">{english ? "Open the mini program to begin," : "打开小程序就能用，"}<br />{english ? "then make your film on the web." : "用网页做成影像。"}</h2>
          </div>

          <div className="shiguang-flow-visual">
            <div className="shiguang-device shiguang-device-mobile">
              <div className="shiguang-device-label"><MiniProgramIcon /> {english ? "WeChat mini program" : "微信小程序"}</div>
              <h3>{english ? "Open it and start here" : "打开就能用，可以先从这里开始"}</h3>
              <p>{english ? "A passing thought, a shift in mood, or something you cannot yet put into words—leave it here when it happens." : "随时聊一句、记下一段回忆，或邀请家人补上同一件往事。"}</p>
              {english ? <ScreenRecording kind="mobile" english /> : <MiniProgramProductFilm />}
            </div>

            <div className="shiguang-device shiguang-device-desktop">
              <div className="shiguang-device-label"><DesktopIcon /> {english ? "Web" : "网页"}</div>
              <h3>{english ? "Turn your story into a film on the web" : "用网页把故事做成影像"}</h3>
              <p>{english ? "Shape those moments into scenes, images, and an edit—even if you have never made a film." : "把收下的故事整理成镜头、画面与剪辑，不会剪片也能完成。"}</p>
              <ScreenRecording kind="desktop" english={english} />
            </div>
          </div>
        </section>

        <section className="shiguang-everyday" aria-labelledby="everyday-title">
          <div className="shiguang-everyday-copy">
            <p className="shiguang-section-number">{english ? "03 · START SMALL" : "03 · 从一件小事开始"}</p>
            <h2 id="everyday-title">{english ? "What would you like to keep today?" : "今天想留下什么？"}</h2>
            <div className="shiguang-prompts" aria-label={english ? "Ideas to begin with" : "可以开始记录的话题"}>
              <span>{english ? "Someone on your mind" : "最近总想起的一个人"}</span>
              <span>{english ? "A phrase you keep replaying" : "家里常说的一句话"}</span>
              <span>{english ? "A story left unfinished" : "一段没来得及讲完的往事"}</span>
              <span>{english ? "A feeling you cannot name yet" : "今天忽然有的一点感觉"}</span>
            </div>
            <p>{english ? "There is no right answer. Start talking, and the story will find its shape." : "没有标准答案。先说出来，故事会自己找到它的形状。"}</p>
          </div>
        </section>

        <section className="shiguang-final" aria-labelledby="final-title">
          <span className="shiguang-final-wash" aria-hidden="true" />
          <p className="shiguang-section-number">{english ? "NOW, YOUR STORY" : "现在，轮到你的故事"}</p>
          <h2 id="final-title">{english ? "Let a small feeling" : "让一份细微的情绪，"}<br />{english ? "become your own little story." : "成为自己的小短篇。"}</h2>
          <button className="shiguang-primary" type="button" aria-haspopup="dialog" onClick={openMakerChoice}>
            {english ? "Enter the Shiguang studio on the web" : "进入拾光制作网页"} <ArrowIcon />
          </button>
          <p>{english ? "Already creating? Sign in to continue your story." : "已在使用拾光？进入后登录即可继续之前的故事。"}</p>
        </section>
      </main>

      <footer className="shiguang-footer">
        <Wordmark />
        <span>{english ? "Stories of what matters" : "Drinking Time"}</span>
      </footer>
    </div>
    <Dialog.Portal>
      <Dialog.Overlay className="shiguang-choice-overlay" />
      <Dialog.Content
        className={`shiguang-choice-dialog${english ? " shiguang-choice-dialog--en" : ""}`}
        onCloseAutoFocus={event => {
          event.preventDefault();
          lastTriggerRef.current?.focus();
        }}
      >
        <Dialog.Close className="shiguang-choice-close" aria-label={english ? "Close choices" : "关闭选择界面"}>×</Dialog.Close>
        <Dialog.Title className="shiguang-choice-title">{english ? "Where would you like to start?" : "从哪里开始？"}</Dialog.Title>
        <Dialog.Description className="shiguang-choice-description">
          {english
            ? "Make a film from your story on the web, or start first in the WeChat mini program."
            : "用网页把故事做成影像，也可以先用微信小程序开始。"}
        </Dialog.Description>
        <MakerChoiceLinks english={english} />
      </Dialog.Content>
    </Dialog.Portal>
    </Dialog.Root>
  );
}
