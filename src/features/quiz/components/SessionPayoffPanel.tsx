import { useEffect, useState } from "react";
import { CheckCircle2, Sparkles, Zap } from "lucide-react";
import type { QuestRewardSummary } from "../../../types/gamification";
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
}

export function SessionPayoffPanel({
  summary,
  title = "Session complete",
  compact = false,
}: SessionPayoffPanelProps) {
  const dailyGoal = Math.max(1, summary.dailyGoal);
  const dailyXp = Math.max(0, summary.dailyXp);
  const progressPercent = Math.min(100, Math.round((dailyXp / dailyGoal) * 100));
  const safeAccuracy = Math.max(0, Math.min(100, Math.round(summary.accuracyPercent)));
  const targetXp = Math.max(0, Math.round(summary.xpGained));

  const [displayXp, setDisplayXp] = useState(() =>
    shouldReduceMotion() ? targetXp : 0
  );

  useEffect(() => {
    if (shouldReduceMotion() || targetXp <= 0) {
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
  }, [targetXp]);

  return (
    <div
      className={`xp-pop rounded-2xl border border-[color-mix(in_srgb,var(--color-accent)_32%,var(--color-border))] bg-[var(--color-panel)] shadow-[var(--shadow-card)] ${
        compact ? "p-3.5" : "p-5"
      }`}
      aria-label="Session payoff summary"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted)]">
              {title}
            </p>
            <p className="mt-0.5 inline-flex items-center gap-1 text-xl font-bold tabular-nums text-[var(--color-ink)]">
              <Zap className="h-4 w-4 text-[var(--color-accent)]" aria-hidden="true" />
              +{displayXp} XP
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-1.5 text-right">
          <p className="text-[10px] font-medium text-[var(--color-muted)]">
            Accuracy
          </p>
          <p className="text-sm font-bold tabular-nums text-[var(--color-ink)]">
            {safeAccuracy}%
          </p>
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--color-muted)]">
          <span>Daily goal</span>
          <span className="font-semibold tabular-nums text-[var(--color-ink)]">
            {dailyXp}/{dailyGoal} XP
            {progressPercent >= 100 && (
              <span className="ml-1.5 text-[var(--color-success)]">· Met</span>
            )}
          </span>
        </div>
        <div
          className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--color-border)]"
          role="progressbar"
          aria-label="Daily XP progress"
          aria-valuemin={0}
          aria-valuemax={dailyGoal}
          aria-valuenow={Math.min(dailyXp, dailyGoal)}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${
              progressPercent >= 100
                ? "bg-[var(--color-success)]"
                : "bg-[var(--color-accent)]"
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {summary.completedQuestTitles.length > 0 && (
        <div className="mt-3.5 border-t border-[var(--color-border)] pt-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--color-muted)]">
            Quests completed
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {summary.completedQuestTitles.map((questTitle) => (
              <span
                key={questTitle}
                className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--color-success)_30%,var(--color-border))] bg-[color-mix(in_srgb,var(--color-success)_8%,var(--color-panel))] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-success)]"
              >
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                {questTitle}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
