import type { DashboardSnapshot } from "./repositories/dashboardRepo";
import type { DueFlashcard } from "./repositories/flashcardRepo";
import type {
  CurriculumTree,
  CurriculumTreeEdge,
  CurriculumTreeNode,
  GraphEdge,
  GraphNode,
  LessonPage,
  Workspace,
} from "../types/domain";
import { computeSugiyamaLayout } from "../engine/sugiyamaLayout";

const NOW = Date.now();
const HOUR = 3_600_000;

export const PREVIEW_WORKSPACE_ID = "preview-ws-marine-law";
export const PREVIEW_QUANT_WORKSPACE_ID = "preview-ws-quant";

export const PREVIEW_WORKSPACES: Workspace[] = [
  {
    id: PREVIEW_WORKSPACE_ID,
    title: "Marine Law",
    root_domain: "Marine Transportation",
    layout_mode: "auto",
    archived_at: null,
    pinned_at: NOW - 2 * HOUR,
    created_at: NOW - 7 * 24 * HOUR,
    updated_at: NOW - 1 * HOUR,
  },
  {
    id: PREVIEW_QUANT_WORKSPACE_ID,
    title: "Quantitative Methods",
    root_domain: "Statistics",
    layout_mode: "auto",
    archived_at: null,
    pinned_at: null,
    created_at: NOW - 5 * 24 * HOUR,
    updated_at: NOW - 12 * HOUR,
  },
];

function makePreviewNode(
  workspaceId: string,
  partial: Pick<
    GraphNode,
    "id" | "title" | "summary_hint" | "status" | "layer_index" | "mastery_score" | "in_degree_unmastered"
  >
): GraphNode {
  return {
    workspace_id: workspaceId,
    pos_x: 0,
    pos_y: 0,
    is_hydrated: 1,
    lesson_markdown: `# ${partial.title}\n\n${partial.summary_hint}\n\n## Key takeaways\n- Core principles and definitions for **${partial.title}**.\n- Practical application in real-world scenarios.\n\n## Quick check\nUse the quiz or flashcards below to reinforce retention.`,
    mermaid_diagram: null,
    source_citations: null,
    updated_at: NOW - 3 * HOUR,
    archived_at: null,
    ...partial,
  };
}

function layoutPreviewGraph(
  nodes: GraphNode[],
  edges: GraphEdge[]
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const laidOutNodes = computeSugiyamaLayout(nodes, edges);
  const posById = new Map(laidOutNodes.map((n) => [n.id, n]));
  return {
    nodes: nodes.map((node) => {
      const laidOut = posById.get(node.id);
      return laidOut
        ? { ...node, pos_x: laidOut.pos_x, pos_y: laidOut.pos_y }
        : node;
    }),
    edges,
  };
}

const MARINE_RAW_NODES: GraphNode[] = [
  makePreviewNode(PREVIEW_WORKSPACE_ID, {
    id: "preview-n1",
    title: "Admiralty Law Basics",
    summary_hint: "Jurisdiction, maritime liens, and foundational international conventions.",
    status: "mastered",
    layer_index: 0,
    mastery_score: 0.9,
    in_degree_unmastered: 0,
  }),
  makePreviewNode(PREVIEW_WORKSPACE_ID, {
    id: "preview-n2",
    title: "UNCLOS Maritime Zones",
    summary_hint: "Territorial sea, contiguous zone, EEZ, and high seas rights.",
    status: "mastered",
    layer_index: 0,
    mastery_score: 0.86,
    in_degree_unmastered: 0,
  }),
  makePreviewNode(PREVIEW_WORKSPACE_ID, {
    id: "preview-n3",
    title: "Vessel Registration",
    summary_hint: "Flag state duties, open vs. closed registries, and bareboat chartering.",
    status: "in_progress",
    layer_index: 1,
    mastery_score: 0.4,
    in_degree_unmastered: 0,
  }),
  makePreviewNode(PREVIEW_WORKSPACE_ID, {
    id: "preview-n4",
    title: "International Maritime Organization",
    summary_hint: "SOLAS, MARPOL, and STCW treaty-making structure and committees.",
    status: "unlocked",
    layer_index: 1,
    mastery_score: 0,
    in_degree_unmastered: 0,
  }),
  makePreviewNode(PREVIEW_WORKSPACE_ID, {
    id: "preview-n5",
    title: "Maritime Safety Standards",
    summary_hint: "ISM Code safety management systems and vessel inspection readiness.",
    status: "locked",
    layer_index: 2,
    mastery_score: 0,
    in_degree_unmastered: 1,
  }),
  makePreviewNode(PREVIEW_WORKSPACE_ID, {
    id: "preview-n6",
    title: "Port State Control",
    summary_hint: "Memoranda of Understanding, detention grounds, and compliance audits.",
    status: "locked",
    layer_index: 2,
    mastery_score: 0,
    in_degree_unmastered: 1,
  }),
];

