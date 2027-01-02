import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Flame,
  Plus,
  RotateCcw,
  Shield,
} from "lucide-react";
import type { DashboardSnapshot } from "../../../db/repositories/dashboardRepo";
import {
  getOpenAiPreset,
  loadAiSettings,
  type WeeklyConsistencyDay,
} from "../../../ai/keyStore";
import type { AiUsageSummary } from "../../../ai/usage";
import type { CalendarEvent } from "../../../calendar/types";
import { differenceInIsoDays, toLocalIsoDate } from "../../../calendar/dateUtils";
import { useGamification } from "../../../hooks/useGamification";
import { useCalmMode } from "../../../lib/calmMode";
import {
  STREAK_STITCH_INK_COST,
  canStitchStreak,
  getWarmupBoostRemainingMinutes,
  isWarmupBoostActive,
} from "../../../lib/gamification";
import { computeExamReadiness } from "../../../lib/examReadiness";
import { DailyWarmupModal } from "../../gamification/components/DailyWarmupModal";
import { ScholarsFolioModal } from "../../gamification/components/ScholarsFolioModal";
import { FocusSprintPill } from "../../gamification/components/FocusSprintPill";
import { Button } from "../../../shared/ui/Button";
import { ExcalidrawIcon } from "../../../shared/ui/ExcalidrawIcon";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ProgressBar } from "../../../shared/ui/ProgressBar";
import { ProgressRing } from "../../../shared/ui/ProgressRing";
import type { DailyQuest } from "../../../types/gamification";

const EDITORIAL_ACCENTS = [
  "#4f7a65", // sage green
  "#496f8f", // slate blue
  "#b06348", // warm terracotta
  "#a47c3b", // muted ochre
] as const;

interface DashboardViewProps {
  snapshot: DashboardSnapshot | null;
  archivedWorkspaceIds: readonly string[];
  nextDeadline?: CalendarEvent | null;
  onOpenCalendar?: () => void;
  aiUsage: AiUsageSummary;
  aiUsageEnabled: boolean;
  isLoading: boolean;
  activeWorkspaceTitle: string | null;
  reviewsCompletedToday: number;
  dailyReviewLimit: number;
  weeklyConsistency: WeeklyConsistencyDay[];
  flashcardsEnabled: boolean;
  excalidrawEnabled: boolean;
  profileName?: string;
  onOpenWorkspace: (workspaceId: string) => void;
  onOpenWorkspaceView: (
    workspaceId: string,
    view: "graph" | "curriculum" | "excalidraw"
  ) => void;
  onOpenConcept: (workspaceId: string, nodeId: string) => void;
  onRetakeQuiz: (workspaceId: string, nodeId: string) => void;
  onOpenCurriculumTree: (treeId: string) => void;
  onNewCurriculumMap: () => void;
  onOpenActiveWorkspace: () => void;
  onNewWorkspace: () => void;
  onOpenReview: () => void;
  onOpenVault?: () => void;
}

