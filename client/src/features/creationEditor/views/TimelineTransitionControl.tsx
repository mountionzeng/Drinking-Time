import React, { useEffect, useState } from "react";
import type { TimelineTransitionKind } from "@shared/storyMaterial";
import { TIMELINE_TRANSITION_KINDS } from "@shared/timelineTransition";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { TRANSITION_LABELS } from "../storyboardEditRow";
import type {
  StoryboardEditShot,
  StoryboardTransitionSeam,
} from "./StoryboardVisualLayerRow";

export type ShotTransitionSeamOption = {
  side: "incoming" | "outgoing";
  seam: StoryboardTransitionSeam;
  leftLabel: string;
  rightLabel: string;
};

export type ShotTransitionSeams = {
  incoming: ShotTransitionSeamOption | null;
  outgoing: ShotTransitionSeamOption | null;
};

function pickClosestSeam(
  matches: readonly StoryboardTransitionSeam[],
  preferredFrame?: number
): StoryboardTransitionSeam | null {
  if (matches.length === 0) return null;
  if (preferredFrame == null || matches.length === 1) return matches[0];
  let best = matches[0];
  let bestDist = Math.abs(best.boundaryFrame - preferredFrame);
  for (let i = 1; i < matches.length; i += 1) {
    const dist = Math.abs(matches[i].boundaryFrame - preferredFrame);
    if (dist < bestDist) {
      best = matches[i];
      bestDist = dist;
    }
  }
  return best;
}

export function resolveShotTransitionSeams(
  shot: Pick<StoryboardEditShot, "stableShotId" | "shotLabel">,
  shots: readonly Pick<StoryboardEditShot, "stableShotId" | "shotLabel">[],
  transitionSeams: readonly StoryboardTransitionSeam[] | undefined,
  preferredFrame?: number
): ShotTransitionSeams {
  if (!transitionSeams || transitionSeams.length === 0) {
    return { incoming: null, outgoing: null };
  }
  const labelOf = (stableShotId: string) =>
    shots.find(candidate => candidate.stableShotId === stableShotId)?.shotLabel ??
    shot.shotLabel;
  const incomingSeam = pickClosestSeam(
    transitionSeams.filter(seam => seam.rightStableShotId === shot.stableShotId),
    preferredFrame
  );
  const outgoingSeam = pickClosestSeam(
    transitionSeams.filter(seam => seam.leftStableShotId === shot.stableShotId),
    preferredFrame
  );
  return {
    incoming: incomingSeam
      ? {
          side: "incoming",
          seam: incomingSeam,
          leftLabel: labelOf(incomingSeam.leftStableShotId),
          rightLabel: labelOf(incomingSeam.rightStableShotId),
        }
      : null,
    outgoing: outgoingSeam
      ? {
          side: "outgoing",
          seam: outgoingSeam,
          leftLabel: labelOf(outgoingSeam.leftStableShotId),
          rightLabel: labelOf(outgoingSeam.rightStableShotId),
        }
      : null,
  };
}

export function defaultTransitionSeamSide(
  seams: ShotTransitionSeams,
  timing: Pick<StoryboardEditShot["timing"], "startMs" | "endMs">,
  playheadMs: number
): "incoming" | "outgoing" {
  if (seams.incoming && !seams.outgoing) return "incoming";
  if (seams.outgoing && !seams.incoming) return "outgoing";
  return playheadMs - timing.startMs <= timing.endMs - playheadMs
    ? "incoming"
    : "outgoing";
}

export function formatTransitionButtonLabel(seams: ShotTransitionSeams): string {
  const incomingKind = seams.incoming?.seam.kind;
  const outgoingKind = seams.outgoing?.seam.kind;
  if (incomingKind && outgoingKind) {
    return incomingKind === outgoingKind
      ? `转场·${TRANSITION_LABELS[incomingKind]}`
      : "转场(2)";
  }
  const activeKind = incomingKind ?? outgoingKind;
  return activeKind ? `转场·${TRANSITION_LABELS[activeKind]}` : "转场";
}

