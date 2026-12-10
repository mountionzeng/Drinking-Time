import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { useUiLanguage } from "@/features/uiLanguage/UiLanguage";
import { DailyLetterBody, DailyLetterDate } from "./DailyLetterBody";
import {
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Pencil,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  dailyLetterDateLabel as dateLabel,
  dailyLetterTimestampLabel as timestampLabel,
} from "@/features/analysis/dailyLetterFormat";
import {
  clearLocalGuestEmotionAnalysisProfile,
  getOrCreateLocalEmotionGuestId,
  loadLocalGuestEmotionAnalysisProfile,
  normalizeEmotionAnalysisProfile,
  normalizeEmotionDailyLetter,
  type SaveEmotionAnalysisProfileInput,
} from "@/features/analysis/emotionAnalysis";
import EmotionAnalysisInvitePanel from "@/features/analysis/views/EmotionAnalysisInvitePanel";
import { publicDailyLetterForDate } from "@/features/analysis/publicDailyLetter";
import { useNayin } from "@/features/nayin/NayinContext";
import { useDailyAlmanac } from "@/features/nayin/hooks/useDailyAlmanac";
import DailyAtmospherePanel from "@/features/nayin/views/DailyAtmospherePanel";
import { trpc } from "@/lib/trpc";

const DAILY_LETTER_SEEN_PREFIX = "dt:dailyLetterSeen";
const PUBLIC_DAILY_LETTER_SEEN_KEY = "dt:publicDailyLetterSeen";

export function dailyLetterSeenKey(userId: number) {
  return `${DAILY_LETTER_SEEN_PREFIX}:${userId}`;
}

export function shouldShowDailyLetter(
  profileDate: string,
  seenDate: string | null,
  closedDate: string | null
) {
  return Boolean(
    profileDate && profileDate !== seenDate && profileDate !== closedDate
  );
}

export function shouldShowInitialProfileSetup(params: {
  querySucceeded: boolean;
  hasProfile: boolean;
  forceOpen: boolean;
  today: string;
  seenDate: string | null;
  closedDate: string | null;
}) {
  return Boolean(
    params.querySucceeded &&
      !params.hasProfile &&
      (params.forceOpen ||
        shouldShowDailyLetter(params.today, params.seenDate, params.closedDate))
  );
}

export function shouldMarkDailyLetterSeen(
  selectedDate: string,
  profileDate: string
) {
  return Boolean(profileDate && selectedDate === profileDate);
}

export function nextDailyLetterDate(
  current: string,
  profileDate: string,
  previousProfileDate: string,
  availableDates: string[]
) {
  if (!profileDate) return current;
  if (profileDate !== previousProfileDate) return profileDate;
  return current && availableDates.includes(current) ? current : profileDate;
}

function readSeenDate(userId: number) {
  try {
    return window.localStorage.getItem(dailyLetterSeenKey(userId));
  } catch {
    return null;
  }
}

function writeSeenDate(userId: number, date: string) {
  try {
    window.localStorage.setItem(dailyLetterSeenKey(userId), date);
  } catch {
    // 浏览器禁用本地存储时，只影响“当天只展示一次”，不影响回信本身。
  }
}

function readPublicSeenDate() {
  try {
    return window.localStorage.getItem(PUBLIC_DAILY_LETTER_SEEN_KEY);
  } catch {
    return null;
  }
}

function writePublicSeenDate(date: string) {
  try {
    window.localStorage.setItem(PUBLIC_DAILY_LETTER_SEEN_KEY, date);
  } catch {
    // 浏览器禁用本地存储时，只影响“当天只展示一次”。
  }
}

export function dailyLetterGreeting(hour: number) {
  if (hour < 5) return "夜深了，先让自己慢一点";
  if (hour < 11) return "早上好，今天也从容一点";
  if (hour < 14) return "中午好，先照顾好自己";
  if (hour < 19) return "下午好，给自己留点余地";
  return "晚上好，今天辛苦了";
}

export type DailyLetterStorySummary = {
  id: number;
  title: string;
  logline?: string | null;
  summary?: string | null;
  cardCount?: number;
  shotCount?: number;
  activityDates?: string[];
};

