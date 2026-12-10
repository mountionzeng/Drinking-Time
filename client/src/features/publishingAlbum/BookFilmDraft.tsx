import { useEffect, useMemo, useRef, useState } from "react";
import type { RouterOutputs } from "@/lib/trpc";
import { useStorySpine } from "../storyAgent/spine/storySpine";
import {
  InlineChatComposer,
  type InlineChatComposerHandle,
} from "../storyAgent/views/InlineChatComposer";
import type { ComposerImage } from "../storyAgent/views/imageGenerationDraft";
import { filmImageEvent, focusFilmShot } from "./bookFilmFocus";
import {
  readFilmFrames,
  restoreFilmThumbnails,
  writeFilmFrames,
} from "@shared/bookFilmFrames";
import { inlineImageToken } from "@shared/inlineChatImages";
import { bookMotionModels } from "@shared/bookMotionModels";
import { BookCutModelConfirmation } from "./BookCutModelConfirmation";

type Plan = Extract<
  RouterOutputs["warehouseVideoSequence"]["shotFilmPlan"]["plan"],
  { mode: "coverage" }
>;
function splitNotes(text: string) {
  const clauses = (text || "")
    .replace(/^(?:视频|运镜提示词)[｜|][^：:]*[：:]/u, "")
    .split(/(?<=[。！？])/u)
    .map(x => x.trim())
    .filter(Boolean);
  const cut = Math.ceil(clauses.length / 2);
  return [clauses.slice(0, cut).join(""), clauses.slice(cut).join("")];
}
function initialText(plan: Plan) {
  const picture = splitNotes(plan.picture),
    camera = splitNotes(plan.videoDirection);
  return writeFilmFrames(
    plan.beats.map((beat, i) => ({
      imageId: plan.frame.id,
      seconds: i
        ? plan.durationSec - plan.input.segmentSeconds
        : plan.input.segmentSeconds,
      cropPercent: i ? 70 : 100,
      description: [picture[i], camera[i], beat.direction]
        .filter(Boolean)
        .join("\n"),
    }))
  );
}
export function BookFilmDraft({
  plan,
  images,
  messageId,
  hasOrder,
  onReady,
}: {
  plan: Plan;
  images: ComposerImage[];
  messageId: string;
  hasOrder: boolean;
  onReady?(): void;
}) {
  const { storyId } = plan.input;
  const accountId = useStorySpine(s => s.accountId);
  const storageKey = JSON.stringify([
    "book-film-draft",
    accountId,
    storyId,
    plan.chapterId,
    plan.moduleId,
    messageId,
    plan.frame.id,
    plan.chapterRevision,
  ]);
  const initial = useMemo(() => initialText(plan), [plan]);
  const [text, setText] = useState(() => {
    try {
      return restoreFilmThumbnails(localStorage.getItem(storageKey) ?? initial);
    } catch {
      return initial;
    }
  });
  const [settled, setSettled] = useState(text),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [picked, setPicked] = useState<ComposerImage[]>([]);
  const field = useRef<HTMLDivElement>(null),
    editor = useRef<InlineChatComposerHandle>(null);
  const replaceAt = useRef<number | null>(null);
  const scope = { storyId, chapterId: plan.chapterId, moduleId: plan.moduleId };
  const save = (value: string) => {
    setText(value);
    setError("");
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      setError("这份修改只保存在当前页面。");
    }
  };
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 350);
    return () => clearTimeout(timer);
  }, [text]);
  const available = useMemo(() => {
    const byId = new Map([...images, ...picked].map(i => [i.imageId, i]));
    if (!byId.has(plan.frame.id))
      byId.set(plan.frame.id, {
        key: "image:" + plan.frame.id,
        imageId: plan.frame.id,
        imageUrl: plan.frame.url,
        label: "#" + plan.frame.id,
      });
    return [...byId.values()];
  }, [images, picked, plan.frame]);
  useEffect(() => {
    const target = field.current;
    if (!target) return;
    const leave = (event: Event) => {
      const node = event.target;
      if (!(node instanceof Element) || field.current?.contains(node)) return;
      if (
        node.closest(
          '#editing-material-warehouse,[aria-label="打开仓库"],[data-radix-popper-content-wrapper],[role="dialog"]'
        )
      )
        return;
      delete target.dataset.editingFilmStory;
      replaceAt.current = null;
    };
    const receive = (event: Event) => {
      const e = event as CustomEvent<{
        storyId: number;
        imageId: number;
        imageUrl: string;
      }>;
      if (busy || e.detail?.storyId !== storyId) return;
      const { imageId, imageUrl } = e.detail;
      e.preventDefault();
      const image = {
        key: "image:" + imageId,
        imageId,
        imageUrl,
        label: "#" + imageId,
      };
      setPicked(prev => [...prev.filter(i => i.imageId !== imageId), image]);
      if (replaceAt.current !== null) {
        const index = replaceAt.current;
        replaceAt.current = null;
        let n = 0;
        save(
          text.replace(/\[\[ref:image%3A\d+\]\]/giu, old =>
            n++ === index ? inlineImageToken(imageId) : old
          )
        );
      } else if (!editor.current?.insert(image))
        setError("请先将光标放到要加图的位置。");
    };
    document.addEventListener("pointerdown", leave, true);
    document.addEventListener("focusin", leave, true);
    target.addEventListener(filmImageEvent, receive);
    return () => {
      target.removeEventListener(filmImageEvent, receive);
      document.removeEventListener("pointerdown", leave, true);
      document.removeEventListener("focusin", leave, true);
    };
  }, [busy, text, storageKey, storyId]);
  const parsed = readFilmFrames(text, plan.durationSec);
  const frames = "frames" in parsed ? parsed.frames : undefined;
  const total = frames?.reduce((s, f) => s + f.seconds, 0);
  const input = frames &&
    total && {
      ...plan.input,
      segmentSeconds: frames[0].seconds,
      bookCut: {
        ...plan.input.bookCut!,
        durationSec: total,
        coverageFrames: frames,
      },
    };
  const unchanged = hasOrder && text.trim() === initial.trim();
  return (
    <div className="space-y-2">
      <p className="text-muted-foreground">
        点文字可改画面描述、秒数和取景。点缩略图可换图。要加图，先把光标放在文字中，再从仓库选图。
      </p>
      <div
        ref={field}
        onFocusCapture={() => {
          field.current!.dataset.editingFilmStory = String(storyId);
          focusFilmShot(scope);
        }}
        onPointerDownCapture={e => {
          field.current!.dataset.editingFilmStory = String(storyId);
          const chip =
            e.target instanceof Element &&
            e.target.closest<HTMLElement>("[data-ref-key]");
          replaceAt.current = chip
            ? Array.from(
                field.current!.querySelectorAll("[data-ref-key]")
              ).indexOf(chip)
            : null;
          focusFilmShot({ ...scope, open: Boolean(chip) });
        }}
      >
        <InlineChatComposer
          ref={editor}
          filmDraft
          label={"第 " + plan.shotNo + " 镜视频方案"}
          value={text}
          images={available}
          disabled={busy}
          sharedThumbnailPreview
          onChange={save}
          onError={setError}
          placeholder="插入仓库图片，写下秒数和画面描述"
        />
      </div>
      {plan.input.motionProfile && (
        <p className="text-muted-foreground">
          {bookMotionModels[plan.input.motionProfile].label}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {"error" in parsed ? (
        <p role="status">{parsed.error}</p>
      ) : unchanged ? (
        <p>修改方案后会重新报价，原单回执保留在上方。</p>
      ) : settled !== text ? (
        <p role="status">正在核对修改后的方案…</p>
      ) : (
        input && (
          <BookCutModelConfirmation
            key={JSON.stringify(input)}
            receiptKey={storageKey + JSON.stringify(frames)}
            input={input}
            placements={[]}
            onReady={onReady}
            onSubmitting={setBusy}
          />
        )
      )}
    </div>
  );
}
