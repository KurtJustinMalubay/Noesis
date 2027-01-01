import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, Droplet, Flame, Share2, Snowflake } from "lucide-react";
import type { PayoffBonusLine, QuestRewardSummary } from "../../../types/gamification";
import { useCalmMode } from "../../../lib/calmMode";
import { getScholarRank } from "../../../lib/gamification";
import { useGamification } from "../../../hooks/useGamification";
import { Button } from "../../../shared/ui/Button";
import { ProgressRing } from "../../../shared/ui/ProgressRing";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { shouldReduceMotion } from "../../../utils/motionProfile";

interface SessionPayoffPanelProps {
  summary: Pick<
    QuestRewardSummary,
    | "xpGained"
    | "accuracyPercent"
    | "dailyXp"
    | "dailyGoal"
    | "completedQuestTitles"
  >;
  title?: string;
  compact?: boolean;
  hideAccuracy?: boolean;
  streakCount?: number;
  streakFreezeEarned?: boolean;
  onNextAction?: () => void;
  nextActionLabel?: string;
  /** Optional scholar rank label (e.g. "Scholar"); falls back to the live level. */
  scholarRank?: string;
  /** Daily XP before the session's awards, used to animate the goal ring forward. */
  previousDailyXp?: number;
  /** Optional continue handler alias; falls back to onNextAction. */
  onContinue?: () => void;
  /** Optional Ink earned in this session. */
  inkEarned?: number;
  /** Optional itemized skill/flow bonuses. */
  bonusLines?: PayoffBonusLine[];
  /** Optional Share card action button. */
  onShareCard?: () => void;
  /** Optional quiz score metadata merged into the unified payoff card. */
  scoreSummary?: string;
  passed?: boolean;
  passThreshold?: number;
  /** Optional secondary actions rendered quietly below/beside the primary CTA. */
  secondaryActions?: ReactNode;
}