const MARINE_EDGES: GraphEdge[] = [
  { workspace_id: PREVIEW_WORKSPACE_ID, source_id: "preview-n1", target_id: "preview-n3" },
  { workspace_id: PREVIEW_WORKSPACE_ID, source_id: "preview-n2", target_id: "preview-n4" },
  { workspace_id: PREVIEW_WORKSPACE_ID, source_id: "preview-n3", target_id: "preview-n5" },
  { workspace_id: PREVIEW_WORKSPACE_ID, source_id: "preview-n4", target_id: "preview-n6" },
];

const QUANT_RAW_NODES: GraphNode[] = [
  makePreviewNode(PREVIEW_QUANT_WORKSPACE_ID, {
    id: "preview-q0",
    title: "Probability Distributions",
    summary_hint: "Normal, binomial, and sampling distributions of sample means.",
    status: "mastered",
    layer_index: 0,
    mastery_score: 0.92,
    in_degree_unmastered: 0,
  }),
  makePreviewNode(PREVIEW_QUANT_WORKSPACE_ID, {
    id: "preview-q1",
    title: "Hypothesis Testing",
    summary_hint: "Evaluate statistical significance, p-values, and Type I / II errors.",
    status: "unlocked",
    layer_index: 1,
    mastery_score: 0,
    in_degree_unmastered: 0,
  }),
  makePreviewNode(PREVIEW_QUANT_WORKSPACE_ID, {
    id: "preview-q2",
    title: "Confidence Intervals",
    summary_hint: "Margin of error, t-intervals, and interpreting interval bounds.",
    status: "unlocked",
    layer_index: 1,
    mastery_score: 0,
    in_degree_unmastered: 0,
  }),
  makePreviewNode(PREVIEW_QUANT_WORKSPACE_ID, {
    id: "preview-q3",
    title: "Linear Regression",
    summary_hint: "Ordinary least squares, R-squared, and residual diagnostics.",
    status: "locked",
    layer_index: 2,
    mastery_score: 0,
    in_degree_unmastered: 2,
  }),
];

const QUANT_EDGES: GraphEdge[] = [
  { workspace_id: PREVIEW_QUANT_WORKSPACE_ID, source_id: "preview-q0", target_id: "preview-q1" },
  { workspace_id: PREVIEW_QUANT_WORKSPACE_ID, source_id: "preview-q0", target_id: "preview-q2" },
  { workspace_id: PREVIEW_QUANT_WORKSPACE_ID, source_id: "preview-q1", target_id: "preview-q3" },
  { workspace_id: PREVIEW_QUANT_WORKSPACE_ID, source_id: "preview-q2", target_id: "preview-q3" },
];

const MARINE_GRAPH = layoutPreviewGraph(MARINE_RAW_NODES, MARINE_EDGES);
const QUANT_GRAPH = layoutPreviewGraph(QUANT_RAW_NODES, QUANT_EDGES);

export const PREVIEW_NODES: GraphNode[] = MARINE_GRAPH.nodes;
export const PREVIEW_EDGES: GraphEdge[] = MARINE_GRAPH.edges;

