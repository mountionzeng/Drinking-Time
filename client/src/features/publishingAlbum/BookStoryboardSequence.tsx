import { useEffect, useMemo, useState } from "react";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import {
  bookStoryboardSequence,
  framePurpose,
  frameStatus,
  storyboardSequenceText,
} from "@shared/bookStoryboardSequence";

const readEvent = "dt:read-book-storyboard-sequence";
type SequenceRequest = {
  storyId: number;
  accountId: number;
  shotNo?: number;
  reply(text: string): void;
};

export function readVisibleStoryboardSequence(
  storyId: number,
  accountId: number,
  shotNo?: number
) {
  let response: string | undefined;
  const detail: SequenceRequest = {
    storyId,
    accountId,
    shotNo,
    reply: text => {
      response = text;
    },
  };
  window.dispatchEvent(
    new CustomEvent(readEvent, { detail, cancelable: true })
  );
  return response;
}

export function BookStoryboardSequence({
  chapters,
  catalog,
  storyId,
  accountId,
}: {
  chapters: Parameters<typeof bookStoryboardSequence>[0];
  catalog?: Parameters<typeof bookStoryboardSequence>[1];
  storyId: number;
  accountId?: number | null;
}) {
  const ui = useUiText();
  const [open, setOpen] = useState(false);
  const count = chapters.reduce(
    (n, c) =>
      n + (c.blocks.writingStyle?.filter(r => r.format === "shot").length ?? 0),
    0
  );
  const sequence = useMemo(
    () => (open ? bookStoryboardSequence(chapters, catalog) : undefined),
    [open, chapters, catalog]
  );
  useEffect(() => {
    const read = (event: Event) => {
      const request = (event as CustomEvent<SequenceRequest>).detail;
      if (
        event.defaultPrevented ||
        request.storyId !== storyId ||
        request.accountId !== accountId
      )
        return;
      event.preventDefault();
      request.reply(
        storyboardSequenceText(
          sequence ?? bookStoryboardSequence(chapters, catalog),
          request.shotNo
        )
      );
    };
    window.addEventListener(readEvent, read);
    return () => window.removeEventListener(readEvent, read);
  }, [sequence, chapters, catalog, storyId, accountId]);
  if (!count) return null;
  return (
    <details
      open={open}
      onToggle={e => setOpen(e.currentTarget.open)}
      className="rounded-md border border-[var(--panel-border)] text-sm"
    >
      <summary className="cursor-pointer px-3 py-2 font-medium">
        {ui("分镜脉络")}{" "}
        <span className="ml-2 text-xs font-normal text-muted-foreground">
          {ui("{0} 个镜头", [count])}
        </span>
      </summary>
      {sequence && (
        <section
          aria-label={ui("分镜脉络")}
          className="max-h-[55vh] overflow-y-auto overscroll-contain border-t border-[var(--panel-border)] px-4 pb-2"
        >
          <p className="py-3 text-xs text-muted-foreground">
            {ui(
              "{0} 个画面位置，其中 {1} 个图位已有配图。画面内容按当前稿件的描述整理。",
              [sequence.frameCount, sequence.placedCount]
            )}
          </p>
          {sequence.shots.map(shot => (
            <article
              key={shot.id}
              data-sequence-shot={shot.number}
              className="border-t border-[var(--panel-border)] py-3"
            >
              <h3 className="font-medium">
                {ui("第 {0} 镜", [String(shot.number).padStart(2, "0")])} ·{" "}
                {shot.title}
              </h3>
              {shot.incoming && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {ui("接上一镜")} · {shot.incoming}
                </p>
              )}
              {shot.frames.length ? (
                <ol className="mt-2 space-y-3">
                  {shot.frames.map(frame => (
                    <li
                      key={frame.id}
                      className="flex items-start gap-3"
                      data-sequence-picture={frame.number}
                    >
                      {(frame.url || frame.candidateUrl) && (
                        <img
                          loading="lazy"
                          src={frame.url ?? frame.candidateUrl}
                          alt={ui(frameStatus(frame))}
                          className="h-14 w-14 shrink-0 rounded object-contain"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">
                          {ui("第 {0} 张", [frame.number])} ·{" "}
                          {ui(frameStatus(frame))}
                          {frame.atFrame != null &&
                            " · " + ui("落位帧 {0}", [frame.atFrame])}
                        </p>
                        <p className="mt-0.5 break-words">
                          {frame.purpose ?? framePurpose(frame.caption)}
                        </p>
                        {!!frame.laterBeats?.length && (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {ui("同段后续动作")} · {frame.laterBeats.join("")}
                          </p>
                        )}
                        {frame.incoming && (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {ui("接前图")} · {frame.incoming}
                          </p>
                        )}
                        {frame.overlap &&
                          frame.incoming?.startsWith("稿中") && (
                            <p className="text-xs text-muted-foreground">
                              {ui("两张描述的叙事有重叠")}
                            </p>
                          )}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  {ui("本镜尚无画面位置")}
                </p>
              )}
              {shot.cutNotes.map((note, i) => (
                <p key={i} className="mt-1 text-xs text-muted-foreground">
                  {ui("稿中调度")} · {note}
                </p>
              ))}
              {shot.unlinked.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {ui("另有 {0} 张随镜插图，具体图位待核对。", [
                    shot.unlinked.length,
                  ])}
                </p>
              )}
            </article>
          ))}
        </section>
      )}
    </details>
  );
}
