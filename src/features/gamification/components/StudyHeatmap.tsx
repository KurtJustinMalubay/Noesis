import { useMemo, useState } from "react";
import type { DailyActivityDay } from "../../../types/gamification";
import { Flame, Snowflake } from "lucide-react";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";

export interface StudyHeatmapProps {
  days: DailyActivityDay[];
  compact?: boolean;
}

const WEEKDAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function cellBgClass(day: DailyActivityDay): string {
  if (day.freezeUsed && day.xpEarned === 0) {
    return "bg-[color-mix(in_srgb,var(--color-accent)_22%,var(--surface-well))] border border-[color-mix(in_srgb,var(--color-accent)_40%,transparent)]";
  }
  const ratio = day.dailyGoal > 0 ? day.xpEarned / day.dailyGoal : 0;
  if (ratio >= 1.25) return "bg-success";
  if (ratio >= 1) return "bg-accent";
  if (ratio >= 0.45) return "bg-streak";
  if (day.xpEarned > 0) {
    return "bg-[color-mix(in_srgb,var(--color-streak)_45%,var(--surface-well))]";
  }
  return "bg-well";
}

export function StudyHeatmap({ days, compact = false }: StudyHeatmapProps) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const columns = useMemo(() => {
    const sliced = days.slice(-84);
    const cols: DailyActivityDay[][] = [];
    for (let i = 0; i < sliced.length; i += 7) {
      cols.push(sliced.slice(i, i + 7));
    }
    return cols;
  }, [days]);

  const selectedDay = useMemo(() => {
    if (selectedDate) {
      const match = days.find((d) => d.date === selectedDate);
      if (match) return match;
    }
    return days[days.length - 1] ?? null;
  }, [days, selectedDate]);

  const activeCount = useMemo(
    () => days.filter((d) => d.xpEarned > 0).length,
    [days]
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[12px] text-ink-3">
        <span>
          <span className="font-mono font-medium tabular-nums text-ink-1">
            {activeCount}
          </span>{" "}
          active days in last 12 weeks
        </span>
        <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
          <span className="text-[11px]">Less</span>
          <span className="h-2.5 w-2.5 rounded-[3px] bg-well" />
          <span className="h-2.5 w-2.5 rounded-[3px] bg-[color-mix(in_srgb,var(--color-streak)_45%,var(--surface-well))]" />
          <span className="h-2.5 w-2.5 rounded-[3px] bg-streak" />
          <span className="h-2.5 w-2.5 rounded-[3px] bg-accent" />
          <span className="h-2.5 w-2.5 rounded-[3px] bg-success" />
          <span className="text-[11px]">More</span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex items-start gap-2">
          {!compact && (
            <div className="grid grid-rows-7 gap-1 pt-0.5 text-[10px] font-medium text-ink-4">
              {WEEKDAY_LABELS.map((label, idx) => (
                <span key={`${label}-${idx}`} className="flex h-4 items-center">
                  {idx % 2 === 0 ? label : ""}
                </span>
              ))}
            </div>
          )}

          <div className="flex gap-1">
            {columns.map((col, colIdx) => (
              <div key={colIdx} className="grid grid-rows-7 gap-1">
                {col.map((day) => {
                  const isSelected = selectedDay?.date === day.date;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      data-compact-control="true"
                      onClick={() => setSelectedDate(day.date)}
                      title={`${formatShortDate(day.date)} · ${day.xpEarned} XP`}
                      aria-label={`${formatShortDate(day.date)}, ${day.xpEarned} XP earned${day.warmupCompleted ? ", warm-up stamped" : ""}${day.freezeUsed ? ", streak freeze used" : ""}`}
                      className={`relative ${
                        compact ? "h-3 w-3" : "h-4 w-4"
                      } rounded-[3px] transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] ${cellBgClass(
                        day
                      )} ${
                        isSelected
                          ? "ring-2 ring-[var(--color-focus-ring)] ring-offset-1 ring-offset-[var(--surface-raised)]"
                          : ""
                      }`}
                    >
                      {day.warmupCompleted && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 m-auto h-1 w-1 rounded-full bg-white/90"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {selectedDay && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-hairline bg-canvas px-3 py-2 text-[12px]">
          <span className="font-medium text-ink-1">
            {formatShortDate(selectedDay.date)}
          </span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-ink-2">
            <span>{selectedDay.xpEarned} XP</span>
            {selectedDay.focusMinutes > 0 && (
              <span>{selectedDay.focusMinutes}m focus</span>
            )}
            {selectedDay.conceptsCompleted > 0 && (
              <span>
                {selectedDay.conceptsCompleted} concept
                {selectedDay.conceptsCompleted === 1 ? "" : "s"}
              </span>
            )}
            {selectedDay.cardsReviewed > 0 && (
              <span>
                {selectedDay.cardsReviewed} card
                {selectedDay.cardsReviewed === 1 ? "" : "s"}
              </span>
            )}
            {selectedDay.warmupCompleted && (
              <span className="inline-flex items-center gap-1 font-sans font-medium text-streak">
                <Flame className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Stamped
              </span>
            )}
            {selectedDay.freezeUsed && (
              <span className="inline-flex items-center gap-1 font-sans font-medium text-accent">
                <Snowflake className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Frozen
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
