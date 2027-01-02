import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Droplet,
  Flame,
  Lock,
  Share2,
  Shield,
  Volume2,
} from "lucide-react";
import {
  getActivityHeatmap,
  getAtelierUnlocks,
  getMilestoneStats,
  purchaseAtelierItem,
  syncMilestonesAndAwardInk,
  type HeatmapSummary,
} from "../../../db/repositories/folioRepo";
import {
  emitGamificationUpdate,
  useGamification,
} from "../../../hooks/useGamification";
import { useNoesisStore } from "../../../store/useNoesisStore";
import { useCalmMode } from "../../../lib/calmMode";
import {
  MAX_STREAK_FREEZES,
  getLevelProgress,
  getScholarRank,
} from "../../../lib/gamification";
import {
  evaluateMilestones,
  getTierLabel,
  type MilestoneStats,
} from "../../../lib/milestones";
import {
  ATELIER_ITEMS,
  type AtelierItemDefinition,
  type SoundPackId,
} from "../../../lib/atelierCatalog";
import {
  getActiveSoundPack,
  previewSoundPack,
  setActiveSoundPack,
} from "../../../lib/sound";
import { Button } from "../../../shared/ui/Button";
import { ModalShell } from "../../../shared/ui/ModalShell";
import { ProgressBar } from "../../../shared/ui/ProgressBar";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import type { AppTheme } from "../../../ai/keyStore";
import { StudyHeatmap } from "./StudyHeatmap";
import { ScholarsShelf } from "./ScholarsShelf";
import { ShareCardModal } from "./ShareCardModal";

type FolioTab = "journal" | "shelf" | "atelier";

export interface ScholarsFolioModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: FolioTab;
  onToast?: (msg: string) => void;
}

const DEFAULT_STATS: MilestoneStats = {
  totalXp: 0,
  streakCount: 0,
  longestStreak: 0,
  totalFocusMinutes: 0,
  conceptsMastered: 0,
  bossesCleared: 0,
  warmupsCompleted: 0,
  cardsReviewed: 0,
  spacesMastered: 0,
  quizzesCompleted: 0,
};

