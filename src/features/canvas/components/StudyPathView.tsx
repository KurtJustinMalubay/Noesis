import { useEffect, useMemo, useRef, useState } from "react";
import type { Ref } from "react";
import {
  ArrowRight,
  Check,
  Clock,
  Lock,
  Play,
  RefreshCcw,
  Sparkles,
  Trophy,
  Zap,
} from "lucide-react";
import type { GraphEdge, GraphNode } from "../../../types/graph";
import type { PathNodeViewModel } from "../../../types/gamification";
import { buildStudyPath, isRecommendedStartNode } from "../pathModel";
import { shouldReduceMotion } from "../../../utils/motionProfile";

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
}

interface PrereqInfo {
  titles: string[];
  incompleteTitles: string[];
}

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
  if (node.state === "needs_review") return "Needs repair";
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
  ctaLabel = "Start",
  showDetailPanel = true,
}: StudyPathViewProps) {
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
  const activeRef = useRef<HTMLDivElement | null>(null);

  const filteredSections = useMemo(() => {
    if (trailFilter === "all") return sections;
    return sections
      .map((section) => ({
        ...section,
        nodes: section.nodes.filter((node) => {
          if (trailFilter === "ready") return node.state === "active";
          if (trailFilter === "needs_review") return node.state === "needs_review";
          if (trailFilter === "mastered") return node.state === "mastered";
          return true;
        }),
      }))
      .filter((section) => section.nodes.length > 0);
  }, [sections, trailFilter]);

  const scrollToNextStep = () => {
    if (trailFilter !== "all") setTrailFilter("all");
    window.requestAnimationFrame(() => {
      activeRef.current?.scrollIntoView({
        block: "center",
        inline: "nearest",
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
      el.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: reduce ? "auto" : "smooth",
      });
    });
    return () => window.cancelAnimationFrame(id);
  }, [activeNodeId]);

  if (nodes.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-6 py-16 text-center">
        <div className="max-w-sm rounded-2xl border border-dashed border-[var(--color-border)] bg-[var(--color-panel-subtle)]/50 p-6">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-muted)]">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-[var(--color-ink)]">
            No trail yet
          </p>
          <p className="mt-1 text-xs leading-5 text-[var(--color-muted)]">
            Add {entityLabel} to generate your guided study trail.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="study-path-view mx-auto w-full max-w-5xl px-4 pb-16 pt-2 sm:px-6"
      aria-label="Guided study trail"
      role="region"
      onKeyDown={(event) => {
        if (allNodes.length === 0) return;
        const target = event.target as HTMLElement | null;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const currentIdx = focusedNode
            ? allNodes.findIndex((n) => n.id === focusedNode.id)
            : -1;
          const delta = event.key === "ArrowDown" ? 1 : -1;
          const nextIdx =
            currentIdx < 0
              ? 0
              : Math.max(0, Math.min(allNodes.length - 1, currentIdx + delta));
          const nextNode = allNodes[nextIdx];
          if (nextNode) {
            onSelectNode(nextNode.id);
            const el = document.querySelector<HTMLElement>(
              `[data-node-id="${nextNode.id}"] button`
            );
            el?.focus();
          }
        }
      }}
    >
      {/* Trail Summary Strip */}
      <div className="mb-6 rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] px-4 py-3.5 shadow-[var(--shadow-card)] sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[var(--color-ink)]">
              Trail progress
            </span>
            <span className="rounded-full bg-[var(--color-panel-subtle)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--color-muted)]">
              {stats.mastered}/{stats.total} mastered
            </span>
            {stats.ready > 0 && (
              <span className="rounded-full bg-[var(--color-accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--color-accent)]">
                {stats.ready} ready
              </span>
            )}
            {stats.due > 0 && (
              <span className="rounded-full bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--color-panel))] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--color-warning)]">
                {stats.due} to repair
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {activeNodeId && (
              <button
                type="button"
                onClick={scrollToNextStep}
                className="inline-flex min-h-7 items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--color-accent)] transition-colors hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]"
              >
                <Play className="h-2.5 w-2.5" fill="currentColor" aria-hidden="true" />
                Next step
              </button>
            )}
            <span className="font-mono text-xs font-semibold tabular-nums text-[var(--color-ink)]">
              {stats.percent}%
            </span>
          </div>
        </div>
        <div
          className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[var(--color-border)]"
          role="progressbar"
          aria-label="Overall trail mastery"
          aria-valuemin={0}
          aria-valuemax={Math.max(1, stats.total)}
          aria-valuenow={stats.mastered}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${
              stats.percent >= 100
                ? "bg-[var(--color-success)]"
                : "bg-[var(--color-accent)]"
            }`}
            style={{ width: `${stats.percent}%` }}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter trail">
          {(
            [
              { id: "all", label: `All (${stats.total})` },
              ...(stats.ready > 0 ? [{ id: "ready", label: `Ready (${stats.ready})` }] : []),
              ...(stats.due > 0 ? [{ id: "needs_review", label: `Repair (${stats.due})` }] : []),
              ...(stats.mastered > 0 ? [{ id: "mastered", label: `Mastered (${stats.mastered})` }] : []),
            ] as Array<{ id: "all" | "ready" | "needs_review" | "mastered"; label: string }>
          ).map((option) => {
            const isSelected = trailFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setTrailFilter(option.id)}
                className={`inline-flex min-h-7 items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition-colors ${
                  isSelected
                    ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                    : "border-[var(--color-border)] bg-[var(--color-panel-subtle)]/60 text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: Trail + Sticky Desktop Detail Panel */}
      <div
        className={`grid gap-6 ${
          showDetailPanel ? "xl:grid-cols-[minmax(0,1fr)_300px]" : ""
        }`}
      >
        <div className="min-w-0 space-y-8">
          {filteredSections.map((section) => {
            const sectionMastered = section.nodes.filter(
              (n) => n.state === "mastered"
            ).length;
            const sectionTotal = section.nodes.length;
            const sectionPercent =
              sectionTotal > 0
                ? Math.round((sectionMastered / sectionTotal) * 100)
                : 0;

            return (
              <section
                key={section.index}
                aria-label={`Section ${section.index + 1}: ${section.label}`}
              >
                {/* Editorial Section Milestone Header */}
                <div className="mb-4 flex flex-col gap-2 border-b border-[var(--color-border)] pb-3 sm:flex-row sm:items-end sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-muted)]">
                      Section {section.index + 1}
                    </p>
                    <h3 className="mt-0.5 truncate text-base font-semibold tracking-tight text-[var(--color-ink)]">
                      {section.label}
                    </h3>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--color-border)]">
                      <div
                        className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${
                          sectionPercent >= 100
                            ? "bg-[var(--color-success)]"
                            : "bg-[var(--color-accent)]"
                        }`}
                        style={{ width: `${sectionPercent}%` }}
                      />
                    </div>
                    <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--color-muted)]">
                      {sectionMastered}/{sectionTotal}
                    </span>
                  </div>
                </div>

                {/* Vertical Timeline Rail + Concept Cards */}
                <div className="relative space-y-3 pl-9 sm:pl-11">
                  {/* Continuous timeline rail */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-5 left-[13px] top-5 w-px bg-[var(--color-border-strong)]/70 sm:left-[15px]"
                  />

                  {section.nodes.map((node, idx) => {
                    const recommended = isRecommendedStartNode(node, activeNodeId);
                    const selected = selectedNodeId === node.id;
                    const prereqInfo = prereqInfoMap.get(node.id);

                    return (
                      <TrailCard
                        key={node.id}
                        node={node}
                        recommended={recommended}
                        selected={selected}
                        prereqInfo={prereqInfo}
                        ctaLabel={ctaLabel}
                        cardRef={recommended ? activeRef : undefined}
                        animationDelayMs={Math.min(idx * 35, 210)}
                        onSelect={() => onSelectNode(node.id)}
                        onStart={() => onStartNode(node.id)}
                      />
                    );
                  })}
                </div>
              </section>
            );
          })}

          <div className="pt-2 text-center">
            <p className="text-xs font-medium text-[var(--color-muted)]">
              {activeNodeId
                ? "One focused step at a time."
                : "Trail complete. Review anything that feels rusty."}
            </p>
          </div>
        </div>

        {/* Sticky Desktop Quest Details Panel */}
        {showDetailPanel && focusedNode && (
          <aside className="hidden xl:block">
            <div className="sticky top-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5 shadow-[var(--shadow-card)]">
              <DetailPanel
                node={focusedNode}
                recommended={isRecommendedStartNode(focusedNode, activeNodeId)}
                prereqInfo={prereqInfoMap.get(focusedNode.id)}
                ctaLabel={ctaLabel}
                onStart={() => onStartNode(focusedNode.id)}
              />
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

interface TrailCardProps {
  node: PathNodeViewModel;
  recommended: boolean;
  selected: boolean;
  prereqInfo?: PrereqInfo;
  ctaLabel: string;
  cardRef?: Ref<HTMLDivElement>;
  animationDelayMs: number;
  onSelect: () => void;
  onStart: () => void;
}

function TrailCard({
  node,
  recommended,
  selected,
  prereqInfo,
  ctaLabel,
  cardRef,
  animationDelayMs,
  onSelect,
  onStart,
}: TrailCardProps) {
  const isLocked = node.state === "locked";
  const isMastered = node.state === "mastered";
  const isRepair = node.state === "needs_review";
  const isCheckpoint = node.isCheckpoint;

  const containerClasses = isLocked
    ? "border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-panel-subtle)_88%,var(--color-panel))] hover:border-[var(--color-border-strong)]"
    : recommended
      ? "border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-border))] border-l-4 border-l-[var(--color-accent)] bg-[var(--color-panel)] shadow-[var(--shadow-card)] hover:bg-[color-mix(in_srgb,var(--color-hover)_35%,var(--color-panel))]"
      : isRepair
        ? "border-[color-mix(in_srgb,var(--color-warning)_45%,var(--color-border))] border-l-4 border-l-[var(--color-warning)] bg-[color-mix(in_srgb,var(--color-warning)_5%,var(--color-panel))] hover:bg-[color-mix(in_srgb,var(--color-warning)_9%,var(--color-panel))]"
        : isMastered
          ? "border-[color-mix(in_srgb,var(--color-success)_35%,var(--color-border))] bg-[color-mix(in_srgb,var(--color-success)_5%,var(--color-panel))] hover:bg-[color-mix(in_srgb,var(--color-success)_9%,var(--color-panel))]"
          : "border-[var(--color-border)] bg-[var(--color-panel)] hover:border-[var(--color-border-strong)] hover:bg-[color-mix(in_srgb,var(--color-hover)_35%,var(--color-panel))]";

  const selectedClasses = selected
    ? " ring-2 ring-[var(--color-accent)] ring-offset-2 ring-offset-[var(--color-canvas)]"
    : "";

  return (
    <div
      ref={cardRef}
      className="trail-card-settle relative"
      style={{ animationDelay: `${animationDelayMs}ms` }}
    >
      {/* Rail Status Marker */}
      <span
        aria-hidden="true"
        className={`absolute -left-9 top-4 flex h-7 w-7 items-center justify-center rounded-full border-2 sm:-left-11 sm:h-8 sm:w-8 ${getMarkerClasses(
          node.state,
          recommended
        )}`}
      >
        {getMarkerIcon(node, recommended)}
      </span>

      {/* Card Body */}
      <div
        data-node-id={node.id}
        data-node-state={node.state}
        aria-current={recommended ? "step" : undefined}
        className={`group relative flex w-full flex-col gap-3 overflow-hidden rounded-2xl border p-4 transition-colors duration-150 sm:flex-row sm:items-center sm:justify-between ${
          isCheckpoint ? "p-4 sm:p-5" : ""
        } ${containerClasses}${selectedClasses}`}
      >
        {isLocked && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-px z-10 rounded-[inherit] bg-[linear-gradient(125deg,color-mix(in_srgb,var(--color-panel-subtle)_74%,transparent)_0%,color-mix(in_srgb,var(--color-panel)_48%,transparent)_55%,color-mix(in_srgb,var(--color-panel-subtle)_84%,transparent)_100%)] backdrop-blur-[1.5px] transition-opacity duration-200 group-hover:opacity-15 group-focus-within:opacity-15 motion-reduce:transition-none"
          />
        )}
        <button
          type="button"
          onClick={onSelect}
          className={`min-w-0 flex-1 cursor-pointer rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] ${
            isLocked
              ? "opacity-65 blur-[0.75px] transition-[opacity,filter] duration-200 group-hover:opacity-100 group-hover:blur-0 group-focus-within:opacity-100 group-focus-within:blur-0 motion-reduce:blur-none motion-reduce:transition-none"
              : ""
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={getBadgeClasses(node.state, recommended)}>
              {stateLabel(node, recommended)}
            </span>
            {isCheckpoint && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-ink)]">
                <Trophy
                  className="h-3 w-3 text-[var(--color-accent)]"
                  aria-hidden="true"
                />
                Checkpoint
              </span>
            )}
          </div>

          <h4
            className={`mt-2 text-sm font-semibold leading-snug sm:text-[15px] ${
              isLocked ? "text-[var(--color-muted)]" : "text-[var(--color-ink)]"
            }`}
          >
            {node.title}
          </h4>

          {node.summaryHint && !isLocked && (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--color-muted)]">
              {node.summaryHint}
            </p>
          )}

          {isLocked ? (
            <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-[var(--color-muted)]">
              <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{lockedReasonText(node, prereqInfo)}</span>
            </p>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-muted)]">
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {estimatedMinutes(node)}
              </span>
              <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                <Zap className="h-3 w-3 text-[var(--color-accent)]" aria-hidden="true" />
                +{node.xpReward} XP
              </span>
            </div>
          )}

          {selected && prereqInfo && prereqInfo.titles.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--color-border)] pt-2 xl:hidden">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-muted)]">
                Prereqs:
              </span>
              {prereqInfo.titles.map((title) => {
                const missing = prereqInfo.incompleteTitles.includes(title);
                return (
                  <span
                    key={title}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] ${
                      missing
                        ? "border-[var(--color-border)] bg-[var(--color-panel-subtle)] text-[var(--color-muted)]"
                        : "border-[color-mix(in_srgb,var(--color-success)_30%,var(--color-border))] bg-[color-mix(in_srgb,var(--color-success)_8%,var(--color-panel))] text-[var(--color-success)]"
                    }`}
                  >
                    {missing ? (
                      <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                    ) : (
                      <Check className="h-2.5 w-2.5" aria-hidden="true" />
                    )}
                    {title}
                  </span>
                );
              })}
            </div>
          )}
        </button>

        {/* Right-side Action */}
        {!isLocked && (
          <div className="flex shrink-0 items-center sm:pl-3">
            {recommended ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect();
                  onStart();
                }}
                className="btn-tactile btn-tactile-primary inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold sm:w-auto"
              >
                {ctaLabel}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : isRepair ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect();
                  onStart();
                }}
                className="btn-tactile btn-tactile-secondary inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border-[color-mix(in_srgb,var(--color-warning)_45%,var(--color-border))] px-4 py-2 text-xs font-semibold text-[var(--color-warning)] sm:w-auto"
              >
                <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Repair
              </button>
            ) : isMastered ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect();
                  onStart();
                }}
                className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[color-mix(in_srgb,var(--color-success)_35%,var(--color-border))] bg-[var(--color-panel)] px-3.5 py-2 text-xs font-semibold text-[var(--color-success)] transition-colors hover:bg-[var(--color-hover)] sm:w-auto"
              >
                Review
              </button>
            ) : (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect();
                  onStart();
                }}
                className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hover)] sm:w-auto"
              >
                {ctaLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface DetailPanelProps {
  node: PathNodeViewModel;
  recommended: boolean;
  prereqInfo?: PrereqInfo;
  ctaLabel: string;
  onStart: () => void;
}

function DetailPanel({
  node,
  recommended,
  prereqInfo,
  ctaLabel,
  onStart,
}: DetailPanelProps) {
  const isLocked = node.state === "locked";
  const isRepair = node.state === "needs_review";
  const isMastered = node.state === "mastered";

  return (
    <div className="space-y-4">
      <div>
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-muted)]">
          Section {node.sectionIndex + 1} · {node.sectionLabel}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className={getBadgeClasses(node.state, recommended)}>
            {stateLabel(node, recommended)}
          </span>
          {node.isCheckpoint && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-ink)]">
              <Trophy
                className="h-3 w-3 text-[var(--color-accent)]"
                aria-hidden="true"
              />
              Checkpoint
            </span>
          )}
        </div>
        <h4 className="mt-2.5 text-base font-semibold leading-snug text-[var(--color-ink)]">
          {node.title}
        </h4>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-muted)]">
          {node.summaryHint ||
            (isLocked
              ? "Complete the prerequisite step above to open this concept."
              : "Focused study step with check-in questions.")}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 border-y border-[var(--color-border)] py-3">
        <div>
          <p className="text-[10px] font-medium text-[var(--color-muted)]">
            Est. time
          </p>
          <p className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--color-ink)]">
            {estimatedMinutes(node)}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-medium text-[var(--color-muted)]">
            Reward
          </p>
          <p className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--color-accent)]">
            +{node.xpReward} XP
          </p>
        </div>
      </div>

      {prereqInfo && prereqInfo.titles.length > 0 && (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--color-muted)]">
            Prerequisites
          </p>
          <ul className="mt-1.5 space-y-1">
            {prereqInfo.titles.map((title) => {
              const missing = prereqInfo.incompleteTitles.includes(title);
              return (
                <li
                  key={title}
                  className="flex items-center gap-1.5 text-xs text-[var(--color-ink)]"
                >
                  {missing ? (
                    <Lock
                      className="h-3 w-3 shrink-0 text-[var(--color-muted)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Check
                      className="h-3 w-3 shrink-0 text-[var(--color-success)]"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`truncate ${
                      missing ? "text-[var(--color-muted)]" : ""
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
        <button
          type="button"
          onClick={onStart}
          className={`btn-tactile inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold ${
            recommended
              ? "btn-tactile-primary"
              : isRepair
                ? "btn-tactile-secondary text-[var(--color-warning)]"
                : "btn-tactile-secondary"
          }`}
        >
          {isRepair ? (
            <>
              <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Repair (+{node.xpReward} XP)
            </>
          ) : isMastered ? (
            <>Review concept</>
          ) : (
            <>
              {ctaLabel} (+{node.xpReward} XP)
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </>
          )}
        </button>
      ) : (
        <div className="rounded-xl bg-[var(--color-panel-subtle)] px-3 py-2.5 text-xs text-[var(--color-muted)]">
          {lockedReasonText(node, prereqInfo)}
        </div>
      )}
    </div>
  );
}

