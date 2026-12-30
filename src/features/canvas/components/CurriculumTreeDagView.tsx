import {
  useEffect,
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
  const [restoringWorkspaceId, setRestoringWorkspaceId] = useState<string | null>(
    null
  );
  const [undoStack, setUndoStack] = useState<CurriculumGraphSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<CurriculumGraphSnapshot[]>([]);

  const selectedTree =
    trees.find((tree) => tree.id === selectedTreeId) ?? null;
  const selectedNode =
    nodes.find((node) => node.id === selectedNodeId) ?? null;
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

  const linkSelectedWorkspace = async (event: React.FormEvent) => {
    event.preventDefault();
    if (
      !selectedTree ||
      !selectedNode ||
      !workspaceToLink ||
      isSaving
    ) {
      return;
    }
    await mutateGraph(() =>
      linkCurriculumTreeWorkspace(
        selectedTree.id,
        selectedNode.id,
        workspaceToLink
      )
    );
    setWorkspaceToLink("");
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
        <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
        Loading curriculum maps…
      </div>
    );
  }

  return (
    <section className="curriculum-tree-view flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--color-canvas)]">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {error && (
            <p
              role="alert"
              className="mx-5 mt-4 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              {error}
            </p>
          )}

          {isCreatingTree ? (
            <form
              onSubmit={(event) => void createTree(event)}
              className="m-auto w-full max-w-xl rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="rounded-xl bg-[var(--color-accent-soft)] p-2 text-[var(--color-accent)]">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold">Generate a curriculum map</h3>
                  <p className="mt-1 text-[11px] leading-5 text-[var(--color-muted)]">
                    Describe what you want to learn, or add a syllabus. AI suggests subjects and prerequisite connections when supported.
                  </p>
                </div>
              </div>
              <textarea
                value={treePrompt}
                onChange={(event) => setTreePrompt(event.target.value)}
                rows={3}
                placeholder="e.g. Computer Science, third year, first semester"
                className="mt-4 w-full resize-y rounded-xl border border-[var(--color-border)] bg-[var(--color-canvas)] p-3 text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]"
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => void handlePickSource()}
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] px-3 py-2 text-[11px] font-semibold hover:bg-[var(--color-hover)]"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  Add syllabus
                </button>
                {sourceDocument && (
                  <span className="max-w-[240px] truncate text-[11px] text-[var(--color-muted)]">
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
                  className="rounded-lg px-3 py-2 text-xs font-semibold text-[var(--color-muted)] hover:bg-[var(--color-hover)] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isGenerating || (!treePrompt.trim() && !sourceDocument)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-accent-button)] px-3.5 py-2 text-xs font-semibold text-[var(--color-accent-foreground)] disabled:opacity-50"
                >
                  {isGenerating ? (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {isGenerating ? "Generating…" : "Generate map"}
                </button>
              </div>
            </form>
          ) : !selectedTree ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <GitBranch className="h-9 w-9 text-[var(--color-muted)]" />
              <h3 className="mt-3 text-base font-semibold">No curriculum maps yet</h3>
              <p className="mt-1 max-w-md text-xs leading-5 text-[var(--color-muted)]">
                Create a curriculum for a semester, year, or program. Add subjects, connect what comes first, and link each subject to a study space.
              </p>
              <button
                type="button"
                onClick={() => onSetCreatingTree(true)}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[var(--color-accent-button)] px-3.5 py-2.5 text-xs font-semibold text-[var(--color-accent-foreground)]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Generate a map
              </button>
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-canvas)] px-3 pb-2 pt-[calc(env(safe-area-inset-top)+3.25rem)] shell:hidden">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-xs font-semibold text-[var(--color-ink)]">
                    {selectedTree.title}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
                    {mapProgress.masteredCount}/{mapProgress.nodeCount}
                  </span>
                </div>
                <PathMapToggle mode={learnViewMode} onChange={handleLearnViewModeChange} />
              </div>
              <div className="hidden shell:block">
                <FloatingProgressHeader
                  title={selectedTree.title}
                  masteredCount={mapProgress.masteredCount}
                  totalCount={mapProgress.nodeCount}
                  label="Curriculum"
                />
                <div className="absolute right-4 top-4 z-20">
                  <PathMapToggle mode={learnViewMode} onChange={handleLearnViewModeChange} />
                </div>
              </div>
              {learnViewMode === "path" ? (
                <div
                  className="min-h-0 flex-1 overflow-y-auto px-3 pb-24 pt-4 shell:pt-16 sm:px-4 lg:pb-8"
                  style={{
                    maskImage:
                      "linear-gradient(to bottom, transparent 0px, rgba(0, 0, 0, 0.25) 24px, rgba(0, 0, 0, 0.8) 48px, black 64px)",
                    WebkitMaskImage:
                      "linear-gradient(to bottom, transparent 0px, rgba(0, 0, 0, 0.25) 24px, rgba(0, 0, 0, 0.8) 48px, black 64px)",
                  }}
                >
                  <StudyPathView
                    nodes={graphNodes}
                    edges={graphEdges}
                    sectionLabels={sectionLabels}
                    selectedNodeId={selectedNodeId}
                    entityLabel="subjects"
                    ctaLabel="Open"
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
                      const activeWorkspace = curriculumNode?.workspace_id
                        ? workspaces.find(
                            (item) => item.id === curriculumNode.workspace_id
                          )
                        : undefined;
                      const archivedWorkspace = !activeWorkspace
                        ? findArchivedWorkspaceMatch(
                            curriculumNode,
                            archivedWorkspaces
                          )
                        : undefined;

                      return (
                        <div className="flex w-[264px] max-w-[calc(100vw-2.5rem)] flex-col gap-2.5 p-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0 truncate text-xs font-semibold text-[var(--color-ink)]">
                              {node.title}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-semibold ${
                                activeWorkspace
                                  ? "bg-[color-mix(in_srgb,var(--color-success)_14%,var(--color-panel))] text-[var(--color-success)]"
                                  : archivedWorkspace
                                    ? "bg-[color-mix(in_srgb,var(--color-warning)_14%,var(--color-panel))] text-[var(--color-warning)]"
                                    : "bg-[var(--color-panel-subtle)] text-[var(--color-muted)]"
                              }`}
                            >
                              {activeWorkspace
                                ? "Linked"
                                : archivedWorkspace
                                  ? "Archived"
                                  : "Unlinked"}
                            </span>
                          </div>

                          {activeWorkspace ? (
                            <button
                              type="button"
                              onClick={() =>
                                void onSelectWorkspace(activeWorkspace.id).catch(
                                  (cause: unknown) =>
                                    onToast(
                                      cause instanceof Error
                                        ? cause.message
                                        : String(cause)
                                    )
                                )
                              }
                              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--color-accent-button)] px-3 text-[11px] font-semibold text-[var(--color-accent-foreground)] transition-opacity hover:opacity-95"
                            >
                              Open study space
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          ) : archivedWorkspace ? (
                            <div className="flex flex-col gap-2">
                              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2.5 py-2">
                                <p className="text-[9px] font-semibold text-[var(--color-muted)]">
                                  Archived study space found
                                </p>
                                <p className="mt-0.5 truncate text-[11px] font-medium text-[var(--color-ink)]">
                                  {archivedWorkspace.title}
                                </p>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  disabled={
                                    restoringWorkspaceId ===
                                    archivedWorkspace.id
                                  }
                                  onClick={() => {
                                    setRestoringWorkspaceId(
                                      archivedWorkspace.id
                                    );
                                    void (async () => {
                                      await onRestoreWorkspace(
                                        archivedWorkspace.id
                                      );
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
                                      onToast(
                                        `Restored "${archivedWorkspace.title}".`
                                      );
                                    })()
                                      .catch((cause: unknown) =>
                                        onToast(
                                          cause instanceof Error
                                            ? cause.message
                                            : String(cause)
                                        )
                                      )
                                      .finally(() => {
                                        setRestoringWorkspaceId((current) =>
                                          current === archivedWorkspace.id
                                            ? null
                                            : current
                                        );
                                      });
                                  }}
                                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--color-accent-button)] px-2.5 text-[11px] font-semibold text-[var(--color-accent-foreground)] transition-opacity hover:opacity-95 disabled:opacity-50"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  {restoringWorkspaceId === archivedWorkspace.id
                                    ? "Restoring…"
                                    : "Restore"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (curriculumNode) {
                                      onCreateWorkspaceForNode(curriculumNode);
                                    }
                                  }}
                                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2.5 text-[11px] font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hover)]"
                                >
                                  <Plus className="h-3 w-3" />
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
                                    onCreateWorkspaceForNode(curriculumNode);
                                  }
                                }}
                                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--color-accent-button)] px-3 text-[11px] font-semibold text-[var(--color-accent-foreground)] transition-opacity hover:opacity-95"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Create study space
                              </button>
                              {linkableWorkspaces.length > 0 && (
                                <form
                                  onSubmit={(event) =>
                                    void linkSelectedWorkspace(event)
                                  }
                                  className="flex items-center gap-1.5"
                                >
                                  <select
                                    value={workspaceToLink}
                                    onChange={(event) =>
                                      setWorkspaceToLink(event.target.value)
                                    }
                                    aria-label="Study space to link to this subject"
                                    className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 text-[10px] text-[var(--color-ink)] outline-none focus:border-[var(--color-border-strong)]"
                                  >
                                    <option value="">
                                      Link existing study space…
                                    </option>
                                    {linkableWorkspaces.map((workspace) => (
                                      <option
                                        key={workspace.id}
                                        value={workspace.id}
                                      >
                                        {workspace.title}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="submit"
                                    disabled={isSaving || !workspaceToLink}
                                    className="h-8 shrink-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 text-[10px] font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-hover)] disabled:opacity-40"
                                  >
                                    Link
                                  </button>
                                </form>
                              )}
                            </div>
                          )}
                        </div>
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

            </div>
          )}
      </div>
    </section>
  );
}