function formatRelativeDay(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return "";
  const diffDays = Math.floor((Date.now() - timestampMs) / 86_400_000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  const diffWeeks = Math.floor(diffDays / 7);
  if (diffWeeks < 5) return `${diffWeeks} week${diffWeeks === 1 ? "" : "s"} ago`;
  return new Date(timestampMs).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function hashWorkspaceAccent(workspaceId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < workspaceId.length; i += 1) {
    hash ^= workspaceId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return EDITORIAL_ACCENTS[(hash >>> 0) % EDITORIAL_ACCENTS.length];
}

function formatTokenCount(value: number): string {
  return new Intl.NumberFormat(undefined, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatDeadlineOffset(daysAway: number | null): string {
  if (daysAway === 0) return "Today";
  if (daysAway === 1) return "Tomorrow";
  if (daysAway !== null && daysAway < 0) return `${Math.abs(daysAway)}d overdue`;
  return `in ${daysAway} days`;
}

const ROW_HOVER_CLASS =
  "motion-safe:transition-colors motion-safe:duration-150 hover:bg-[var(--color-hover)] motion-reduce:transition-none";

const FOCUS_INSET_CLASS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-focus-ring)]";

export function DashboardView({
  snapshot,
  archivedWorkspaceIds,
  nextDeadline = null,
  onOpenCalendar,
  aiUsage,
  aiUsageEnabled,
  isLoading,
  activeWorkspaceTitle,
  reviewsCompletedToday,
  dailyReviewLimit,
  weeklyConsistency,
  flashcardsEnabled,
  excalidrawEnabled,
  onOpenWorkspace,
  onOpenWorkspaceView,
  onOpenConcept,
  onRetakeQuiz,
  onOpenCurriculumTree,
  onNewCurriculumMap,
  onOpenActiveWorkspace,
  onNewWorkspace,
  onOpenReview,
}: DashboardViewProps) {
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [showProgressOverview, setShowProgressOverview] = useState(false);
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [folioOpen, setFolioOpen] = useState(false);
  const [warmupDoneToday, setWarmupDoneToday] = useState(false);
  const calmMode = useCalmMode();
  const { progress, quests, loading: gamificationLoading, stitchStreak } = useGamification();

  const archivedWorkspaceIdSet = new Set(archivedWorkspaceIds);
  const workspaces = (snapshot?.workspaces ?? []).filter(
    (workspace) => !archivedWorkspaceIdSet.has(workspace.id)
  );
  const activeWorkspaceFilter =
    selectedWorkspaceId !== null
      ? workspaces.find((ws) => ws.id === selectedWorkspaceId) ?? null
      : null;

  const allUpNextConcepts = snapshot?.upNextConcepts ?? [];
  const filteredUpNextConcepts = activeWorkspaceFilter
    ? allUpNextConcepts.filter(
        (item) => item.workspace_id === activeWorkspaceFilter.id
      )
    : allUpNextConcepts;

  const aiSettings = useMemo(() => loadAiSettings(), [aiUsage]);
  const activeProviderLabel =
    aiSettings.provider === "gemini"
      ? "Gemini"
      : aiSettings.provider === "opencode"
        ? "OpenCode"
        : getOpenAiPreset(aiSettings.openAiPreset).label;
  const activeModelName =
    aiSettings.provider === "gemini"
      ? aiSettings.synthesisModel || aiSettings.fastModel
      : aiSettings.provider === "opencode"
        ? "OpenCode default model"
        : aiSettings.openAiSynthesisModel || aiSettings.openAiFastModel;

  const totals = snapshot?.totals ?? {
    workspaceCount: 0,
    curriculumCount: 0,
    nodeCount: 0,
    masteredCount: 0,
    inProgressCount: 0,
    unlockedCount: 0,
    lockedCount: 0,
    flashcardCount: 0,
    dueFlashcardCount: 0,
    overdueFlashcardCount: 0,
    dueTodayFlashcardCount: 0,
    quizCount: 0,
    averageQuizScore: null,
  };
  const curriculums = snapshot?.curriculums ?? [];
  const recentQuizzes = snapshot?.recentQuizzes ?? [];

  const workspaceAccentMap = useMemo(() => {
    const map = new Map<string, string>();
    const sorted = [...workspaces].sort((a, b) => a.id.localeCompare(b.id));
    sorted.forEach((ws, index) => {
      map.set(ws.id, EDITORIAL_ACCENTS[index % EDITORIAL_ACCENTS.length]);
    });
    return map;
  }, [workspaces]);

  const getWorkspaceColor = (workspaceId: string) =>
    workspaceAccentMap.get(workspaceId) ?? hashWorkspaceAccent(workspaceId);

  const topConcept = filteredUpNextConcepts[0] ?? null;
  const upNextRows = filteredUpNextConcepts.slice(1, 4);
  const topWorkspace = workspaces[0] ?? null;

  const weakestQuiz =
    recentQuizzes.length > 0
      ? recentQuizzes.reduce((lowest, current) =>
          (current.score ?? current.best_score) <
          (lowest.score ?? lowest.best_score)
            ? current
            : lowest
        )
      : null;
  const weakestQuizPercent = weakestQuiz
    ? Math.round((weakestQuiz.score ?? weakestQuiz.best_score) * 100)
    : null;

  const dailyXp = progress?.dailyXp ?? 0;
  const dailyGoal = progress?.dailyGoal ?? 50;
  const streakCount = progress?.streakCount ?? 0;
  const streakFreezes = progress?.streakFreezes ?? 0;
  const inkBalance = progress?.inkBalance ?? 0;
  const totalXp = progress?.xp ?? 0;
  const boostActive = isWarmupBoostActive(progress?.warmupBoostUntil);
  const boostMinutesLeft = getWarmupBoostRemainingMinutes(progress?.warmupBoostUntil);
  const showWelcomeBack =
    !gamificationLoading &&
    progress !== null &&
    streakCount === 0 &&
    totalXp > 0 &&
    !warmupDoneToday &&
    !boostActive &&
    !!topConcept;

  const displayedDueCount = activeWorkspaceFilter
    ? activeWorkspaceFilter.dueFlashcardCount
    : totals.dueFlashcardCount;
  const showReviewStrip = flashcardsEnabled && displayedDueCount > 0;
  const showStrengthenStrip =
    !showReviewStrip &&
    weakestQuiz !== null &&
    weakestQuizPercent !== null &&
    weakestQuizPercent < 75;

  const displayedQuests = quests.slice(0, 3);
  const completedQuestCount = displayedQuests.filter((q) => q.completed).length;

  const todayIso = toLocalIsoDate(new Date());
  const formattedTodayDate = useMemo(
    () =>
      new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        month: "short",
        day: "numeric",
      }).format(new Date()),
    [todayIso]
  );

  const deadlineDaysAway = nextDeadline
    ? differenceInIsoDays(todayIso, nextDeadline.dueDate)
    : null;
  const deadlineWorkspaceId = nextDeadline?.workspaceId ?? null;
  const deadlineConcept = deadlineWorkspaceId
    ? allUpNextConcepts.find((item) => item.workspace_id === deadlineWorkspaceId) ??
      null
    : allUpNextConcepts[0] ?? null;
  const canStudyForDeadline =
    nextDeadline !== null &&
    deadlineDaysAway !== null &&
    deadlineDaysAway <= 7 &&
    (deadlineConcept !== null ||
      (deadlineWorkspaceId !== null &&
        workspaces.some((ws) => ws.id === deadlineWorkspaceId)));

  const examReadiness = useMemo(() => {
    if (!nextDeadline || deadlineDaysAway === null || deadlineDaysAway < 0 || deadlineDaysAway > 14) {
      return null;
    }
    const targetWs =
      (deadlineWorkspaceId && workspaces.find((w) => w.id === deadlineWorkspaceId)) ||
      (topConcept && workspaces.find((w) => w.id === topConcept.workspace_id)) ||
      null;
    if (!targetWs) return null;
    return computeExamReadiness({
      eventTitle: nextDeadline.title,
      dueDate: nextDeadline.dueDate,
      daysAway: deadlineDaysAway,
      workspaceId: targetWs.id,
      workspaceTitle: targetWs.title,
      nodeCount: targetWs.nodeCount,
      masteredCount: targetWs.masteredCount,
      dueFlashcardCount: targetWs.dueFlashcardCount,
      averageQuizScore: totals.averageQuizScore,
    });
  }, [deadlineDaysAway, deadlineWorkspaceId, nextDeadline, topConcept, totals.averageQuizScore, workspaces]);

  const showStreakStitch =
    !calmMode &&
    progress !== null &&
    canStitchStreak(progress, todayIso);

  const handleQuestAction = (quest: DailyQuest) => {
    if (quest.completed) return;
    if (quest.type === "repair_or_cards") {
      if (flashcardsEnabled) {
        onOpenReview();
      } else if (weakestQuiz) {
        onRetakeQuiz(weakestQuiz.workspace_id, weakestQuiz.node_id);
      } else if (topConcept) {
        onOpenConcept(topConcept.workspace_id, topConcept.id);
      } else if (activeWorkspaceTitle) {
        onOpenActiveWorkspace();
      } else {
        onNewWorkspace();
      }
      return;
    }

    if (quest.type === "combo_streak") {
      if (weakestQuiz) {
        onRetakeQuiz(weakestQuiz.workspace_id, weakestQuiz.node_id);
      } else if (topConcept) {
        onOpenConcept(topConcept.workspace_id, topConcept.id);
      } else if (activeWorkspaceTitle) {
        onOpenActiveWorkspace();
      } else {
        onNewWorkspace();
      }
      return;
    }

    if (topConcept) {
      onOpenConcept(topConcept.workspace_id, topConcept.id);
    } else if (activeWorkspaceTitle) {
      onOpenActiveWorkspace();
    } else if (topWorkspace) {
      onOpenWorkspace(topWorkspace.id);
    } else {
      onNewWorkspace();
    }
  };

  const handleWarmUp = () => {
    if (flashcardsEnabled && displayedDueCount > 0) {
      onOpenReview();
      return;
    }
    setWarmupOpen(true);
  };

  if (isLoading && !snapshot) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas p-8 text-[13px] text-ink-3">
        Loading…
      </div>
    );
  }

  const masteryPercent =
    totals.nodeCount > 0
      ? Math.round((totals.masteredCount / totals.nodeCount) * 100)
      : 0;
  const reviewGoalPercent =
    dailyReviewLimit > 0
      ? Math.min(100, Math.round((reviewsCompletedToday / dailyReviewLimit) * 100))
      : undefined;

  const effectiveWeeklyConsistency = weeklyConsistency.map((day) => {
    const isToday = day.dateKey === todayIso || day.status === "today_pending";
    const effectiveStatus =
      isToday && day.status !== "future" && dailyXp > 0
        ? "completed"
        : day.status;
    return {
      ...day,
      effectiveStatus,
    };
  });
  const activeDaysThisWeek = effectiveWeeklyConsistency.filter(
    (day) => day.effectiveStatus === "completed"
  ).length;

  const allInFilterMastered = activeWorkspaceFilter
    ? activeWorkspaceFilter.nodeCount > 0 &&
      activeWorkspaceFilter.masteredCount >= activeWorkspaceFilter.nodeCount
    : totals.workspaceCount > 0 &&
      totals.nodeCount > 0 &&
      totals.masteredCount >= totals.nodeCount;

  const dailyGoalMet = dailyXp >= dailyGoal;
  const xpToDailyGoal = Math.max(0, dailyGoal - dailyXp);
  const momentumCue = dailyGoalMet
    ? `Daily goal met · ${streakCount}-day streak active`
    : streakCount > 0
      ? `${xpToDailyGoal} XP to lock in day ${streakCount + 1}`
      : `${xpToDailyGoal} XP to today's goal`;

  return (
    <div className="dashboard-content view-crossfade h-full min-w-0 w-full overflow-x-hidden overflow-y-auto bg-canvas px-4 pb-16 pt-6 shell:px-8 shell:pb-24 shell:pt-8 select-text">
      <div className="mx-auto flex w-full min-w-0 max-w-[740px] flex-col gap-5 shell:gap-8">
        {/* Header: Date, desktop quiet summary, deadline line, underline workspace tabs */}
        <header
          className="dashboard-settle flex flex-col gap-3"
          style={{ animationDelay: "0ms" }}
        >
          <div className="flex flex-col gap-3 shell:flex-row shell:items-center shell:justify-between shell:gap-4">
            <h2 className="font-serif text-[26px] font-medium leading-[1.15] tracking-[-0.025em] text-ink-1">
              {formattedTodayDate}
            </h2>
            {!calmMode && progress !== null && (
              <button
                type="button"
                data-guide="folio-trigger"
                onClick={() => setFolioOpen(true)}
                aria-label={`Open Scholar's Folio. ${dailyXp} of ${dailyGoal} XP, ${streakCount} day streak, ${inkBalance} Ink`}
                title={`${momentumCue} · ${inkBalance} Ink`}
                className="hidden min-w-0 items-center gap-2.5 rounded-card px-2 py-1.5 text-left transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:inline-flex"
              >
                <ProgressRing
                  value={dailyXp}
                  max={dailyGoal}
                  size={28}
                  strokeWidth={3}
                  tone={dailyGoalMet ? "success" : "streak"}
                  ariaLabel={`Daily goal ${dailyXp} of ${dailyGoal} XP`}
                />
                <span className="flex items-center gap-x-2 text-[13px] font-medium tabular-nums text-ink-1">
                  <span>
                    {dailyXp}/{dailyGoal} XP
                  </span>
                  <span className="text-ink-4" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 ${
                      streakCount > 0 ? "text-streak" : "text-ink-3"
                    }`}
                  >
                    <Flame
                      className={`h-3.5 w-3.5 ${
                        streakCount > 0 ? "text-streak" : "text-ink-4"
                      }`}
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                    {streakCount}d
                  </span>
                  {boostActive && (
                    <>
                      <span className="text-ink-4" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[12px] text-ink-3">
                        1.25×
                      </span>
                    </>
                  )}
                </span>
              </button>
            )}
          </div>

          {nextDeadline && onOpenCalendar && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-ink-2">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={onOpenCalendar}
                className={`inline-flex min-h-11 min-w-0 items-center gap-1.5 text-left text-ink-2 transition-colors hover:text-ink-1 shell:min-h-0 ${FOCUS_INSET_CLASS}`}
              >
                <span className="max-w-[180px] truncate font-medium text-ink-1 shell:max-w-[240px]">
                  {nextDeadline.title}
                </span>
                <span className="shrink-0 font-mono text-[12px] tabular-nums text-ink-3">
                  {formatDeadlineOffset(deadlineDaysAway)}
                </span>
              </button>
              {canStudyForDeadline && (
                <>
                  <span className="hidden text-ink-4 shell:inline" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (deadlineConcept) {
                        onOpenConcept(
                          deadlineConcept.workspace_id,
                          deadlineConcept.id
                        );
                      } else if (deadlineWorkspaceId) {
                        onOpenWorkspaceView(deadlineWorkspaceId, "graph");
                      }
                    }}
                    className={`inline-flex min-h-11 shrink-0 items-center gap-1 text-[13px] font-medium text-accent transition-opacity hover:opacity-80 shell:min-h-0 ${FOCUS_INSET_CLASS}`}
                  >
                    Study
                    <ArrowRight
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </button>
                </>
              )}
            </div>
          )}

          <div className="-mx-4 overflow-x-auto px-4 pb-px shell:mx-0 shell:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div
              role="tablist"
              aria-label="Study spaces"
              className="flex min-w-full w-max items-center gap-4 border-b border-[color-mix(in_srgb,var(--border-hairline)_55%,transparent)] pr-6 shell:gap-5 shell:pr-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeWorkspaceFilter === null}
                onClick={() => setSelectedWorkspaceId(null)}
                className={`-mb-px inline-flex min-h-11 shell:min-h-9 shrink-0 items-center border-b-2 pb-2 pt-1 text-[13px] font-medium whitespace-nowrap transition-colors ${FOCUS_INSET_CLASS} ${
                  activeWorkspaceFilter === null
                    ? "border-accent text-ink-1"
                    : "border-transparent text-ink-3 hover:text-ink-1"
                }`}
              >
                All spaces
              </button>

              {workspaces.map((ws) => {
                const isSelected = activeWorkspaceFilter?.id === ws.id;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedWorkspaceId(ws.id)}
                    className={`-mb-px inline-flex min-h-11 shell:min-h-9 shrink-0 items-center border-b-2 pb-2 pt-1 text-[13px] font-medium whitespace-nowrap transition-colors ${FOCUS_INSET_CLASS} ${
                      isSelected
                        ? "border-accent text-ink-1"
                        : "border-transparent text-ink-3 hover:text-ink-1"
                    }`}
                  >
                    <span className="max-w-[180px] truncate">{ws.title}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onNewWorkspace}
                className={`-mb-px inline-flex min-h-11 shell:min-h-9 shrink-0 items-center gap-1 border-b-2 border-transparent pb-2 pt-1 text-[13px] font-medium whitespace-nowrap text-ink-3 transition-colors hover:text-ink-1 ${FOCUS_INSET_CLASS}`}
              >
                <Plus
                  className="h-3.5 w-3.5"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
                New
              </button>
            </div>
          </div>
        </header>

        {/* Focal Block — the single elevated surface on Home */}
        <section
          aria-label="Continue studying"
          className="dashboard-settle rounded-card border border-[color-mix(in_srgb,var(--border-hairline)_75%,transparent)] bg-raised p-5 shadow-card transition-shadow duration-200 hover:shadow-card-hover shell:p-6"
          style={{ animationDelay: "30ms" }}
        >
          {topConcept ? (
            <div className="flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex min-w-0 items-center gap-2 text-[12px] text-ink-3">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                    aria-hidden="true"
                  />
                  <span className="truncate">{topConcept.workspace_title}</span>
                  <span className="text-ink-4" aria-hidden="true">
                    ·
                  </span>
                  <span className="shrink-0">
                    {showWelcomeBack
                      ? "Welcome back"
                      : topConcept.status === "in_progress"
                        ? "In progress"
                        : "Continue"}
                  </span>
                </div>
                <span className="flex shrink-0 items-center gap-1.5 font-mono text-[12px] tabular-nums text-ink-3">
                  <span>~5 min</span>
                  {!calmMode && (
                    <>
                      <span className="text-ink-4" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-semibold text-streak">+20 XP</span>
                    </>
                  )}
                </span>
              </div>

              <h3 className="mt-2.5 font-serif text-[22px] shell:text-[26px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1">
                {topConcept.title}
              </h3>

              {topConcept.summary_hint.trim().length > 0 && (
                <p className="mt-2 max-w-[62ch] line-clamp-2 text-[14px] leading-[1.55] text-ink-2">
                  {topConcept.summary_hint.trim()}
                </p>
              )}

              {examReadiness && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3 text-[12px]">
                  <span className="text-ink-2">
                    <span className="font-medium text-ink-1">{examReadiness.eventTitle}</span>
                    {" "}· {examReadiness.daysAway}d left
                  </span>
                  <div className="flex items-center gap-2.5">
                    <div className="w-14">
                      <ProgressBar
                        value={examReadiness.readinessPercent}
                        max={100}
                        size="sm"
                        tone={examReadiness.readinessPercent >= 80 ? "success" : "accent"}
                        ariaLabel="Exam readiness"
                      />
                    </div>
                    <span className="font-mono tabular-nums text-ink-3">
                      {examReadiness.readinessPercent}%
                      {examReadiness.dailyPaceConcepts > 0
                        ? ` · ${examReadiness.dailyPaceConcepts}/d`
                        : ""}
                    </span>
                  </div>
                </div>
              )}

              {showWelcomeBack && (
                <p className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-control bg-[var(--color-streak-soft)] px-3 py-2 text-[13px] leading-snug text-ink-2">
                  <Flame
                    className="h-3.5 w-3.5 shrink-0 text-streak"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  <span>
                    Welcome back — we saved your place. Ease in with a quick
                    review to rebuild momentum.
                  </span>
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2">
                {showWelcomeBack ? (
                  <>
                    <Button variant="primary" size="md" onClick={handleWarmUp}>
                      {flashcardsEnabled && displayedDueCount > 0
                        ? `Quick Review (${displayedDueCount} due)`
                        : "5-min Warm-Up"}
                      {!calmMode && (
                        <span className="rounded-xs bg-black/10 px-1.5 py-px text-[11px] font-semibold tabular-nums">
                          {flashcardsEnabled && displayedDueCount > 0
                            ? "+15 XP"
                            : "+25 XP"}
                        </span>
                      )}
                      <ArrowRight
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    </Button>
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() =>
                        onOpenConcept(topConcept.workspace_id, topConcept.id)
                      }
                    >
                      Resume {topConcept.title.length > 22 ? "concept" : topConcept.title}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() =>
                      onOpenConcept(topConcept.workspace_id, topConcept.id)
                    }
                  >
                    {topConcept.status === "in_progress"
                      ? "Continue"
                      : "Start"}
                    <ArrowRight
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="md"
                  className="px-2.5 sm:px-3.5"
                  onClick={() =>
                    onOpenWorkspaceView(topConcept.workspace_id, "graph")
                  }
                >
                  Syllabus
                </Button>
                <div className="ml-auto shrink-0">
                  <FocusSprintPill
                    workspaceId={topConcept.workspace_id}
                    nodeId={topConcept.id}
                    label={topConcept.title}
                  />
                </div>
              </div>
            </div>
          ) : allInFilterMastered ? (
            <div className="flex flex-col">
              <div className="flex items-center gap-2 text-[12px] text-ink-3">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-success"
                  aria-hidden="true"
                />
                <span className="truncate">
                  {activeWorkspaceFilter
                    ? activeWorkspaceFilter.title
                    : "All spaces"}
                </span>
                <span className="text-ink-4" aria-hidden="true">
                  ·
                </span>
                <span>Complete</span>
              </div>
              <h3 className="mt-2.5 font-serif text-[22px] shell:text-[26px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1">
                All concepts mastered
              </h3>
              <p className="mt-2 max-w-[62ch] text-[14px] leading-[1.55] text-ink-2">
                {activeWorkspaceFilter
                  ? "Every concept in this space is mastered. Open the syllabus to revisit notes or add new topics."
                  : "Every active concept is mastered. Review due cards or start a new study space."}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                {activeWorkspaceFilter ? (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() =>
                      onOpenWorkspaceView(activeWorkspaceFilter.id, "graph")
                    }
                  >
                    Open syllabus
                    <ArrowRight
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={onNewWorkspace}
                  >
                    New study space
                    <ArrowRight
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </Button>
                )}
                {flashcardsEnabled && displayedDueCount > 0 && (
                  <Button variant="ghost" size="md" onClick={onOpenReview}>
                    Review cards
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col">
              {(activeWorkspaceFilter || activeWorkspaceTitle) && (
                <div className="flex items-center gap-2 text-[12px] text-ink-3">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {activeWorkspaceFilter?.title ?? activeWorkspaceTitle}
                  </span>
                </div>
              )}
              <h3 className="mt-2 font-serif text-[22px] shell:text-[26px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1">
                {activeWorkspaceFilter || activeWorkspaceTitle
                  ? "No concepts ready"
                  : "Start a study space"}
              </h3>
              <p className="mt-2 max-w-[62ch] text-[14px] leading-[1.55] text-ink-2">
                {activeWorkspaceFilter || activeWorkspaceTitle
                  ? "Open this space to review the syllabus or add concepts."
                  : "Create a study space to organize concepts, notes, and reviews."}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                {activeWorkspaceFilter ? (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => onOpenWorkspace(activeWorkspaceFilter.id)}
                  >
                    Open space
                    <ArrowRight
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </Button>
                ) : activeWorkspaceTitle ? (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={onOpenActiveWorkspace}
                  >
                    Open space
                    <ArrowRight
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={onNewWorkspace}
                  >
                    New study space
                    <ArrowRight
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* 24-hour forgiving Streak Stitch row */}
        {showStreakStitch && progress && (
          <section
            aria-label="Recover streak"
            className="dashboard-settle flex flex-col gap-2.5 border-b border-hairline pb-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="min-w-0 text-[13.5px] leading-snug text-ink-2">
              Recover your{" "}
              <span className="font-medium text-ink-1">
                {progress.brokenStreakCount}-day streak
              </span>{" "}
              within today&apos;s grace window.
            </p>
            <Button
              variant="secondary"
              size="sm"
              disabled={inkBalance < STREAK_STITCH_INK_COST}
              onClick={() => void stitchStreak(true)}
            >
              Restore · {STREAK_STITCH_INK_COST} Ink
            </Button>
          </section>
        )}

        {/* Daily Warm-Up — shown only when the hero card is not already hosting the warm-up CTA */}
        {warmupDoneToday || boostActive ? (
          <div className="flex items-center justify-between gap-2 px-1 text-[12.5px] text-ink-3">
            <span className="inline-flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-success" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              <span>Daily review done</span>
              {!calmMode && boostActive && (
                <span className="font-mono tabular-nums text-ink-2">
                  · 1.25× ({boostMinutesLeft}m)
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setFolioOpen(true)}
              className="inline-flex min-h-11 items-center px-2 text-ink-3 transition-colors hover:text-ink-1 shell:min-h-0 shell:px-0"
            >
              Journal
            </button>
          </div>
        ) : !showWelcomeBack ? (
          <button
            type="button"
            onClick={() => setWarmupOpen(true)}
            className={`group flex min-h-11 w-full items-center justify-between gap-4 rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] px-3.5 py-2.5 text-left transition-colors hover:bg-raised ${FOCUS_INSET_CLASS}`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-streak"
                aria-hidden="true"
              />
              <span className="truncate text-[14px] font-medium text-ink-1">
                {calmMode ? "Quick review" : "Daily warm-up"}
              </span>
              <span className="hidden truncate text-[12.5px] text-ink-3 sm:inline">
                Mixed recall
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-3 font-mono text-[12px] tabular-nums text-ink-3">
              <span>~2 min</span>
              {!calmMode && <span className="text-ink-2">+25 XP</span>}
              <ArrowRight
                className="h-3.5 w-3.5 text-ink-4 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-1 group-hover:opacity-100"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
            </div>
          </button>
        ) : null}

        {/* Urgent action strip (urgentStrip): at most one — due reviews take priority, otherwise the weakest quiz topic. */}
        {showReviewStrip ? (
          <section
            aria-label="Due for review"
            className="dashboard-settle flex flex-col gap-3 rounded-card border border-[color-mix(in_srgb,var(--color-warning)_28%,var(--border-hairline))] bg-[var(--color-warning-soft)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            style={{ animationDelay: "55ms" }}
          >
            <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
              <span
                className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-warning sm:mt-0"
                aria-hidden="true"
              />
              <p className="min-w-0 text-[13.5px] leading-snug text-ink-1 sm:text-[14px]">
                <span className="font-semibold tabular-nums">
                  {displayedDueCount}
                </span>{" "}
                concept{displayedDueCount === 1 ? " is" : "s are"} due for
                review
                <span className="text-ink-3"> · ~3 min</span>
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0"
              onClick={onOpenReview}
            >
              Repair
              {!calmMode && (
                <span className="font-semibold tabular-nums text-streak">
                  +15 XP
                </span>
              )}
            </Button>
          </section>
        ) : showStrengthenStrip && weakestQuiz && weakestQuizPercent !== null ? (
          <section
            aria-label="Strengthen weak topic"
            className="dashboard-settle flex flex-col gap-3 rounded-card border border-hairline bg-well px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            style={{ animationDelay: "55ms" }}
          >
            <p className="min-w-0 text-[13.5px] leading-snug text-ink-1 sm:text-[14px]">
              <span className="font-semibold">Strengthen:</span>{" "}
              <span className="font-medium">{weakestQuiz.node_title}</span>{" "}
              <span className="tabular-nums text-ink-3">
                ({weakestQuizPercent}%)
              </span>
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0"
              onClick={() =>
                onRetakeQuiz(weakestQuiz.workspace_id, weakestQuiz.node_id)
              }
            >
              Practice
              <ArrowRight
                className="h-3.5 w-3.5"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
            </Button>
          </section>
        ) : null}

        {/* Up next — open-canvas hairline list */}
        {upNextRows.length > 0 && (
          <section
            aria-label="Up next"
            className="dashboard-settle flex flex-col"
            style={{ animationDelay: "75ms" }}
          >
            <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-ink-1">
              Up next
            </h3>
            <div className="mt-2.5 space-y-1.5">
              {upNextRows.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenConcept(item.workspace_id, item.id)}
                  className={`group flex min-h-11 w-full items-center justify-between gap-4 rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] px-3 py-2.5 text-left transition-colors hover:bg-raised ${FOCUS_INSET_CLASS}`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: getWorkspaceColor(item.workspace_id),
                      }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-ink-1">
                        {item.title}
                      </span>
                      {!activeWorkspaceFilter && (
                        <span className="block truncate text-[12px] text-ink-3 shell:hidden">
                          {item.workspace_title}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-[12px] text-ink-3">
                    {!activeWorkspaceFilter && (
                      <span className="hidden max-w-[160px] truncate shell:inline">
                        {item.workspace_title}
                      </span>
                    )}
                    <span className="font-mono tabular-nums">~5 min</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 text-ink-4 opacity-50 motion-safe:transition-[opacity,transform,color] motion-safe:duration-150 group-hover:translate-x-0.5 group-hover:text-ink-1 group-hover:opacity-100 motion-reduce:transform-none motion-reduce:transition-none"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Today's goals — hidden in Calm Mode */}
        {!calmMode && (
          <section
            aria-label="Today's goals"
            className="dashboard-settle flex flex-col"
            style={{ animationDelay: "95ms" }}
          >
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-ink-1">
                Today&apos;s goals
              </h3>
              {displayedQuests.length > 0 && (
                <span className="font-mono text-[12px] tabular-nums text-ink-3">
                  {completedQuestCount}/{displayedQuests.length} done
                </span>
              )}
            </div>

            <div className="mt-2.5 space-y-1.5">
              {displayedQuests.length > 0 ? (
                displayedQuests.map((quest) => {
                  const completed = quest.completed;
                  const clampedProgress = Math.min(quest.progress, quest.target);

                  const rowBody = (
                    <>
                      <div className="flex items-center gap-3">
                        {completed ? (
                          <span
                            className="flex h-4 w-4 shrink-0 animate-quest-check-pop items-center justify-center rounded-full bg-accent text-accent-fg"
                            aria-hidden="true"
                          >
                            <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                          </span>
                        ) : (
                          <span
                            className="h-4 w-4 shrink-0 rounded-full border border-strong-line transition-colors group-hover:border-accent"
                            aria-hidden="true"
                          />
                        )}
                        <span
                          className={`min-w-0 flex-1 truncate text-[14px] ${
                            completed
                              ? "text-ink-3"
                              : "font-medium text-ink-1"
                          }`}
                        >
                          {quest.title}
                        </span>
                        <span className="flex shrink-0 items-center gap-2 font-mono text-[12px] tabular-nums text-ink-3">
                          {completed ? (
                            <span>Done</span>
                          ) : (
                            <>
                              <span className="text-ink-2">
                                {clampedProgress}/{quest.target}
                              </span>
                              <span className="text-ink-4" aria-hidden="true">
                                ·
                              </span>
                              <span>+{quest.rewardXp} XP</span>
                            </>
                          )}
                        </span>
                      </div>
                      <div className="mt-2 pl-7">
                        <ProgressBar
                          value={clampedProgress}
                          max={Math.max(1, quest.target)}
                          size="md"
                          tone={completed ? "success" : "accent"}
                          completeOnFull
                          ariaLabel={`${quest.title} progress`}
                        />
                      </div>
                    </>
                  );

                  if (completed) {
                    return (
                      <div
                        key={quest.id}
                        className="rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_28%,transparent)] px-3 py-2.5"
                      >
                        {rowBody}
                      </div>
                    );
                  }

                  return (
                    <button
                      key={quest.id}
                      type="button"
                      onClick={() => handleQuestAction(quest)}
                      className={`group block min-h-11 w-full rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] px-3 py-2.5 text-left transition-colors hover:bg-raised ${FOCUS_INSET_CLASS}`}
                    >
                      {rowBody}
                    </button>
                  );
                })
              ) : gamificationLoading ? (
                <div aria-busy="true" aria-label="Loading daily goals">
                  {[0, 1, 2].map((index) => (
                    <div
                      key={index}
                      className="flex flex-col gap-2.5 px-1.5 py-3.5"
                    >
                      <div className="h-3.5 w-2/3 animate-pulse bg-well motion-reduce:animate-none" />
                      <div className="ml-7 h-1.5 w-full rounded-full bg-well" />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="px-1.5 py-3.5 text-[13px] text-ink-3">
                  No goals scheduled for today.
                </p>
              )}
            </div>

            {displayedQuests.length > 0 &&
              completedQuestCount === displayedQuests.length && (
                <p className="mt-3 flex items-center gap-1.5 text-[13px] font-medium text-success">
                  <Check
                    className="h-4 w-4 animate-quest-check-pop"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  All daily goals complete
                </p>
              )}

            <button
              type="button"
              onClick={() => setFolioOpen(true)}
              className="mt-1 min-h-11 w-full rounded-control px-1 py-1.5 text-left transition-colors hover:bg-[var(--color-hover)]"
              aria-label="Open 12-week study heatmap in Scholar's Folio"
            >
              <WeeklyConsistencyStrip
                days={effectiveWeeklyConsistency}
                activeDaysCount={activeDaysThisWeek}
                todayIso={todayIso}
                dailyXp={dailyXp}
                streakFreezes={streakFreezes}
                calmMode={calmMode}
                className="pt-2"
              />
            </button>
          </section>
        )}

        {/* Overview — collapsed by default */}
        <section className="flex flex-col">
          <button
            type="button"
            onClick={() => setShowProgressOverview((prev) => !prev)}
            className={`group flex min-h-11 w-full items-center justify-between rounded-card border-t border-[color-mix(in_srgb,var(--border-hairline)_55%,transparent)] px-2 py-3 text-left ${ROW_HOVER_CLASS} ${FOCUS_INSET_CLASS}`}
            aria-expanded={showProgressOverview}
            aria-controls="progress-overview-panel"
          >
            <span className="text-[15px] font-semibold tracking-[-0.015em] text-ink-1">
              Overview
            </span>
            <ChevronRight
              className={`h-4 w-4 text-ink-3 motion-safe:transition-transform motion-safe:duration-150 group-hover:text-ink-1 motion-reduce:transition-none ${
                showProgressOverview ? "rotate-90" : ""
              }`}
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          </button>

          {showProgressOverview && (
            <div
              id="progress-overview-panel"
              className="mt-6 flex flex-col gap-8"
            >
              {calmMode && effectiveWeeklyConsistency.length > 0 && (
                <div className="flex flex-col gap-3 pb-2 shell:flex-row shell:items-center shell:justify-between">
                  <h4 className="text-[13px] font-medium text-ink-2">
                    Weekly consistency
                  </h4>
                  <WeeklyConsistencyStrip
                    days={effectiveWeeklyConsistency}
                    activeDaysCount={activeDaysThisWeek}
                    todayIso={todayIso}
                    dailyXp={dailyXp}
                    streakFreezes={streakFreezes}
                    calmMode={calmMode}
                    className="shell:max-w-sm shell:flex-1 shell:justify-end"
                  />
                </div>
              )}

              {/* Spacious 2×2 tonal stat cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <OverviewStat
                  label="Concepts mastered"
                  value={`${totals.masteredCount}/${totals.nodeCount}`}
                  meta={totals.nodeCount > 0 ? `${masteryPercent}%` : undefined}
                  hint={
                    totals.nodeCount > 0
                      ? `${totals.inProgressCount} in progress · ${totals.unlockedCount} ready`
                      : "No concepts yet"
                  }
                  actionLabel="Open study space"
                  progress={totals.nodeCount > 0 ? masteryPercent : undefined}
                  progressColor="bg-success"
                  className="rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] p-4 transition-colors hover:bg-raised"
                  onClick={() => {
                    if (activeWorkspaceTitle) {
                      onOpenActiveWorkspace();
                    } else if (topWorkspace) {
                      onOpenWorkspace(topWorkspace.id);
                    } else {
                      onNewWorkspace();
                    }
                  }}
                />

                <OverviewStat
                  label="Reviews today"
                  value={
                    dailyReviewLimit > 0
                      ? `${reviewsCompletedToday}/${dailyReviewLimit}`
                      : `${reviewsCompletedToday}`
                  }
                  meta={
                    activeDaysThisWeek > 0
                      ? `${activeDaysThisWeek}/7 days`
                      : undefined
                  }
                  hint={
                    dailyReviewLimit > 0
                      ? `${Math.max(0, dailyReviewLimit - reviewsCompletedToday)} left`
                      : "Unlimited daily goal"
                  }
                  actionLabel="Review flashcards"
                  progress={reviewGoalPercent}
                  progressColor="bg-accent"
                  className="rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] p-4 transition-colors hover:bg-raised"
                  onClick={flashcardsEnabled ? onOpenReview : onOpenActiveWorkspace}
                />

                <OverviewStat
                  label="Due flashcards"
                  value={`${totals.dueFlashcardCount}`}
                  hint={
                    totals.dueFlashcardCount > 0
                      ? totals.overdueFlashcardCount > 0
                        ? `${totals.overdueFlashcardCount} overdue · ${totals.dueTodayFlashcardCount} today`
                        : `${totals.dueTodayFlashcardCount} due today`
                      : totals.flashcardCount > 0
                        ? `All caught up · ${totals.flashcardCount} total`
                        : "No cards yet"
                  }
                  actionLabel={
                    totals.flashcardCount > 0
                      ? "Review flashcards"
                      : "Open flashcards"
                  }
                  className="rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] p-4 transition-colors hover:bg-raised"
                  onClick={flashcardsEnabled ? onOpenReview : onOpenActiveWorkspace}
                />

                <OverviewStat
                  label="Quiz average"
                  value={
                    totals.averageQuizScore !== null
                      ? `${totals.averageQuizScore}%`
                      : "—"
                  }
                  meta={
                    totals.quizCount > 0
                      ? `${totals.quizCount} taken`
                      : undefined
                  }
                  hint={
                    weakestQuiz && weakestQuizPercent !== null
                      ? `Lowest: ${weakestQuiz.node_title} (${weakestQuizPercent}%)`
                      : "No quizzes yet"
                  }
                  actionLabel={weakestQuiz ? "Practice weak topics" : "Practice"}
                  className="rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] p-4 transition-colors hover:bg-raised"
                  onClick={() => {
                    if (weakestQuiz) {
                      onRetakeQuiz(
                        weakestQuiz.workspace_id,
                        weakestQuiz.node_id
                      );
                    } else if (topConcept) {
                      onOpenConcept(topConcept.workspace_id, topConcept.id);
                    } else if (topWorkspace) {
                      onOpenWorkspace(topWorkspace.id);
                    } else {
                      onNewWorkspace();
                    }
                  }}
                />
              </div>

              {/* Full-width stacked activity sections */}
              <div className="flex min-w-0 flex-col gap-7">
                {/* Study spaces */}
                <div className="flex min-w-0 flex-col">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                      Study spaces
                    </h4>
                    <span className="font-mono text-[12px] tabular-nums text-ink-3">
                      {workspaces.length} active
                    </span>
                  </div>

                  {workspaces.length > 0 ? (
                    <div className="mt-3 space-y-2">
                      {workspaces.slice(0, 6).map((ws) => {
                        const pct =
                          ws.nodeCount > 0
                            ? Math.round((ws.masteredCount / ws.nodeCount) * 100)
                            : 0;
                        return (
                          <div
                            key={ws.id}
                            className="group rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] px-4 py-3.5 transition-colors hover:bg-raised"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenWorkspace(ws.id)}
                              className={`w-full text-left ${FOCUS_INSET_CLASS}`}
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className="h-2 w-2 shrink-0 rounded-full"
                                    style={{
                                      backgroundColor: getWorkspaceColor(ws.id),
                                    }}
                                  />
                                  <span
                                    className="text-[14.5px] font-medium leading-snug text-ink-1"
                                    title={ws.title}
                                  >
                                    {ws.title}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-baseline gap-2.5 pl-4 font-mono text-[12px] tabular-nums sm:pl-0">
                                  <span className="text-ink-3">
                                    {ws.masteredCount}/{ws.nodeCount} mastered
                                  </span>
                                  {ws.dueFlashcardCount > 0 && (
                                    <span className="font-medium text-warning">
                                      {ws.dueFlashcardCount} due
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="mt-3 flex items-center gap-3 pl-[18px]">
                                <ProgressBar
                                  className="flex-1"
                                  value={pct}
                                  size="sm"
                                  tone="success"
                                  ariaLabel={`${ws.title} mastery`}
                                />
                                <span className="shrink-0 text-[12px] text-ink-3">
                                  Active {formatRelativeDay(ws.updated_at).toLowerCase()}
                                </span>
                              </div>
                            </button>

                            <div className="mt-2.5 flex flex-wrap items-center gap-4 border-t border-[color-mix(in_srgb,var(--border-hairline)_55%,transparent)] pl-[18px] pt-2">
                              <button
                                type="button"
                                onClick={() => onOpenWorkspaceView(ws.id, "graph")}
                                className={`inline-flex min-h-11 shell:min-h-6 items-center text-[12px] font-medium text-ink-3 transition-colors hover:text-ink-1 ${FOCUS_INSET_CLASS}`}
                              >
                                Graph
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenWorkspaceView(ws.id, "curriculum")
                                }
                                className={`inline-flex min-h-11 shell:min-h-6 items-center text-[12px] font-medium text-ink-3 transition-colors hover:text-ink-1 ${FOCUS_INSET_CLASS}`}
                              >
                                Curriculum
                              </button>
                              {excalidrawEnabled && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenWorkspaceView(ws.id, "excalidraw")
                                  }
                                  className={`inline-flex min-h-11 shell:min-h-6 items-center gap-1 text-[12px] font-medium text-ink-3 transition-colors hover:text-ink-1 ${FOCUS_INSET_CLASS}`}
                                >
                                  <ExcalidrawIcon className="h-3 w-3" />
                                  Excalidraw
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-2 flex items-center justify-between gap-3 py-3">
                      <p className="text-[13px] text-ink-3">
                        No study spaces yet.
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={onNewWorkspace}
                      >
                        Create
                      </Button>
                    </div>
                  )}
                </div>

                {/* Curriculum maps & Recent quizzes */}
                <div className="flex min-w-0 flex-col gap-7">
                  <div className="flex min-w-0 flex-col">
                    <div className="flex items-baseline justify-between gap-2">
                      <h4 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                        Curriculum maps
                      </h4>
                      <button
                        type="button"
                        onClick={onNewCurriculumMap}
                        className={`inline-flex min-h-11 items-center px-2 text-[12px] font-medium text-accent transition-opacity hover:opacity-80 shell:min-h-0 shell:px-0 ${FOCUS_INSET_CLASS}`}
                      >
                        + New
                      </button>
                    </div>

                    {curriculums.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {curriculums.slice(0, 4).map((tree) => {
                          const pct =
                            tree.nodeCount > 0
                              ? Math.round(
                                  (tree.masteredCount / tree.nodeCount) * 100
                                )
                              : 0;
                          const needsLinking = tree.linked_count === 0;
                          return (
                            <button
                              key={tree.id}
                              type="button"
                              onClick={() => onOpenCurriculumTree(tree.id)}
                              className={`group flex min-h-11 w-full items-center justify-between gap-4 rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] px-4 py-3.5 text-left transition-colors hover:bg-raised ${FOCUS_INSET_CLASS}`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                  <span
                                    className="text-[14.5px] font-medium leading-snug text-ink-1"
                                    title={tree.title}
                                  >
                                    {tree.title}
                                  </span>
                                  <span className="shrink-0 font-mono text-[12px] tabular-nums text-ink-3">
                                    {tree.linked_count}/{tree.subject_count} linked
                                  </span>
                                </div>
                                <div className="mt-2.5 flex items-center gap-3">
                                  <ProgressBar
                                    className="flex-1"
                                    value={pct}
                                    size="sm"
                                    tone="success"
                                    ariaLabel={`${tree.title} mastery`}
                                  />
                                  <span className="shrink-0 text-[12px] text-ink-3">
                                    {needsLinking
                                      ? "Link subjects"
                                      : `Updated ${formatRelativeDay(tree.updated_at).toLowerCase()}`}
                                  </span>
                                </div>
                              </div>
                              <ArrowRight
                                className="h-4 w-4 shrink-0 text-ink-4 opacity-50 transition-[opacity,color] group-hover:text-ink-1 group-hover:opacity-100"
                                strokeWidth={ICON_STROKE_WIDTH}
                                aria-hidden="true"
                              />
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="mt-2 flex items-center justify-between gap-3 py-3">
                        <p className="text-[13px] text-ink-3">
                          Link study spaces in a curriculum map.
                        </p>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={onNewCurriculumMap}
                        >
                          Create
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="flex min-w-0 flex-col">
                    <div className="flex items-baseline justify-between gap-2">
                      <h4 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                        Recent quizzes
                      </h4>
                      <span className="font-mono text-[12px] tabular-nums text-ink-3">
                        {totals.quizCount} taken
                      </span>
                    </div>

                    {recentQuizzes.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {recentQuizzes.slice(0, 4).map((quiz) => {
                          const pct = Math.round(
                            (quiz.score ?? quiz.best_score) * 100
                          );
                          const isStrong = pct >= 75;
                          return (
                            <div
                              key={quiz.node_id}
                              className="group flex flex-col gap-2 rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_52%,transparent)] px-4 py-3 transition-colors hover:bg-raised shell:flex-row shell:items-center shell:justify-between shell:gap-4"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenConcept(quiz.workspace_id, quiz.node_id)
                                }
                                className={`min-w-0 flex-1 text-left ${FOCUS_INSET_CLASS}`}
                              >
                                <p className="text-[14.5px] font-medium leading-snug text-ink-1">
                                  {quiz.node_title}
                                </p>
                                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-3">
                                  <span className="inline-flex min-w-0 items-center gap-1.5">
                                    <span
                                      aria-hidden="true"
                                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                                      style={{
                                        backgroundColor: getWorkspaceColor(
                                          quiz.workspace_id
                                        ),
                                      }}
                                    />
                                    <span className="truncate" title={quiz.workspace_title}>
                                      {quiz.workspace_title}
                                    </span>
                                  </span>
                                  <span aria-hidden="true" className="text-ink-4">
                                    ·
                                  </span>
                                  <span className="shrink-0">
                                    {quiz.attempt_count} attempt
                                    {quiz.attempt_count === 1 ? "" : "s"} ·{" "}
                                    {formatRelativeDay(quiz.updated_at)}
                                  </span>
                                </p>
                              </button>
                              <div className="flex shrink-0 items-center justify-between gap-4 border-t border-hairline pt-2 shell:justify-end shell:border-t-0 shell:pt-0">
                                <span
                                  className={`font-mono text-[13px] font-medium tabular-nums ${
                                    isStrong ? "text-success" : "text-warning"
                                  }`}
                                >
                                  {pct}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onRetakeQuiz(
                                      quiz.workspace_id,
                                      quiz.node_id
                                    )
                                  }
                                  className={`inline-flex min-h-11 shell:min-h-8 items-center gap-1.5 text-[12.5px] font-medium transition-colors ${FOCUS_INSET_CLASS} ${
                                    isStrong
                                      ? "text-ink-3 hover:text-ink-1"
                                      : "text-warning hover:text-ink-1"
                                  }`}
                                  title={`Retake ${quiz.node_title} quiz`}
                                >
                                  <RotateCcw
                                    className="h-3.5 w-3.5"
                                    strokeWidth={ICON_STROKE_WIDTH}
                                    aria-hidden="true"
                                  />
                                  Retake
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="mt-2 flex items-center justify-between gap-3 py-3">
                        <p className="text-[13px] text-ink-3">
                          No quizzes completed yet.
                        </p>
                        {topConcept && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              onOpenConcept(
                                topConcept.workspace_id,
                                topConcept.id
                              )
                            }
                          >
                            Study
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* AI usage — quiet open-canvas band */}
              {aiUsageEnabled && (
                <section
                  aria-labelledby="dashboard-ai-usage-title"
                  className="border-t border-[color-mix(in_srgb,var(--border-hairline)_55%,transparent)] pt-6"
                >
                  <div className="flex flex-col gap-4 shell:flex-row shell:items-end shell:justify-between">
                    <div className="min-w-0">
                      <h4
                        id="dashboard-ai-usage-title"
                        className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1"
                      >
                        AI usage
                      </h4>
                      <p className="mt-0.5 truncate text-[12px] text-ink-3">
                        {activeProviderLabel}
                        {activeModelName ? ` · ${activeModelName}` : ""}
                      </p>
                    </div>
                    <div className="flex items-baseline gap-6">
                      <div>
                        <p className="text-[12px] text-ink-3">This month</p>
                        <p className="mt-0.5 font-mono text-[18px] font-medium tabular-nums text-ink-1">
                          {aiUsage.thisMonth.requestCount}{" "}
                          <span className="font-sans text-[12px] font-normal text-ink-3">
                            req
                          </span>
                        </p>
                      </div>
                      <div className="pl-2">
                        <p className="text-[12px] text-ink-3">Tokens</p>
                        <p className="mt-0.5 font-mono text-[18px] font-medium tabular-nums text-ink-1">
                          {formatTokenCount(
                            aiUsage.thisMonth.inputTokens +
                              aiUsage.thisMonth.outputTokens
                          )}
                        </p>
                        <p className="font-mono text-[11px] tabular-nums text-ink-3">
                          {formatTokenCount(aiUsage.thisMonth.inputTokens)} in ·{" "}
                          {formatTokenCount(aiUsage.thisMonth.outputTokens)} out
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-2 shell:grid-cols-3 shell:gap-3">
                    {(
                      [
                        { key: "lessons", label: "Lessons" },
                        { key: "quizzes", label: "Quizzes" },
                        { key: "tutor", label: "Tutor" },
                      ] as const
                    ).map(({ key, label }) => {
                      const featureStats = aiUsage.thisMonth.byFeature?.[key];
                      const reqs = featureStats?.requestCount ?? 0;
                      const tokens =
                        (featureStats?.inputTokens ?? 0) +
                        (featureStats?.outputTokens ?? 0);
                      return (
                        <div
                          key={key}
                          className="flex items-baseline justify-between gap-3 rounded-card bg-[color-mix(in_srgb,var(--surface-raised)_48%,transparent)] px-3.5 py-2.5"
                        >
                          <span className="text-[13px] text-ink-2">
                            {label}
                          </span>
                          <span className="font-mono text-[12px] tabular-nums text-ink-3">
                            <span className="text-ink-1">{reqs}</span> req ·{" "}
                            {formatTokenCount(tokens)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {aiUsage.thisMonth.requestCount === 0 && (
                    <p className="mt-2 text-[12px] text-ink-3">
                      Usage is saved locally on this device across cloud and local models.
                    </p>
                  )}
                </section>
              )}
            </div>
          )}
        </section>
      </div>

      <DailyWarmupModal
        open={warmupOpen}
        onClose={() => setWarmupOpen(false)}
        onCompleted={() => setWarmupDoneToday(true)}
      />

      <ScholarsFolioModal
        open={folioOpen}
        onClose={() => setFolioOpen(false)}
      />
    </div>
  );
}

function WeeklyConsistencyStrip({
  days,
  activeDaysCount,
  todayIso,
  dailyXp,
  streakFreezes,
  calmMode,
  className = "",
}: {
  days: Array<
    WeeklyConsistencyDay & { effectiveStatus: WeeklyConsistencyDay["status"] }
  >;
  activeDaysCount: number;
  todayIso: string;
  dailyXp: number;
  streakFreezes: number;
  calmMode: boolean;
  className?: string;
}) {
  if (days.length === 0) return null;
  return (
    <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 ${className}`}>
      <div className="flex items-center gap-3" aria-label="Weekly consistency">
        {days.map((day) => {
          const isToday =
            day.dateKey === todayIso || day.status === "today_pending";
          const reviewLabel = `${day.count} review${day.count === 1 ? "" : "s"}`;
          const title =
            isToday && !calmMode && dailyXp > 0
              ? `${day.dateKey}: ${reviewLabel} · ${dailyXp} XP today`
              : `${day.dateKey}: ${reviewLabel}`;
          return (
            <div
              key={day.dateKey}
              title={title}
              className="flex flex-col items-center gap-1.5"
            >
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  day.effectiveStatus === "completed"
                    ? "bg-accent"
                    : day.effectiveStatus === "today_pending"
                      ? "border border-accent bg-transparent outline outline-2 outline-offset-1 outline-accent"
                      : day.effectiveStatus === "missed"
                        ? "bg-well border border-strong-line"
                        : "border border-hairline bg-transparent"
                }`}
              />
              <span className="font-mono text-[10px] leading-none text-ink-3">
                {day.label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-2 font-mono text-[12px] tabular-nums text-ink-3">
        {!calmMode && streakFreezes > 0 && (
          <>
            <span
              className="inline-flex items-center gap-1"
              title={`${streakFreezes} streak freeze${streakFreezes === 1 ? "" : "s"} available`}
            >
              <Shield
                className="h-3 w-3 text-ink-3"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              <span>{streakFreezes} freeze{streakFreezes === 1 ? "" : "s"}</span>
            </span>
            <span className="text-ink-4" aria-hidden="true">
              ·
            </span>
          </>
        )}
        <span>{activeDaysCount}/7</span>
      </div>
    </div>
  );
}

function OverviewStat({
  label,
  value,
  meta,
  hint,
  actionLabel,
  progress,
  progressColor,
  className = "",
  onClick,
}: {
  label: string;
  value: string;
  meta?: string;
  hint?: string;
  actionLabel: string;
  progress?: number;
  progressColor?: string;
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${value}.${hint ? ` ${hint}.` : ""} ${actionLabel}`}
      title={actionLabel}
      className={`group flex min-w-0 flex-col justify-between text-left ${ROW_HOVER_CLASS} ${FOCUS_INSET_CLASS} ${className}`}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[12px] text-ink-3">{label}</span>
          <ArrowRight
            className="h-3.5 w-3.5 shrink-0 text-ink-4 opacity-0 motion-safe:transition-opacity motion-safe:duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="font-mono text-[22px] font-medium leading-none tracking-[-0.02em] tabular-nums text-ink-1">
            {value}
          </span>
          {meta && (
            <span className="font-mono text-[12px] tabular-nums text-ink-3">
              {meta}
            </span>
          )}
        </div>
      </div>

      <div className="mt-3">
        {progress !== undefined && (
          <div className="mb-2">
            <ProgressBar
              value={progress}
              max={100}
              size="sm"
              tone={progressColor?.includes("success") ? "success" : "accent"}
              ariaLabel={`${label} progress`}
            />
          </div>
        )}
        {hint && (
          <p className="line-clamp-2 text-[12px] leading-snug text-ink-3" title={hint}>
            {hint}
          </p>
        )}
      </div>
    </button>
  );
}