function getMarkerClasses(
  state: PathNodeViewModel["state"],
  recommended: boolean
): string {
  switch (state) {
    case "mastered":
      return "border-[var(--color-success)] bg-[var(--color-success-soft)] text-[var(--color-success)]";
    case "needs_review":
      return "border-[var(--color-warning)] bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--color-panel))] text-[var(--color-warning)]";
    case "locked":
      return "border-[var(--color-border-strong)] bg-[var(--color-panel-subtle)] text-[var(--color-muted)]";
    case "active":
    default:
      if (recommended) {
        return "border-[var(--color-accent)] bg-[var(--color-accent-button)] text-[var(--color-accent-foreground)] shadow-sm";
      }
      return "border-[color-mix(in_srgb,var(--color-accent)_55%,var(--color-border))] bg-[var(--color-panel)] text-[var(--color-accent)]";
  }
}

function getMarkerIcon(node: PathNodeViewModel, recommended: boolean) {
  const cls = "h-3.5 w-3.5";
  switch (node.state) {
    case "mastered":
      return <Check className={cls} strokeWidth={2.75} aria-hidden="true" />;
    case "locked":
      return <Lock className={cls} aria-hidden="true" />;
    case "needs_review":
      return <RefreshCcw className={cls} aria-hidden="true" />;
    case "active":
    default:
      if (node.isCheckpoint) {
        return <Trophy className={cls} aria-hidden="true" />;
      }
      return (
        <Play
          className={cls}
          fill={recommended ? "currentColor" : "none"}
          aria-hidden="true"
        />
      );
  }
}

function getBadgeClasses(
  state: PathNodeViewModel["state"],
  recommended: boolean
): string {
  const base =
    "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide";
  switch (state) {
    case "mastered":
      return `${base} bg-[color-mix(in_srgb,var(--color-success)_14%,var(--color-panel))] text-[var(--color-success)]`;
    case "needs_review":
      return `${base} bg-[color-mix(in_srgb,var(--color-warning)_14%,var(--color-panel))] text-[var(--color-warning)]`;
    case "locked":
      return `${base} bg-[var(--color-panel-subtle)] text-[var(--color-muted)]`;
    case "active":
    default:
      if (recommended) {
        return `${base} bg-[var(--color-accent-soft)] text-[var(--color-accent)]`;
      }
      return `${base} bg-[var(--color-panel-subtle)] text-[var(--color-ink)]`;
  }
}
