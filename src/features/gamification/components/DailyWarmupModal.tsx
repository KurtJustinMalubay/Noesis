import { useEffect, useState } from "react";
import { ArrowRight, Check, RotateCcw } from "lucide-react";
import type { DailyRitual } from "../../../types/gamification";
import {
  completeDailyRitual,
  getOrCreateDailyRitual,
} from "../../../db/repositories/folioRepo";
import { emitGamificationUpdate } from "../../../hooks/useGamification";
import { useCalmMode } from "../../../lib/calmMode";
import { playCompleteCue, playCorrectCue, playMissCue, playTapCue } from "../../../lib/sound";
import { hapticError, hapticSuccess } from "../../../lib/haptics";
import { Button } from "../../../shared/ui/Button";
import { ModalShell } from "../../../shared/ui/ModalShell";
import { ProgressBar } from "../../../shared/ui/ProgressBar";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";

export interface DailyWarmupModalProps {
  open: boolean;
  onClose: () => void;
  onCompleted?: (result: { xpAwarded: number; inkAwarded: number }) => void;
}

export function DailyWarmupModal({
  open,
  onClose,
  onCompleted,
}: DailyWarmupModalProps) {
  const calmMode = useCalmMode();
  const [ritual, setRitual] = useState<DailyRitual | null>(null);
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const [reward, setReward] = useState<{ xpAwarded: number; inkAwarded: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setIndex(0);
    setRevealed(false);
    setSelectedOption(null);
    setCorrectCount(0);
    setFinished(false);
    setReward(null);

    void getOrCreateDailyRitual()
      .then((res) => {
        if (!active) return;
        setRitual(res);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open]);

  const items = ritual?.items ?? [];
  const current = items[index] ?? null;

  const advance = async (gotItRight: boolean) => {
    const nextCorrect = correctCount + (gotItRight ? 1 : 0);
    setCorrectCount(nextCorrect);

    if (index + 1 < items.length) {
      setIndex((i) => i + 1);
      setRevealed(false);
      setSelectedOption(null);
      return;
    }

    const scorePercent =
      items.length > 0 ? Math.round((nextCorrect / items.length) * 100) : 100;
    setFinished(true);
    playCompleteCue();
    hapticSuccess();
    const res = await completeDailyRitual(ritual!.date, scorePercent).catch(() => ({
      xpAwarded: 0,
      inkAwarded: 0,
      progress: null,
    }));
    setReward({ xpAwarded: res.xpAwarded, inkAwarded: res.inkAwarded });
    emitGamificationUpdate();
    onCompleted?.({ xpAwarded: res.xpAwarded, inkAwarded: res.inkAwarded });
  };

  const handleChooseOption = (optIndex: number) => {
    if (revealed || !current) return;
    setSelectedOption(optIndex);
    setRevealed(true);
    const isRight = optIndex === current.correctOptionIndex;
    if (isRight) {
      playCorrectCue();
      hapticSuccess();
    } else {
      playMissCue();
      hapticError();
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      titleId="daily-warmup-title"
      title={calmMode ? "Quick review" : "Daily warm-up"}
      subtitle={
        finished
          ? "Saved for today"
          : items.length > 0
            ? `${index + 1} of ${items.length} · ~2 min`
            : "Recall from your notes"
      }
      maxWidthClassName="max-w-lg"
      presentation="sheet"
      footer={
        !loading && items.length > 0 && !finished && current ? (
          current.kind === "quiz" ? (
            revealed ? (
              <Button
                variant="primary"
                size="lg"
                onClick={() =>
                  void advance(selectedOption === current.correctOptionIndex)
                }
                className="w-full"
              >
                {index + 1 < items.length ? "Next beat" : "Finish & Stamp"}
                <ArrowRight className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              </Button>
            ) : undefined
          ) : !revealed ? (
            <Button
              variant="primary"
              size="lg"
              onClick={() => {
                playTapCue();
                setRevealed(true);
              }}
              className="w-full"
            >
              Reveal answer
            </Button>
          ) : (
            <div className="grid w-full grid-cols-2 gap-2">
              <Button
                variant="secondary"
                size="lg"
                onClick={() => {
                  playMissCue();
                  void advance(false);
                }}
              >
                <RotateCcw className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Still fuzzy
              </Button>
              <Button
                variant="primary"
                size="lg"
                onClick={() => {
                  playCorrectCue();
                  void advance(true);
                }}
              >
                <Check className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Got it
              </Button>
            </div>
          )
        ) : undefined
      }
    >
      {loading ? (
        <div className="py-12 text-center text-[13px] text-ink-3">
          Loading…
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p className="text-[14px] text-ink-2">
            Add a concept, quiz, or flashcard first so Noesis can build your
            daily review.
          </p>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      ) : finished ? (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-well text-success">
            <Check className="h-5 w-5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-serif text-[22px] font-medium text-ink-1">
              Done for today
            </h3>
            <p className="mt-1 text-[13px] text-ink-2">
              {correctCount}/{items.length} recalled
              {!calmMode && " · 1.25× XP active for 30 min"}
            </p>
          </div>

          {!calmMode && reward && (
            <p className="font-mono text-[13px] tabular-nums text-ink-2">
              +{reward.xpAwarded} XP · +{reward.inkAwarded} Ink
            </p>
          )}

          <Button variant="primary" size="md" onClick={onClose} className="w-full sm:w-auto sm:min-w-[180px]">
            Continue
            <ArrowRight className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </Button>
        </div>
      ) : current ? (
        <div className="flex flex-col gap-4">
          <ProgressBar
            value={index + (revealed ? 1 : 0)}
            max={items.length}
            size="sm"
            tone="accent"
            ariaLabel="Daily review progress"
          />

          <div className="flex items-center justify-between gap-2 text-[11.5px] text-ink-3">
            <span className="truncate">
              {current.workspaceTitle} · {current.nodeTitle}
            </span>
            <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.06em]">
              {current.kind}
            </span>
          </div>

          <div className="rounded-card border border-hairline bg-canvas p-4 shadow-card shell:p-5">
            <p className="break-words font-serif text-[19px] leading-[1.38] text-ink-1">
              {current.prompt}
            </p>

            {current.kind === "quiz" && current.options ? (
              <div className="mt-4 flex flex-col gap-2">
                {current.options.map((opt, optIdx) => {
                  const isCorrect = optIdx === current.correctOptionIndex;
                  const isPicked = optIdx === selectedOption;
                  let tone =
                    "border-hairline bg-raised text-ink-1 hover:border-strong-line";
                  if (revealed) {
                    if (isCorrect) {
                      tone = "border-success bg-[var(--color-success-soft)] text-ink-1";
                    } else if (isPicked) {
                      tone = "border-danger bg-[var(--color-danger-soft)] text-ink-1";
                    } else {
                      tone = "border-hairline bg-well/60 text-ink-3";
                    }
                  }
                  return (
                    <button
                      key={`${current.id}-${optIdx}`}
                      type="button"
                      disabled={revealed}
                      onClick={() => handleChooseOption(optIdx)}
                      className={`min-h-11 rounded-control border px-3.5 py-2.5 text-left text-[13.5px] transition-colors ${tone}`}
                    >
                      {opt}
                    </button>
                  );
                })}
                {revealed && current.explanation && (
                  <p className="mt-2 text-[12.5px] leading-snug text-ink-2">
                    {current.explanation}
                  </p>
                )}
              </div>
            ) : revealed ? (
              <div className="mt-4 border-t border-hairline pt-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                  Answer
                </p>
                <p className="mt-1.5 break-words text-[14px] leading-relaxed text-ink-1">
                  {current.answer}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </ModalShell>
  );
}
