import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  ArrowRight,
  ChartNoAxesColumn,
  CheckCircle2,
  Circle,
  Flame,
  GitBranch,
  Layers,
  Network,
  RotateCcw,
  Shapes,
  Shield,
  Zap,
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
import { getLevelProgress } from "../../../lib/gamification";

const MIN_WORKSPACE_LIMIT = 1;
const MAX_WORKSPACE_LIMIT = 6;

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
  onOpenVault: () => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function formatRelativeDay(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return "";
  const diffDays = Math.floor((Date.now() - timestampMs) / 86_400_000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} ${diffDays === 1 ? "day" : "days"} ago`;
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

function useFitItemCount(
  containerRef: RefObject<HTMLElement | null>,
  listRef: RefObject<HTMLDivElement | null>,
  itemCount: number,
  minItems: number,
  maxItems: number
): number {
  const [visibleCount, setVisibleCount] = useState(Math.max(minItems, 1));

  useEffect(() => {
    const container = containerRef.current;
    const list = listRef.current;
    if (!container || !list) return;

    const updateCount = () => {
      const style = window.getComputedStyle(container);
      const bottomInset =
        (Number.parseFloat(style.paddingBottom) || 0) +
        (Number.parseFloat(style.borderBottomWidth) || 0);
      const availableHeight =
        container.getBoundingClientRect().bottom -
        bottomInset -
        list.getBoundingClientRect().top;
      const rowHeight = Math.max(
        1,
        ...Array.from(list.children, (row) => row.getBoundingClientRect().height)
      );
      const fittedCount = Math.floor(availableHeight / rowHeight);
      const upperLimit = Math.min(maxItems, itemCount);
      const lowerLimit = Math.min(minItems, upperLimit);
      const nextCount = Math.max(
        lowerLimit,
        Math.min(upperLimit, fittedCount)
      );
      setVisibleCount((current) =>
        current === nextCount ? current : nextCount
      );
    };

    if (typeof ResizeObserver === "undefined") {
      setVisibleCount(Math.min(itemCount, Math.max(minItems, 4)));
      return;
    }

    const observer = new ResizeObserver(() => {
      for (const row of Array.from(list.children)) observer.observe(row);
      updateCount();
    });
    observer.observe(container);
    observer.observe(list);
    for (const row of Array.from(list.children)) observer.observe(row);
    updateCount();
    return () => observer.disconnect();
  }, [containerRef, itemCount, listRef, maxItems, minItems]);

  return visibleCount;
}

const AMBER_PILL_STYLE = {
  backgroundColor: "color-mix(in srgb, var(--color-warning) 14%, var(--color-panel))",
  borderColor: "color-mix(in srgb, var(--color-warning) 28%, transparent)",
  color: "var(--color-warning)",
} as const;

const TACTILE_CARD_CLASSES =
  "motion-safe:transition-colors motion-safe:duration-150 hover:bg-[var(--color-hover)] motion-reduce:transition-none";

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
  profileName,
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
  const [showProgressOverview, setShowProgressOverview] = useState(false);
  const workspacesRef = useRef<HTMLElement | null>(null);
  const workspaceListRef = useRef<HTMLDivElement | null>(null);
  const { progress, quests, loading: gamificationLoading } = useGamification();

  const archivedWorkspaceIdSet = new Set(archivedWorkspaceIds);
  const workspaces = (snapshot?.workspaces ?? []).filter(
    (workspace) => !archivedWorkspaceIdSet.has(workspace.id)
  );
  const upNextConcepts = snapshot?.upNextConcepts ?? [];
  const workspaceLimit = useFitItemCount(
    workspacesRef,
    workspaceListRef,
    workspaces.length,
    MIN_WORKSPACE_LIMIT,
    MAX_WORKSPACE_LIMIT
  );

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

  const topConcept = upNextConcepts[0] ?? null;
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
  const dailyXpPercent =
    dailyGoal > 0 ? Math.min(100, Math.round((dailyXp / dailyGoal) * 100)) : 0;
  const streakCount = progress?.streakCount ?? 0;
  const streakFreezes = progress?.streakFreezes ?? 0;
  const totalXp = progress?.xp ?? 0;
  const levelInfo = getLevelProgress(totalXp);
  const showWelcomeBack =
    !gamificationLoading &&
    progress !== null &&
    streakCount === 0 &&
    totalXp > 0 &&
    !!topConcept;
  const showReviewStrip = flashcardsEnabled && totals.dueFlashcardCount > 0;

  if (isLoading && !snapshot) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-xs text-[var(--color-muted)]">
        Loading study dashboard...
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

  const completedDaysThisWeek = weeklyConsistency.filter(
    (day) => day.status === "completed"
  ).length;

  return (
    <div className="dashboard-content view-crossfade h-full min-w-0 w-full overflow-x-hidden overflow-y-auto px-6 py-6 select-text">
      <div className="mx-auto w-full min-w-0 max-w-7xl space-y-6">
        <section
          className="dashboard-settle flex flex-col gap-4 border-b border-[var(--color-border)] pb-5 shell:flex-row shell:items-end shell:justify-between"
          style={{ animationDelay: "0ms" }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-2xl font-semibold tracking-tight text-[var(--color-ink)]">
                {profileName?.trim()
                  ? `${getGreeting()}, ${profileName.trim()}`
                  : getGreeting()}
              </h2>
            </div>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              {totals.workspaceCount > 0 || totals.curriculumCount > 0
                ? `${totals.workspaceCount} active study space${totals.workspaceCount === 1 ? "" : "s"} · ${totals.curriculumCount} curriculum map${totals.curriculumCount === 1 ? "" : "s"}`
                : "Create a study space or add documents to get started."}
            </p>
            {workspaces.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Quick study spaces">
                {workspaces.slice(0, 4).map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => onOpenWorkspaceView(ws.id, "graph")}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-1 text-[11px] font-medium text-[var(--color-ink)] transition-colors hover:border-[var(--color-accent)] hover:bg-[var(--color-hover)]"
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: getWorkspaceColor(ws.id) }}
                    />
                    <span className="max-w-[140px] truncate">{ws.title}</span>
                    <span className="font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
                      {ws.masteredCount}/{ws.nodeCount}
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onNewWorkspace}
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-dashed border-[var(--color-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-muted)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-ink)]"
                >
                  + New space
                </button>
              </div>
            )}
            {nextDeadline && onOpenCalendar && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenCalendar}
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1 text-[10px] font-medium text-[var(--color-ink)] motion-safe:transition-colors motion-safe:duration-150 hover:bg-[var(--color-hover)] motion-reduce:transition-none"
                >
                  <span className="font-semibold text-[var(--color-accent)]">
                    Next deadline
                  </span>
                  <span className="max-w-[220px] truncate">{nextDeadline.title}</span>
                  <span className="shrink-0 text-[var(--color-muted)]">
                    {(() => {
                      const days = differenceInIsoDays(
                        toLocalIsoDate(new Date()),
                        nextDeadline.dueDate
                      );
                      if (days === 0) return "Today";
                      if (days === 1) return "Tomorrow";
                      if (days < 0) return `${Math.abs(days)}d overdue`;
                      return `in ${days} days`;
                    })()}
                  </span>
                </button>
                {topConcept &&
                  differenceInIsoDays(
                    toLocalIsoDate(new Date()),
                    nextDeadline.dueDate
                  ) <= 7 && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenConcept(
                          nextDeadline.workspaceId ?? topConcept.workspace_id,
                          topConcept.id
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent-soft)] px-2.5 py-1 text-[10px] font-semibold text-[var(--color-accent)] transition-colors hover:brightness-95"
                    >
                      Study for deadline
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2" />
        </section>

        {showWelcomeBack && topConcept && (
          <section
            className="dashboard-settle flex flex-col gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)]/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            style={{ animationDelay: "30ms" }}
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--color-ink)]">
                Welcome back. We saved your place.
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--color-muted)]">
                Your next step is ready below whenever you are.
              </p>
            </div>
          </section>
        )}

        <div className="grid min-w-0 gap-5 lg:grid-cols-12 lg:items-start">
          <div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
          <section
            className="dashboard-settle relative overflow-hidden rounded-2xl border border-[var(--color-border)] border-l-4 border-l-[var(--color-accent)] bg-[var(--color-panel)] p-5 shadow-[var(--shadow-card)] sm:p-6"
            style={{ animationDelay: "45ms" }}
          >
            <div className="flex h-full flex-col">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-accent)]">
                    Next step
                  </p>
                  <h3 className="mt-1.5 text-xl font-semibold tracking-tight text-[var(--color-ink)]">
                    {topConcept ? topConcept.title : "Start your first quest"}
                  </h3>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--color-accent)_25%,var(--color-border))] bg-[var(--color-accent-soft)] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[var(--color-accent)]">
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  +20 XP
                </span>
              </div>

              {topConcept ? (
                <>
                  <div className="mt-3 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex max-w-full items-center rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-muted)]">
                        <span className="truncate">{topConcept.workspace_title}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-muted)]">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            topConcept.status === "in_progress"
                              ? "bg-[var(--color-warning)]"
                              : "bg-[var(--color-accent)]"
                          }`}
                          aria-hidden="true"
                        />
                        {topConcept.status === "in_progress" ? "In progress" : "Ready"}
                      </span>
                    </div>
                    <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--color-muted)]">
                      {topConcept.summary_hint || "Pick up where you left off and make one focused step forward."}
                    </p>
                  </div>

                  <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-4">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenConcept(topConcept.workspace_id, topConcept.id)}
                        className="btn-tactile btn-tactile-primary inline-flex min-h-11 items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
                      >
                        Start session
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenWorkspaceView(topConcept.workspace_id, "graph")}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-transparent px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hover)]"
                      >
                        Open path
                      </button>
                    </div>
                    <p className="text-[11px] font-medium text-[var(--color-muted)] tabular-nums">
                      ~5–10 min · 1 concept
                    </p>
                  </div>
                </>
              ) : (
                <div className="mt-5 flex flex-1 flex-col justify-center rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-panel-subtle)]/50 p-5">
                  <p className="text-sm font-semibold text-[var(--color-ink)]">
                    Your next step will appear here.
                  </p>
                  <p className="mt-1 max-w-md text-xs text-[var(--color-muted)]">
                    Create a study space or open an active one to begin your trail.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {activeWorkspaceTitle ? (
                      <button
                        type="button"
                        onClick={onOpenActiveWorkspace}
                        className="btn-tactile btn-tactile-primary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold"
                      >
                        Open study space
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onNewWorkspace}
                        className="btn-tactile btn-tactile-primary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold"
                      >
                        Create study space
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {upNextConcepts.length > 1 && (
            <section
              className="dashboard-settle rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-4 shadow-[var(--shadow-card)]"
              style={{ animationDelay: "65ms" }}
              aria-label="Up next on your trail"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--color-muted)]">
                  Up next on your trail
                </p>
                <span className="rounded-full bg-[var(--color-panel-subtle)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--color-muted)]">
                  {upNextConcepts.length - 1} ready
                </span>
              </div>
              <div className="mt-2.5 divide-y divide-[var(--color-border)]">
                {upNextConcepts.slice(1, 4).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenConcept(item.workspace_id, item.id)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 -mx-2 text-left transition-colors hover:bg-[var(--color-hover)]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--color-ink)]">
                        {item.title}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--color-muted)]">
                        {item.workspace_title} · ~5 min · +20 XP
                      </p>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-ink)]">
                      {item.status === "in_progress" ? "Resume" : "Ready"}
                      <ArrowRight className="h-3 w-3 text-[var(--color-muted)]" aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
          </div>

          <div className="flex min-w-0 flex-col gap-4 lg:col-span-5">
            <section
              className="dashboard-settle rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-4 shadow-[var(--shadow-card)]"
              style={{ animationDelay: "60ms" }}
              aria-label="Momentum"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 items-center rounded-md bg-[var(--color-accent-soft)] px-2 font-mono text-[11px] font-bold tabular-nums text-[var(--color-accent)]">
                    LV {levelInfo.level}
                  </span>
                  <span className="text-xs font-medium tabular-nums text-[var(--color-muted)]">
                    {totalXp} XP total
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {streakFreezes > 0 && (
                    <span
                      title={`${streakFreezes} streak freeze${streakFreezes === 1 ? "" : "s"} available`}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--color-muted)]"
                    >
                      <Shield className="h-3 w-3 text-[var(--color-accent)]" aria-hidden="true" />
                      {streakFreezes}
                    </span>
                  )}
                  <div className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-ink)]">
                    <Flame
                      className={`h-3.5 w-3.5 ${
                        streakCount > 0 ? "text-[var(--color-warning)]" : "text-[var(--color-muted)]"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">{streakCount}</span>
                    <span className="text-[10px] font-medium text-[var(--color-muted)]">day{streakCount === 1 ? "" : "s"}</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                <div className="rounded-xl bg-[color-mix(in_srgb,var(--color-panel-subtle)_85%,var(--color-panel))] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[var(--color-muted)]">Daily goal</span>
                    <span className="font-semibold tabular-nums text-[var(--color-ink)]">
                      {dailyXp}/{dailyGoal} XP
                    </span>
                  </div>
                  <div
                    className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--color-border)]"
                    role="progressbar"
                    aria-label="Daily XP goal"
                    aria-valuemin={0}
                    aria-valuemax={dailyGoal}
                    aria-valuenow={Math.min(dailyXp, dailyGoal)}
                  >
                    <div
                      className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500 motion-reduce:transition-none ${
                        dailyXpPercent >= 100
                          ? "bg-[var(--color-success)]"
                          : "bg-[var(--color-accent)]"
                      }`}
                      style={{ width: `${dailyXpPercent}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[10px] text-[var(--color-muted)]">
                    {dailyXpPercent >= 100
                      ? "Daily goal met — nice pace."
                      : `${Math.max(0, dailyGoal - dailyXp)} XP left today`}
                  </p>
                </div>

                <div className="rounded-xl bg-[color-mix(in_srgb,var(--color-panel-subtle)_85%,var(--color-panel))] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[var(--color-muted)]">Next level</span>
                    <span className="font-semibold tabular-nums text-[var(--color-ink)]">
                      {levelInfo.percent}%
                    </span>
                  </div>
                  <div
                    className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--color-border)]"
                    role="progressbar"
                    aria-label="Level progress"
                    aria-valuemin={0}
                    aria-valuemax={levelInfo.xpNeeded}
                    aria-valuenow={levelInfo.xpInLevel}
                  >
                    <div
                      className="h-full rounded-full bg-[color-mix(in_srgb,var(--color-ink)_72%,var(--color-panel))] motion-safe:transition-[width] motion-safe:duration-500 motion-reduce:transition-none"
                      style={{ width: `${levelInfo.percent}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[10px] text-[var(--color-muted)] tabular-nums">
                    {Math.max(0, levelInfo.xpNeeded - levelInfo.xpInLevel)} XP to LV {levelInfo.level + 1}
                  </p>
                </div>
              </div>

              <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-[var(--color-border)] pt-3">
                <div className="flex items-center gap-2" aria-label="Weekly consistency">
                  {weeklyConsistency.map((day) => {
                    const effectiveStatus =
                      day.status === "today_pending" && dailyXp >= dailyGoal
                        ? "completed"
                        : day.status;
                    return (
                      <div
                        key={day.dateKey}
                        title={`${day.dateKey}: ${day.count} review${day.count === 1 ? "" : "s"}`}
                        className="flex flex-col items-center gap-1"
                      >
                        <span
                          className={`h-2.5 w-2.5 rounded-full border ${
                            effectiveStatus === "completed"
                              ? "border-[var(--color-success)] bg-[var(--color-success)]"
                              : effectiveStatus === "today_pending"
                                ? "border-[var(--color-accent)] bg-transparent"
                                : effectiveStatus === "missed"
                                  ? "border-[var(--color-border-strong)] bg-[var(--color-panel-subtle)]"
                                  : "border-[var(--color-border)] bg-transparent opacity-45"
                          }`}
                        />
                        <span className="font-mono text-[9px] leading-none text-[var(--color-muted)]">
                          {day.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <span className="text-[11px] font-medium tabular-nums text-[var(--color-muted)]">
                  {completedDaysThisWeek + (dailyXp >= dailyGoal && weeklyConsistency.some((d) => d.status === "today_pending") ? 1 : 0)}/7 days
                </span>
              </div>
            </section>

            {showReviewStrip && (
              <section
                className="dashboard-settle flex items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-warning)_32%,var(--color-border))] bg-[color-mix(in_srgb,var(--color-warning)_6%,var(--color-panel))] p-4"
                style={{ animationDelay: "75ms" }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--color-warning)]">
                      Review due
                    </p>
                    <span
                      style={AMBER_PILL_STYLE}
                      className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                    >
                      {totals.dueFlashcardCount}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-muted)]">
                    Quick refresh keeps mastered concepts solid.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenReview}
                  className="btn-tactile btn-tactile-secondary inline-flex shrink-0 min-h-10 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  Repair
                </button>
              </section>
            )}

            <section
              className="dashboard-settle rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-4 shadow-[var(--shadow-card)]"
              style={{ animationDelay: "90ms" }}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--color-muted)]">
                  Daily quests
                </p>
                <span className="rounded-full bg-[var(--color-panel-subtle)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--color-muted)]">
                  {quests.filter((quest) => quest.completed).length}/{quests.length || 3} done
                </span>
              </div>

              <div className="mt-3 space-y-2.5">
                {(quests.length > 0
                  ? quests
                  : [
                      { id: "placeholder-1", title: "Complete 1 study session", progress: 0, target: 1, rewardXp: 20, completed: false },
                      { id: "placeholder-2", title: "Hit a 3-answer combo", progress: 0, target: 1, rewardXp: 15, completed: false },
                      { id: "placeholder-3", title: "Repair a node or review 5 cards", progress: 0, target: 5, rewardXp: 25, completed: false },
                    ]
                ).slice(0, 3).map((quest) => {
                  const completed = quest.completed;
                  const ratio = Math.min(100, Math.round((Math.min(quest.progress, quest.target) / Math.max(1, quest.target)) * 100));
                  return (
                    <div
                      key={quest.id}
                      className={`rounded-xl border px-3 py-2.5 transition-colors ${
                        completed
                          ? "border-[color-mix(in_srgb,var(--color-success)_28%,var(--color-border))] bg-[color-mix(in_srgb,var(--color-success)_6%,var(--color-panel))]"
                          : "border-[var(--color-border)] bg-[var(--color-panel-subtle)]/40"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        {completed ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-success)]" aria-hidden="true" />
                        ) : (
                          <Circle className="h-4 w-4 shrink-0 text-[var(--color-muted)]" aria-hidden="true" />
                        )}
                        <p className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--color-ink)]">
                          {quest.title}
                        </p>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                            completed
                              ? "bg-[color-mix(in_srgb,var(--color-success)_14%,var(--color-panel))] text-[var(--color-success)]"
                              : "bg-[var(--color-panel)] text-[var(--color-muted)]"
                          }`}
                        >
                          {completed ? "Done" : `+${quest.rewardXp} XP`}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center gap-2 pl-6">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-border)]">
                          <div
                            className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${
                              completed ? "bg-[var(--color-success)]" : "bg-[var(--color-accent)]"
                            }`}
                            style={{ width: `${ratio}%` }}
                          />
                        </div>
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
                          {Math.min(quest.progress, quest.target)}/{quest.target}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>

        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowProgressOverview((prev) => !prev)}
            className="flex w-full items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4 py-3 text-left transition hover:bg-[var(--color-hover)]"
            aria-expanded={showProgressOverview}
            aria-controls="progress-overview-panel"
          >
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted)]">
                Progress overview
              </p>
              <p className="mt-1 text-[12px] text-[var(--color-muted)]">
                {showProgressOverview ? "Hide detailed stats" : "Show detailed stats and history"}
              </p>
            </div>
            <span className="text-[11px] font-semibold text-[var(--color-accent)]">
              {showProgressOverview ? "Hide" : "Show"}
            </span>
          </button>
        </div>
        {showProgressOverview && (
        <div id="progress-overview-panel" className="space-y-6">
        <section className="dashboard-stats grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-border)] lg:grid-cols-4">
          <StatCard
            staggerMs={30}
            label="Concepts mastered"
            value={`${totals.masteredCount}/${totals.nodeCount}`}
            badgeText={totals.nodeCount > 0 ? `${masteryPercent}%` : undefined}
            hint={
              totals.nodeCount > 0
                ? `${totals.masteredCount} mastered · ${totals.inProgressCount} in progress · ${totals.unlockedCount} ready · ${totals.lockedCount} locked`
                : "Create a study space to map concepts"
            }
            actionLabel="Open study space"
            progress={totals.nodeCount > 0 ? masteryPercent : undefined}
            progressColor="bg-[var(--color-success)]"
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

          <StatCard
            staggerMs={60}
            label="Reviews today"
            value={
              dailyReviewLimit > 0
                ? `${reviewsCompletedToday}/${dailyReviewLimit}`
                : `${reviewsCompletedToday}`
            }
            badgeText={
              completedDaysThisWeek > 0
                ? `${completedDaysThisWeek}/7d`
                : undefined
            }
            hint={
              dailyReviewLimit > 0
                ? `${Math.max(0, dailyReviewLimit - reviewsCompletedToday)} reviews left for daily goal`
                : "Unlimited daily review goal"
            }
            actionLabel="Review flashcards"
            progress={reviewGoalPercent}
            progressColor="bg-[var(--color-accent)]"
            onClick={flashcardsEnabled ? onOpenReview : onOpenActiveWorkspace}
          />

          <StatCard
            staggerMs={90}
            label="Due flashcards"
            value={`${totals.dueFlashcardCount}`}
            hint={
              totals.dueFlashcardCount > 0
                ? `${totals.overdueFlashcardCount} overdue · ${totals.dueTodayFlashcardCount} today · ${totals.flashcardCount} total`
                : totals.flashcardCount > 0
                  ? `All caught up · ${totals.flashcardCount} total cards`
                  : "No flashcards created yet"
            }
            actionLabel={totals.flashcardCount > 0 ? "Review flashcards" : "Open flashcards"}
            onClick={flashcardsEnabled ? onOpenReview : onOpenActiveWorkspace}
          />

          <StatCard
            staggerMs={120}
            label="Quiz average"
            value={
              totals.averageQuizScore !== null
                ? `${totals.averageQuizScore}%`
                : "—"
            }
            badgeText={
              totals.quizCount > 0 ? `${totals.quizCount} done` : undefined
            }
            hint={
              weakestQuiz && weakestQuizPercent !== null
                ? `Lowest: ${weakestQuiz.node_title} (${weakestQuizPercent}%)`
                : "No quizzes yet"
            }
            actionLabel={weakestQuiz ? "Practice weak topics" : "Practice"}
            onClick={() => {
              if (weakestQuiz) {
                onRetakeQuiz(weakestQuiz.workspace_id, weakestQuiz.node_id);
              } else if (topConcept) {
                onOpenConcept(topConcept.workspace_id, topConcept.id);
              } else if (topWorkspace) {
                onOpenWorkspace(topWorkspace.id);
              } else {
                onNewWorkspace();
              }
            }}
          />
        </section>

        <div className="dashboard-activity-grid grid min-w-0 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left: Study Spaces & Curriculum Maps */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-6">
            <section
              ref={workspacesRef}
              className="dashboard-settle flex flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5"
              style={{ animationDelay: "90ms" }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--color-ink)]">
                  Study spaces
                </h3>
                <span className="font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
                  {workspaces.length} active
                </span>
              </div>
              {workspaces.length > 0 ? (
                <div
                  ref={workspaceListRef}
                  className="-mx-5 mt-2 divide-y divide-[var(--color-border)]"
                >
                  {workspaces.slice(0, Math.max(workspaceLimit, 6)).map((ws) => {
                    const pct =
                      ws.nodeCount > 0
                        ? Math.round((ws.masteredCount / ws.nodeCount) * 100)
                        : 0;
                    const wsColor = getWorkspaceColor(ws.id);
                    return (
                      <div
                        key={ws.id}
                        className={`group px-5 py-3 ${TACTILE_CARD_CLASSES}`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenWorkspace(ws.id)}
                          className="w-full text-left"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                aria-hidden="true"
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: wsColor }}
                              />
                              <span className="truncate text-xs font-semibold text-[var(--color-ink)]">
                                {ws.title}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {ws.dueFlashcardCount > 0 && (
                                <span
                                  style={AMBER_PILL_STYLE}
                                  className="rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-semibold tabular-nums"
                                >
                                  {ws.dueFlashcardCount} card
                                  {ws.dueFlashcardCount === 1 ? "" : "s"} due
                                </span>
                              )}
                              <span className="font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
                                {ws.masteredCount}/{ws.nodeCount}
                              </span>
                            </div>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2.5">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--color-border)]">
                              <div
                                className="h-full rounded-full bg-[var(--color-success)] motion-safe:transition-[width] motion-safe:duration-[400ms] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="shrink-0 text-[10px] text-[var(--color-muted)]">
                              {formatRelativeDay(ws.updated_at)}
                            </span>
                          </div>
                        </button>
                        <div className="mt-1 flex flex-wrap items-center gap-3 opacity-100 motion-safe:transition-opacity motion-safe:duration-150 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 motion-reduce:transition-none">
                          <button
                            type="button"
                            onClick={() => onOpenWorkspaceView(ws.id, "graph")}
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--color-muted)] motion-safe:transition-colors motion-safe:duration-150 hover:text-[var(--color-accent)] motion-reduce:transition-none"
                          >
                            <Network className="h-3 w-3" />
                            Graph
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenWorkspaceView(ws.id, "curriculum")
                            }
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--color-muted)] motion-safe:transition-colors motion-safe:duration-150 hover:text-[var(--color-accent)] motion-reduce:transition-none"
                          >
                            <GitBranch className="h-3 w-3" />
                            Curriculum
                          </button>
                          {excalidrawEnabled && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenWorkspaceView(ws.id, "excalidraw")
                              }
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--color-muted)] motion-safe:transition-colors motion-safe:duration-150 hover:text-[var(--color-accent)] motion-reduce:transition-none"
                            >
                              <Shapes className="h-3 w-3" />
                              Excalidraw
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3.5 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-5 text-center">
                  <p className="text-xs font-semibold text-[var(--color-ink)]">
                    No study spaces yet
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--color-muted)]">
                    Create a study space to organize lessons and reviews.
                  </p>
                  <button
                    type="button"
                    onClick={onNewWorkspace}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent-button)] px-3 py-1.5 text-[11px] font-semibold text-white motion-safe:transition-[filter,transform] motion-safe:duration-150 hover:brightness-95 active:translate-y-[0.5px] motion-reduce:transition-none motion-reduce:transform-none"
                  >
                    Create study space
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              )}
            </section>
          </div>

          {/* Right: Curriculum Maps & Recent Quizzes */}
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-6">
            <section
              className="dashboard-settle overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5"
              style={{ animationDelay: "105ms" }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-[var(--color-accent)]" />
                  <h3 className="text-sm font-semibold text-[var(--color-ink)]">
                    Curriculum maps
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={onNewCurriculumMap}
                  className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--color-accent)] motion-safe:transition-colors motion-safe:duration-150 hover:bg-[var(--color-accent-soft)] motion-reduce:transition-none"
                >
                  + New curriculum map
                </button>
              </div>
              {curriculums.length > 0 ? (
                <div className="-mx-5 mt-2 divide-y divide-[var(--color-border)]">
                  {curriculums.slice(0, 4).map((tree) => {
                    const pct =
                      tree.nodeCount > 0
                        ? Math.round((tree.masteredCount / tree.nodeCount) * 100)
                        : 0;
                    const needsLinking = tree.linked_count === 0;
                    return (
                      <button
                        key={tree.id}
                        type="button"
                        onClick={() => onOpenCurriculumTree(tree.id)}
                        className={`group flex w-full items-center justify-between gap-3 px-5 py-3 text-left ${TACTILE_CARD_CLASSES}`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center justify-between gap-3">
                            <span className="truncate text-xs font-semibold text-[var(--color-ink)]">
                              {tree.title}
                            </span>
                            <span className="shrink-0 text-[10px] text-[var(--color-muted)]">
                              {tree.linked_count}/{tree.subject_count} linked
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2.5">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--color-border)]">
                              <div
                                className="h-full rounded-full bg-[var(--color-success)] motion-safe:transition-[width] motion-safe:duration-[400ms] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="shrink-0 text-[10px] text-[var(--color-muted)]">
                              {formatRelativeDay(tree.updated_at)}
                            </span>
                          </div>
                        </div>
                        <span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-[var(--color-muted)] group-hover:text-[var(--color-accent)]">
                          {needsLinking ? "Link subjects" : "Open"}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3.5 flex items-center justify-between gap-3 rounded-[var(--radius-control)] bg-[var(--color-panel-subtle)]/60 px-4 py-3.5">
                  <p className="text-xs text-[var(--color-muted)]">
                    Link study spaces in a curriculum map.
                  </p>
                  <button
                    type="button"
                    onClick={onNewCurriculumMap}
                    className="group flex shrink-0 items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-accent)] motion-safe:transition-[border-color,background-color] motion-safe:duration-150 hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] motion-reduce:transition-none"
                  >
                    Create curriculum map
                    <ArrowRight className="h-3.5 w-3.5 motion-safe:transition-transform motion-safe:duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:transform-none" />
                  </button>
                </div>
              )}
            </section>

            <section
              className="dashboard-settle overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5"
              style={{ animationDelay: "120ms" }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--color-ink)]">
                  Recent quizzes
                </h3>
                <span className="font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
                  {totals.quizCount} completed
                </span>
              </div>
              {recentQuizzes.length > 0 ? (
                <div className="-mx-5 mt-2 divide-y divide-[var(--color-border)]">
                  {recentQuizzes.slice(0, 4).map((quiz) => {
                    const pct = Math.round(
                      (quiz.score ?? quiz.best_score) * 100
                    );
                    const isStrong = pct >= 75;
                    const wsColor = getWorkspaceColor(quiz.workspace_id);
                    return (
                      <div
                        key={quiz.node_id}
                        className={`group flex w-full items-center justify-between gap-2.5 px-5 py-2.5 ${TACTILE_CARD_CLASSES}`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onOpenConcept(quiz.workspace_id, quiz.node_id)
                          }
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-[var(--color-ink)]">
                            {quiz.node_title}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1.5 truncate text-[10px] text-[var(--color-muted)]">
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: wsColor }}
                            />
                            <span className="truncate">
                              {quiz.workspace_title} · {quiz.attempt_count}{" "}
                              attempt{quiz.attempt_count === 1 ? "" : "s"} ·{" "}
                              {formatRelativeDay(quiz.updated_at)}
                            </span>
                          </p>
                        </button>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={`font-mono text-[11px] font-semibold tabular-nums ${
                              isStrong
                                ? "text-[var(--color-success)]"
                                : "text-[var(--color-warning)]"
                            }`}
                          >
                            {pct}%
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onRetakeQuiz(quiz.workspace_id, quiz.node_id)
                            }
                            className={`group/retake inline-flex items-center gap-1 px-1 py-1 text-[10px] font-semibold motion-safe:transition-colors motion-safe:duration-150 motion-reduce:transition-none ${
                              isStrong
                                ? "text-[var(--color-muted)] hover:text-[var(--color-accent)]"
                                : "text-[var(--color-warning)] hover:text-[var(--color-ink)]"
                            }`}
                            title={`Retake ${quiz.node_title} quiz`}
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            Retake
                            <ArrowRight className="h-2.5 w-2.5 motion-safe:transition-transform motion-safe:duration-150 group-hover/retake:translate-x-0.5 motion-reduce:transition-none motion-reduce:transform-none" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4 py-3">
                  <p className="text-xs text-[var(--color-muted)]">
                    Complete a quiz to track your progress here.
                  </p>
                  {topConcept && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenConcept(topConcept.workspace_id, topConcept.id)
                      }
                      className="group flex shrink-0 items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-accent)] motion-safe:transition-colors motion-safe:duration-150 hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] motion-reduce:transition-none"
                    >
                      Study
                      <ArrowRight className="h-3.5 w-3.5 motion-safe:transition-transform motion-safe:duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:transform-none" />
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
        {aiUsageEnabled && (
          <section
            aria-labelledby="dashboard-ai-usage-title"
            className="dashboard-settle overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5"
            style={{ animationDelay: "150ms" }}
          >
            <div className="flex flex-col gap-4 shell:flex-row shell:items-center shell:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <ChartNoAxesColumn
                  className="h-4 w-4 shrink-0 text-[var(--color-accent)]"
                  aria-hidden="true"
                />
                <div>
                  <h3
                    id="dashboard-ai-usage-title"
                    className="text-sm font-semibold text-[var(--color-ink)]"
                  >
                    AI usage
                  </h3>
                  <p className="mt-0.5 truncate text-[11px] text-[var(--color-muted)]">
                    Active: {activeProviderLabel}
                    {activeModelName ? ` · ${activeModelName}` : ""}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-5 sm:gap-7">
                <div>
                  <p className="text-[10px] font-medium text-[var(--color-muted)]">
                    This month
                  </p>
                  <p className="mt-0.5 flex items-baseline gap-1.5">
                    <span className="text-2xl font-semibold tracking-tight tabular-nums text-[var(--color-ink)]">
                      {aiUsage.thisMonth.requestCount}
                    </span>
                    <span className="text-[11px] text-[var(--color-muted)]">
                      requests
                    </span>
                  </p>
                </div>
                <div className="border-l border-[var(--color-border)] pl-5 sm:pl-7">
                  <p className="text-[10px] font-medium text-[var(--color-muted)]">
                    Tokens used
                  </p>
                  <p className="mt-0.5 text-lg font-semibold tabular-nums text-[var(--color-ink)]">
                    {formatTokenCount(
                      aiUsage.thisMonth.inputTokens +
                        aiUsage.thisMonth.outputTokens
                    )}
                  </p>
                  <p className="text-[10px] text-[var(--color-muted)]">
                    {formatTokenCount(aiUsage.thisMonth.inputTokens)} in ·{" "}
                    {formatTokenCount(aiUsage.thisMonth.outputTokens)} out
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-4 grid gap-2 border-t border-[var(--color-border)] pt-3 sm:grid-cols-3">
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
                    className="flex items-center justify-between gap-3 rounded-lg bg-[var(--color-panel-subtle)] px-3 py-2.5"
                  >
                    <span className="text-[11px] font-medium text-[var(--color-muted)]">
                      {label}
                    </span>
                    <div className="text-right">
                      <p className="text-xs font-semibold tabular-nums text-[var(--color-ink)]">
                        {reqs} <span className="font-normal">req</span>
                      </p>
                      <p className="text-[10px] tabular-nums text-[var(--color-muted)]">
                        {formatTokenCount(tokens)} tokens
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {aiUsage.thisMonth.requestCount === 0 && (
              <p className="mt-2 text-[10px] text-[var(--color-muted)]">
                Usage is saved locally on this device across cloud and local models.
              </p>
            )}
          </section>
        )}
        </div>
        )}
      </div>
    </div>
  );
}

function StatCard({
  staggerMs,
  label,
  value,
  badgeText,
  hint,
  actionLabel,
  progress,
  progressColor,
  footer,
  onClick,
}: {
  staggerMs: number;
  label: string;
  value: string;
  badgeText?: string;
  hint?: string;
  actionLabel: string;
  progress?: number;
  progressColor?: string;
  footer?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${value}.${hint ? ` ${hint}.` : ""} ${actionLabel}`}
      title={actionLabel}
      style={{ animationDelay: `${staggerMs}ms` }}
      className={`dashboard-settle group flex min-h-[5.5rem] flex-col justify-between bg-[var(--color-panel)] p-3.5 text-left sm:p-4 ${TACTILE_CARD_CLASSES}`}
    >
      <div>
        <span className="text-[11px] font-medium text-[var(--color-muted)]">
          {label}
        </span>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <p className="text-xl font-semibold tracking-tight tabular-nums text-[var(--color-ink)]">
              {value}
            </p>
            {badgeText && (
              <span className="font-mono text-[10px] font-semibold tabular-nums text-[var(--color-muted)]">
                {badgeText}
              </span>
            )}
          </div>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-muted)] opacity-0 motion-safe:transition-opacity motion-safe:duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none" />
        </div>
      </div>
      <div>
        {progress !== undefined && (
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
            <div
              className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-[400ms] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${progressColor ?? "bg-[var(--color-accent)]"}`}
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
        {footer}
        {hint && (
          <p className="mt-1.5 text-[10px] text-[var(--color-muted)] sm:truncate">
            {hint}
          </p>
        )}
      </div>
    </button>
  );
}
