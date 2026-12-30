import { Flame, Shield } from "lucide-react";
import { useGamification } from "../../hooks/useGamification";
import { getLevelProgress } from "../../lib/gamification";

interface SidebarMomentumCardProps {
  collapsed: boolean;
  onNavigateHome?: () => void;
}

export function SidebarMomentumCard({
  collapsed,
  onNavigateHome,
}: SidebarMomentumCardProps) {
  const { progress } = useGamification();
  const totalXp = progress?.xp ?? 0;
  const streakCount = progress?.streakCount ?? 0;
  const streakFreezes = progress?.streakFreezes ?? 0;
  const dailyXp = progress?.dailyXp ?? 0;
  const dailyGoal = Math.max(1, progress?.dailyGoal ?? 50);
  const dailyPercent = Math.min(100, Math.round((dailyXp / dailyGoal) * 100));
  const levelInfo = getLevelProgress(totalXp);

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onNavigateHome}
        title={`Level ${levelInfo.level} · ${totalXp} XP · ${streakCount} day streak · ${dailyXp}/${dailyGoal} XP today`}
        aria-label={`Level ${levelInfo.level}, ${streakCount} day streak, ${dailyXp} of ${dailyGoal} daily XP`}
        className="mx-auto mb-1.5 flex h-9 w-9 flex-col items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
      >
        <span className="text-[10px] font-bold leading-none tabular-nums">
          L{levelInfo.level}
        </span>
        <span className="mt-0.5 flex items-center gap-0.5 text-[9px] font-semibold leading-none tabular-nums text-[var(--color-warning)]">
          <Flame className="h-2.5 w-2.5" aria-hidden="true" />
          {streakCount}
        </span>
      </button>
    );
  }

  return (
    <div className="mx-3 mb-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)]/75 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex min-w-0 items-center gap-1.5 text-left transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
          aria-label={`Level ${levelInfo.level}, ${totalXp} total XP`}
        >
          <span className="inline-flex h-5 items-center rounded-md bg-[var(--color-accent-soft)] px-1.5 font-mono text-[10px] font-bold tabular-nums text-[var(--color-accent)]">
            LV {levelInfo.level}
          </span>
          <span className="truncate text-[11px] font-medium tabular-nums text-[var(--color-muted)]">
            {totalXp} XP
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {streakFreezes > 0 && (
            <span
              title={`${streakFreezes} streak freeze${streakFreezes === 1 ? "" : "s"} saved`}
              className="inline-flex items-center gap-0.5 rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--color-muted)]"
            >
              <Shield className="h-2.5 w-2.5 text-[var(--color-accent)]" aria-hidden="true" />
              {streakFreezes}
            </span>
          )}
          <span
            title={`${streakCount} day streak`}
            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
              streakCount > 0
                ? "bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--color-panel))] text-[var(--color-warning)]"
                : "text-[var(--color-muted)]"
            }`}
          >
            <Flame className="h-3 w-3" aria-hidden="true" />
            {streakCount}
          </span>
        </div>
      </div>

      <div className="mt-2">
        <div className="flex items-center justify-between text-[10px] text-[var(--color-muted)]">
          <span>Today</span>
          <span className="font-medium tabular-nums text-[var(--color-ink)]">
            {dailyXp}/{dailyGoal} XP
          </span>
        </div>
        <div
          className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]"
          role="progressbar"
          aria-label="Daily XP goal progress"
          aria-valuemin={0}
          aria-valuemax={dailyGoal}
          aria-valuenow={Math.min(dailyXp, dailyGoal)}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${
              dailyPercent >= 100
                ? "bg-[var(--color-success)]"
                : "bg-[var(--color-accent)]"
            }`}
            style={{ width: `${dailyPercent}%` }}
          />
        </div>
      </div>
    </div>
  );
}

export function MobileMomentumChip() {
  const { progress } = useGamification();
  const streakCount = progress?.streakCount ?? 0;
  const dailyXp = progress?.dailyXp ?? 0;
  const dailyGoal = Math.max(1, progress?.dailyGoal ?? 50);
  const dailyPercent = Math.min(100, Math.round((dailyXp / dailyGoal) * 100));

  const size = 20;
  const stroke = 2.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (dailyPercent / 100) * circumference;

  return (
    <div
      className="flex shrink-0 items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1 shadow-sm"
      aria-label={`${streakCount} day streak, ${dailyXp} of ${dailyGoal} daily XP`}
      title={`Today: ${dailyXp}/${dailyGoal} XP · ${streakCount} day streak`}
    >
      <span
        className={`inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
          streakCount > 0 ? "text-[var(--color-warning)]" : "text-[var(--color-muted)]"
        }`}
      >
        <Flame className="h-3.5 w-3.5" aria-hidden="true" />
        {streakCount}
      </span>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="shrink-0"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--color-border)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={dailyPercent >= 100 ? "var(--color-success)" : "var(--color-accent)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
        />
      </svg>
    </div>
  );
}
