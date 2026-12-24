import type { GraphEdge, GraphNode } from "../../types/domain";
import { updateWorkspaceLayoutMode } from "../../db/repositories/workspaceRepo";
import {
  archiveConceptNode as archiveConceptNodeRecord,
  deleteGraphEdge,
  getWorkspaceGraph,
  insertConceptNode,
  insertGraphEdge,
  permanentlyDeleteArchivedConceptNode as permanentlyDeleteArchivedConceptNodeRecord,
  restoreWorkspaceGraphSnapshot,
  restoreArchivedConceptNode as restoreArchivedConceptNodeRecord,
  updateConceptNode,
  updateGraphNodeState,
  updateNodePosition,
} from "../../db/repositories/graphRepo";
import { getDueFlashcards } from "../../db/repositories/flashcardRepo";
import { recomputeGraphState } from "../../engine/masteryCascade";
import { canReach } from "../../engine/dagTopology";
import { computeSugiyamaLayout } from "../../engine/sugiyamaLayout";
import { getReviewsCompletedToday } from "../../ai/keyStore";
import type { GetState, NoesisState, SetState } from "../storeTypes";
import { appendGraphSnapshot, createGraphSnapshot } from "../storeHelpers";

type GraphSlice = Pick<NoesisState,
  | 'setCanvasLayoutMode' | 'moveGraphNode' | 'realignGraphGrid' | 'addConceptNode' | 'editConceptNode'
  | 'archiveConceptNode' | 'restoreArchivedConceptNode' | 'permanentlyDeleteArchivedConceptNode'
  | 'connectConceptNodes' | 'disconnectConceptNodes' | 'undoGraph' | 'redoGraph'
>;