export function SessionPayoffPanel({
  summary,
  title = "Session complete",
  compact = false,
  hideAccuracy = false,
  streakCount = 0,
  streakFreezeEarned = false,
  onNextAction,
  nextActionLabel = "Continue",
  scholarRank,
  previousDailyXp,
  onContinue,
  inkEarned,
  bonusLines,
  onShareCard,
  scoreSummary,
  passed,
  passThreshold,
  secondaryActions,
}: SessionPayoffPanelProps) {
  const calmMode = useCalmMode();
  const reduceMotion = shouldReduceMotion();
  const gamification = useGamification();

  const dailyGoal = Math.max(1, summary.dailyGoal);
  const dailyXp = Math.max(0, summary.dailyXp);
  const goalMet = dailyXp >= dailyGoal;
  const progressPercent = Math.min(100, Math.round((dailyXp / dailyGoal) * 100));
  const safeAccuracy = Math.max(0, Math.min(100, Math.round(summary.accuracyPercent)));
  const targetXp = Math.max(0, Math.round(summary.xpGained));
  const safeStreakCount = Math.max(0, Math.round(streakCount));
  const startDailyXp = Math.max(0, Math.min(previousDailyXp ?? 0, dailyXp));
  const resolvedScholarRank =
    scholarRank ??
    (gamification.progress ? getScholarRank(gamification.progress.level) : null);
  const handleContinue = onContinue ?? onNextAction;

  const [displayXp, setDisplayXp] = useState(() =>
    reduceMotion || calmMode ? targetXp : 0
  );

  useEffect(() => {
    if (reduceMotion || calmMode || targetXp <= 0) {
      setDisplayXp(targetXp);
      return;
    }
    const durationMs = 450;
    const start = performance.now();
    let frameId = 0;
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - (1 - t) * (1 - t);
      setDisplayXp(Math.round(targetXp * eased));
      if (t < 1) {
        frameId = window.requestAnimationFrame(tick);
      }
    };
    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [calmMode, reduceMotion, targetXp]);

  const [ringValue, setRingValue] = useState(() =>
    reduceMotion || calmMode ? dailyXp : startDailyXp
  );

  useEffect(() => {
    if (reduceMotion || calmMode) {
      setRingValue(dailyXp);
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      setRingValue(dailyXp);
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [calmMode, dailyXp, reduceMotion]);

  const hasPassBadge = typeof passed === "boolean";
  const badgeText = hasPassBadge
    ? passed
      ? "Mastery achieved"
      : passThreshold !== undefined
        ? `Below ${passThreshold}% target`
        : "Needs review"
    : null;

  if (calmMode) {
    return (
      <div
        className={`rounded-card border border-hairline bg-raised p-6 text-center shadow-card ${
          compact ? "sm:p-5" : ""
        }`}
        aria-label="Session completion summary"
      >
        <div className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-well">
          <Check
            className="h-5 w-5 text-success"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
        </div>
        <h3 className="mt-3 font-serif text-[22px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1">
          {title}
        </h3>
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-[13px] font-medium text-ink-2">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                hasPassBadge ? (passed ? "bg-success" : "bg-danger") : "bg-success"
              }`}
            />
            {badgeText ?? "Progress saved"}
          </span>
          {badgeText && (
            <>
              <span className="text-ink-4" aria-hidden="true">·</span>
              <span className="text-ink-3">Progress saved</span>
            </>
          )}
        </div>

        {!hideAccuracy && (
          <div className="mx-auto mt-4 flex max-w-xs items-center justify-between gap-3 rounded-card border border-hairline bg-canvas px-4 py-2.5 text-[13px]">
            <span className="text-ink-2">
              {scoreSummary ?? "Accuracy"}
            </span>
            <span className="font-mono font-medium tabular-nums text-ink-1">
              {safeAccuracy}%
            </span>
          </div>
        )}

        {(handleContinue || secondaryActions) && (
          <div className="mt-5 flex flex-col items-center gap-3">
            {handleContinue && (
              <Button
                variant="primary"
                size={compact ? "md" : "lg"}
                tactile
                onClick={handleContinue}
                className="w-full sm:w-auto sm:min-w-[220px]"
              >
                {nextActionLabel}
                <ArrowRight className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              </Button>
            )}
            {secondaryActions && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {secondaryActions}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`${
        reduceMotion ? "" : "xp-pop "
      }rounded-card border border-hairline bg-raised p-6 text-center shadow-card ${
        compact ? "sm:p-5" : ""
      }`}
      aria-label="Session payoff summary"
    >
      <div className="flex flex-col items-center">
        <ProgressRing
          value={ringValue}
          max={dailyGoal}
          size={68}
          strokeWidth={5}
          tone={goalMet ? "success" : "streak"}
          ariaLabel={`Daily goal ${dailyXp} of ${dailyGoal} XP`}
          className={goalMet ? "animate-streak-ignite rounded-full" : undefined}
        >
          <span className="font-mono text-[13px] font-semibold tabular-nums text-ink-1">
            {progressPercent}%
          </span>
        </ProgressRing>

        {badgeText ? (
          <p className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                passed ? "bg-success" : "bg-danger"
              }`}
            />
            {badgeText}
            {scoreSummary && (
              <>
                <span className="text-ink-4" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-ink-1">{scoreSummary}</span>
              </>
            )}
          </p>
        ) : resolvedScholarRank ? (
          <p className="mt-2.5 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-ink-3">
            {resolvedScholarRank}
          </p>
        ) : null}

        <h3 className="mt-1 font-serif text-[24px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1">
          {title}
        </h3>
        <p className="mt-1 text-[12.5px] leading-5 text-ink-3">
          {goalMet
            ? "Daily goal complete — keep the momentum."
            : `${Math.max(0, dailyGoal - dailyXp)} XP to today's goal`}
        </p>
      </div>

      <div className="mt-5 flex divide-x divide-hairline overflow-hidden rounded-card border border-hairline bg-canvas">
        <div className="min-w-0 flex-1 px-2 py-3">
          <p className="font-mono text-[17px] font-semibold tabular-nums text-accent">
            +{displayXp}
          </p>
          <p className="mt-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">
            XP earned
          </p>
        </div>
        {!hideAccuracy && (
          <div className="min-w-0 flex-1 px-2 py-3">
            <p className="font-mono text-[17px] font-semibold tabular-nums text-ink-1">
              {safeAccuracy}%
            </p>
            <p className="mt-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">
              Accuracy
            </p>
          </div>
        )}
        <div className="min-w-0 flex-1 px-2 py-3">
          <p
            className={`inline-flex items-center justify-center gap-1 font-mono text-[17px] font-semibold tabular-nums ${
              safeStreakCount > 0 ? "text-streak" : "text-ink-3"
            }`}
          >
            <Flame
              className={`h-4 w-4 shrink-0 ${
                safeStreakCount > 0 ? "text-streak" : "text-ink-4"
              }`}
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
            {safeStreakCount}d
          </p>
          <p className="mt-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-3">
            Streak
          </p>
        </div>
      </div>

      {streakFreezeEarned && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-control bg-accent-soft px-2.5 py-1 text-[12px] font-medium text-accent">
          <Snowflake
            className="h-3.5 w-3.5 shrink-0"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
          Streak freeze earned
        </p>
      )}

      {((inkEarned ?? 0) > 0 || (bonusLines && bonusLines.length > 0)) && (
        <div className="mx-auto mt-4 flex max-w-sm flex-col gap-1.5 rounded-card border border-hairline bg-canvas px-3.5 py-2.5 text-left text-[12px]">
          {(inkEarned ?? 0) > 0 && (
            <div className="flex items-center justify-between gap-2 font-medium text-accent">
              <span className="inline-flex items-center gap-1.5">
                <Droplet className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Ink earned
              </span>
              <span className="font-mono tabular-nums">+{inkEarned}</span>
            </div>
          )}
          {bonusLines?.map((line) => (
            <div
              key={line.label}
              className="flex items-center justify-between gap-2 text-ink-2"
            >
              <span>{line.label}</span>
              <span className="font-mono tabular-nums text-ink-1">
                {line.xp ? `+${line.xp} XP` : ""}
                {line.xp && line.ink ? " · " : ""}
                {line.ink ? `+${line.ink} Ink` : ""}
              </span>
            </div>
          ))}
        </div>
      )}

      {summary.completedQuestTitles.length > 0 && (
        <div className="mt-5">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-3">
            Completed goals
          </p>
          <ul className="mt-2 flex flex-wrap justify-center gap-1.5">
            {summary.completedQuestTitles.map((questTitle, index) => (
              <li
                key={questTitle}
                className="inline-flex max-w-full items-center gap-1.5 rounded-control border border-hairline bg-canvas px-2.5 py-1 text-[12px] text-ink-2"
              >
                <span
                  aria-hidden="true"
                  className="flex h-4 w-4 shrink-0 animate-quest-check-pop items-center justify-center rounded-full bg-accent text-accent-fg"
                  style={{ animationDelay: `${Math.min(index, 8) * 80}ms` }}
                >
                  <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                </span>
                <span className="truncate">{questTitle}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(handleContinue || onShareCard || secondaryActions) && (
        <div className="mt-6 flex flex-col items-center gap-3">
          {(handleContinue || onShareCard) && (
            <div className="flex w-full flex-wrap items-center justify-center gap-2">
              {handleContinue && (
                <Button
                  variant="primary"
                  size="lg"
                  tactile
                  onClick={handleContinue}
                  className="w-full sm:w-auto sm:min-w-[240px]"
                >
                  {nextActionLabel}
                  <ArrowRight className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                </Button>
              )}
              {onShareCard && (
                <Button variant="secondary" size="lg" onClick={onShareCard}>
                  <Share2 className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  Share card
                </Button>
              )}
            </div>
          )}
          {secondaryActions && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {secondaryActions}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
