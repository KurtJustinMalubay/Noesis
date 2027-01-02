import { Droplet, Flame, Shield } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useGamification } from "../../hooks/useGamification";
import { useCalmMode } from "../../lib/calmMode";
import { getLevelProgress, getScholarRank } from "../../lib/gamification";
import { useFocusSprint } from "../../hooks/useFocusSprint";
import { ScholarsFolioModal } from "../../features/gamification/components/ScholarsFolioModal";
import { ICON_STROKE_WIDTH } from "../ui/Icon";
import { ProgressBar } from "../ui/ProgressBar";
import { ProgressRing } from "../ui/ProgressRing";
import { ScreenSpacePopover } from "../ui/ScreenSpacePopover";

interface SidebarMomentumCardProps {
  collapsed: boolean;
  onNavigateHome?: () => void;
}

export function SidebarMomentumCard({
  collapsed,
}: SidebarMomentumCardProps) {
  const { progress } = useGamification();
  const calmMode = useCalmMode();
  const [folioOpen, setFolioOpen] = useState(false);
  if (calmMode) return null;
  const totalXp = progress?.xp ?? 0;
  const inkBalance = progress?.inkBalance ?? 0;
  const streakCount = progress?.streakCount ?? 0;
  const streakFreezes = progress?.streakFreezes ?? 0;
  const dailyXp = progress?.dailyXp ?? 0;
  const dailyGoal = Math.max(1, progress?.dailyGoal ?? 50);
  const goalMet = dailyXp >= dailyGoal;
  const levelInfo = getLevelProgress(totalXp);
  const rank = getScholarRank(levelInfo.level);

  if (collapsed) {
    return (
      <>
        <div className="shrink-0 px-2 pt-2">
          <button
            type="button"
            data-guide="folio-trigger"
            onClick={() => setFolioOpen(true)}
            title={`Scholar's Folio · Lv ${levelInfo.level} ${rank} · ${streakCount}d streak · ${inkBalance} Ink`}
            aria-label={`Open Scholar's Folio. Level ${levelInfo.level}, ${streakCount} day streak, ${dailyXp} of ${dailyGoal} daily XP`}
            className="mx-auto flex h-11 w-11 flex-col items-center justify-center rounded-control transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
          >
            <ProgressRing
              value={dailyXp}
              max={dailyGoal}
              size={28}
              tone={goalMet ? "success" : "streak"}
            >
              <Flame
                className={`h-3 w-3 ${streakCount > 0 ? "text-streak" : "text-ink-3"}`}
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
            </ProgressRing>
          </button>
        </div>
        <ScholarsFolioModal open={folioOpen} onClose={() => setFolioOpen(false)} />
      </>
    );
  }

  return (
    <>
      <div className="shrink-0 px-2 pt-1.5">
        <button
          type="button"
          data-guide="folio-trigger"
          onClick={() => setFolioOpen(true)}
          title={`${streakCount}d streak · ${dailyXp}/${dailyGoal} XP · ${inkBalance} Ink · ${streakFreezes} freeze${streakFreezes === 1 ? "" : "s"} · ${levelInfo.percent}% to Lv ${levelInfo.level + 1}`}
          aria-label={`Open Scholar's Folio. Level ${levelInfo.level} ${rank}, ${totalXp} total XP, ${inkBalance} Ink, ${streakCount} day streak`}
          className="flex min-w-0 w-full items-center gap-3 rounded-control px-1.5 py-1.5 text-left transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
        >
          <ProgressRing
            value={dailyXp}
            max={dailyGoal}
            size={28}
            strokeWidth={3}
            tone={goalMet ? "success" : "streak"}
          >
            <Flame
              className={`h-3 w-3 ${streakCount > 0 ? "text-streak" : "text-ink-3"}`}
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          </ProgressRing>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium leading-tight text-ink-1">
              Lv {levelInfo.level} · {rank}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[12px] leading-tight tabular-nums text-ink-3">
              <span className={streakCount > 0 ? "text-streak" : undefined}>
                {streakCount}d
              </span>
              <span className="text-ink-4" aria-hidden="true">
                ·
              </span>
              <span>
                {dailyXp}/{dailyGoal} XP
              </span>
            </span>
          </span>
        </button>
      </div>
      <ScholarsFolioModal open={folioOpen} onClose={() => setFolioOpen(false)} />
    </>
  );
}