export const createGraphSlice = (set: SetState, get: GetState): GraphSlice => ({
  setCanvasLayoutMode: async (mode) => {
    const workspaceId = get().activeWorkspaceId;
    const workspace = get().workspaces.find((item) => item.id === workspaceId);
    if (!workspaceId || !workspace || workspace.layout_mode === mode) return;

    const { nodes, edges } = get();
    const previousSnapshot = createGraphSnapshot(
      workspaceId,
      nodes,
      edges,
      workspace.layout_mode
    );
    const graphState = recomputeGraphState(nodes, edges).updatedNodes;
    const positionedNodes = computeSugiyamaLayout(graphState, edges);
    await updateGraphNodeState(positionedNodes);
    await updateWorkspaceLayoutMode(workspaceId, mode);
    set({
      nodes: positionedNodes,
      nodeIndex: new Map(positionedNodes.map((node, index) => [node.id, index])),
      undoStack: appendGraphSnapshot(get().undoStack, previousSnapshot),
      redoStack: [],
      workspaces: get().workspaces.map((item) =>
        item.id === workspaceId ? { ...item, layout_mode: mode } : item
      ),
    });
  },

  moveGraphNode: async (nodeId, x, y) => {
    const workspaceId = get().activeWorkspaceId;
    const node = get().nodes.find((item) => item.id === nodeId);
    if (!workspaceId || !node || node.workspace_id !== workspaceId) return;
    if (node.pos_x === x && node.pos_y === y) return;
    const previousSnapshot = createGraphSnapshot(
      workspaceId,
      get().nodes,
      get().edges,
      get().workspaces.find((item) => item.id === workspaceId)?.layout_mode ??
        "free"
    );
    await updateNodePosition(workspaceId, nodeId, x, y);
    const nodes = get().nodes.map((item) =>
      item.id === nodeId ? { ...item, pos_x: x, pos_y: y } : item
    );
    set({
      nodes,
      undoStack: appendGraphSnapshot(get().undoStack, previousSnapshot),
      redoStack: [],
    });
  },

  realignGraphGrid: async () => {
    const workspaceId = get().activeWorkspaceId;
    if (!workspaceId) return;
    const nodes = get().nodes.map((node) => ({
      ...node,
      pos_x: Math.round(node.pos_x / 16) * 16,
      pos_y: Math.round(node.pos_y / 16) * 16,
    }));
    if (
      nodes.every(
        (node, index) =>
          node.pos_x === get().nodes[index]?.pos_x &&
          node.pos_y === get().nodes[index]?.pos_y
      )
    ) {
      return;
    }
    const previousSnapshot = createGraphSnapshot(
      workspaceId,
      get().nodes,
      get().edges,
      get().workspaces.find((item) => item.id === workspaceId)?.layout_mode ??
        "free"
    );
    await updateGraphNodeState(nodes);
    set({
      nodes,
      undoStack: appendGraphSnapshot(get().undoStack, previousSnapshot),
      redoStack: [],
    });
  },

  addConceptNode: async ({ title, summary, x, y }) => {
    const workspaceId = get().activeWorkspaceId;
    const workspace = get().workspaces.find((item) => item.id === workspaceId);
    if (!workspaceId || !workspace) {
      throw new Error("Select a study space before adding a concept.");
    }
    const previousSnapshot = createGraphSnapshot(
      workspaceId,
      get().nodes,
      get().edges,
      workspace.layout_mode
    );
    const cleanTitle = title.trim();
    if (!cleanTitle) throw new Error("Concept title is required.");

    const node: GraphNode = {
      id: crypto.randomUUID(),
      workspace_id: workspaceId,
      title: cleanTitle,
      summary_hint: summary.trim(),
      status: "unlocked",
      mastery_score: 0,
      in_degree_unmastered: 0,
      layer_index: 0,
      pos_x: x,
      pos_y: y,
      is_hydrated: 0,
      lesson_markdown: null,
      mermaid_diagram: null,
      source_citations: null,
      updated_at: Date.now(),
      archived_at: null,
    };
    const edges = get().edges;
    const graphState = recomputeGraphState([...get().nodes, node], edges);
    const nextNodes =
      workspace.layout_mode === "auto"
        ? computeSugiyamaLayout(graphState.updatedNodes, edges)
        : graphState.updatedNodes;
    await insertConceptNode(nextNodes.find((item) => item.id === node.id)!);
    await updateGraphNodeState(nextNodes);
    set({
      nodes: nextNodes,
      nodeIndex: new Map(nextNodes.map((item, index) => [item.id, index])),
      undoStack: appendGraphSnapshot(get().undoStack, previousSnapshot),
      redoStack: [],
    });
    return node.id;
  },

  editConceptNode: async (nodeId, title, summary) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) throw new Error("Concept title is required.");
    const workspaceId = get().activeWorkspaceId;
    if (!workspaceId) throw new Error("Select a study space first.");
    const previousSnapshot = createGraphSnapshot(
      workspaceId,
      get().nodes,
      get().edges,
      get().workspaces.find((item) => item.id === workspaceId)?.layout_mode ??
        "free"
    );
    await updateConceptNode(nodeId, cleanTitle, summary.trim());
    set({
      nodes: get().nodes.map((node) =>
        node.id === nodeId
          ? { ...node, title: cleanTitle, summary_hint: summary.trim() }
          : node
      ),
      undoStack: appendGraphSnapshot(get().undoStack, previousSnapshot),
      redoStack: [],
    });
  },

  archiveConceptNode: async (nodeId) => {
    const workspaceId = get().activeWorkspaceId;
    const node = get().nodes.find((item) => item.id === nodeId);
    if (!workspaceId || !node || node.workspace_id !== workspaceId) return;
    const previousSnapshot = createGraphSnapshot(
      workspaceId,
      get().nodes,
      get().edges,
      get().workspaces.find((item) => item.id === workspaceId)?.layout_mode ??
        "free"
    );
    const nextNodes = get().nodes.filter((item) => item.id !== nodeId);
    const nextEdges = get().edges.filter(
      (edge) => edge.source_id !== nodeId && edge.target_id !== nodeId
    );
    const graphState = recomputeGraphState(nextNodes, nextEdges);
    const positionedNodes =
      get().workspaces.find((item) => item.id === workspaceId)?.layout_mode ===
      "auto"
        ? computeSugiyamaLayout(graphState.updatedNodes, nextEdges)
        : graphState.updatedNodes;
    await archiveConceptNodeRecord(workspaceId, nodeId);
    await updateGraphNodeState(positionedNodes);
    const quizNodeIds = new Set(get().quizNodeIds);
    quizNodeIds.delete(nodeId);
    const checkedQuizNodeIds = new Set(get().checkedQuizNodeIds);
    checkedQuizNodeIds.delete(nodeId);
    set({
      nodes: positionedNodes,
      nodeIndex: new Map(
        positionedNodes.map((item, index) => [item.id, index])
      ),
      edges: nextEdges,
      undoStack: appendGraphSnapshot(get().undoStack, previousSnapshot),
      redoStack: [],
      dueCards: get().dueCards.filter((card) => card.node_id !== nodeId),
      selectedNodeId:
        get().selectedNodeId === nodeId ? null : get().selectedNodeId,
      quizNodeIds,
      checkedQuizNodeIds,
    });
  },

  restoreArchivedConceptNode: async (workspaceId, nodeId) => {
    await restoreArchivedConceptNodeRecord(workspaceId, nodeId);
    const { nodes, edges } = await getWorkspaceGraph(workspaceId);
    const graphState = recomputeGraphState(nodes, edges);
    const layoutMode = get().workspaces.find(
      (workspace) => workspace.id === workspaceId
    )?.layout_mode;
    const positionedNodes =
      layoutMode === "auto"
        ? computeSugiyamaLayout(graphState.updatedNodes, edges)
        : graphState.updatedNodes;
    await updateGraphNodeState(positionedNodes);
    if (get().activeWorkspaceId !== workspaceId) return;
    const dueCards = await getDueFlashcards(workspaceId);
    const preferences = get().preferences;
    const remainingReviews =
      preferences.dailyReviewLimit === 0
        ? dueCards.length
        : Math.max(
            0,
            preferences.dailyReviewLimit - getReviewsCompletedToday()
          );
    if (get().activeWorkspaceId !== workspaceId) return;
    set({
      nodes: positionedNodes,
      nodeIndex: new Map(
        positionedNodes.map((item, index) => [item.id, index])
      ),
      edges,
      dueCards: dueCards.slice(0, remainingReviews),
      selectedNodeId: null,
    });
  },

  permanentlyDeleteArchivedConceptNode: async (workspaceId, nodeId) => {
    await permanentlyDeleteArchivedConceptNodeRecord(workspaceId, nodeId);
    set({ undoStack: [], redoStack: [] });
  },

  connectConceptNodes: async (sourceId, targetId) => {
    const workspaceId = get().activeWorkspaceId;
    if (!workspaceId) throw new Error("Select a study space first.");
    const { nodes, edges } = get();
    const previousSnapshot = createGraphSnapshot(
      workspaceId,
      nodes,
      edges,
      get().workspaces.find((item) => item.id === workspaceId)?.layout_mode ??
        "free"
    );
    if (sourceId === targetId) {
      throw new Error("Cannot connect a concept to itself.");
    }
    if (
      !nodes.some((node) => node.id === sourceId) ||
      !nodes.some((node) => node.id === targetId)
    ) {
      throw new Error("Both concepts must be in the active study space.");
    }
    if (
      edges.some(
        (edge) => edge.source_id === sourceId && edge.target_id === targetId
      )
    ) {
      throw new Error("These concepts are already connected.");
    }
    if (canReach(edges, targetId, sourceId)) {
      throw new Error("Cannot connect: circular prerequisite detected.");
    }

    const edge: GraphEdge = {
      workspace_id: workspaceId,
      source_id: sourceId,
      target_id: targetId,
    };
    const nextEdges = [...edges, edge];
    const graphState = recomputeGraphState(nodes, nextEdges);
    const nextNodes =
      get().workspaces.find((item) => item.id === workspaceId)?.layout_mode ===
      "auto"
        ? computeSugiyamaLayout(graphState.updatedNodes, nextEdges)
        : graphState.updatedNodes;
    await insertGraphEdge(edge);
    await updateGraphNodeState(nextNodes);
    set({
      edges: nextEdges,
      nodes: nextNodes,
      nodeIndex: new Map(nextNodes.map((node, index) => [node.id, index])),
      undoStack: appendGraphSnapshot(get().undoStack, previousSnapshot),
      redoStack: [],
    });
  },

  disconnectConceptNodes: async (sourceId, targetId) => {
    const workspaceId = get().activeWorkspaceId;
    if (!workspaceId) return;
    const previousSnapshot = createGraphSnapshot(
      workspaceId,
      get().nodes,
      get().edges,
      get().workspaces.find((item) => item.id === workspaceId)?.layout_mode ??
        "free"
    );
    const nextEdges = get().edges.filter(
      (edge) =>
        !(edge.source_id === sourceId && edge.target_id === targetId)
    );
    if (nextEdges.length === get().edges.length) return;
    const graphState = recomputeGraphState(get().nodes, nextEdges);
    const nextNodes =
      get().workspaces.find((item) => item.id === workspaceId)?.layout_mode ===
      "auto"
        ? computeSugiyamaLayout(graphState.updatedNodes, nextEdges)
        : graphState.updatedNodes;
    await deleteGraphEdge(workspaceId, sourceId, targetId);
    await updateGraphNodeState(nextNodes);
    set({
      edges: nextEdges,
      nodes: nextNodes,
      nodeIndex: new Map(nextNodes.map((node, index) => [node.id, index])),
      undoStack: appendGraphSnapshot(get().undoStack, previousSnapshot),
      redoStack: [],
    });
  },

  undoGraph: async () => {
    const state = get();
    const workspaceId = state.activeWorkspaceId;
    const target = state.undoStack[state.undoStack.length - 1];
    if (!workspaceId || !target || target.workspaceId !== workspaceId) return;
    const currentSnapshot = createGraphSnapshot(
      workspaceId,
      state.nodes,
      state.edges,
      state.workspaces.find((item) => item.id === workspaceId)?.layout_mode ??
        "free"
    );
    await restoreWorkspaceGraphSnapshot(
      workspaceId,
      target.nodes,
      target.edges,
      state.nodes,
      target.layoutMode
    );
    const dueCards = await getDueFlashcards(workspaceId);
    const remainingReviews =
      state.preferences.dailyReviewLimit === 0
        ? dueCards.length
        : Math.max(
            0,
            state.preferences.dailyReviewLimit - getReviewsCompletedToday()
          );
    set({
      nodes: target.nodes,
      nodeIndex: new Map(target.nodes.map((node, index) => [node.id, index])),
      edges: target.edges,
      selectedNodeId:
        state.selectedNodeId &&
        target.nodes.some((node) => node.id === state.selectedNodeId)
          ? state.selectedNodeId
          : null,
      dueCards: dueCards.slice(0, remainingReviews),
      undoStack: state.undoStack.slice(0, -1),
      redoStack: appendGraphSnapshot(state.redoStack, currentSnapshot),
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === workspaceId
          ? { ...workspace, layout_mode: target.layoutMode }
          : workspace
      ),
      quizNodeIds: new Set(),
      checkedQuizNodeIds: new Set(),
    });
  },

  redoGraph: async () => {
    const state = get();
    const workspaceId = state.activeWorkspaceId;
    const target = state.redoStack[state.redoStack.length - 1];
    if (!workspaceId || !target || target.workspaceId !== workspaceId) return;
    const currentSnapshot = createGraphSnapshot(
      workspaceId,
      state.nodes,
      state.edges,
      state.workspaces.find((item) => item.id === workspaceId)?.layout_mode ??
        "free"
    );
    await restoreWorkspaceGraphSnapshot(
      workspaceId,
      target.nodes,
      target.edges,
      state.nodes,
      target.layoutMode
    );
    const dueCards = await getDueFlashcards(workspaceId);
    const remainingReviews =
      state.preferences.dailyReviewLimit === 0
        ? dueCards.length
        : Math.max(
            0,
            state.preferences.dailyReviewLimit - getReviewsCompletedToday()
          );
    set({
      nodes: target.nodes,
      nodeIndex: new Map(target.nodes.map((node, index) => [node.id, index])),
      edges: target.edges,
      selectedNodeId:
        state.selectedNodeId &&
        target.nodes.some((node) => node.id === state.selectedNodeId)
          ? state.selectedNodeId
          : null,
      dueCards: dueCards.slice(0, remainingReviews),
      redoStack: state.redoStack.slice(0, -1),
      undoStack: appendGraphSnapshot(state.undoStack, currentSnapshot),
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === workspaceId
          ? { ...workspace, layout_mode: target.layoutMode }
          : workspace
      ),
      quizNodeIds: new Set(),
      checkedQuizNodeIds: new Set(),
    });
  },

});
