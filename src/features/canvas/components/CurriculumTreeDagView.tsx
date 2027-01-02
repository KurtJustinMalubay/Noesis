import {
  useEffect,
  useId,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowUpRight,
  FileUp,
  GitBranch,
  LoaderCircle,
  Plus,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ModalShell } from "../../../shared/ui/ModalShell";
import type {
  CanvasLayoutMode,
  CurriculumTree,
  CurriculumTreeEdge,
  CurriculumTreeNode,
  GraphEdge,
  GraphNode,
  Workspace,
} from "../../../types/domain";
import type { CurriculumSourceDocument } from "../../../ai/curriculumService";
import { generateCurriculumTreeDraft } from "../../../ai/curriculumService";
import { ingestLocalFilePath } from "../../../vault/ingestService";
import {
  addCurriculumTreeNode,
  connectCurriculumTreeNodes,
  createCurriculumTree,
  deleteCurriculumTreeNode,
  disconnectCurriculumTreeNodes,
  getCurriculumTreeGraph,
  linkCurriculumTreeWorkspace,
  listArchivedCurriculumTrees,
  listCurriculumTrees,
  restoreCurriculumTreeGraph,
  updateCurriculumTreeLayoutMode,
  updateCurriculumTreeNode,
  updateCurriculumTreeNodePosition,
  updateCurriculumTreeNodePositions,
} from "../../../db/repositories/curriculumTreeRepo";
import type { WorkspaceProgressSummary } from "../../../db/repositories/workspaceRepo";
import { computeSugiyamaLayout } from "../../../engine/sugiyamaLayout";
import { validateAndLayerDag } from "../../../engine/dagTopology";
import type { UserPreferences } from "../../../ai/keyStore";
import { DagCanvas } from "./DagCanvas";
import { StudyPathView } from "./StudyPathView";
import { PathMapToggle, type StudyViewMode } from "./PathMapToggle";
import { FloatingProgressHeader } from "../../../shared/layout/FloatingProgressHeader";

import { PATH_TOP_FADE_MASK, useScrolledPast } from "../../../hooks/useScrolledPast";
import { GenerationStatus } from "../../../shared/ui/GenerationStatus";
import { summarizeCurriculumProgress } from "../../../utils/curriculumProgress";
import { getCurriculumSectionLabels } from "../../../utils/curriculumSections";

interface CurriculumTreeDagViewProps {
  isActive: boolean;
  workspaces: Workspace[];
  archivedWorkspaces: Workspace[];
  workspaceProgress: Record<string, WorkspaceProgressSummary>;
  workspaceDeletionRevision: number;
  trees: CurriculumTree[];
  onTreesChange: Dispatch<SetStateAction<CurriculumTree[]>>;
  onArchivedTreesChange: Dispatch<SetStateAction<CurriculumTree[]>>;
  selectedTreeId: string | null;
  onSelectTree: Dispatch<SetStateAction<string | null>>;
  isCreatingTree: boolean;
  onSetCreatingTree: Dispatch<SetStateAction<boolean>>;
  isNativeFullscreen: boolean;
  showDots: boolean;
  edgeRouting: UserPreferences["edgeRouting"];
  nodeDensity: UserPreferences["nodeDensity"];
  onSelectWorkspace: (workspaceId: string) => Promise<void>;
  onRestoreWorkspace: (workspaceId: string) => Promise<void>;
  onDeletedWorkspaces: (workspaceIds: string[]) => Promise<void>;
  onCreateWorkspaceForNode: (node: CurriculumTreeNode) => void;
  onToast: (message: string) => void;
}

interface CurriculumGraphSnapshot {
  treeId: string;
  nodes: CurriculumTreeNode[];
  edges: CurriculumTreeEdge[];
  layoutMode: CanvasLayoutMode;
}

function copySnapshot(
  tree: CurriculumTree,
  nodes: CurriculumTreeNode[],
  edges: CurriculumTreeEdge[]
): CurriculumGraphSnapshot {
  return {
    treeId: tree.id,
    nodes: nodes.map((node) => ({ ...node })),
    edges: edges.map((edge) => ({ ...edge })),
    layoutMode: tree.layout_mode,
  };
}

