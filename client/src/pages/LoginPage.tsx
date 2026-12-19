import {
  useUiLanguage,
  useUiText as useDesktopUiText,
} from "@/features/uiLanguage/UiLanguage";
import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import AuthEntryPanel from "@/features/auth/views/AuthEntryPanel";
import { readMobileReturnPath } from "@/features/auth/mobileReturnPath";
import { useNayin } from "@/features/nayin/NayinContext";
import type { NayinElement } from "@/features/nayin/nayin";
import { formatTodayIdentity } from "@/features/nayin/dailyPresentation";
import { formatTodayIdentityEn } from "@/features/nayin/todayIdentityEn";
import DailyDrinkHero from "@/features/nayin/views/DailyDrinkHero";
import BeverageAmbience from "@/features/nayin/views/BeverageAmbience";
import WuxingParticles from "@/features/nayin/views/WuxingParticles";
import { WuxingPourContent } from "@/features/nayin/views/WuxingPourReveal";
import { TeapotRestingBody } from "@/features/nayin/views/TeapotBodyArt";

/** 纳音登录页：每个五行用自己那套小图标；五行都有各自的图标。 */
const LOGIN_ICON_SET: Partial<Record<NayinElement, "coconut" | "teapot" | "beer" | "tea" | "coffee">> = {
  water: "coconut",
  fire: "teapot",
  metal: "beer",
  wood: "tea",
  earth: "coffee",
};

export default function LoginPage() {
  const _ui = useDesktopUiText();
  const { language } = useUiLanguage();
  const [aboutOpen, setAboutOpen] = useState(false);
  const { today, visualTheme } = useNayin();
  const reduceMotion = useReducedMotion();
  const returnPath =
    typeof window === "undefined"
      ? null
      : readMobileReturnPath(window.location.search);

  if (visualTheme === "nayin") {
    return (
      <div className="relative min-h-dvh bg-background text-foreground">
        <BeverageAmbience />
        <WuxingParticles />
        <main className="relative z-10 mx-auto flex w-full max-w-7xl flex-col items-center gap-7 px-4 py-6 sm:px-6 sm:py-8 lg:gap-10 lg:px-8">
          <header className="flex w-full justify-center" aria-label={_ui("今日标识")}>
            <DailyDrinkHero
              today={today}
              compact
              brandName="拾光"
              language={language === "en" ? "en" : "zh"}
              pour={{
                open: aboutOpen,
                onToggle: () => setAboutOpen(open => !open),
                onHoverOpen: () => setAboutOpen(true),
                variant: "login",
                contentId: "about-shiguang",
              }}
            />
          </header>
          <WuxingPourContent
            element={today.element}
            open={aboutOpen}
            contentId="about-shiguang"
            divider="none"
          >
            <div className="mx-auto w-full max-w-sm">
              <AuthEntryPanel
                returnPath={returnPath}
                variant="email"
                hidePairingEntry
                iconSet={LOGIN_ICON_SET[today.element]}
              />
            </div>
          </WuxingPourContent>
          <div
            className={`flex w-full max-w-5xl items-center gap-4${
              today.element === "fire" ? " mt-9 sm:mt-12" : ""
            }`}
          >
            <span
              className="h-px flex-1"
              style={{ background: "var(--nayin-border)" }}
            />
            <p className="text-balance text-center font-mono text-[11px] text-muted-foreground/80">
              {language === "en"
                ? formatTodayIdentityEn(today)
                    .split(" · ")
                    .map((part, i) => (
                      <span key={part}>
                        {i > 0 ? " · " : null}
                        <span className="whitespace-nowrap">{part}</span>
                      </span>
                    ))
                : formatTodayIdentity(today)}
            </p>
            <span
              className="h-px flex-1"
              style={{ background: "var(--nayin-border)" }}
            />
          </div>
          {/* 茶壶展开后：壶盖和热气留在上面，壶身落在日期行下面，中间是四个图标。 */}
          <AnimatePresence initial={false}>
            {today.element === "fire" && aboutOpen ? (
              <motion.div
                key="teapot-resting-body"
                className="-mt-5 flex justify-center pl-7"
                style={{ originY: 0 }}
                initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -150, scale: 0.7, rotate: -8 }}
                animate={{
                  opacity: 1,
                  y: 0,
                  scale: 1,
                  rotate: 0,
                  transition: reduceMotion ? { duration: 0.2 } : {
                    opacity: { duration: 0.25, delay: 0.3 },
                    y: { type: "spring", stiffness: 140, damping: 11, mass: 0.9, delay: 0.3 },
                    scale: { type: "spring", stiffness: 220, damping: 12, delay: 0.3 },
                    rotate: { type: "spring", stiffness: 160, damping: 9, delay: 0.3 },
                  },
                }}
                exit={
                  reduceMotion
                    ? { opacity: 0, transition: { duration: 0.15 } }
                    : {
                        opacity: 0,
                        y: -150,
                        scale: 0.7,
                        transition: { duration: 0.35, ease: [0.4, 0, 1, 1] },
                      }
                }
              >
                <TeapotRestingBody className="h-24 w-32" />
              </motion.div>
            ) : null}
          </AnimatePresence>
          <div className="pb-8" />
        </main>
      </div>
    );
  }

  return (
    <div className="shiguang-login-page relative min-h-dvh bg-background text-foreground">
      <main className="shiguang-login-shell relative z-10 mx-auto flex w-full max-w-7xl flex-col items-center px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <header
          className="shiguang-login-hero flex w-full justify-center"
          aria-label={_ui("拾光家忆")}
        >
          <div className="shiguang-login-brand text-center">
            <div className="shiguang-login-logo" aria-label="Drinking Time">
              <picture>
                <source srcSet="/shiguang/login-logo.webp" type="image/webp" />
                <img
                  className="shiguang-login-logo-img"
                  src="/shiguang/login-logo.png"
                  alt="Drinking Time"
                  width={1442}
                  height={351}
                  decoding="async"
                />
              </picture>
            </div>
            <img
              className="shiguang-login-hero-cn"
              src="/shiguang/login-hero-shiguang.svg"
              alt={_ui("拾光")}
              width={133}
              height={57}
              decoding="async"
            />
          </div>
        </header>

        <section
          className="shiguang-login-card relative mt-2 w-full max-w-md px-5 pb-7 pt-3 sm:px-8 sm:pb-9 sm:pt-4"
          aria-label={_ui("登录拾光")}
        >
          <p className="mb-3 text-center text-[10px] tracking-[0.28em] text-muted-foreground">
            {_ui("把故事带回这一页")}</p>
          <AuthEntryPanel returnPath={returnPath} variant="email" />
        </section>
      </main>
    </div>
  );
}
