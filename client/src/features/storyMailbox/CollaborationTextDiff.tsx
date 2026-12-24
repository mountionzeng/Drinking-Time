import { readBookAudio } from "@shared/bookAudioBlock";
import { useMemo } from "react";
import { compareStoryText } from "@shared/storyTextDiff";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { diffRowSegments } from "./collaborationSeen";

function readableManuscript(text: string) {
  return text.replace(/!\[[^\]\n]*\]\(\/api\/(?:images|story-audio-asset)\/[^)\n]+\)/g, token => {
    const audio = readBookAudio(token);
    return audio ? "【" + audio.label + " · " + audio.title + "】" : "【" + token.slice(2, token.indexOf("]")) + "】";
  });
}

/**
 * 按句左右对照，并标出句内改动。未变的句子合成一段灰字，
 * 改动处「修改前」标红划线、「修改后」标绿加粗。
 */
export function CollaborationTextDiff({
  before,
  after,
}: {
  before: string;
  after: string;
}) {
  const t = useUiText();
  const rows = useMemo(() => compareStoryText(readableManuscript(before), readableManuscript(after)), [before, after]);
  return (
    <div className="space-y-1.5" data-testid="collaboration-text-diff">
      <div className="grid gap-2 text-[11px] font-medium text-muted-foreground sm:grid-cols-2">
        <span>{t("好友修改前")}</span>
        <span>{t("好友修改后")}</span>
      </div>
      {rows.map((row, index) => {
        if (row.kind === "same") {
          return (
            <p
              key={index}
              className="whitespace-pre-wrap break-words text-xs leading-6 text-muted-foreground"
            >
              {row.before}
            </p>
          );
        }
        const segments = diffRowSegments(row);
        return (
          <div key={index} className="grid gap-2 sm:grid-cols-2">
            <p className="whitespace-pre-wrap break-words rounded-sm bg-destructive/5 px-1 text-xs leading-6">
              {row.before ? (
                <>
                  <span className="text-muted-foreground">{segments.before[0]}</span>
                  {segments.before[1] ? (
                    <del className="bg-destructive/15 text-destructive">{segments.before[1]}</del>
                  ) : null}
                  <span className="text-muted-foreground">{segments.before[2]}</span>
                </>
              ) : (
                <span className="text-muted-foreground">{t("（没有这段）")}</span>
              )}
            </p>
            <p className="whitespace-pre-wrap break-words rounded-sm bg-emerald-500/5 px-1 text-xs leading-6">
              {row.after ? (
                <>
                  <span className="text-muted-foreground">{segments.after[0]}</span>
                  {segments.after[1] ? (
                    <ins className="bg-emerald-500/20 font-semibold text-emerald-700 no-underline dark:text-emerald-300">
                      {segments.after[1]}
                    </ins>
                  ) : null}
                  <span className="text-muted-foreground">{segments.after[2]}</span>
                </>
              ) : (
                <span className="text-muted-foreground">{t("（已经删除）")}</span>
              )}
            </p>
          </div>
        );
      })}
    </div>
  );
}