export function MobileMomentumChip() {
  const { progress } = useGamification();
  const sprint = useFocusSprint();
  const calmMode = useCalmMode();
  const [open, setOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [folioOpen, setFolioOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const totalXp = progress?.xp ?? 0;
  const inkBalance = progress?.inkBalance ?? 0;
  const streakCount = progress?.streakCount ?? 0;
  const streakFreezes = progress?.streakFreezes ?? 0;
  const dailyXp = progress?.dailyXp ?? 0;
  const dailyGoal = Math.max(1, progress?.dailyGoal ?? 50);
  const goalMet = dailyXp >= dailyGoal;
  const levelInfo = getLevelProgress(totalXp);
  const rank = getScholarRank(levelInfo.level);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (calmMode) return null;

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-guide="folio-trigger"
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            setAnchorRect(triggerRef.current?.getBoundingClientRect() ?? null);
            setOpen(true);
          }
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${streakCount} day streak, ${dailyXp} of ${dailyGoal} daily XP. Tap for progress details.`}
        title={`Today: ${dailyXp}/${dailyGoal} XP · ${streakCount} day streak`}
        className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-control px-2 transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
      >
        <span
          className={`inline-flex items-center gap-0.5 text-[13px] font-medium tabular-nums ${
            streakCount > 0 ? "text-streak" : "text-ink-3"
          }`}
        >
          <Flame
            className="h-4 w-4"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
          {streakCount}
        </span>
        <ProgressRing
          value={dailyXp}
          max={dailyGoal}
          size={22}
          tone={goalMet ? "success" : "streak"}
        />
      </button>

      <ScreenSpacePopover
        open={open}
        anchorRect={anchorRect}
        onClose={() => setOpen(false)}
        zIndex={60}
        width={264}
        offset={6}
        role="dialog"
        excludeRefs={[triggerRef]}
        dataAttributes={{ "aria-label": "Daily progress" }}
        className="rounded-card border border-hairline bg-overlay p-4 text-ink-1 shadow-overlay"
      >
          <div className="flex items-center justify-between gap-2 text-[13px] tabular-nums">
            <span className="font-medium text-ink-1">
              Lv {levelInfo.level} · {rank}
            </span>
            <span className="text-ink-3">{totalXp} XP total</span>
          </div>

          <div className="mt-3">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-ink-3">Daily goal</span>
              <span className="font-medium tabular-nums text-ink-1">
                {dailyXp}/{dailyGoal} XP
              </span>
            </div>
            <ProgressBar
              className="mt-1.5"
              value={dailyXp}
              max={dailyGoal}
              size="md"
              tone={goalMet ? "success" : "streak"}
              ariaLabel="Daily XP goal progress"
            />
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2.5 text-[12px]">
            <span
              className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                streakCount > 0 ? "text-streak" : "text-ink-2"
              }`}
            >
              <Flame
                className="h-3.5 w-3.5"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              {streakCount} day streak
            </span>
            <span className="inline-flex items-center gap-1 tabular-nums text-ink-3">
              <Shield
                className="h-3.5 w-3.5 text-accent"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              {streakFreezes} freeze{streakFreezes === 1 ? "" : "s"}
            </span>
          </div>

          <div className="mt-2 flex items-center justify-between text-[12px] text-ink-3">
            <span className="inline-flex items-center gap-1 font-medium text-accent tabular-nums">
              <Droplet className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              {inkBalance} Ink
            </span>
            <span className="tabular-nums">
              {Math.max(0, levelInfo.xpNeeded - levelInfo.xpInLevel)} XP to Lv{" "}
              {levelInfo.level + 1}
            </span>
          </div>

          <div className="mt-3 border-t border-hairline pt-2.5">
            <span className="block text-[12px] text-ink-3">Focus timer</span>
            {sprint.active ? (
              <button
                type="button"
                onClick={() => {
                  if (sprint.running) sprint.pause();
                  else sprint.resume();
                }}
                className="mt-1.5 flex min-h-11 w-full items-center justify-center rounded-control border border-hairline bg-canvas px-3 font-mono text-[12.5px] font-medium tabular-nums text-accent hover:bg-[var(--color-hover)]"
              >
                {sprint.formattedRemaining} · {sprint.running ? "Pause" : "Resume"}
              </button>
            ) : (
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {([10, 20, 30] as const).map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      sprint.start(mins);
                      setOpen(false);
                    }}
                    className="flex min-h-11 items-center justify-center rounded-control border border-hairline bg-canvas px-2 font-mono text-[12px] font-medium tabular-nums text-ink-1 hover:bg-[var(--color-hover)]"
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setFolioOpen(true);
            }}
            className="mt-2.5 flex min-h-11 w-full items-center justify-center rounded-control border border-hairline bg-canvas text-[13px] font-medium text-ink-1 hover:bg-[var(--color-hover)]"
          >
            Open Scholar&apos;s Folio
          </button>
      </ScreenSpacePopover>
      <ScholarsFolioModal open={folioOpen} onClose={() => setFolioOpen(false)} />
    </div>
  );
}
