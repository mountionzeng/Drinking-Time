import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { useState } from "react";
import AuthEntryPanel from "@/features/auth/views/AuthEntryPanel";
import { readMobileReturnPath } from "@/features/auth/mobileReturnPath";
import { useNayin } from "@/features/nayin/NayinContext";
import { formatTodayIdentity } from "@/features/nayin/dailyPresentation";
import DailyDrinkHero from "@/features/nayin/views/DailyDrinkHero";
import BeverageAmbience from "@/features/nayin/views/BeverageAmbience";
import WuxingParticles from "@/features/nayin/views/WuxingParticles";
import { WuxingPourContent } from "@/features/nayin/views/WuxingPourReveal";

export default function LoginPage() {
  const _ui = useDesktopUiText();
  const [aboutOpen, setAboutOpen] = useState(false);
  const { today, visualTheme } = useNayin();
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
              pour={{
                open: aboutOpen,
                onToggle: () => setAboutOpen(open => !open),
                contentId: "about-shiguang",
              }}
            />
          </header>
          <WuxingPourContent
            element={today.element}
            open={aboutOpen}
            contentId="about-shiguang"
          >
            <div className="space-y-2.5 text-left">
              <p className="text-sm leading-relaxed text-foreground">
                {_ui("在拾光，和聊聊说起一段经历。")}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {_ui("那些舍不得忘记的回忆，会慢慢变成可以看见的故事和画面。")}</p>
            </div>
          </WuxingPourContent>
          <div className="flex w-full max-w-5xl items-center gap-4">
            <span
              className="h-px flex-1"
              style={{ background: "var(--nayin-border)" }}
            />
            <p className="text-center font-mono text-[11px] text-muted-foreground/80">
              {formatTodayIdentity(today)}
            </p>
            <span
              className="h-px flex-1"
              style={{ background: "var(--nayin-border)" }}
            />
          </div>
          <div className="w-full max-w-sm pb-8">
            <AuthEntryPanel returnPath={returnPath} variant="email" />
          </div>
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
