import type { GraphEdge, GraphNode } from "../../types/graph";
import type { PathNodeState, PathNodeViewModel } from "../../types/gamification";

export interface StudyPathSection {
  index: number;
  label: string;
  nodes: PathNodeViewModel[];
}

export interface StudyPathModel {
  sections: StudyPathSection[];
  activeNodeId: string | null;
}

export interface BuildStudyPathOptions {
  sectionLabels?: ReadonlyMap<number, string>;
  /** Node IDs that are due for review / "rusty" (e.g. SRS due). */
  dueNodeIds?: ReadonlySet<string>;
  /** Alias for dueNodeIds. */
  needsReviewNodeIds?: ReadonlySet<string>;
}

const DEFAULT_SECTION_LABELS = [
  "Core Foundations",
  "Systems & Engineering",
  "Applied & Electives",
  "Advanced & Special Topics",
];

function getSectionLabel(
  index: number,
  sectionLabels?: ReadonlyMap<number, string>
): string {
  return (
    sectionLabels?.get(index) ??
    DEFAULT_SECTION_LABELS[index] ??
    `Section ${index + 1}`
  );
}

function topoRanks(nodes: GraphNode[], edges: GraphEdge[]): Map<string, number> {
  const nodeIds = new Set(nodes.map((n) => n.id));
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const node of nodes) {
    inDegree.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const edge of edges) {
    if (!nodeIds.has(edge.source_id) || !nodeIds.has(edge.target_id)) continue;
    if (edge.source_id === edge.target_id) continue;
    outgoing.get(edge.source_id)?.push(edge.target_id);
    inDegree.set(edge.target_id, (inDegree.get(edge.target_id) ?? 0) + 1);
  }

  // Kahn's algorithm with stable tie-break (layer_index, title).
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ready: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) ready.push(id);
  }
  const sortReady = () => {
    ready.sort((a, b) => {
      const na = byId.get(a);
      const nb = byId.get(b);
      const la = na?.layer_index ?? 0;
      const lb = nb?.layer_index ?? 0;
      if (la !== lb) return la - lb;
      return (na?.title ?? "").localeCompare(nb?.title ?? "");
    });
  };
  sortReady();

  const rank = new Map<string, number>();
  let nextRank = 0;
  while (ready.length > 0) {
    const id = ready.shift()!;
    if (rank.has(id)) continue;
    rank.set(id, nextRank++);
    const neighbors = outgoing.get(id) ?? [];
    for (const neighbor of neighbors) {
      const nextDeg = (inDegree.get(neighbor) ?? 1) - 1;
      inDegree.set(neighbor, nextDeg);
      if (nextDeg === 0) {
        ready.push(neighbor);
        sortReady();
      }
    }
  }

  // Cycle fallback: append any unranked nodes deterministically.
  if (rank.size < nodes.length) {
    const remaining = nodes
      .filter((n) => !rank.has(n.id))
      .sort((a, b) => a.layer_index - b.layer_index || a.title.localeCompare(b.title));
    for (const node of remaining) {
      rank.set(node.id, nextRank++);
    }
  }

  return rank;
}

function computePrereqs(
  nodes: GraphNode[],
  edges: GraphEdge[]
): {
  prereqCount: Map<string, number>;
  unlockedPrereqCount: Map<string, number>;
} {
  const nodeIds = new Set(nodes.map((n) => n.id));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const prereqCount = new Map<string, number>();
  const unlockedPrereqCount = new Map<string, number>();
  for (const node of nodes) {
    prereqCount.set(node.id, 0);
    unlockedPrereqCount.set(node.id, 0);
  }
  for (const edge of edges) {
    if (!nodeIds.has(edge.source_id) || !nodeIds.has(edge.target_id)) continue;
    prereqCount.set(edge.target_id, (prereqCount.get(edge.target_id) ?? 0) + 1);
    const source = byId.get(edge.source_id);
    if (source?.status === "mastered") {
      unlockedPrereqCount.set(
        edge.target_id,
        (unlockedPrereqCount.get(edge.target_id) ?? 0) + 1
      );
    }
  }
  return { prereqCount, unlockedPrereqCount };
}