export function TimelineTransitionControl({
  seams,
  defaultSide,
  disabled = false,
  buttonClassName,
  activeButtonClassName,
  testId = "context-bar-shot-transition",
  onSelectTransition,
}: {
  seams: ShotTransitionSeams;
  defaultSide: "incoming" | "outgoing";
  disabled?: boolean;
  buttonClassName: string;
  activeButtonClassName: string;
  testId?: string;
  onSelectTransition: (
    seam: StoryboardTransitionSeam,
    kind: TimelineTransitionKind | null
  ) => void;
}) {
  const ui = useUiText();
  const [open, setOpen] = useState(false);
  const [selectedSide, setSelectedSide] = useState<"incoming" | "outgoing">(
    defaultSide
  );

  useEffect(() => {
    if (open) setSelectedSide(defaultSide);
  }, [open, defaultSide]);

  const activeOption =
    (selectedSide === "incoming" ? seams.incoming : seams.outgoing) ??
    seams.incoming ??
    seams.outgoing;
  if (!activeOption) return null;

  const hasAnyTransition = Boolean(
    seams.incoming?.seam.kind || seams.outgoing?.seam.kind
  );
  const currentKind = activeOption.seam.kind;
  const seamDisabledReason = activeOption.seam.disabledReason;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={testId}
          aria-pressed={hasAnyTransition}
          className={hasAnyTransition ? activeButtonClassName : buttonClassName}
          disabled={disabled}
          title={ui("设置相邻镜头之间的转场")}
        >
          {ui(formatTransitionButtonLabel(seams))}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={8}
        collisionPadding={8}
        data-testid="context-bar-shot-transition-popover"
        className="z-[120] w-56 rounded-lg border border-[var(--panel-border)] bg-background p-2.5 text-foreground shadow-lg"
        onPointerDown={event => event.stopPropagation()}
      >
        {seams.incoming && seams.outgoing ? (
          <div className="mb-2 flex items-center gap-1">
            {([seams.incoming, seams.outgoing] as const).map(option => {
              const selected = activeOption.side === option.side;
              return (
                <button
                  key={option.side}
                  type="button"
                  data-testid={`context-bar-transition-side-${option.side}`}
                  aria-pressed={selected}
                  className={`flex-1 whitespace-nowrap rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
                    selected
                      ? "bg-[var(--nayin-accent)]/12 text-[var(--nayin-accent)]"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                  onClick={() => setSelectedSide(option.side)}
                >
                  {option.side === "incoming"
                    ? ui("入场 {0}→{1}", [option.leftLabel, option.rightLabel])
                    : ui("出场 {0}→{1}", [option.leftLabel, option.rightLabel])}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mb-2 text-[11px] font-medium text-foreground">
            {activeOption.side === "incoming"
              ? ui("入场 {0}→{1}", [
                  activeOption.leftLabel,
                  activeOption.rightLabel,
                ])
              : ui("出场 {0}→{1}", [
                  activeOption.leftLabel,
                  activeOption.rightLabel,
                ])}
          </div>
        )}

        <div className="flex flex-col gap-0.5">
          {TIMELINE_TRANSITION_KINDS.map(kind => {
            const selected = currentKind === kind;
            return (
              <button
                key={kind}
                type="button"
                data-testid={`context-bar-transition-option-${kind}`}
                aria-pressed={selected}
                disabled={disabled || Boolean(seamDisabledReason)}
                title={seamDisabledReason ? ui(seamDisabledReason) : undefined}
                className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  selected
                    ? "bg-[var(--nayin-accent)]/12 font-medium text-[var(--nayin-accent)]"
                    : "text-foreground hover:bg-muted"
                }`}
                onClick={() => {
                  onSelectTransition(activeOption.seam, selected ? null : kind);
                  setOpen(false);
                }}
              >
                <span>{ui(TRANSITION_LABELS[kind])}</span>
                {selected ? <span aria-hidden="true">✓</span> : null}
              </button>
            );
          })}
        </div>

        {seamDisabledReason ? (
          <p className="mt-1.5 text-[10px] text-muted-foreground">
            {ui(seamDisabledReason)}
          </p>
        ) : null}

        {currentKind ? (
          <button
            type="button"
            data-testid="context-bar-transition-remove"
            disabled={disabled}
            className="mt-1.5 w-full rounded border-t border-[var(--panel-border)] pt-1.5 text-center text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => {
              onSelectTransition(activeOption.seam, null);
              setOpen(false);
            }}
          >
            {ui("去掉转场")}
          </button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
