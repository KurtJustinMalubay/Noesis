import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Ref } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  Flag,
  Info,
  Lock,
  RefreshCw,
} from "lucide-react";
import type { GraphEdge, GraphNode } from "../../../types/graph";
import type { PathNodeViewModel } from "../../../types/gamification";
import { buildStudyPath, isRecommendedStartNode } from "../pathModel";
import { shouldReduceMotion } from "../../../utils/motionProfile";
import { scrollWithinContainer } from "../../../utils/scrollWithinContainer";
import { Button } from "../../../shared/ui/Button";
import { ModalShell } from "../../../shared/ui/ModalShell";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ProgressBar } from "../../../shared/ui/ProgressBar";
import { useCalmMode } from "../../../lib/calmMode";
import {
  getClearedBossSections,
  recordSectionBossCleared,
} from "../../../db/repositories/folioRepo";
import { emitGamificationUpdate } from "../../../hooks/useGamification";

export interface StudyPathViewProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  /** Open lesson / diagnostic / repair action for a node. */
  onStartNode: (nodeId: string) => void;
  dueNodeIds?: ReadonlySet<string>;
  sectionLabels?: ReadonlyMap<number, string>;
  /** Override copy for Learn/Curriculum context. */
  entityLabel?: string;
  ctaLabel?: string;
  showDetailPanel?: boolean;
  /** Hide per-node time and XP estimates (e.g., whole curriculum subjects). */
  hideEstimates?: boolean;
  /** Optional primary CTA shown when there are no trail items yet. */
  onEmptyAction?: () => void;
  emptyActionLabel?: string;
}

interface PrereqInfo {
  titles: string[];
  incompleteTitles: string[];
}

const DESKTOP_INSPECTOR_MAX_WIDTH = "(max-width: 1023.98px)";

function buildPrereqInfoMap(
  nodes: GraphNode[],
  edges: GraphEdge[]
): Map<string, PrereqInfo> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const map = new Map<string, PrereqInfo>();
  for (const node of nodes) {
    map.set(node.id, { titles: [], incompleteTitles: [] });
  }
  for (const edge of edges) {
    const source = byId.get(edge.source_id);
    const info = map.get(edge.target_id);
    if (!source || !info) continue;
    info.titles.push(source.title);
    if (source.status !== "mastered") {
      info.incompleteTitles.push(source.title);
    }
  }
  return map;
}

function stateLabel(node: PathNodeViewModel, recommended: boolean): string {
  if (node.state === "mastered") return "Mastered";
  if (node.state === "locked") return "Locked";
  if (node.state === "needs_review") return "Needs review";
  if (recommended) return "Next step";
  return "Ready";
}

function estimatedMinutes(node: PathNodeViewModel): string {
  if (node.state === "needs_review") return "~3 min";
  if (node.isCheckpoint) return "~10 min";
  return "~5 min";
}

function lockedReasonText(
  node: PathNodeViewModel,
  prereqInfo?: PrereqInfo
): string {
  const missing = prereqInfo?.incompleteTitles ?? [];
  if (missing.length === 1) {
    return `Unlocks after ${missing[0]}`;
  }
  if (missing.length === 2) {
    return `Unlocks after ${missing[0]} & ${missing[1]}`;
  }
  if (missing.length > 2) {
    return `Unlocks after ${missing[0]} + ${missing.length - 1} more`;
  }
  const remaining = Math.max(0, node.prereqCount - node.unlockedPrereqCount);
  if (remaining > 0) {
    return `Complete ${remaining} prerequisite${remaining === 1 ? "" : "s"} to unlock`;
  }
  if (node.prereqCount > 0) {
    return `${node.prereqCount} prereq${node.prereqCount === 1 ? "" : "s"}`;
  }
  return "Unlocks as you advance";
}