export function ScholarsFolioModal({
  open,
  onClose,
  initialTab = "journal",
  onToast,
}: ScholarsFolioModalProps) {
  const calmMode = useCalmMode();
  const store = useNoesisStore();
  const { progress } = useGamification();
  const [tab, setTab] = useState<FolioTab>(initialTab);
  const [heatmap, setHeatmap] = useState<HeatmapSummary | null>(null);
  const [stats, setStats] = useState<MilestoneStats>(DEFAULT_STATS);
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(new Set());
  const [activeSound, setActiveSound] = useState<SoundPackId>(() => getActiveSoundPack());
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  const loadFolioData = useCallback(async () => {
    await syncMilestonesAndAwardInk().catch(() => {});
    const [hm, st, unlocks] = await Promise.all([
      getActivityHeatmap(12).catch(() => null),
      getMilestoneStats().catch(() => DEFAULT_STATS),
      getAtelierUnlocks().catch(() => []),
    ]);
    if (hm) setHeatmap(hm);
    setStats(st);
    setUnlockedIds(new Set(unlocks.map((u) => u.itemId)));
    emitGamificationUpdate();
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadFolioData();
  }, [loadFolioData, open]);

  const totalXp = progress?.xp ?? stats.totalXp;
  const inkBalance = progress?.inkBalance ?? 0;
  const streakCount = progress?.streakCount ?? stats.streakCount;
  const longestStreak = Math.max(progress?.longestStreak ?? 0, stats.longestStreak, streakCount);
  const streakFreezes = progress?.streakFreezes ?? 0;
  const levelInfo = getLevelProgress(totalXp);
  const rank = getScholarRank(levelInfo.level);
  const evaluated = evaluateMilestones(stats);

  const handleBuyOrEquip = async (item: AtelierItemDefinition) => {
    const isUnlocked = unlockedIds.has(item.id);
    if (isUnlocked) {
      if (item.category === "theme" && item.themeId) {
        await store.setPreferences({
          ...store.preferences,
          theme: item.themeId as AppTheme,
          appearanceMode: item.themeId === "midnight-indigo" ? "dark" : "light",
        });
        onToast?.(`Applied ${item.name}.`);
      } else if (item.category === "sound" && item.soundPackId) {
        setActiveSoundPack(item.soundPackId);
        setActiveSound(item.soundPackId);
        previewSoundPack(item.soundPackId);
        onToast?.(`Sound pack set to ${item.name}.`);
      } else if (item.category === "crest") {
        onToast?.(`${item.name} equipped for Share Cards.`);
      }
      return;
    }

    setBusyItemId(item.id);
    try {
      const res = await purchaseAtelierItem(item.id);
      if (!res.ok) {
        onToast?.(res.error ?? "Could not unlock item.");
        return;
      }
      if (item.id === "utility:streak_freeze") {
        onToast?.("Streak Freeze added.");
      } else {
        setUnlockedIds((prev) => new Set([...prev, item.id]));
        onToast?.(`Unlocked ${item.name}.`);
        if (item.category === "theme" && item.themeId) {
          await store.setPreferences({
            ...store.preferences,
            theme: item.themeId as AppTheme,
            appearanceMode: item.themeId === "midnight-indigo" ? "dark" : "light",
          });
        } else if (item.category === "sound" && item.soundPackId) {
          setActiveSoundPack(item.soundPackId);
          setActiveSound(item.soundPackId);
          previewSoundPack(item.soundPackId);
        }
      }
      emitGamificationUpdate();
    } finally {
      setBusyItemId(null);
    }
  };

  return (
    <>
      <ModalShell
        open={open}
        onClose={onClose}
        titleId="scholars-folio-title"
        title="The Scholar's Folio"
        subtitle={
          calmMode
            ? "Your study journal and consistency rhythm."
            : `Lv ${levelInfo.level} · ${rank} · ${totalXp.toLocaleString()} XP`
        }
        headerActions={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShareOpen(true)}
            aria-label="Share study card"
          >
            <Share2 className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            <span className="hidden shell:inline">Share</span>
          </Button>
        }
        maxWidthClassName="max-w-2xl"
        presentation="sheet"
      >
        <div className="flex flex-col gap-4 shell:gap-5">
          {/* Header stats strip + tab switcher */}
          <div className="flex flex-col gap-2.5 shell:flex-row shell:flex-wrap shell:items-center shell:justify-between shell:gap-3">
            <div className="flex w-full rounded-control bg-well p-1 shell:inline-flex shell:w-auto">
              {(
                calmMode
                  ? ([{ id: "journal", label: "Journal" }] as const)
                  : ([
                      { id: "journal", label: "Journal" },
                      { id: "shelf", label: "Seals & Shelf" },
                      { id: "atelier", label: "Atelier" },
                    ] as const)
              ).map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setTab(entry.id)}
                  className={`min-h-11 flex-1 whitespace-nowrap rounded-[5px] px-2.5 text-[13px] font-medium transition-colors shell:min-h-9 shell:flex-none shell:px-3 ${
                    tab === entry.id
                      ? "bg-raised text-ink-1 shadow-card"
                      : "text-ink-3 hover:text-ink-1"
                  }`}
                >
                  {entry.label}
                </button>
              ))}
            </div>

            {!calmMode && (
              <div className="flex items-center gap-3 font-mono text-[12.5px] tabular-nums">
                <span className="inline-flex items-center gap-1 font-medium text-streak">
                  <Flame className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  {streakCount}d
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-accent">
                  <Droplet className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  {inkBalance} Ink
                </span>
                <span className="inline-flex items-center gap-1 text-ink-3">
                  <Shield className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  {streakFreezes}/{MAX_STREAK_FREEZES}
                </span>
              </div>
            )}
          </div>

          {tab === "journal" && (
            <div className="flex flex-col gap-5">
              {/* Personal Best & Weekly Summary */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-card border border-hairline bg-canvas p-3">
                  <p className="text-[11px] font-medium text-ink-3">This week</p>
                  <p className="mt-1 font-mono text-[18px] font-semibold tabular-nums text-ink-1">
                    {heatmap?.thisWeekXp ?? 0} XP
                  </p>
                </div>
                <div className="rounded-card border border-hairline bg-canvas p-3">
                  <p className="text-[11px] font-medium text-ink-3">Personal best</p>
                  <p className="mt-1 font-mono text-[18px] font-semibold tabular-nums text-accent">
                    {heatmap?.bestWeekXp ?? 0} XP
                  </p>
                </div>
                <div className="rounded-card border border-hairline bg-canvas p-3">
                  <p className="text-[11px] font-medium text-ink-3">Longest streak</p>
                  <p className="mt-1 font-mono text-[18px] font-semibold tabular-nums text-streak">
                    {longestStreak}d
                  </p>
                </div>
                <div className="rounded-card border border-hairline bg-canvas p-3">
                  <p className="text-[11px] font-medium text-ink-3">Deep focus</p>
                  <p className="mt-1 font-mono text-[18px] font-semibold tabular-nums text-ink-1">
                    {(stats.totalFocusMinutes / 60).toFixed(1)}h
                  </p>
                </div>
              </div>

              <div className="rounded-card border border-hairline bg-raised p-4 shadow-card">
                <StudyHeatmap days={heatmap?.days ?? []} />
              </div>

              {heatmap && (
                <div className="rounded-card border border-hairline bg-canvas px-4 py-3 text-[13px] text-ink-2">
                  <span className="font-semibold text-ink-1">Last week digest:</span>{" "}
                  {heatmap.lastWeekActiveDays} active days · {heatmap.lastWeekXp} XP ·{" "}
                  {heatmap.lastWeekConcepts} concepts completed ·{" "}
                  {heatmap.lastWeekFocusMinutes}m focused.
                </div>
              )}
            </div>
          )}

          {tab === "shelf" && !calmMode && (
            <div className="flex flex-col gap-5">
              <ScholarsShelf stats={stats} />

              <div className="flex flex-col gap-2">
                <h4 className="text-[13px] font-semibold text-ink-1">
                  Tiered Milestones
                </h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {evaluated.map((item) => {
                    const tierLabel = getTierLabel(item.tierUnlocked);
                    return (
                      <div
                        key={item.definition.id}
                        className="rounded-card border border-hairline bg-canvas p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-ink-1">
                              {item.definition.title}
                            </p>
                            <p className="mt-0.5 text-[12px] leading-snug text-ink-3">
                              {item.definition.description}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-pill px-2 py-0.5 text-[10.5px] font-semibold ${
                              item.tierUnlocked === 3
                                ? "bg-[var(--color-streak-soft)] text-streak"
                                : item.tierUnlocked >= 1
                                  ? "bg-accent-soft text-accent"
                                  : "bg-well text-ink-3"
                            }`}
                          >
                            {tierLabel}
                          </span>
                        </div>
                        <div className="mt-2.5 flex items-center gap-2">
                          <ProgressBar
                            value={item.currentValue}
                            max={item.nextTarget ?? Math.max(1, item.currentValue)}
                            size="sm"
                            tone={item.tierUnlocked === 3 ? "success" : "accent"}
                            ariaLabel={item.definition.title}
                          />
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-3">
                            {item.nextTarget
                              ? `${item.currentValue}/${item.nextTarget}`
                              : "Max"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === "atelier" && !calmMode && (
            <div className="flex flex-col gap-4">
              <p className="text-[13px] text-ink-2">
                Spend earned <span className="font-medium text-accent">Ink</span> on
                streak protection, archival reading themes, synthesized sound packs,
                and postcard crests.
              </p>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {ATELIER_ITEMS.map((item) => {
                  const unlocked = unlockedIds.has(item.id);
                  const canAfford = inkBalance >= item.costInk;
                  const isActiveTheme =
                    item.category === "theme" && store.preferences.theme === item.themeId;
                  const isActiveSound =
                    item.category === "sound" && activeSound === item.soundPackId;
                  const freezeMaxed =
                    item.id === "utility:streak_freeze" &&
                    streakFreezes >= MAX_STREAK_FREEZES;

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-3 rounded-card border border-hairline bg-canvas p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            {item.swatches && (
                              <span className="inline-flex shrink-0 items-center -space-x-1" aria-hidden="true">
                                {item.swatches.map((hex) => (
                                  <span
                                    key={hex}
                                    className="h-3.5 w-3.5 rounded-full border border-black/15"
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </span>
                            )}
                            <p className="truncate text-[13.5px] font-semibold text-ink-1">
                              {item.name}
                            </p>
                          </div>
                          <p className="mt-1 text-[12px] leading-snug text-ink-3">
                            {item.description}
                          </p>
                        </div>
                        {item.category === "sound" && item.soundPackId && (
                          <button
                            type="button"
                            onClick={() => previewSoundPack(item.soundPackId!)}
                            title="Preview sound"
                            aria-label={`Preview ${item.name}`}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-hairline bg-raised text-ink-2 hover:text-ink-1 shell:h-8 shell:w-8"
                          >
                            <Volume2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 font-mono text-[12px] font-medium tabular-nums text-ink-2">
                          {unlocked && !item.repeatable ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-success" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                              Owned
                            </>
                          ) : (
                            <>
                              <Droplet className="h-3.5 w-3.5 text-accent" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                              {item.costInk} Ink
                            </>
                          )}
                        </span>

                        <Button
                          variant={
                            isActiveTheme || isActiveSound
                              ? "ghost"
                              : unlocked
                                ? "secondary"
                                : "primary"
                          }
                          size="sm"
                          disabled={
                            busyItemId === item.id ||
                            freezeMaxed ||
                            (!unlocked && !canAfford)
                          }
                          onClick={() => void handleBuyOrEquip(item)}
                        >
                          {freezeMaxed
                            ? "Max 3/3"
                            : isActiveTheme || isActiveSound
                              ? "Active"
                              : unlocked
                                ? "Apply"
                                : canAfford
                                  ? "Unlock"
                                  : (
                                    <>
                                      <Lock className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                                      Need Ink
                                    </>
                                  )}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </ModalShell>

      <ShareCardModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        baseData={{
          learnerName: store.preferences.profileName,
          rankLabel: rank,
          level: levelInfo.level,
          streakCount,
          longestStreak,
          totalXp,
          focusHours: stats.totalFocusMinutes / 60,
          heatmapDays: heatmap?.days,
          spaceTitle: store.workspaces.find((w) => w.id === store.activeWorkspaceId)?.title,
          conceptsMastered: stats.conceptsMastered,
          conceptsTotal: Math.max(stats.conceptsMastered, store.nodes.length),
        }}
      />
    </>
  );
}