function normalizeSubjectTitle(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findArchivedWorkspaceMatch(
  curriculumNode: CurriculumTreeNode | undefined,
  archivedWorkspaces: Workspace[]
): Workspace | undefined {
  if (!curriculumNode) return undefined;
  if (curriculumNode.workspace_id) {
    const byId = archivedWorkspaces.find(
      (item) => item.id === curriculumNode.workspace_id
    );
    if (byId) return byId;
  }
  const target = normalizeSubjectTitle(curriculumNode.title);
  if (!target) return undefined;
  return (
    archivedWorkspaces.find(
      (item) => normalizeSubjectTitle(item.title) === target
    ) ??
    archivedWorkspaces.find((item) => {
      const candidate = normalizeSubjectTitle(item.title);
      return (
        candidate.length >= 4 &&
        target.length >= 4 &&
        (candidate.includes(target) || target.includes(candidate))
      );
    })
  );
}

export function CurriculumTreeDagView({
  isActive,
  workspaces,
  archivedWorkspaces,
  workspaceProgress,
  workspaceDeletionRevision,
  trees,
  onTreesChange,
  onArchivedTreesChange,
  selectedTreeId,
  onSelectTree,
  isCreatingTree,
  onSetCreatingTree,
  isNativeFullscreen,
  showDots,
  edgeRouting,
  nodeDensity,
  onSelectWorkspace,
  onRestoreWorkspace,
  onCreateWorkspaceForNode,
  onToast,
}: CurriculumTreeDagViewProps) {
  const [nodes, setNodes] = useState<CurriculumTreeNode[]>([]);
  const [edges, setEdges] = useState<CurriculumTreeEdge[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [learnViewMode, setLearnViewMode] = useState<StudyViewMode>(() => {
    try {
      const saved = window.localStorage.getItem("noesis.learnViewMode");
      if (saved === "path" || saved === "map") return saved;
    } catch {
      // ignore storage errors
    }
    return "path";
  });
  const handleLearnViewModeChange = (mode: StudyViewMode) => {
    setLearnViewMode(mode);
    try {
      window.localStorage.setItem("noesis.learnViewMode", mode);
    } catch {
      // ignore storage errors
    }
  };
  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationPhase, setGenerationPhase] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [treePrompt, setTreePrompt] = useState("");
  const [sourceDocument, setSourceDocument] =
    useState<CurriculumSourceDocument | null>(null);
  const [workspaceToLink, setWorkspaceToLink] = useState("");
  const [pathActionNodeId, setPathActionNodeId] = useState<string | null>(null);
  const pathActionTitleId = useId();
  const pathActionDescId = useId();
  const [restoringWorkspaceId, setRestoringWorkspaceId] = useState<string | null>(
    null
  );
  const [undoStack, setUndoStack] = useState<CurriculumGraphSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<CurriculumGraphSnapshot[]>([]);

  const selectedTree =
    trees.find((tree) => tree.id === selectedTreeId) ?? null;
  const {
    isScrolledPast: isLearnPathScrolled,
    onScroll: handleLearnPathScroll,
  } = useScrolledPast(8, selectedTree?.id ?? null);
  const pathActionNode =
    nodes.find((node) => node.id === pathActionNodeId) ?? null;
  const linkedWorkspaceIds = useMemo(
    () => new Set(nodes.flatMap((node) => node.workspace_id ?? [])),
    [nodes]
  );
  const mapProgress = useMemo(
    () => summarizeCurriculumProgress(linkedWorkspaceIds, workspaceProgress),
    [linkedWorkspaceIds, workspaceProgress]
  );
  const linkableWorkspaces = workspaces.filter(
    (workspace) => !linkedWorkspaceIds.has(workspace.id)
  );

  const graphEdges = useMemo<GraphEdge[]>(
    () =>
      edges.map((edge) => ({
        workspace_id: edge.tree_id,
        source_id: edge.source_id,
        target_id: edge.target_id,
      })),
    [edges]
  );
  const curriculumTopology = useMemo(
    () =>
      validateAndLayerDag(
        selectedTree?.id ?? "curriculum-tree",
        nodes.map((node) => ({
          id: node.id,
          title: node.title,
          summary_hint: node.summary_hint,
        })),
        edges.map((edge) => ({
          source_id: edge.source_id,
          target_id: edge.target_id,
        }))
      ),
    [edges, nodes, selectedTree?.id]
  );
  const graphNodes = useMemo<GraphNode[]>(() => {
    if (!isActive || !selectedTree) return [];
    const prerequisiteCounts = new Map<string, number>();
    for (const edge of edges) {
      prerequisiteCounts.set(
        edge.target_id,
        (prerequisiteCounts.get(edge.target_id) ?? 0) + 1
      );
    }
    const baseNodes = nodes.map((node) => {
      const linkedSummary = node.workspace_id
        ? workspaceProgress[node.workspace_id]
        : undefined;
      const prereqCount = prerequisiteCounts.get(node.id) ?? 0;
      const derivedStatus: GraphNode["status"] =
        linkedSummary &&
        linkedSummary.nodeCount > 0 &&
        linkedSummary.masteredCount >= linkedSummary.nodeCount
          ? "mastered"
          : node.workspace_id || prereqCount === 0
            ? "in_progress"
            : "locked";
      return {
        id: node.id,
        workspace_id: selectedTree.id,
        title: node.title,
        summary_hint: node.summary_hint,
        status: derivedStatus,
        mastery_score:
          linkedSummary && linkedSummary.nodeCount > 0
            ? linkedSummary.masteredCount / linkedSummary.nodeCount
            : 0,
        in_degree_unmastered: 0,
        layer_index:
          curriculumTopology.layerByNode.get(node.id) ?? node.layer_index,
        pos_x: node.pos_x,
        pos_y: node.pos_y,
        is_hydrated: node.workspace_id ? 1 : 0,
        lesson_markdown: null,
        mermaid_diagram: null,
        source_citations: null,
        updated_at: selectedTree.updated_at,
        archived_at: null,
      };
    });
    return selectedTree.layout_mode === "auto"
      ? computeSugiyamaLayout(baseNodes, graphEdges)
      : baseNodes;
  }, [
    curriculumTopology,
    edges,
    graphEdges,
    isActive,
    nodes,
    selectedTree,
    workspaceProgress,
  ]);
  const sectionLabels = useMemo(
    () => getCurriculumSectionLabels(nodes, curriculumTopology.layerByNode),
    [curriculumTopology, nodes]
  );

  const refreshGraph = async (treeId: string) => {
    const graph = await getCurriculumTreeGraph(treeId);
    if (!graph) throw new Error("This curriculum map no longer exists.");
    setNodes(graph.nodes);
    setEdges(graph.edges);
    onTreesChange((current) =>
      current.map((tree) => (tree.id === treeId ? graph.tree : tree))
    );
  };

  useEffect(() => {
    if (!isActive) return;
    let active = true;
    void Promise.all([listCurriculumTrees(), listArchivedCurriculumTrees()])
      .then(([items, archivedItems]) => {
        if (!active) return;
        onTreesChange(items);
        onArchivedTreesChange(archivedItems);
        onSelectTree(items[0]?.id ?? null);
      })
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : String(cause))
      )
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isActive, onArchivedTreesChange, onSelectTree, onTreesChange]);

  useEffect(() => {
    if (!isActive) return;
    let active = true;
    setSelectedNodeId(null);
    setPathActionNodeId(null);
    setUndoStack([]);
    setRedoStack([]);
    if (!selectedTreeId) {
      setNodes([]);
      setEdges([]);
      return;
    }
    void getCurriculumTreeGraph(selectedTreeId)
      .then((graph) => {
        if (!active) return;
        if (!graph) throw new Error("This curriculum map no longer exists.");
        setNodes(graph.nodes);
        setEdges(graph.edges);
        onTreesChange((current) =>
          current.map((tree) =>
            tree.id === selectedTreeId ? graph.tree : tree
          )
        );
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      });
    return () => {
      active = false;
    };
  }, [isActive, onTreesChange, selectedTreeId, workspaceDeletionRevision]);

  const snapshotGraph = (): CurriculumGraphSnapshot | null =>
    selectedTree ? copySnapshot(selectedTree, nodes, edges) : null;

  const recordUndo = (snapshot: CurriculumGraphSnapshot | null) => {
    if (!snapshot) return;
    setUndoStack((current) => [...current, snapshot].slice(-10));
    setRedoStack([]);
  };

  const mutateGraph = async (action: () => Promise<void>) => {
    if (!selectedTree || isSaving) {
      throw new Error("Wait for the current curriculum map update to finish.");
    }
    const before = snapshotGraph();
    setIsSaving(true);
    setError(null);
    try {
      await action();
      recordUndo(before);
      await refreshGraph(selectedTree.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      throw cause;
    } finally {
      setIsSaving(false);
    }
  };

  const createTree = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isGenerating) return;
    setIsGenerating(true);
    setError(null);
    setGenerationPhase("Mapping out concepts…");
    try {
      const draft = await generateCurriculumTreeDraft(
        treePrompt,
        sourceDocument ?? undefined,
        (phase) => setGenerationPhase(phase)
      );
      const now = Date.now();
      const tree: CurriculumTree = {
        id: crypto.randomUUID(),
        title: draft.title,
        layout_mode: "auto",
        created_at: now,
        updated_at: now,
        archived_at: null,
        pinned_at: null,
      };
      const treeNodes = draft.nodes.map((node) => ({
        ...node,
        tree_id: tree.id,
        workspace_id: null,
        pos_x: 0,
        pos_y: 0,
      }));
      const treeEdges = draft.edges.map((edge) => ({
        ...edge,
        tree_id: tree.id,
      }));
      await createCurriculumTree(tree, treeNodes, treeEdges);
      onTreesChange((current) => [
        tree,
        ...current.filter((item) => item.id !== tree.id),
      ]);
      onSelectTree(tree.id);
      setNodes(treeNodes);
      setEdges(treeEdges);
      onSetCreatingTree(false);
      setTreePrompt("");
      setSourceDocument(null);
      onToast(`Created "${tree.title}" with ${treeNodes.length} subjects.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsGenerating(false);
      setGenerationPhase(null);
    }
  };

  const handlePickSource = async () => {
    try {
      const path = await open({
        multiple: false,
        filters: [{ name: "Course Documents", extensions: ["pdf", "md", "txt"] }],
      });
      if (!path || Array.isArray(path)) return;
      const result = await ingestLocalFilePath(path, null, true);
      if (!result.extractedText?.trim()) {
        throw new Error(
          `No readable text was found in "${result.document.file_name}".`
        );
      }
      setSourceDocument({
        name: result.document.file_name,
        text: result.extractedText,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const addNode = async (input: {
    title: string;
    summary: string;
    x: number;
    y: number;
  }): Promise<string> => {
    if (!selectedTree) throw new Error("Select a curriculum map first.");
    const id = crypto.randomUUID();
    const node: CurriculumTreeNode = {
      id,
      tree_id: selectedTree.id,
      workspace_id: null,
      title: input.title,
      summary_hint: input.summary,
      group_title: "Applied & Electives",
      layer_index: 0,
      pos_x: input.x,
      pos_y: input.y,
    };
    await mutateGraph(() => addCurriculumTreeNode(node));
    setSelectedNodeId(id);
    return id;
  };

  const addExistingWorkspace = async (
    workspaceId: string,
    x: number,
    y: number
  ): Promise<string> => {
    if (!selectedTree) throw new Error("Select a curriculum map first.");
    const workspace = workspaces.find((item) => item.id === workspaceId);
    if (!workspace) throw new Error("The selected study space is no longer available.");
    if (linkedWorkspaceIds.has(workspaceId)) {
      throw new Error("This study space is already in the curriculum map.");
    }

    const id = crypto.randomUUID();
    const node: CurriculumTreeNode = {
      id,
      tree_id: selectedTree.id,
      workspace_id: workspace.id,
      title: workspace.title,
      summary_hint: workspace.root_domain,
      group_title: "Applied & Electives",
      layer_index: 0,
      pos_x: x,
      pos_y: y,
    };
    await mutateGraph(() => addCurriculumTreeNode(node));
    setSelectedNodeId(id);
    return id;
  };

  const editNode = async (
    nodeId: string,
    title: string,
    summary: string
  ) => {
    if (!selectedTree) return;
    await mutateGraph(() =>
      updateCurriculumTreeNode(selectedTree.id, nodeId, title, summary)
    );
  };

  const removeNode = async (nodeId: string) => {
    if (!selectedTree) return;
    await mutateGraph(() =>
      deleteCurriculumTreeNode(selectedTree.id, nodeId)
    );
    setSelectedNodeId((current) => (current === nodeId ? null : current));
  };

  const moveNode = async (nodeId: string, x: number, y: number) => {
    if (!selectedTree) return;
    await mutateGraph(() =>
      updateCurriculumTreeNodePosition(selectedTree.id, nodeId, x, y)
    );
  };

  const setLayoutMode = async (mode: CanvasLayoutMode) => {
    if (!selectedTree || selectedTree.layout_mode === mode) return;
    await mutateGraph(async () => {
      if (mode === "free") {
        await updateCurriculumTreeNodePositions(
          selectedTree.id,
          graphNodes.map(({ id, pos_x, pos_y }) => ({ id, pos_x, pos_y }))
        );
      }
      await updateCurriculumTreeLayoutMode(selectedTree.id, mode);
    });
  };

  const realignGrid = async () => {
    if (!selectedTree) return;
    await mutateGraph(() =>
      updateCurriculumTreeNodePositions(
        selectedTree.id,
        graphNodes.map((node) => ({
          id: node.id,
          pos_x: Math.round(node.pos_x / 16) * 16,
          pos_y: Math.round(node.pos_y / 16) * 16,
        }))
      )
    );
  };

  const connectNodes = async (sourceId: string, targetId: string) => {
    if (!selectedTree) return;
    await mutateGraph(() =>
      connectCurriculumTreeNodes(selectedTree.id, sourceId, targetId)
    );
  };

  const disconnectNodes = async (sourceId: string, targetId: string) => {
    if (!selectedTree) return;
    await mutateGraph(() =>
      disconnectCurriculumTreeNodes(selectedTree.id, sourceId, targetId)
    );
  };

  const linkWorkspaceToNode = async (
    event: React.FormEvent,
    targetNode: CurriculumTreeNode | null,
    onLinked?: () => void
  ) => {
    event.preventDefault();
    if (!selectedTree || !targetNode || !workspaceToLink || isSaving) {
      return;
    }
    await mutateGraph(() =>
      linkCurriculumTreeWorkspace(
        selectedTree.id,
        targetNode.id,
        workspaceToLink
      )
    );
    setWorkspaceToLink("");
    onLinked?.();
  };

  const renderSubjectWorkspaceActions = (
    curriculumNode: CurriculumTreeNode | undefined,
    title: string,
    options?: {
      hideHeader?: boolean;
      fullWidth?: boolean;
      onActionComplete?: () => void;
    }
  ) => {
    const activeWorkspace = curriculumNode?.workspace_id
      ? workspaces.find((item) => item.id === curriculumNode.workspace_id)
      : undefined;
    const archivedWorkspace = !activeWorkspace
      ? findArchivedWorkspaceMatch(curriculumNode, archivedWorkspaces)
      : undefined;

    return (
      <div
        className={`flex flex-col gap-2.5 ${
          options?.fullWidth ? "w-full" : "w-[264px] max-w-[calc(100vw-2.5rem)] p-1"
        }`}
      >
        {!options?.hideHeader && (
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[13px] font-medium text-ink-1">
              {title}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-ink-3">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  activeWorkspace
                    ? "bg-success"
                    : archivedWorkspace
                      ? "bg-warning"
                      : "bg-ink-4"
                }`}
                aria-hidden="true"
              />
              <span
                className={
                  activeWorkspace
                    ? "text-success"
                    : archivedWorkspace
                      ? "text-warning"
                      : "text-ink-3"
                }
              >
                {activeWorkspace
                  ? "Linked"
                  : archivedWorkspace
                    ? "Archived"
                    : "Unlinked"}
              </span>
            </span>
          </div>
        )}

        {activeWorkspace ? (
          <button
            type="button"
            onClick={() => {
              options?.onActionComplete?.();
              void onSelectWorkspace(activeWorkspace.id).catch(
                (cause: unknown) =>
                  onToast(
                    cause instanceof Error ? cause.message : String(cause)
                  )
              );
            }}
            className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-control bg-accent-btn px-3 text-[12px] font-medium text-accent-fg transition-opacity hover:brightness-105 shell:min-h-8"
          >
            Open study space
            <ArrowUpRight
              className="h-3.5 w-3.5"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          </button>
        ) : archivedWorkspace ? (
          <div className="flex flex-col gap-2">
            <div className="rounded-control border border-hairline bg-well px-2.5 py-2">
              <p className="text-[11px] text-ink-3">
                Archived study space found
              </p>
              <p className="mt-0.5 truncate text-[13px] font-medium text-ink-1">
                {archivedWorkspace.title}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={restoringWorkspaceId === archivedWorkspace.id}
                onClick={() => {
                  setRestoringWorkspaceId(archivedWorkspace.id);
                  void (async () => {
                    await onRestoreWorkspace(archivedWorkspace.id);
                    if (
                      selectedTree &&
                      curriculumNode &&
                      !curriculumNode.workspace_id
                    ) {
                      await mutateGraph(() =>
                        linkCurriculumTreeWorkspace(
                          selectedTree.id,
                          curriculumNode.id,
                          archivedWorkspace.id
                        )
                      );
                    }
                    options?.onActionComplete?.();
                    onToast(`Restored "${archivedWorkspace.title}".`);
                  })()
                    .catch((cause: unknown) =>
                      onToast(
                        cause instanceof Error ? cause.message : String(cause)
                      )
                    )
                    .finally(() => {
                      setRestoringWorkspaceId((current) =>
                        current === archivedWorkspace.id ? null : current
                      );
                    });
                }}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control bg-accent-btn px-2.5 text-[12px] font-medium text-accent-fg transition-opacity hover:brightness-105 disabled:opacity-50 shell:min-h-8"
              >
                <RotateCcw
                  className="h-3 w-3"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
                {restoringWorkspaceId === archivedWorkspace.id
                  ? "Restoring…"
                  : "Restore"}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (curriculumNode) {
                    options?.onActionComplete?.();
                    onCreateWorkspaceForNode(curriculumNode);
                  }
                }}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control border border-hairline bg-well px-2.5 text-[12px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] shell:min-h-8"
              >
                <Plus
                  className="h-3 w-3"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
                Create new
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                if (curriculumNode) {
                  options?.onActionComplete?.();
                  onCreateWorkspaceForNode(curriculumNode);
                }
              }}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-control bg-accent-btn px-3 text-[12px] font-medium text-accent-fg transition-opacity hover:brightness-105 shell:min-h-8"
            >
              <Plus
                className="h-3.5 w-3.5"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              Create study space
            </button>
            {linkableWorkspaces.length > 0 && (
              <form
                onSubmit={(event) =>
                  void linkWorkspaceToNode(
                    event,
                    curriculumNode ?? null,
                    options?.onActionComplete
                  )
                }
                className="flex items-center gap-1.5"
              >
                <select
                  value={workspaceToLink}
                  onChange={(event) => setWorkspaceToLink(event.target.value)}
                  aria-label="Study space to link to this subject"
                  className="min-h-11 min-w-0 flex-1 rounded-control border border-hairline bg-well px-2 text-xs text-ink-1 outline-none focus:border-strong-line shell:min-h-8 shell:text-[12px]"
                >
                  <option value="">Link existing study space…</option>
                  {linkableWorkspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.title}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={isSaving || !workspaceToLink}
                  className="min-h-11 shrink-0 rounded-control border border-hairline bg-raised px-3 text-xs font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-40 shell:min-h-8 shell:px-2.5 shell:text-[12px]"
                >
                  Link
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    );
  };

  const restoreSnapshot = async (
    target: CurriculumGraphSnapshot,
    current: CurriculumGraphSnapshot
  ) => {
    await restoreCurriculumTreeGraph(
      target.treeId,
      target.nodes,
      target.edges,
      target.layoutMode
    );
    setNodes(target.nodes);
    setEdges(target.edges);
    onTreesChange((items) =>
      items.map((tree) =>
        tree.id === target.treeId
          ? { ...tree, layout_mode: target.layoutMode, updated_at: Date.now() }
          : tree
      )
    );
    setUndoStack((items) => items.slice(0, -1));
    setRedoStack((items) => [...items, current].slice(-10));
  };

  const undo = async () => {
    if (!selectedTree || isSaving || undoStack.length === 0) return;
    const target = undoStack[undoStack.length - 1];
    const current = copySnapshot(selectedTree, nodes, edges);
    setIsSaving(true);
    setError(null);
    try {
      await restoreSnapshot(target, current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsSaving(false);
    }
  };

  const redo = async () => {
    if (!selectedTree || isSaving || redoStack.length === 0) return;
    const target = redoStack[redoStack.length - 1];
    const current = copySnapshot(selectedTree, nodes, edges);
    setIsSaving(true);
    setError(null);
    try {
      await restoreCurriculumTreeGraph(
        target.treeId,
        target.nodes,
        target.edges,
        target.layoutMode
      );
      setNodes(target.nodes);
      setEdges(target.edges);
      onTreesChange((items) =>
        items.map((tree) =>
          tree.id === target.treeId
            ? { ...tree, layout_mode: target.layoutMode, updated_at: Date.now() }
            : tree
        )
      );
      setRedoStack((items) => items.slice(0, -1));
      setUndoStack((items) => [...items, current].slice(-10));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-[var(--color-muted)]">
        <LoaderCircle
          className="mr-2 h-4 w-4 animate-spin"
          strokeWidth={ICON_STROKE_WIDTH}
          aria-hidden="true"
        />
        Loading curriculum maps…
      </div>
    );
  }

  return (
    <section className="curriculum-tree-view flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--color-canvas)]">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto shell:overflow-hidden">
          {error && (
            <p
              role="alert"
              className="mx-4 mt-[calc(48px+env(safe-area-inset-top)+0.75rem)] rounded-control border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-[13px] text-[var(--color-danger)] shell:mx-5 shell:mt-4"
            >
              {error}
            </p>
          )}

          {isCreatingTree ? (
            <div className="flex min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(48px+env(safe-area-inset-top)+1rem)] shell:items-center shell:justify-center shell:p-6">
            <form
              onSubmit={(event) => void createTree(event)}
              className="my-auto w-full max-w-xl rounded-card border border-hairline bg-raised p-5 shadow-card shell:p-6"
            >
              <div className="flex items-start gap-3">
                <span className="rounded-control border border-hairline bg-well p-2 text-ink-2">
                  <Sparkles
                    className="h-4 w-4"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                </span>
                <div>
                  <h3 className="font-serif text-[22px] font-medium leading-tight tracking-[-0.02em] text-ink-1">
                    Generate a curriculum map
                  </h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
                    Describe what you want to learn, or add a syllabus. AI suggests subjects and prerequisite connections when supported.
                  </p>
                </div>
              </div>
              <textarea
                value={treePrompt}
                onChange={(event) => setTreePrompt(event.target.value)}
                rows={3}
                placeholder="e.g. Computer Science, third year, first semester"
                className="mt-4 w-full resize-y rounded-control border border-hairline bg-well p-3 text-sm text-ink-1 outline-none placeholder:text-ink-4 focus:border-accent"
              />
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {["CS Year 2", "Organic Chemistry", "Maritime Law"].map(
                  (example) => (
                    <button
                      key={example}
                      type="button"
                      onClick={() => setTreePrompt(example)}
                      className="inline-flex min-h-11 items-center rounded-control border border-hairline bg-raised px-3 py-1.5 text-[12px] font-medium text-ink-2 transition-colors hover:border-accent hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-8"
                    >
                      {example}
                    </button>
                  )
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => void handlePickSource()}
                  className="inline-flex items-center gap-2 rounded-control border border-hairline bg-raised px-3 py-2 text-[12px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-50"
                >
                  <FileUp
                    className="h-3.5 w-3.5 text-ink-2"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  Add syllabus
                </button>
                {sourceDocument && (
                  <span className="max-w-[240px] truncate text-[12px] text-ink-3">
                    {sourceDocument.name}
                  </span>
                )}
              </div>
              {isGenerating && (
                <GenerationStatus
                  label={generationPhase ?? "Generating…"}
                  className="mt-4"
                />
              )}
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onSetCreatingTree(false)}
                  className="rounded-control px-3 py-2 text-[13px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isGenerating || (!treePrompt.trim() && !sourceDocument)}
                  className="inline-flex items-center gap-2 rounded-control bg-accent-btn px-3.5 py-2 text-[13px] font-medium text-accent-fg transition hover:brightness-105 disabled:opacity-50"
                >
                  {isGenerating ? (
                    <LoaderCircle
                      className="h-3.5 w-3.5 animate-spin"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  ) : (
                    <Sparkles
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  )}
                  {isGenerating ? "Generating…" : "Generate map"}
                </button>
              </div>
            </form>
            </div>
          ) : !selectedTree ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(48px+env(safe-area-inset-top)+1.5rem)] text-center shell:p-8">
              <GitBranch
                className="h-8 w-8 text-ink-4"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              <h3 className="mt-3 font-serif text-[22px] font-medium leading-tight tracking-[-0.02em] text-ink-1">
                No curriculum maps yet
              </h3>
              <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-ink-2">
                Create a curriculum for a semester, year, or program. Add subjects, connect what comes first, and link each subject to a study space.
              </p>
              <button
                type="button"
                onClick={() => onSetCreatingTree(true)}
                className="mt-5 inline-flex items-center gap-2 rounded-control bg-accent-btn px-3.5 py-2 text-[13px] font-medium text-accent-fg transition hover:brightness-105"
              >
                <Sparkles
                  className="h-3.5 w-3.5"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
                Generate a map
              </button>
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1 flex-col overflow-clip">
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline bg-canvas px-3 pb-2 pt-[calc(env(safe-area-inset-top)+3rem+0.5rem)] shell:hidden">
                <div className="flex min-w-0 items-baseline gap-2">
                  <span className="truncate font-serif text-[16px] font-medium leading-tight tracking-[-0.015em] text-ink-1">
                    {selectedTree.title}
                  </span>
                </div>
                <PathMapToggle mode={learnViewMode} onChange={handleLearnViewModeChange} />
              </div>
              {learnViewMode === "path" ? (
                <div className="hidden shrink-0 items-center justify-between gap-4 border-b border-hairline bg-canvas px-6 py-3 shell:flex">
                  <div className="flex min-w-0 items-center gap-4">
                    <h1 className="truncate font-serif text-[20px] font-medium tracking-[-0.02em] text-ink-1">
                      {selectedTree.title}
                    </h1>
                  </div>
                  <PathMapToggle
                    mode={learnViewMode}
                    onChange={handleLearnViewModeChange}
                  />
                </div>
              ) : (
                <div className="hidden shell:block">
                  <FloatingProgressHeader
                    title={selectedTree.title}
                    masteredCount={mapProgress.masteredCount}
                    totalCount={mapProgress.nodeCount}
                    label="Curriculum"
                  />
                  <div className="absolute right-4 top-4 z-20">
                    <PathMapToggle
                      mode={learnViewMode}
                      onChange={handleLearnViewModeChange}
                    />
                  </div>
                </div>
              )}
              {learnViewMode === "path" ? (
                <div
                  onScroll={handleLearnPathScroll}
                  className="min-h-0 flex-1 overflow-y-auto px-3 pb-[calc(5rem+env(safe-area-inset-bottom))] pt-4 shell:px-6 shell:pb-10 shell:pt-5 lg:pb-8"
                  style={
                    isLearnPathScrolled
                      ? {
                          maskImage: PATH_TOP_FADE_MASK,
                          WebkitMaskImage: PATH_TOP_FADE_MASK,
                        }
                      : undefined
                  }
                >
                  <StudyPathView
                    nodes={graphNodes}
                    edges={graphEdges}
                    sectionLabels={sectionLabels}
                    selectedNodeId={selectedNodeId}
                    entityLabel="subjects"
                    ctaLabel="Open"
                    hideEstimates
                    onSelectNode={(id) => setSelectedNodeId(id)}
                    onStartNode={(id) => {
                      const curriculumNode = nodes.find((item) => item.id === id);
                      if (!curriculumNode) return;
                      if (curriculumNode.workspace_id) {
                        const activeWs = workspaces.find(
                          (item) => item.id === curriculumNode.workspace_id
                        );
                        if (activeWs) {
                          void onSelectWorkspace(activeWs.id);
                          return;
                        }
                      }
                      const archivedWs = findArchivedWorkspaceMatch(
                        curriculumNode,
                        archivedWorkspaces
                      );
                      if (archivedWs) {
                        void onRestoreWorkspace(archivedWs.id);
                        return;
                      }
                      if (linkableWorkspaces.length > 0) {
                        setSelectedNodeId(id);
                        setWorkspaceToLink("");
                        setPathActionNodeId(id);
                        return;
                      }
                      onCreateWorkspaceForNode(curriculumNode);
                    }}
                  />
                </div>
              ) : (
              <DagCanvas
                    isActive={isActive}
                    nodeKind="subject"
                    showArchiveControls={false}
                    existingWorkspaces={linkableWorkspaces}
                    onAddExistingWorkspace={addExistingWorkspace}
                    workspaceId={selectedTree.id}
                    isNativeFullscreen={isNativeFullscreen}
                    nodes={graphNodes}
                    edges={graphEdges}
                    sectionLabels={sectionLabels}
                    layoutMode={selectedTree.layout_mode}
                    selectedNodeId={selectedNodeId}
                    renderSelectedNodeActions={(node) => {
                      const curriculumNode = nodes.find(
                        (item) => item.id === node.id
                      );
                      return renderSubjectWorkspaceActions(
                        curriculumNode,
                        node.title
                      );
                    }}
                    showDots={showDots}
                    edgeRouting={edgeRouting}
                    nodeDensity={nodeDensity}
                    quizNodeIds={new Set()}
                    canUndo={undoStack.length > 0 && !isSaving}
                    canRedo={redoStack.length > 0 && !isSaving}
                    onSelectNode={(nodeId) => {
                      setSelectedNodeId(nodeId);
                    }}
                    onDeselectNode={() => setSelectedNodeId(null)}
                    onSetLayoutMode={setLayoutMode}
                    onMoveNode={moveNode}
                    onRealignGrid={realignGrid}
                    onAddNode={addNode}
                    onEditNode={editNode}
                    onArchiveNode={removeNode}
                    onConnectNodes={connectNodes}
                    onDisconnectNodes={disconnectNodes}
                    onToast={(message) => {
                      if (message) onToast(message);
                    }}
                    onUndo={undo}
                    onRedo={redo}
              />
              )}

              <ModalShell
                open={Boolean(pathActionNode)}
                onClose={() => setPathActionNodeId(null)}
                titleId={pathActionTitleId}
                descriptionId={pathActionNode ? pathActionDescId : undefined}
                title={pathActionNode?.title}
                subtitle="Create a new study space or link an existing one to this subject."
                presentation="sheet"
                closeLabel="Close link options"
              >
                {pathActionNode &&
                  renderSubjectWorkspaceActions(
                    pathActionNode,
                    pathActionNode.title,
                    {
                      hideHeader: true,
                      fullWidth: true,
                      onActionComplete: () => setPathActionNodeId(null),
                    }
                  )}
              </ModalShell>

            </div>
          )}
      </div>
    </section>
  );
}