export const PREVIEW_DUE_CARDS: DueFlashcard[] = [
  {
    id: "preview-fc-1",
    node_id: "preview-n1",
    node_title: "Admiralty Law Basics",
    front: "What distinguishes an action in rem from an action in personam in admiralty law?",
    back: "An action in rem is brought directly against the vessel or maritime property itself to enforce a maritime lien, whereas an action in personam is against a named person or entity.",
    ease_factor: 2.5,
    interval_days: 3,
    repetitions: 1,
    next_review_at: NOW - 2 * HOUR,
  },
  {
    id: "preview-fc-2",
    node_id: "preview-n2",
    node_title: "UNCLOS Maritime Zones",
    front: "What is the maximum breadth of the Exclusive Economic Zone (EEZ) under UNCLOS?",
    back: "Up to 200 nautical miles from the territorial sea baselines, giving the coastal state sovereign rights over natural resources.",
    ease_factor: 2.5,
    interval_days: 4,
    repetitions: 2,
    next_review_at: NOW - HOUR,
  },
];

export function getPreviewGraphForWorkspace(
  workspaceId: string
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  if (workspaceId === PREVIEW_QUANT_WORKSPACE_ID) return QUANT_GRAPH;
  return MARINE_GRAPH;
}

export const PREVIEW_DASHBOARD_SNAPSHOT: DashboardSnapshot = {
  totals: {
    workspaceCount: 2,
    curriculumCount: 1,
    nodeCount: 10,
    masteredCount: 3,
    inProgressCount: 1,
    unlockedCount: 3,
    lockedCount: 3,
    flashcardCount: 28,
    dueFlashcardCount: 2,
    overdueFlashcardCount: 1,
    dueTodayFlashcardCount: 1,
    quizCount: 4,
    averageQuizScore: 85,
  },
  workspaces: [
    {
      id: PREVIEW_WORKSPACE_ID,
      title: "Marine Law",
      root_domain: "Marine Transportation",
      updated_at: NOW - HOUR,
      nodeCount: 6,
      masteredCount: 2,
      inProgressCount: 1,
      unlockedCount: 1,
      dueFlashcardCount: 2,
    },
    {
      id: PREVIEW_QUANT_WORKSPACE_ID,
      title: "Quantitative Methods",
      root_domain: "Statistics",
      updated_at: NOW - 12 * HOUR,
      nodeCount: 4,
      masteredCount: 1,
      inProgressCount: 0,
      unlockedCount: 2,
      dueFlashcardCount: 0,
    },
  ],
  curriculums: [
    {
      id: "preview-curr-1",
      title: "Fourth Year First Semester",
      subject_count: 6,
      linked_count: 2,
      nodeCount: 10,
      masteredCount: 3,
      updated_at: NOW - 6 * HOUR,
    },
  ],
  upNextConcepts: [
    {
      id: "preview-n3",
      workspace_id: PREVIEW_WORKSPACE_ID,
      workspace_title: "Marine Law",
      title: "Vessel Registration",
      summary_hint: "Flag state duties, open vs. closed registries, and bareboat chartering.",
      status: "in_progress",
      updated_at: NOW - 3 * HOUR,
    },
    {
      id: "preview-n4",
      workspace_id: PREVIEW_WORKSPACE_ID,
      workspace_title: "Marine Law",
      title: "International Maritime Organization",
      summary_hint: "SOLAS, MARPOL, and STCW treaty-making structure and committees.",
      status: "unlocked",
      updated_at: NOW - 24 * HOUR,
    },
    {
      id: "preview-q1",
      workspace_id: PREVIEW_QUANT_WORKSPACE_ID,
      workspace_title: "Quantitative Methods",
      title: "Hypothesis Testing",
      summary_hint: "Evaluate statistical significance, p-values, and Type I / II errors.",
      status: "unlocked",
      updated_at: NOW - 18 * HOUR,
    },
  ],
    recentQuizzes: [
    {
      node_id: "preview-n1",
      workspace_id: PREVIEW_WORKSPACE_ID,
      workspace_title: "Marine Law",
      node_title: "Admiralty Law Basics",
      score: 0.85,
      best_score: 0.85,
      attempt_count: 1,
      updated_at: NOW - 3 * 24 * HOUR,
    },
  ],
};