export function StudyPathView({
  nodes,
  edges,
  selectedNodeId,
  onSelectNode,
  onStartNode,
  dueNodeIds,
  sectionLabels,
  entityLabel = "concepts",
  ctaLabel = "Continue",
  showDetailPanel = true,
  hideEstimates = false,
  onEmptyAction,
  emptyActionLabel,
}: StudyPathViewProps) {
  const calmMode = useCalmMode();
  const sheetTitleId = useId();
  const sheetDescId = useId();
  const showXp = !calmMode && !hideEstimates;
  const showTime = !hideEstimates;

  const { sections, activeNodeId } = useMemo(
    () => buildStudyPath(nodes, edges, { sectionLabels, dueNodeIds }),
    [nodes, edges, sectionLabels, dueNodeIds]
  );

  const prereqInfoMap = useMemo(
    () => buildPrereqInfoMap(nodes, edges),
    [nodes, edges]
  );

  const allNodes = useMemo(
    () => sections.flatMap((section) => section.nodes),
    [sections]
  );

  const workspaceId = nodes[0]?.workspace_id ?? null;
  const [sealedSections, setSealedSections] = useState<ReadonlySet<number>>(
    () => new Set()
  );

  useEffect(() => {
    if (!workspaceId || hideEstimates) return;
    let active = true;
    void getClearedBossSections(workspaceId)
      .then((cleared) => {
        if (active) setSealedSections(cleared);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [hideEstimates, workspaceId]);

  useEffect(() => {
    if (!workspaceId || hideEstimates || calmMode) return;
    for (const section of sections) {
      if (section.nodes.length < 2) continue;
      if (sealedSections.has(section.index)) continue;
      const allMastered = section.nodes.every((n) => n.state === "mastered");
      if (!allMastered) continue;
      setSealedSections((prev) => {
        const next = new Set(prev);
        next.add(section.index);
        return next;
      });
      void recordSectionBossCleared(workspaceId, section.index)
        .then((res) => {
          if (res.xpAwarded > 0 || res.inkAwarded > 0) {
            emitGamificationUpdate();
          }
        })
        .catch(() => {});
    }
  }, [calmMode, hideEstimates, sealedSections, sections, workspaceId]);

  const prevNodeStatesRef = useRef<Map<
    string,
    PathNodeViewModel["state"]
  > | null>(null);
  const unlockTimersRef = useRef<number[]>([]);
  const [justUnlockedIds, setJustUnlockedIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  useEffect(() => {
    const prevStates = prevNodeStatesRef.current;
    const nextStates = new Map(allNodes.map((n) => [n.id, n.state]));
    prevNodeStatesRef.current = nextStates;
    if (!prevStates) return;

    const unlocked: string[] = [];
    for (const node of allNodes) {
      if (prevStates.get(node.id) === "locked" && node.state !== "locked") {
        unlocked.push(node.id);
      }
    }
    if (unlocked.length === 0) return;

    setJustUnlockedIds((current) => {
      const next = new Set(current);
      for (const id of unlocked) next.add(id);
      return next;
    });

    const timer = window.setTimeout(() => {
      setJustUnlockedIds((current) => {
        const next = new Set(current);
        for (const id of unlocked) next.delete(id);
        return next;
      });
      unlockTimersRef.current = unlockTimersRef.current.filter(
        (id) => id !== timer
      );
    }, 500);
    unlockTimersRef.current.push(timer);
  }, [allNodes]);

  useEffect(() => {
    return () => {
      for (const timer of unlockTimersRef.current) {
        window.clearTimeout(timer);
      }
      unlockTimersRef.current = [];
    };
  }, []);

  const stats = useMemo(() => {
    let mastered = 0;
    let ready = 0;
    let due = 0;
    for (const node of allNodes) {
      if (node.state === "mastered") mastered += 1;
      else if (node.state === "needs_review") due += 1;
      else if (node.state === "active") ready += 1;
    }
    const total = allNodes.length;
    const percent = total > 0 ? Math.round((mastered / total) * 100) : 0;
    return { total, mastered, ready, due, percent };
  }, [allNodes]);

  const focusedNode = useMemo(() => {
    if (selectedNodeId) {
      const match = allNodes.find((n) => n.id === selectedNodeId);
      if (match) return match;
    }
    if (activeNodeId) {
      const match = allNodes.find((n) => n.id === activeNodeId);
      if (match) return match;
    }
    return allNodes[0] ?? null;
  }, [allNodes, selectedNodeId, activeNodeId]);

  const [trailFilter, setTrailFilter] = useState<
    "all" | "ready" | "needs_review" | "mastered"
  >("all");
  const [sheetNodeId, setSheetNodeId] = useState<string | null>(null);
  const activeRef = useRef<HTMLDivElement | null>(null);

  const effectiveFilter =
    (trailFilter === "ready" && stats.ready === 0) ||
    (trailFilter === "needs_review" && stats.due === 0) ||
    (trailFilter === "mastered" && stats.mastered === 0)
      ? "all"
      : trailFilter;

  const filteredSections = useMemo(() => {
    if (effectiveFilter === "all") return sections;
    return sections
      .map((section) => ({
        ...section,
        nodes: section.nodes.filter((node) => {
          if (effectiveFilter === "ready") return node.state === "active";
          if (effectiveFilter === "needs_review") {
            return node.state === "needs_review";
          }
          if (effectiveFilter === "mastered") return node.state === "mastered";
          return true;
        }),
      }))
      .filter((section) => section.nodes.length > 0);
  }, [sections, effectiveFilter]);

  const visibleNodes = useMemo(
    () => filteredSections.flatMap((section) => section.nodes),
    [filteredSections]
  );

  const sheetNode = useMemo(
    () =>
      sheetNodeId ? allNodes.find((n) => n.id === sheetNodeId) ?? null : null,
    [allNodes, sheetNodeId]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia(DESKTOP_INSPECTOR_MAX_WIDTH);
    const handleChange = () => {
      if (!mq.matches) setSheetNodeId(null);
    };
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  const scrollToNextStep = () => {
    if (effectiveFilter !== "all") setTrailFilter("all");
    window.requestAnimationFrame(() => {
      scrollWithinContainer(activeRef.current, {
        block: "center",
        behavior: shouldReduceMotion() ? "auto" : "smooth",
      });
    });
  };

  // Auto-scroll the recommended next step into view on initial mount.
  useEffect(() => {
    const el = activeRef.current;
    if (!el) return;
    const reduce = shouldReduceMotion();
    const id = window.requestAnimationFrame(() => {
      scrollWithinContainer(el, {
        block: "center",
        behavior: reduce ? "auto" : "smooth",
      });
    });
    return () => window.cancelAnimationFrame(id);
  }, [activeNodeId]);

  if (nodes.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <BookOpen
          className="h-7 w-7 text-ink-4"
          strokeWidth={ICON_STROKE_WIDTH}
          aria-hidden="true"
        />
        <h3 className="mt-3 font-serif text-[20px] font-medium tracking-[-0.02em] text-ink-1">
          No syllabus yet
        </h3>
        <p className="mt-1 max-w-xs text-[13px] leading-relaxed text-ink-2">
          Add {entityLabel} to build your ordered syllabus.
        </p>
        {onEmptyAction && emptyActionLabel && (
          <Button
            variant="primary"
            size="sm"
            onClick={onEmptyAction}
            className="mt-5"
          >
            {emptyActionLabel}
          </Button>
        )}
      </div>
    );
  }

  const filterTabs: Array<{
    id: "all" | "ready" | "needs_review" | "mastered";
    label: string;
    count: number;
  }> = [
    { id: "all", label: "All", count: stats.total },
    ...(stats.ready > 0
      ? [{ id: "ready" as const, label: "Ready", count: stats.ready }]
      : []),
    ...(stats.due > 0
      ? [
          {
            id: "needs_review" as const,
            label: "Needs review",
            count: stats.due,
          },
        ]
      : []),
    ...(stats.mastered > 0
      ? [{ id: "mastered" as const, label: "Mastered", count: stats.mastered }]
      : []),
  ];

  return (
    <div
      className="study-path-view mx-auto w-full max-w-5xl px-0 pb-4 pt-1 shell:px-4 shell:pb-10 lg:pb-16"
      aria-label="Course syllabus"
      role="region"
      onKeyDown={(event) => {
        if (visibleNodes.length === 0) return;
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" || target.tagName === "TEXTAREA")
        ) {
          return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const currentIdx = focusedNode
            ? visibleNodes.findIndex((n) => n.id === focusedNode.id)
            : -1;
          const delta = event.key === "ArrowDown" ? 1 : -1;
          const nextIdx =
            currentIdx < 0
              ? 0
              : Math.max(0, Math.min(visibleNodes.length - 1, currentIdx + delta));
          const nextNode = visibleNodes[nextIdx];
          if (nextNode) {
            onSelectNode(nextNode.id);
            const escapedId =
              typeof CSS !== "undefined" && typeof CSS.escape === "function"
                ? CSS.escape(nextNode.id)
                : nextNode.id;
            const el = document.querySelector<HTMLElement>(
              `[data-node-id="${escapedId}"] button`
            );
            el?.focus();
          }
        }
      }}
    >
      {/* Inline Syllabus Filter & Progress Bar */}
      <div className="flex flex-col gap-2 border-b border-[color-mix(in_srgb,var(--border-hairline)_55%,transparent)] shell:flex-row shell:items-end shell:justify-between shell:gap-3">
        <div
          className="-mx-2 flex flex-nowrap items-center gap-x-4 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden shell:mx-0 shell:flex-wrap shell:gap-x-5 shell:px-0"
          role="group"
          aria-label="Filter syllabus"
        >
          {filterTabs.map((option) => {
            const isSelected = effectiveFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setTrailFilter(option.id)}
                className={`-mb-px inline-flex min-h-11 shrink-0 cursor-pointer items-baseline gap-1.5 whitespace-nowrap border-b-2 px-0.5 py-2 text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-9 ${
                  isSelected
                    ? "border-accent font-medium text-ink-1"
                    : "border-transparent font-normal text-ink-3 hover:text-ink-1"
                }`}
              >
                <span>{option.label}</span>
                <span className="font-mono text-[12px] tabular-nums text-ink-3">
                  {option.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-2 shell:flex-nowrap shell:justify-end shell:gap-4 shell:pb-2.5">
          {activeNodeId && (
            <button
              type="button"
              onClick={scrollToNextStep}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center text-[12px] font-medium text-accent transition-opacity hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-0"
            >
              Jump to next
            </button>
          )}
          <div className="flex shrink-0 items-center gap-2.5">
            <span className="font-mono text-[12px] tabular-nums text-ink-3">
              {stats.mastered}/{stats.total} mastered
            </span>
            <div className="w-20 shrink-0 shell:w-24">
              <ProgressBar
                value={stats.mastered}
                max={Math.max(1, stats.total)}
                size="md"
                tone={stats.percent >= 100 ? "success" : "accent"}
                ariaLabel="Overall syllabus mastery"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Open-Canvas Syllabus + Hairline Desktop Inspector */}
      <div
        className={`grid ${
          showDetailPanel ? "lg:grid-cols-[minmax(0,1fr)_300px]" : ""
        }`}
      >
        <div
          className={`min-w-0 space-y-9 pt-6 ${
            showDetailPanel ? "lg:pr-8" : ""
          }`}
        >
          {filteredSections.map((section) => {
            const sectionMastered = section.nodes.filter(
              (n) => n.state === "mastered"
            ).length;
            const sectionTotal = section.nodes.length;
            const sectionPercent =
              sectionTotal > 0
                ? Math.round((sectionMastered / sectionTotal) * 100)
                : 0;
            const sectionNumber = String(section.index + 1).padStart(2, "0");

            return (
              <section
                key={section.index}
                aria-label={`Section ${section.index + 1}: ${section.label}`}
              >
                {/* Editorial Numbered Section Header */}
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 pb-1 shell:flex-nowrap">
                  <div className="flex min-w-0 items-baseline gap-2.5">
                    <span className="shrink-0 font-mono text-[12px] tabular-nums text-ink-3">
                      {sectionNumber}
                    </span>
                    <h3 className="min-w-0 break-words font-serif text-[19px] font-medium leading-tight tracking-[-0.015em] text-ink-1 shell:truncate">
                      {section.label}
                    </h3>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    {sectionPercent >= 100 && (
                      <span className="inline-flex items-center gap-1 rounded-pill bg-[var(--color-success-soft)] px-2 py-0.5 text-[11px] font-medium text-success">
                        <Check
                          className="h-3.5 w-3.5"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                        {sealedSections.has(section.index) && !calmMode && sectionTotal >= 2
                          ? "Section Seal"
                          : "Complete"}
                      </span>
                    )}
                    <span className="font-mono text-[12px] tabular-nums text-ink-3">
                      {sectionMastered}/{sectionTotal}
                    </span>
                    <div className="w-14 shrink-0">
                      <ProgressBar
                        value={sectionMastered}
                        max={Math.max(1, sectionTotal)}
                        size="md"
                        tone={sectionPercent >= 100 ? "success" : "accent"}
                        ariaLabel={`${section.label} mastery`}
                      />
                    </div>
                  </div>
                </div>

                {/* Open Trail Rows with Subtle Progress Spine */}
                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-6 left-[19px] top-6 w-px overflow-hidden bg-[color-mix(in_srgb,var(--border-hairline)_55%,transparent)]"
                  >
                    {sectionPercent > 0 && (
                      <div
                        className={`w-full transition-[height] duration-500 ease-out ${
                          sectionPercent >= 100 ? "bg-success" : "bg-accent"
                        }`}
                        style={{ height: `${sectionPercent}%` }}
                      />
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {section.nodes.map((node, idx) => {
                      const recommended = isRecommendedStartNode(
                        node,
                        activeNodeId
                      );
                      const selected = selectedNodeId === node.id;
                      const prereqInfo = prereqInfoMap.get(node.id);

                      return (
                        <SyllabusRow
                          key={`${effectiveFilter}-${node.id}`}
                          node={node}
                          recommended={recommended}
                          selected={selected}
                          justUnlocked={justUnlockedIds.has(node.id)}
                          prereqInfo={prereqInfo}
                          ctaLabel={ctaLabel}
                          showTime={showTime}
                          showXp={showXp}
                          showInlinePrereqs={!showDetailPanel}
                          showDetailButton={showDetailPanel}
                          rowRef={recommended ? activeRef : undefined}
                          animationDelayMs={Math.min(idx * 35, 210)}
                          onSelect={() => onSelectNode(node.id)}
                          onOpenDetail={() => {
                            onSelectNode(node.id);
                            if (
                              showDetailPanel &&
                              typeof window !== "undefined" &&
                              window.matchMedia(DESKTOP_INSPECTOR_MAX_WIDTH)
                                .matches
                            ) {
                              setSheetNodeId(node.id);
                            }
                          }}
                          onStart={() => onStartNode(node.id)}
                        />
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        {/* Sticky Desktop Detail Inspector (lg+) */}
        {showDetailPanel && focusedNode && (
          <aside className="hidden lg:block">
            <div className="sticky top-6 pt-6">
              <div className="rounded-card border border-[color-mix(in_srgb,var(--border-hairline)_75%,transparent)] bg-raised p-5 shadow-card transition-shadow duration-200 hover:shadow-card-hover">
                <div key={focusedNode.id} className="inspector-swap-in">
                  <DetailPanel
                    node={focusedNode}
                    recommended={isRecommendedStartNode(focusedNode, activeNodeId)}
                    prereqInfo={prereqInfoMap.get(focusedNode.id)}
                    ctaLabel={ctaLabel}
                    showTime={showTime}
                    showXp={showXp}
                    onStart={() => onStartNode(focusedNode.id)}
                  />
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Mobile / Tablet Concept Detail Sheet (< lg) */}
      {showDetailPanel && (
        <ModalShell
          open={Boolean(sheetNode)}
          onClose={() => setSheetNodeId(null)}
          titleId={sheetTitleId}
          descriptionId={sheetNode ? sheetDescId : undefined}
          title={sheetNode?.title}
          subtitle={
            sheetNode
              ? `${String(sheetNode.sectionIndex + 1).padStart(2, "0")} · ${sheetNode.sectionLabel}`
              : undefined
          }
          presentation="sheet"
          closeLabel="Close details"
        >
          {sheetNode && (
            <DetailPanel
              node={sheetNode}
              recommended={isRecommendedStartNode(sheetNode, activeNodeId)}
              prereqInfo={prereqInfoMap.get(sheetNode.id)}
              ctaLabel={ctaLabel}
              showTime={showTime}
              showXp={showXp}
              hideHeading
              onStart={() => {
                const targetId = sheetNode.id;
                setSheetNodeId(null);
                onStartNode(targetId);
              }}
            />
          )}
        </ModalShell>
      )}
    </div>
  );
}

interface SyllabusRowProps {
  node: PathNodeViewModel;
  recommended: boolean;
  selected: boolean;
  justUnlocked: boolean;
  prereqInfo?: PrereqInfo;
  ctaLabel: string;
  showTime: boolean;
  showXp: boolean;
  showInlinePrereqs: boolean;
  showDetailButton?: boolean;
  rowRef?: Ref<HTMLDivElement>;
  animationDelayMs: number;
  onSelect: () => void;
  onOpenDetail: () => void;
  onStart: () => void;
}

function SyllabusRow({
  node,
  recommended,
  selected,
  justUnlocked,
  prereqInfo,
  ctaLabel,
  showTime,
  showXp,
  showInlinePrereqs,
  showDetailButton = true,
  rowRef,
  animationDelayMs,
  onSelect,
  onOpenDetail,
  onStart,
}: SyllabusRowProps) {
  const isLocked = node.state === "locked";
  const isMastered = node.state === "mastered";
  const isRepair = node.state === "needs_review";
  const isCheckpoint = node.isCheckpoint;
  const hasPrimaryAction = !isLocked && (recommended || isRepair);

  const metaParts: Array<{ key: string; content: React.ReactNode }> = [];
  if (recommended || isRepair || isMastered || isLocked) {
    metaParts.push({
      key: "state",
      content: (
        <span
          className={
            recommended
              ? "font-medium text-accent"
              : isRepair
                ? "font-medium text-warning"
                : isMastered
                  ? "text-success"
                  : "text-ink-3"
          }
        >
          {stateLabel(node, recommended)}
        </span>
      ),
    });
  }
  if (isCheckpoint) {
    metaParts.push({
      key: "checkpoint",
      content: (
        <span className="inline-flex items-center gap-1 rounded-xs bg-[color-mix(in_srgb,var(--color-accent)_10%,transparent)] px-1.5 py-0.5 text-[11px] font-medium text-ink-2">
          <Flag
            className="h-3 w-3 text-accent"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
          Checkpoint
        </span>
      ),
    });
  }
  if (isLocked) {
    metaParts.push({
      key: "locked-reason",
      content: <span>{lockedReasonText(node, prereqInfo)}</span>,
    });
  } else if (showXp) {
    metaParts.push({
      key: "xp",
      content: (
        <span className="font-mono text-[12px] tabular-nums text-ink-3">
          +{node.xpReward} XP
        </span>
      ),
    });
  }

  return (
    <div
      ref={rowRef}
      data-node-id={node.id}
      data-node-state={node.state}
      aria-current={recommended ? "step" : undefined}
      style={{ animationDelay: `${animationDelayMs}ms` }}
      className={`trail-card-settle syllabus-row-interactive group relative flex items-start gap-2.5 shell:gap-3 ${
        recommended
          ? "my-2 rounded-card border border-[color-mix(in_srgb,var(--color-accent)_26%,var(--border-hairline))] bg-raised px-2.5 py-3.5 shadow-card hover:border-[color-mix(in_srgb,var(--color-accent)_44%,var(--border-hairline))] hover:shadow-card-hover shell:mx-1 shell:px-3.5 shell:py-4"
          : `rounded-card px-2.5 py-2.5 shell:py-3 ${
              selected
                ? "bg-[var(--color-selected)]"
                : isLocked
                  ? "bg-transparent hover:bg-[color-mix(in_srgb,var(--surface-raised)_36%,transparent)]"
                  : "bg-[color-mix(in_srgb,var(--surface-raised)_42%,transparent)] hover:bg-raised"
            }`
      } ${justUnlocked ? "node-unlock-pop" : ""}`}
    >
      {/* Left 18px Geometric Status Glyph */}
      <span
        aria-hidden="true"
        className={`relative z-10 mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${
          recommended ? "bg-raised" : "bg-canvas"
        }`}
      >
        <StatusGlyph state={node.state} recommended={recommended} />
      </span>

      {/* Middle Row Trigger + Right-Side Meta */}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 shell:flex-row shell:items-center shell:justify-between shell:gap-4">
        <button
          type="button"
          data-guide-action={!isLocked ? "lesson-open" : undefined}
          onClick={() => {
            onSelect();
            if (isLocked) {
              onOpenDetail();
            } else {
              onStart();
            }
          }}
          className="min-w-0 flex-1 cursor-pointer rounded-[4px] text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
        >
          <h4
            className={`leading-snug ${
              recommended
                ? "text-[15px] font-semibold text-ink-1"
                : isLocked
                  ? "text-[14px] font-medium text-ink-2"
                  : "text-[14px] font-medium text-ink-1"
            }`}
          >
            {node.title}
          </h4>

          {node.summaryHint && (
            <p
              className={`mt-0.5 line-clamp-1 text-[13px] leading-snug ${
                isLocked ? "text-ink-3" : "text-ink-2"
              }`}
            >
              {node.summaryHint}
            </p>
          )}

          {metaParts.length > 0 && (
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-ink-3">
              {metaParts.map((part, index) => (
                <span key={part.key} className="inline-flex items-center gap-1.5">
                  {index > 0 && (
                    <span aria-hidden="true" className="text-ink-4">
                      ·
                    </span>
                  )}
                  {part.content}
                </span>
              ))}
            </p>
          )}

          {showInlinePrereqs &&
            selected &&
            prereqInfo &&
            prereqInfo.titles.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-hairline pt-2 text-[12px] text-ink-3 lg:hidden">
                <span className="font-medium text-ink-2">Prerequisites:</span>
                {prereqInfo.titles.map((title) => {
                  const missing = prereqInfo.incompleteTitles.includes(title);
                  return (
                    <span
                      key={title}
                      className={`inline-flex items-center gap-1 ${
                        missing ? "text-ink-3" : "text-ink-1"
                      }`}
                    >
                      {missing ? (
                        <Lock
                          className="h-3 w-3 shrink-0 text-ink-4"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      ) : (
                        <Check
                          className="h-3 w-3 shrink-0 text-success"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      )}
                      {title}
                    </span>
                  );
                })}
              </div>
            )}
        </button>

        {/* Right Column: Quiet Duration + Details + Contextual Action */}
        <div className="flex shrink-0 items-center justify-end gap-1.5 shell:gap-2 shell:self-center">
          {!isLocked && showTime && (
            <span className="font-mono text-[12px] tabular-nums text-ink-3">
              {estimatedMinutes(node)}
            </span>
          )}

            {showDetailButton && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Details for ${node.title}`}
                title="View details"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect();
                  onOpenDetail();
                }}
              >
                <Info
                  className="h-4 w-4"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
              </Button>
            )}

          {hasPrimaryAction ? (
            <Button
              variant={recommended ? "primary" : "secondary"}
              size="sm"
              onClick={(event) => {
                event.stopPropagation();
                onSelect();
                onStart();
              }}
              className={isRepair && !recommended ? "text-warning" : ""}
              aria-label={
                isRepair
                  ? `Repair ${node.title}, about 3 minutes for 15 XP`
                  : undefined
              }
            >
              {isRepair ? (
                <>
                  <RefreshCw
                    className="h-3.5 w-3.5"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  <span>Repair</span>
                  {showXp && (
                    <span className="font-semibold tabular-nums">+15 XP</span>
                  )}
                </>
              ) : (
                <>
                  {ctaLabel}
                  <ArrowRight
                    className="h-3.5 w-3.5"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                </>
              )}
            </Button>
          ) : !isLocked ? (
            <button
              type="button"
              aria-label={`${isMastered ? "Review" : ctaLabel} ${node.title}`}
              onClick={(event) => {
                event.stopPropagation();
                onSelect();
                onStart();
              }}
              className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-[4px] text-ink-3 transition-all hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:inline-flex lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
            >
              <ArrowRight
                className="h-3.5 w-3.5"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function StatusGlyph({
  state,
  recommended,
}: {
  state: PathNodeViewModel["state"];
  recommended: boolean;
}) {
  switch (state) {
    case "mastered":
      return (
        <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--color-success)_55%,transparent)] bg-[color-mix(in_srgb,var(--color-success)_16%,var(--surface-canvas))] text-success transition-transform duration-150 group-hover:scale-105">
          <Check
            className="h-3 w-3"
            strokeWidth={2.5}
            aria-hidden="true"
          />
        </span>
      );
    case "needs_review":
      return (
        <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-warning bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--surface-canvas))] transition-transform duration-150 group-hover:scale-105">
          <span className="h-1.5 w-1.5 rounded-full bg-warning" />
        </span>
      );
    case "locked":
      return (
        <Lock
          className="h-3.5 w-3.5 text-ink-4 transition-colors duration-150 group-hover:text-ink-3"
          strokeWidth={ICON_STROKE_WIDTH}
          aria-hidden="true"
        />
      );
    case "active":
    default:
      if (recommended) {
        return (
          <span className="node-beacon-pulse flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-accent bg-[color-mix(in_srgb,var(--color-accent)_12%,var(--surface-raised))] transition-transform duration-150 group-hover:scale-105">
            <span className="h-2 w-2 rounded-full bg-accent" />
          </span>
        );
      }
      return (
        <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border border-strong-line transition-all duration-150 group-hover:border-accent/60 group-hover:scale-105">
          <span className="h-1.5 w-1.5 rounded-full bg-ink-4 transition-colors duration-150 group-hover:bg-accent" />
        </span>
      );
  }
}

interface DetailPanelProps {
  node: PathNodeViewModel;
  recommended: boolean;
  prereqInfo?: PrereqInfo;
  ctaLabel: string;
  showTime: boolean;
  showXp: boolean;
  hideHeading?: boolean;
  onStart: () => void;
}

function DetailPanel({
  node,
  recommended,
  prereqInfo,
  ctaLabel,
  showTime,
  showXp,
  hideHeading = false,
  onStart,
}: DetailPanelProps) {
  const isLocked = node.state === "locked";
  const isRepair = node.state === "needs_review";
  const isMastered = node.state === "mastered";
  const sectionNumber = String(node.sectionIndex + 1).padStart(2, "0");

  const statusDotClass = isMastered
    ? "bg-success"
    : isRepair
      ? "bg-warning"
      : isLocked
        ? "bg-ink-4"
        : recommended
          ? "bg-accent"
          : "bg-ink-3";

  return (
    <div className="space-y-5">
      <div>
        {!hideHeading && (
          <p className="text-[12px] text-ink-3">
            <span className="font-mono tabular-nums">{sectionNumber}</span>
            <span className="mx-1.5 text-ink-4">·</span>
            <span>{node.sectionLabel}</span>
          </p>
        )}

        <p
          className={`${hideHeading ? "" : "mt-3 "}flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2`}
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`}
            aria-hidden="true"
          />
          <span
            className={
              recommended
                ? "font-medium text-accent"
                : isRepair
                  ? "font-medium text-warning"
                  : isMastered
                    ? "font-medium text-success"
                    : "text-ink-2"
            }
          >
            {stateLabel(node, recommended)}
          </span>
          {node.isCheckpoint && (
            <>
              <span aria-hidden="true" className="text-ink-4">
                ·
              </span>
              <span className="inline-flex items-center gap-1 text-ink-2">
                <Flag
                  className="h-3 w-3 text-ink-3"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
                Checkpoint
              </span>
            </>
          )}
        </p>

        {!hideHeading && (
          <h4 className="mt-2 font-serif text-[22px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1">
            {node.title}
          </h4>
        )}

        <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
          {node.summaryHint ||
            (isLocked
              ? "Complete the prerequisite step above to unlock this item."
              : "Focused study step with check-in questions.")}
        </p>
      </div>

      {(showTime || showXp) && (
        <div
          className={`grid gap-2.5 ${
            showTime && showXp ? "grid-cols-2" : "grid-cols-1"
          }`}
        >
          {showTime && (
            <div className="rounded-control bg-[color-mix(in_srgb,var(--surface-well)_65%,transparent)] px-3 py-2">
              <p className="text-[12px] text-ink-3">Estimated time</p>
              <p className="mt-0.5 font-mono text-[13px] font-medium tabular-nums text-ink-1">
                {estimatedMinutes(node)}
              </p>
            </div>
          )}
          {showXp && (
            <div className="rounded-control bg-[color-mix(in_srgb,var(--surface-well)_65%,transparent)] px-3 py-2">
              <p className="text-[12px] text-ink-3">Mastery reward</p>
              <p className="mt-0.5 font-mono text-[13px] font-medium tabular-nums text-ink-1">
                +{node.xpReward} XP
              </p>
            </div>
          )}
        </div>
      )}

      {prereqInfo && prereqInfo.titles.length > 0 && (
        <div>
          <p className="text-[12px] font-medium text-ink-2">Prerequisites</p>
          <ul className="mt-2 space-y-1">
            {prereqInfo.titles.map((title) => {
              const missing = prereqInfo.incompleteTitles.includes(title);
              return (
                <li
                  key={title}
                  className="flex items-center gap-2 py-1 text-[13px]"
                >
                  {missing ? (
                    <Lock
                      className="h-3.5 w-3.5 shrink-0 text-ink-4"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  ) : (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-success"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`break-words ${
                      missing ? "text-ink-3" : "text-ink-1"
                    }`}
                  >
                    {title}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {!isLocked ? (
        <Button
          variant={recommended ? "primary" : "secondary"}
          size="md"
          onClick={onStart}
          className={`w-full ${isRepair && !recommended ? "text-warning" : ""}`}
        >
          {isRepair ? (
            <>
              <RefreshCw
                className="h-3.5 w-3.5"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              {showXp ? `Repair (+${node.xpReward} XP)` : "Repair"}
            </>
          ) : isMastered ? (
            <>Review</>
          ) : (
            <>
              {showXp ? `${ctaLabel} (+${node.xpReward} XP)` : ctaLabel}
              <ArrowRight
                className="h-3.5 w-3.5"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
            </>
          )}
        </Button>
      ) : (
        <div className="space-y-2">
          <Button variant="secondary" size="md" disabled className="w-full">
            <Lock
              className="h-3.5 w-3.5"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
            {ctaLabel}
          </Button>
          <p className="text-center text-[12px] text-ink-3">
            {lockedReasonText(node, prereqInfo)}
          </p>
        </div>
      )}
    </div>
  );
}