export function buildStudyPath(
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: BuildStudyPathOptions = {}
): StudyPathModel {
  const { sectionLabels } = options;
  const dueNodeIds = options.dueNodeIds ?? options.needsReviewNodeIds;

  const rank = topoRanks(nodes, edges);
  const { prereqCount, unlockedPrereqCount } = computePrereqs(nodes, edges);

  const sorted = [...nodes].sort((a, b) => {
    if (a.layer_index !== b.layer_index) return a.layer_index - b.layer_index;
    const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return a.title.localeCompare(b.title);
  });

  // Determine the single active (next recommended) node: prefer in_progress,
  // then first unlocked non-mastered node in path order that is not due/needs-review.
  const candidates = sorted.filter((node) => {
    const isDue = dueNodeIds?.has(node.id) ?? false;
    const isMastered = node.status === "mastered";
    const isLocked = node.status === "locked";
    return !isLocked && !isDue && !isMastered;
  });
  const activeNodeId: string | null =
    candidates.find((node) => node.status === "in_progress")?.id ??
    candidates[0]?.id ??
    null;

  // Group by section (layer_index), preserving path order.
  const sectionMap = new Map<number, GraphNode[]>();
  for (const node of sorted) {
    const idx = node.layer_index;
    const list = sectionMap.get(idx);
    if (list) list.push(node);
    else sectionMap.set(idx, [node]);
  }

  const sectionIndices = Array.from(sectionMap.keys()).sort((a, b) => a - b);
  const sections: StudyPathSection[] = sectionIndices.map((index) => {
    const sectionNodes = sectionMap.get(index) ?? [];
    const label = getSectionLabel(index, sectionLabels);
    const lastNodeId =
      sectionNodes.length > 1 ? sectionNodes[sectionNodes.length - 1].id : null;

    const nodesVm: PathNodeViewModel[] = sectionNodes.map((node) => {
      const isDue = dueNodeIds?.has(node.id) ?? false;
      const prereqs = prereqCount.get(node.id) ?? 0;
      const unlockedPrereqs = unlockedPrereqCount.get(node.id) ?? 0;
      const isCheckpoint = lastNodeId !== null && node.id === lastNodeId;

      let state: PathNodeState;
      if (node.status === "locked") {
        state = "locked";
      } else if (node.status === "mastered" && isDue) {
        state = "needs_review";
      } else if (node.status === "mastered") {
        state = "mastered";
      } else if (isDue) {
        // Unlocked/in-progress but flagged as due review.
        state = "needs_review";
      } else if (node.id === activeNodeId) {
        state = "active";
      } else {
        // Unlocked, not mastered, not due, not the recommended next node.
        // Keep as 'active' (available/actionable) in the limited state enum;
        // the UI shows the pulsing START CTA only for activeNodeId.
        state = "active";
      }

      // Boss checkpoint visual: keep the actual state but mark checkpoint.
      // The component will render boss styling when isCheckpoint is true.
      // (State can remain mastered/active/locked/needs_review.)
      // If it's a checkpoint and locked, that's fine. If mastered, fine.

      const xpReward = isCheckpoint ? 50 : isDue ? 15 : 20;

      return {
        id: node.id,
        title: node.title,
        summaryHint: node.summary_hint,
        sectionIndex: index,
        sectionLabel: label,
        state,
        prereqCount: prereqs,
        unlockedPrereqCount: unlockedPrereqs,
        isCheckpoint,
        xpReward,
      };
    });

    return { index, label, nodes: nodesVm };
  });

  return { sections, activeNodeId };
}

/** A small helper for components that want to know which node is the recommended START. */
export function isRecommendedStartNode(
  node: PathNodeViewModel,
  activeNodeId: string | null
): boolean {
  return node.state === "active" && node.id === activeNodeId;
}