export function storiesForDailyLetter(
  stories: readonly DailyLetterStorySummary[],
  letterDate: string
) {
  return stories.filter(story =>
    (story.activityDates ?? []).includes(letterDate)
  );
}

export function dailyLetterStoryPrompt(letterDate: string, summary: string) {
  return [
    `我想以${dateLabel(letterDate)}的这封回信为参考，开始一个新的故事。`,
    "以下是系统生成的回信，不是我的原话；选择这封信不代表我认可其中的事实、情绪或表达偏好。只在我愿意的范围内继续，事实以我明确提供或确认的内容为准，不把回信的猜测写成我的经历。",
    `【回信参考原文】\n${summary.trim()}\n【回信参考结束】`,
  ].join("\n\n");
}

export default function DailyLetterWelcome({
  forceOpen = false,
  suspended = false,
  onRequestClose,
  onStartVisualConversation,
  stories = [],
  onOpenStory,
  onStartLetterStory,
}: {
  forceOpen?: boolean;
  suspended?: boolean;
  onRequestClose?: () => void;
  onStartVisualConversation?: (message: string) => void;
  stories?: DailyLetterStorySummary[];
  onOpenStory?: (storyId: number) => void;
  onStartLetterStory?: (message: string) => void;
}) {
  const _ui = useDesktopUiText();
  const { user } = useAuth();
  const { language } = useUiLanguage();
  const { today, visualTheme } = useNayin();
  const profileQuery = trpc.emotionAnalysis.getProfile.useQuery(undefined, {
    enabled: Boolean(user?.id),
    retry: false,
  });
  const lettersQuery = trpc.emotionAnalysis.listDailyLetters.useQuery(
    { limit: 90 },
    {
      enabled: Boolean(user?.id && profileQuery.isSuccess),
      retry: false,
    }
  );
  const rewriteMut = trpc.emotionAnalysis.rewriteDailyLetter.useMutation();
  const rereadMut = trpc.emotionAnalysis.rereadDailyLetter.useMutation();
  const saveProfileMut = trpc.emotionAnalysis.saveBirthProfile.useMutation();
  const importGuestProfileMut =
    trpc.emotionAnalysis.importGuestProfile.useMutation();
  const utils = trpc.useUtils();
  const [closedDate, setClosedDate] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState("");
  const almanacQuery = useDailyAlmanac(selectedDate || today.cstDateStr);
  const [editingMessage, setEditingMessage] = useState(false);
  const [messageDraft, setMessageDraft] = useState("");
  const [guestProfile, setGuestProfile] = useState(() =>
    loadLocalGuestEmotionAnalysisProfile()
  );
  const [guestImportDismissed, setGuestImportDismissed] = useState(false);
  const lastProfileDateRef = useRef("");
  const requestedLetterDateRef = useRef(
    new URLSearchParams(window.location.search).get("letterDate")
  );
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  /** The letter must not swallow a click on the app's top bar. */
  const [topInset, setTopInset] = useState(0);
  const rereadActionIdRef = useRef<string | null>(null);
  const versionContextQuery =
    trpc.emotionAnalysis.dailyLetterVersionContext.useQuery(
      { letterDate: selectedDate },
      {
        enabled: Boolean(user?.id && selectedDate),
        retry: false,
      }
    );

  const profile = useMemo(
    () => normalizeEmotionAnalysisProfile(profileQuery.data, "server"),
    [profileQuery.data]
  );
  const publicLetter = useMemo(
    () => publicDailyLetterForDate(today.cstDateStr, language),
    [today.cstDateStr, language]
  );
  const saveInitialProfile = useCallback(
    async (input: SaveEmotionAnalysisProfileInput) => {
      const saved = await saveProfileMut.mutateAsync(input);
      await Promise.all([
        utils.emotionAnalysis.getProfile.invalidate(),
        utils.emotionAnalysis.listDailyLetters.invalidate(),
      ]);
      return normalizeEmotionAnalysisProfile(saved, "server") ?? undefined;
    },
    [
      saveProfileMut,
      utils.emotionAnalysis.getProfile,
      utils.emotionAnalysis.listDailyLetters,
    ]
  );
  const importGuestProfile = useCallback(async () => {
    if (!guestProfile || importGuestProfileMut.isPending) return;
    try {
      await importGuestProfileMut.mutateAsync({
        guestId: getOrCreateLocalEmotionGuestId(),
        birthDate: guestProfile.birthDate,
        dailyReference: guestProfile.dailyReference,
        analysisSeed: guestProfile.analysisSeed,
        consentAccepted: true,
        consentText: guestProfile.consentText,
      });
      clearLocalGuestEmotionAnalysisProfile();
      setGuestProfile(null);
      setGuestImportDismissed(false);
      await Promise.all([
        utils.emotionAnalysis.getProfile.invalidate(),
        utils.emotionAnalysis.listDailyLetters.invalidate(),
      ]);
      toast.success("这台设备上的资料和旧话已经带进账号");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "旧话暂时没有带进账号"
      );
    }
  }, [
    guestProfile,
    importGuestProfileMut,
    utils.emotionAnalysis.getProfile,
    utils.emotionAnalysis.listDailyLetters,
  ]);
  const letters = useMemo(
    () =>
      (lettersQuery.data ?? [])
        .map(normalizeEmotionDailyLetter)
        .filter(item => item !== null),
    [lettersQuery.data]
  );
  const profileDate = profile?.dailyReference.todayDate ?? "";
  const letterDates = useMemo(
    () =>
      Array.from(
        new Set(
          [profileDate, ...letters.map(item => item.letterDate)].filter(Boolean)
        )
      ).sort((a, b) => b.localeCompare(a)),
    [letters, profileDate]
  );

  useEffect(() => {
    if (!profileDate) return;
    const requestedDate = requestedLetterDateRef.current;
    if (requestedDate && letterDates.includes(requestedDate)) {
      requestedLetterDateRef.current = null;
      lastProfileDateRef.current = profileDate;
      setSelectedDate(requestedDate);
      return;
    }
    const previousProfileDate = lastProfileDateRef.current;
    const nextDate = nextDailyLetterDate(
      selectedDate,
      profileDate,
      previousProfileDate,
      letterDates
    );
    if (previousProfileDate !== profileDate) {
      lastProfileDateRef.current = profileDate;
      setEditingMessage(false);
    }
    if (nextDate !== selectedDate) setSelectedDate(nextDate);
  }, [letterDates, profileDate, selectedDate]);

  const selectedLetter =
    letters.find(item => item.letterDate === selectedDate) ?? null;
  const selectedReference =
    selectedLetter?.dailyReference ??
    (selectedDate === profileDate ? profile?.dailyReference : null);
  const selectedSeed =
    selectedLetter?.analysisSeed ??
    (selectedDate === profileDate ? profile?.analysisSeed : null);
  const selectedMessage =
    selectedLetter?.userMessage ??
    (selectedDate === profileDate
      ? (profile?.analysisSeed.userMessage ?? "")
      : "");
  const saidAt =
    selectedLetter?.userMessageSaidAt ??
    (selectedMessage && selectedDate === profileDate
      ? (profile?.savedAt ?? null)
      : null);
  const editedAt = selectedLetter?.userMessageEditedAt ?? null;
  const relatedStories = storiesForDailyLetter(stories, selectedDate);
  const userId = user?.id;
  const seenDate = userId ? readSeenDate(userId) : readPublicSeenDate();
  const autoVisible = userId
    ? Boolean(profile) &&
      shouldShowDailyLetter(profileDate, seenDate, closedDate)
    : shouldShowDailyLetter(publicLetter.date, seenDate, closedDate);
  const visible = !suspended && (forceOpen || autoVisible);
  const initialProfileSetupVisible = !suspended && shouldShowInitialProfileSetup({
    querySucceeded: profileQuery.isSuccess,
    hasProfile: Boolean(profile),
    forceOpen,
    today: today.cstDateStr,
    seenDate,
    closedDate,
  });

  useEffect(() => {
    if (!editingMessage) setMessageDraft(selectedMessage);
  }, [editingMessage, selectedMessage, selectedDate]);

  const closeLetter = useCallback(() => {
    if (userId && shouldMarkDailyLetterSeen(selectedDate, profileDate)) {
      writeSeenDate(userId, profileDate);
      setClosedDate(profileDate);
    } else if (!userId) {
      writePublicSeenDate(publicLetter.date);
      setClosedDate(publicLetter.date);
    }
    setEditingMessage(false);
    onRequestClose?.();
  }, [onRequestClose, profileDate, publicLetter.date, selectedDate, userId]);

  const dismissInitialProfileSetup = useCallback(() => {
    if (userId) writeSeenDate(userId, today.cstDateStr);
    setClosedDate(today.cstDateStr);
    onRequestClose?.();
  }, [onRequestClose, today.cstDateStr, userId]);

  const leaveLetterForStory = useCallback(() => {
    if (userId && profileDate) {
      writeSeenDate(userId, profileDate);
      setClosedDate(profileDate);
    } else if (!userId) {
      writePublicSeenDate(publicLetter.date);
      setClosedDate(publicLetter.date);
    }
    setEditingMessage(false);
    onRequestClose?.();
  }, [onRequestClose, profileDate, publicLetter.date, userId]);

  useEffect(() => {
    if (!visible) return;
    const bar = document.querySelector<HTMLElement>(".app-topbar");
    if (!bar) return;
    const measure = () =>
      setTopInset(Math.round(bar.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    // Closing on pointerdown lets the same click reach the bar's own button.
    const onPointerDown = (event: Event) => {
      if (event.target instanceof Node && bar.contains(event.target))
        closeLetter();
    };
    bar.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      observer.disconnect();
      bar.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [closeLetter, visible]);

  useEffect(() => {
    if (!visible) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const dialog = dialogRef.current;
    dialog?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeLetter();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        )
      );
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [closeLetter, visible]);

  const beginEditing = () => {
    if (!selectedLetter) return;
    setMessageDraft(selectedMessage);
    setEditingMessage(true);
  };

  const saveMessage = async () => {
    if (!selectedDate || !selectedLetter || rewriteMut.isPending) return;
    try {
      await rewriteMut.mutateAsync({
        letterDate: selectedDate,
        userMessage: messageDraft,
        expectedRevision: selectedLetter.revision,
      });
      await Promise.all([
        utils.emotionAnalysis.listDailyLetters.invalidate(),
        utils.emotionAnalysis.getProfile.invalidate(),
      ]);
      setEditingMessage(false);
      toast.success("这一天的话已保存，会用于之后的新来信");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "回信暂时没有改好");
    }
  };

  const rereadLetter = async () => {
    if (!selectedDate || !selectedLetter || rereadMut.isPending) return;
    const actionId =
      rereadActionIdRef.current ??
      `reread-click:${selectedDate}:${crypto.randomUUID()}`;
    rereadActionIdRef.current = actionId;
    try {
      await rereadMut.mutateAsync({
        letterDate: selectedDate,
        expectedRevision: selectedLetter.revision,
        actionId,
      });
      rereadActionIdRef.current = null;
      await Promise.all([
        utils.emotionAnalysis.listDailyLetters.invalidate(),
        utils.emotionAnalysis.getProfile.invalidate(),
        utils.emotionAnalysis.dailyLetterVersionContext.invalidate({
          letterDate: selectedDate,
        }),
      ]);
      toast.success("已经用最新的记忆重新读了一遍");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "这封信暂时没有读好"
      );
    }
  };

  const startVisualConversation = async () => {
    const message = messageDraft.trim();
    if (
      !message ||
      !selectedDate ||
      !selectedLetter ||
      rewriteMut.isPending ||
      !onStartVisualConversation
    ) {
      return;
    }
    try {
      if (message !== selectedMessage.trim()) {
        await rewriteMut.mutateAsync({
          letterDate: selectedDate,
          userMessage: message,
          expectedRevision: selectedLetter.revision,
        });
        await Promise.all([
          utils.emotionAnalysis.listDailyLetters.invalidate(),
          utils.emotionAnalysis.getProfile.invalidate(),
        ]);
      }
      closeLetter();
      onStartVisualConversation(message);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "这句话暂时没有带进聊聊"
      );
    }
  };

  const openRelatedStory = (storyId: number) => {
    leaveLetterForStory();
    onOpenStory?.(storyId);
  };

  const startStoryFromLetter = () => {
    if (!selectedReference?.summary.trim() || !onStartLetterStory) return;
    const message = dailyLetterStoryPrompt(
      selectedDate,
      selectedReference.summary
    );
    leaveLetterForStory();
    onStartLetterStory(message);
  };

  if (!userId) {
    if (!visible) return null;
    return (
      <div
        className={`${visualTheme === "shiguang" ? "daily-letter-backdrop" : ""} fixed inset-0 z-[100] overflow-y-auto bg-background/95 px-4 py-6`}
        role="dialog"
        aria-modal="true"
        aria-label={_ui("今日来信")}
      >
        <section
          ref={dialogRef}
          tabIndex={-1}
          className="mx-auto flex min-h-full w-full max-w-2xl items-center outline-none"
        >
          <div
            className={
              visualTheme === "shiguang"
                ? "daily-letter-paper w-full px-6 py-8 sm:px-10"
                : "w-full border-y py-8"
            }
          >
            <header className="flex items-start justify-between gap-5">
              <div>
                <p className="text-[10px] text-muted-foreground">
                  {publicLetter.date} {_ui("· 写给今天打开页面的你")}</p>
                <h1 className="font-chat-brand mt-2 text-3xl font-normal text-foreground">
                  {dailyLetterGreeting(new Date().getHours())}
                </h1>
              </div>
              <button
                type="button"
                onClick={closeLetter}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={_ui("收起今日来信")}
                title={_ui("收起今日来信")}
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="mt-7 space-y-4 border-t pt-6">
              {publicLetter.paragraphs.map(paragraph => (
                <p
                  key={paragraph}
                  className="text-sm leading-7 text-foreground"
                >
                  {paragraph}
                </p>
              ))}
            </div>

            <div className="mt-7 flex justify-end border-t pt-4">
              <button
                type="button"
                onClick={closeLetter}
                className="px-2 py-2 text-xs text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {_ui("把信收好，开始今天")}</button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (profileQuery.isSuccess && guestProfile && !guestImportDismissed) {
    const localMessageCount =
      guestProfile.analysisSeed.messageHistory?.length ??
      (guestProfile.analysisSeed.userMessage ? 1 : 0);
    return (
      <div
        className={`${visualTheme === "shiguang" ? "daily-letter-backdrop" : ""} fixed inset-0 z-[100] overflow-y-auto bg-background/95 px-4 py-6`}
        role="dialog"
        aria-modal="true"
        aria-label={_ui("导入本机资料")}
      >
        <section className="mx-auto flex min-h-full w-full max-w-xl items-center">
          <div
            className={
              visualTheme === "shiguang"
                ? "daily-letter-paper w-full px-6 py-8 sm:px-10"
                : "w-full border-y py-8"
            }
          >
            <p className="text-[10px] text-muted-foreground">
              {_ui("登录成功 · 由你决定")}</p>
            <h1 className="font-chat-brand mt-2 text-3xl font-normal text-foreground">
              {_ui("把这台设备上的旧话带进账号吗？")}</h1>
            <p className="mt-4 text-sm leading-7 text-muted-foreground">
              {_ui("我们找到了生日")}{" "}{guestProfile.birthDate}
              {localMessageCount
                ? _ui("，以及 {0} 条你说过的话", [localMessageCount])
                : _ui("和一份本地资料")}
              {_ui("。带进账号后，换设备也能接着聊。")}</p>
            {profile ? (
              <p className="mt-2 text-xs leading-6 text-muted-foreground/80">
                {_ui("账号已经有生日资料，因此这里只合并旧话和缺少的地点，不覆盖账号里的生日。")}</p>
            ) : null}
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void importGuestProfile()}
                disabled={importGuestProfileMut.isPending}
                className="inline-flex h-10 items-center gap-2 rounded-md px-4 text-xs font-medium text-white disabled:opacity-50"
                style={{ background: "var(--nayin-accent)" }}
              >
                {importGuestProfileMut.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                {_ui("带进账号")}</button>
              <button
                type="button"
                onClick={() => setGuestImportDismissed(true)}
                disabled={importGuestProfileMut.isPending}
                className="h-10 rounded-md px-4 text-xs text-muted-foreground hover:bg-foreground/[0.04]"
              >
                {_ui("暂时不带")}</button>
            </div>
            <p className="mt-4 text-[10px] leading-5 text-muted-foreground/70">
              {_ui("暂时不带不会删除本机内容；下次登录仍可以再决定。")}</p>
          </div>
        </section>
      </div>
    );
  }

  if (initialProfileSetupVisible) {
    return (
      <div
        className={`${visualTheme === "shiguang" ? "daily-letter-backdrop" : ""} fixed inset-0 z-[100] overflow-y-auto bg-background/95 px-4 py-6`}
        role="dialog"
        aria-modal="true"
        aria-label={_ui("第一次写回信")}
      >
        <section
          ref={dialogRef}
          tabIndex={-1}
          className={
            visualTheme === "shiguang"
              ? "daily-letter-paper mx-auto w-full max-w-3xl px-6 py-8 outline-none sm:px-10"
              : "mx-auto w-full max-w-3xl outline-none"
          }
        >
          <header
            className="flex items-start justify-between gap-5 border-b pb-5"
            style={{ borderColor: "var(--nayin-border)" }}
          >
            <div>
              <p className="text-[10px] text-muted-foreground">
                {_ui("只需填写一次，之后可以随时修改")}</p>
              <h1 className="font-chat-brand mt-2 text-3xl font-normal text-foreground">
                {_ui("先留一点关于你的信息")}</h1>
              <p className="mt-2 text-xs leading-6 text-muted-foreground">
                {_ui("这些资料会保存在你的账号里。今天的回信会由服务器重新计算， 不再使用浏览器里的固定模板。")}</p>
            </div>
            <button
              type="button"
              onClick={dismissInitialProfileSetup}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={_ui("暂时跳过资料设置")}
              title={_ui("暂时跳过资料设置")}
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <EmotionAnalysisInvitePanel
            today={today}
            almanac={almanacQuery.data}
            profile={null}
            profileLoading={
              profileQuery.isFetching ||
              almanacQuery.isLoading ||
              saveProfileMut.isPending
            }
            onSaveProfile={saveInitialProfile}
            embedded
            compactEntry
            persistLocalProfile={false}
          />
          <div
            className="mt-2 flex justify-end border-t pt-4"
            style={{ borderColor: "var(--nayin-border)" }}
          >
            <button
              type="button"
              onClick={dismissInitialProfileSetup}
              className="px-2 py-2 text-xs text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {_ui("暂时跳过，先去创作")}</button>
          </div>
        </section>
      </div>
    );
  }

  if (!visible || !profile || !selectedReference || !selectedSeed) return null;

  const messageChanged = messageDraft.trim() !== selectedMessage.trim();
  const currentVersionContext =
    versionContextQuery.data?.versions.find(
      version => version.id === versionContextQuery.data?.currentVersionId
    ) ??
    versionContextQuery.data?.versions.at(-1) ??
    null;

  return (
    <div
      className={`${visualTheme === "shiguang" ? "daily-letter-backdrop" : ""} fixed inset-x-0 bottom-0 z-[100] overflow-y-auto bg-background/95 px-4 py-6`}
      style={{ top: topInset }}
      role="dialog"
      aria-modal="true"
      aria-label={_ui("你的每日回信")}
      onClick={event => {
        if (event.target === event.currentTarget) closeLetter();
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className={
          visualTheme === "shiguang"
            ? "daily-letter-paper mx-auto w-full max-w-3xl px-6 py-8 outline-none sm:px-10"
            : "mx-auto w-full max-w-3xl outline-none"
        }
      >
        <header
          className="flex items-start justify-between gap-5 border-b pb-5"
          style={{ borderColor: "var(--nayin-border)" }}
        >
          <div className="min-w-0">
            <p className="text-[10px] text-muted-foreground">
              <DailyLetterDate date={selectedDate} />
            </p>
            <h1 className="font-chat-brand mt-2 text-3xl font-normal text-foreground">
              {selectedDate === profileDate
                ? dailyLetterGreeting(new Date().getHours())
                : _ui("{0}的回信", [dateLabel(selectedDate)])}
            </h1>
          </div>
          <button
            type="button"
            onClick={closeLetter}
            className="daily-letter-close inline-flex h-9 w-9 shrink-0 items-center justify-center text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={_ui("收起回信")}
            title={_ui("收起回信")}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div
          className="flex items-center gap-3 border-b py-3"
          style={{ borderColor: "var(--nayin-border)" }}
        >
          <CalendarDays className="h-4 w-4 shrink-0 text-nayin" />
          <label
            htmlFor="daily-letter-date"
            className="text-xs text-muted-foreground"
          >
            {_ui("想翻回哪一天")}</label>
          <select
            id="daily-letter-date"
            value={selectedDate}
            disabled={rewriteMut.isPending}
            onChange={event => {
              setSelectedDate(event.target.value);
              setEditingMessage(false);
            }}
            className="min-w-0 bg-transparent text-xs font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60"
          >
            {letterDates.map(date => (
              <option key={date} value={date}>
                {date === profileDate ? _ui("今天 · {0}", [date]) : date}
              </option>
            ))}
          </select>
          {lettersQuery.isFetching && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
          )}
        </div>

        <DailyAtmospherePanel
          today={today}
          almanac={almanacQuery.data}
          loading={almanacQuery.isLoading}
          embedded
          compact
        />

        <section
          className="border-b py-5"
          style={{ borderColor: "var(--nayin-border)" }}
          aria-label={_ui("你在这天说的话")}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-nayin" />
              <h2 className="font-chat-brand text-lg font-normal text-foreground">
                {_ui("给来信的留言")}</h2>
            </div>
            {!editingMessage && (
              <button
                type="button"
                onClick={beginEditing}
                disabled={!selectedLetter || lettersQuery.isFetching}
                className="inline-flex h-8 items-center gap-1.5 px-2 text-xs text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-50"
              >
                <Pencil className="h-3 w-3" />
                {!selectedLetter
                  ? _ui("整理中")
                  : selectedMessage
                    ? _ui("修改")
                    : _ui("写一点")}
              </button>
            )}
          </div>

          {editingMessage ? (
            <div className="mt-3">
              <textarea
                value={messageDraft}
                onChange={event => setMessageDraft(event.target.value)}
                rows={4}
                maxLength={800}
                placeholder={_ui("今天发生了什么，或者你现在是什么感受？")}
                className="w-full resize-none border-0 bg-transparent p-0 text-sm leading-7 text-foreground outline-none placeholder:text-muted-foreground/55 focus:ring-0"
                autoFocus
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void saveMessage()}
                  disabled={!messageChanged || rewriteMut.isPending}
                  className="inline-flex h-9 items-center gap-2 rounded-md px-3 text-xs font-medium text-white transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ background: "var(--nayin-accent)" }}
                >
                  {rewriteMut.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  {_ui("记下这句")}</button>
                {selectedDate === profileDate && onStartVisualConversation ? (
                  <button
                    type="button"
                    onClick={() => void startVisualConversation()}
                    disabled={!messageDraft.trim() || rewriteMut.isPending}
                    className="group inline-flex h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium text-foreground transition-colors hover:border-[var(--nayin-accent)] hover:bg-[var(--nayin-glow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                    style={{ borderColor: "var(--nayin-border)" }}
                  >
                    {rewriteMut.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImageIcon className="h-3.5 w-3.5 text-nayin transition-transform group-hover:scale-110" />
                    )}
                    {_ui("把今天的想法做成画面")}</button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setEditingMessage(false)}
                  className="h-9 px-2 text-xs text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {_ui("先放着")}</button>
              </div>
            </div>
          ) : (
            <>
              <p className="mt-3 text-sm leading-7 text-foreground">
                {selectedMessage ||
                  _ui("这里还没有单独给来信留言；已保存的书稿也可以作为创作参考。")}
              </p>
              {(saidAt || editedAt) && (
                <p className="mt-1 text-[9px] text-muted-foreground/65">
                  {saidAt ? _ui("说于 {0}", [timestampLabel(saidAt)]) : ""}
                  {saidAt && editedAt ? " · " : ""}
                  {editedAt ? _ui("改于 {0}", [timestampLabel(editedAt)]) : ""}
                </p>
              )}
            </>
          )}
          <p className="mt-3 text-[10px] leading-5 text-muted-foreground/70">
            {_ui("来信可以参考你保存的文章，延续创作话题；不会把故事当成你的真实经历。")}</p>
        </section>

        {relatedStories.length > 0 && onOpenStory ? (
          <section
            className="border-b py-5"
            style={{ borderColor: "var(--nayin-border)" }}
            aria-label={_ui("这天聊过的故事")}
          >
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-nayin" />
              <h2 className="font-chat-brand text-lg font-normal text-foreground">
                {_ui("那天，也聊过这些故事")}</h2>
            </div>
            <div
              className="mt-3 divide-y"
              style={{ borderColor: "var(--nayin-border)" }}
            >
              {relatedStories.map(story => {
                const detail = story.logline?.trim() || story.summary?.trim();
                const counts = [
                  story.cardCount ? `${story.cardCount} 张故事卡` : "",
                  story.shotCount ? `${story.shotCount} 个镜头` : "",
                ].filter(Boolean);
                return (
                  <button
                    key={story.id}
                    type="button"
                    onClick={() => openRelatedStory(story.id)}
                    className="group flex w-full items-center gap-4 py-3 text-left transition-colors hover:text-[var(--nayin-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground transition-colors group-hover:text-[var(--nayin-accent)]">
                        {story.title.trim() || _ui("未命名故事")}
                      </span>
                      {detail ? (
                        <span className="mt-1 block truncate text-[11px] text-muted-foreground">
                          {detail}
                        </span>
                      ) : null}
                    </span>
                    {counts.length > 0 ? (
                      <span className="hidden shrink-0 text-[9px] text-muted-foreground/70 sm:block">
                        {counts.join(" · ")}
                      </span>
                    ) : null}
                    <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground transition-colors group-hover:text-[var(--nayin-accent)]">
                      {_ui("继续聊")}<ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="py-6" aria-label={_ui("聊会儿的回信")}>
          <div className="space-y-4">
            <DailyLetterBody summary={selectedReference.summary} date={selectedDate} />
          </div>
          <p className="mt-5 text-[9px] text-muted-foreground/60">
            {_ui("第")}{" "}{selectedLetter?.revision ?? 1} {_ui("版")}{selectedLetter?.updatedAt
              ? _ui(" · 更新于 {0}", [timestampLabel(selectedLetter.updatedAt)])
              : ""}
          </p>
          {currentVersionContext ? (
            <p className="mt-2 text-[10px] leading-5 text-muted-foreground/75">
              {currentVersionContext.memoryEvidenceCount > 0
                ? _ui("这版参考了 {0} 条长期记忆", [currentVersionContext.memoryEvidenceCount])
                : _ui("这版没有使用长期记忆")}
              {currentVersionContext.usedAlmanac
                ? _ui(" · 已结合当天黄历")
                : _ui(" · 未使用黄历事实")}
            </p>
          ) : null}
          {selectedDate === profileDate ? (
            <button
              type="button"
              onClick={() => void rereadLetter()}
              disabled={rereadMut.isPending || rewriteMut.isPending}
              className="daily-letter-action mt-4 inline-flex h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium text-foreground transition-colors hover:border-[var(--nayin-accent)] hover:bg-[var(--nayin-glow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-50"
              style={{ borderColor: "var(--nayin-border)" }}
            >
              {rereadMut.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-nayin" />
              )}
              {rereadMut.isPending ? _ui("正在重新读…") : _ui("结合最新创作，再读一遍")}
            </button>
          ) : null}
          {onStartLetterStory ? (
            <button
              type="button"
              onClick={startStoryFromLetter}
              className="daily-letter-action group mt-5 inline-flex h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium text-foreground transition-colors hover:border-[var(--nayin-accent)] hover:bg-[var(--nayin-glow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={{ borderColor: "var(--nayin-border)" }}
            >
              <Sparkles className="h-3.5 w-3.5 text-nayin transition-transform group-hover:rotate-6 group-hover:scale-110" />
              {_ui("把这封回信变成新故事")}</button>
          ) : null}
        </section>

        <div
          className="flex justify-end border-t pt-4"
          style={{ borderColor: "var(--nayin-border)" }}
        >
          <button
            type="button"
            onClick={closeLetter}
            className={`${visualTheme === "shiguang" ? "daily-letter-action px-3" : "px-2"} py-2 text-xs text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
          >
            {_ui("把信收好，继续聊")}</button>
        </div>
      </section>
    </div>
  );
}