export const PREVIEW_CURRICULUM_TREE_ID = "preview-curr-1";

export const PREVIEW_CURRICULUM_TREE: CurriculumTree = {
  id: PREVIEW_CURRICULUM_TREE_ID,
  title: "Fourth Year First Semester",
  layout_mode: "auto",
  created_at: NOW - 10 * 24 * HOUR,
  updated_at: NOW - 6 * HOUR,
  archived_at: null,
  pinned_at: NOW - 6 * HOUR,
};

export const PREVIEW_CURRICULUM_NODES: CurriculumTreeNode[] = [
  {
    id: "preview-cn-1",
    tree_id: PREVIEW_CURRICULUM_TREE_ID,
    workspace_id: PREVIEW_WORKSPACE_ID,
    title: "Marine Law",
    summary_hint: "Admiralty law, UNCLOS zones, vessel registration, and IMO conventions.",
    group_title: "Core Foundations",
    layer_index: 0,
    pos_x: 120,
    pos_y: 60,
  },
  {
    id: "preview-cn-2",
    tree_id: PREVIEW_CURRICULUM_TREE_ID,
    workspace_id: PREVIEW_QUANT_WORKSPACE_ID,
    title: "Quantitative Methods",
    summary_hint: "Probability distributions, hypothesis testing, and regression analysis.",
    group_title: "Core Foundations",
    layer_index: 0,
    pos_x: 480,
    pos_y: 60,
  },
  {
    id: "preview-cn-3",
    tree_id: PREVIEW_CURRICULUM_TREE_ID,
    workspace_id: null,
    title: "Maritime Safety & Port Control",
    summary_hint: "ISM Code compliance, SOLAS inspections, and port state detention rules.",
    group_title: "Systems & Engineering",
    layer_index: 1,
    pos_x: 120,
    pos_y: 280,
  },
  {
    id: "preview-cn-4",
    tree_id: PREVIEW_CURRICULUM_TREE_ID,
    workspace_id: null,
    title: "Operations Research",
    summary_hint: "Linear programming, queuing theory, and fleet routing optimization.",
    group_title: "Systems & Engineering",
    layer_index: 1,
    pos_x: 480,
    pos_y: 280,
  },
];

export const PREVIEW_CURRICULUM_EDGES: CurriculumTreeEdge[] = [
  { tree_id: PREVIEW_CURRICULUM_TREE_ID, source_id: "preview-cn-1", target_id: "preview-cn-3" },
  { tree_id: PREVIEW_CURRICULUM_TREE_ID, source_id: "preview-cn-2", target_id: "preview-cn-4" },
];

function buildPreviewLessonPages(node: GraphNode): LessonPage[] {
  return [
    {
      node_id: node.id,
      page_index: 0,
      title: "Core overview",
      markdown: `# ${node.title}\n\n${node.summary_hint}\n\n## Why it matters\nUnderstanding **${node.title}** builds the foundation for downstream concepts and exam scenarios.`,
      mermaid_diagram: null,
      created_at: NOW - 3 * HOUR,
    },
    {
      node_id: node.id,
      page_index: 1,
      title: "Key principles",
      markdown: `## Key principles\n\n- **Definitions:** Core terminology and legal or analytical boundaries.\n- **Structure:** How stakeholders, standards, or variables interact.\n- **Common pitfall:** Watch for edge cases where default rules do not apply.`,
      mermaid_diagram: null,
      created_at: NOW - 2 * HOUR,
    },
    {
      node_id: node.id,
      page_index: 2,
      title: "Applied check",
      markdown: `## Applied check\n\nBefore moving on, summarize **${node.title}** in one sentence in your own words, then try the **Quiz** or **Flashcards** below to lock it in.`,
      mermaid_diagram: null,
      created_at: NOW - HOUR,
    },
  ];
}

export const PREVIEW_LESSON_PAGES: Map<string, LessonPage[]> = new Map(
  [...MARINE_GRAPH.nodes, ...QUANT_GRAPH.nodes].map((node) => [
    node.id,
    buildPreviewLessonPages(node),
  ])
);

