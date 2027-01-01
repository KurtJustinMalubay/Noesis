import type { Workspace } from "../../types/domain";
import {
  createWorkspace,
  getWorkspaceProgressSummaries,
  archiveWorkspace as archiveWorkspaceRecord,
  listArchivedWorkspaces,
  listWorkspaces,
  permanentlyDeleteWorkspace as permanentlyDeleteWorkspaceRecord,
  restoreWorkspace as restoreWorkspaceRecord,
  setWorkspacePinned as setWorkspacePinnedRecord,
} from "../../db/repositories/workspaceRepo";
import { deleteGeneratedWorkspace } from "../../db/repositories/curriculumRepo";
import { getWorkspaceGraph } from "../../db/repositories/graphRepo";
import { getDueFlashcards } from "../../db/repositories/flashcardRepo";
import { listDocuments } from "../../db/repositories/documentRepo";
import {
  generateWorkspaceCurriculum,
  type CurriculumSourceDocument,
} from "../../ai/curriculumService";
import { getReviewsCompletedToday, hasConfiguredApiKey } from "../../ai/keyStore";
import { playReadyCue } from "../../lib/sound";
import type { GetState, NoesisState, SetState } from "../storeTypes";

type WorkspaceSlice = Pick<
  NoesisState,
  | "workspaces"
  | "archivedWorkspaces"
  | "workspaceDeletionRevision"
  | "workspaceProgress"
  | "activeWorkspaceId"
  | "isGeneratingCurriculum"
  | "curriculumAbortController"
  | "curriculumProgress"
  | "initAppData"
  | "refreshWorkspaces"
  | "selectWorkspace"
  | "createManualWorkspace"
  | "generateNewCurriculum"
  | "cancelCurriculumGeneration"
  | "archiveWorkspace"
  | "setWorkspacePinned"
  | "restoreWorkspace"
  | "permanentlyDeleteWorkspace"
  | "reconcileDeletedWorkspaces"
>;

let workspaceSelectionGeneration = 0;

export const createWorkspaceSlice = (
  set: SetState,
  get: GetState
): WorkspaceSlice => ({
  workspaces: [],
  archivedWorkspaces: [],
  workspaceDeletionRevision: 0,
  workspaceProgress: {},
  activeWorkspaceId: null,
  isGeneratingCurriculum: false,
  curriculumAbortController: null,
  curriculumProgress: null,

  initAppData: async () => {
    const [workspaces, archivedWorkspaces, documents] = await Promise.all([
      listWorkspaces(),
      listArchivedWorkspaces(),
      listDocuments(),
    ]);

    set({ workspaces, archivedWorkspaces, documents });

    if (workspaces.length > 0) {
      await get().selectWorkspace(workspaces[0].id);
    } else {
      set({ workspaceProgress: await getWorkspaceProgressSummaries() });
      if (!hasConfiguredApiKey()) {
        set({ activeModal: "settings" });
      }
    }
  },

  refreshWorkspaces: async () => {
    const { isBrowserDevPreview } = await import("../../db/client");
    if (isBrowserDevPreview()) return;
    set({ workspaces: await listWorkspaces() });
  },

  selectWorkspace: async (workspaceId: string) => {
    const workspace = get().workspaces.find(
      (item) => item.id === workspaceId && item.archived_at === null
    );
    if (!workspace) {
      throw new Error("The study space is archived or no longer available.");
    }
    const requestGeneration = ++workspaceSelectionGeneration;
    if (get().activeWorkspaceId === workspaceId) return;
    const { isBrowserDevPreview } = await import("../../db/client");
    if (isBrowserDevPreview()) {
      const { getPreviewGraphForWorkspace } = await import("../../db/previewData");
      const { nodes, edges } = getPreviewGraphForWorkspace(workspaceId);
      set({
        activeWorkspaceId: workspaceId,
        nodes,
        nodeIndex: new Map(nodes.map((node, index) => [node.id, index])),
        edges,
        dueCards: [],
        documents: [],
        selectedNodeId: null,
        undoStack: [],
        redoStack: [],
        quizNodeIds: new Set(),
        checkedQuizNodeIds: new Set(),
      });
      return;
    }
    const [
      { nodes, edges },
      dueCards,
      documents,
      workspaceProgress,
    ] =
      await Promise.all([
        getWorkspaceGraph(workspaceId),
        getDueFlashcards(workspaceId),
        listDocuments(workspaceId),
        getWorkspaceProgressSummaries(),
      ]);
    if (requestGeneration !== workspaceSelectionGeneration) return;

    const preferences = get().preferences;
    const remainingReviews =
      preferences.dailyReviewLimit === 0
        ? dueCards.length
        : Math.max(
            0,
            preferences.dailyReviewLimit - getReviewsCompletedToday()
          );
    set({
      activeWorkspaceId: workspaceId,
      workspaceProgress,
      nodes,
      nodeIndex: new Map(nodes.map((node, index) => [node.id, index])),
      edges,
      dueCards: dueCards.slice(0, remainingReviews),
      documents,
      selectedNodeId: null,
      undoStack: [],
      redoStack: [],
      quizNodeIds: new Set(),
      checkedQuizNodeIds: new Set(),
    });
  },

  createManualWorkspace: async (title, rootDomain) => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      throw new Error("Study space name is required.");
    }

    const now = Date.now();
    const workspace: Workspace = {
      id: crypto.randomUUID(),
      title: cleanTitle,
      root_domain: rootDomain?.trim() || "General",
      layout_mode: "free",
      created_at: now,
      updated_at: now,
      archived_at: null,
      pinned_at: null,
    };
    await createWorkspace(workspace);
    set({
      workspaces: [workspace, ...get().workspaces],
      activeModal: "none",
    });
    await get().selectWorkspace(workspace.id);
    get().showToast(`Study space "${workspace.title}" created.`);
  },

  generateNewCurriculum: async (
    topicPrompt,
    sourceDocument?: CurriculumSourceDocument
  ) => {
    if (get().isGeneratingCurriculum) return false;
    const controller = new AbortController();
    const startedAt = Date.now();
    set({
      isGeneratingCurriculum: true,
      curriculumProgress: { phase: "Preparing curriculum…", nodeTitles: [] },
      curriculumAbortController: controller,
    });
    try {
      const { workspace, nodes, edges } = await generateWorkspaceCurriculum(
        topicPrompt,
        (curriculumProgress) => set({ curriculumProgress }),
        controller.signal,
        sourceDocument
      );
      if (controller.signal.aborted) {
        await deleteGeneratedWorkspace(workspace.id);
        throw new DOMException("Curriculum generation stopped.", "AbortError");
      }
      workspaceSelectionGeneration += 1;
      const workspaces = [workspace, ...get().workspaces];
      set({
        workspaces,
        activeWorkspaceId: workspace.id,
        nodes,
        nodeIndex: new Map(nodes.map((node, index) => [node.id, index])),
        edges,
        selectedNodeId: null,
        undoStack: [],
        redoStack: [],
        dueCards: [],
        activeModal: "none",
        curriculumProgress: null,
      });
      if (Date.now() - startedAt >= 3000) {
        playReadyCue();
      }
      get().showToast(
        `Generated study space with ${nodes.length} concepts: "${workspace.title}"`
      );
      return true;
    } catch (error) {
      if (
        controller.signal.aborted &&
        error instanceof DOMException &&
        error.name === "AbortError"
      ) {
        get().showToast("Curriculum generation stopped.");
        return false;
      }
      throw error;
    } finally {
      set({
        isGeneratingCurriculum: false,
        curriculumProgress: null,
        curriculumAbortController: null,
      });
    }
  },

  cancelCurriculumGeneration: () =>
    get().curriculumAbortController?.abort(),

  archiveWorkspace: async (workspaceId: string) => {
    const workspace = get().workspaces.find((item) => item.id === workspaceId);
    if (!workspace) {
      throw new Error("The study space is no longer available to archive.");
    }
    const archivedAt = Date.now();
    await archiveWorkspaceRecord(workspaceId, archivedAt);
    const remaining = get().workspaces.filter(
      (item) => item.id !== workspaceId
    );
    const wasActiveWorkspace = get().activeWorkspaceId === workspaceId;
    if (wasActiveWorkspace) workspaceSelectionGeneration += 1;
    set({
      workspaces: remaining,
      workspaceProgress: Object.fromEntries(
        Object.entries(get().workspaceProgress).filter(
          ([id]) => id !== workspaceId
        )
      ),
      archivedWorkspaces: [
        { ...workspace, archived_at: archivedAt },
        ...get().archivedWorkspaces.filter((item) => item.id !== workspaceId),
      ],
      ...(wasActiveWorkspace
        ? {
            activeWorkspaceId: null,
            nodes: [],
            nodeIndex: new Map(),
            edges: [],
            selectedNodeId: null,
            dueCards: [],
            documents: [],
          }
        : {}),
    });

    if (wasActiveWorkspace) {
      if (remaining.length > 0) {
        await get().selectWorkspace(remaining[0].id);
      } else {
        const documents = await listDocuments();
        set({
          activeWorkspaceId: null,
          nodes: [],
          nodeIndex: new Map(),
          edges: [],
          selectedNodeId: null,
          dueCards: [],
          documents,
        });
      }
    }
  },

  setWorkspacePinned: async (workspaceId, pinned) => {
    const pinnedAt = await setWorkspacePinnedRecord(workspaceId, pinned);
    const update = (items: Workspace[]) =>
      items
        .map((item) =>
          item.id === workspaceId ? { ...item, pinned_at: pinnedAt } : item
        )
        .sort((left, right) => right.updated_at - left.updated_at);
    set({
      workspaces: update(get().workspaces),
      archivedWorkspaces: update(get().archivedWorkspaces),
    });
  },

  restoreWorkspace: async (workspaceId) => {
    const workspace = get().archivedWorkspaces.find(
      (item) => item.id === workspaceId
    );
    if (!workspace) {
      throw new Error("The archived study space is no longer available.");
    }
    await restoreWorkspaceRecord(workspaceId);
    const workspaceProgress = await getWorkspaceProgressSummaries();
    set({
      workspaces: [...get().workspaces, { ...workspace, archived_at: null }].sort(
        (left, right) => right.updated_at - left.updated_at
      ),
      workspaceProgress,
      archivedWorkspaces: get().archivedWorkspaces.filter(
        (item) => item.id !== workspaceId
      ),
    });
  },

  permanentlyDeleteWorkspace: async (workspaceId) => {
    await permanentlyDeleteWorkspaceRecord(workspaceId);
    set({
      archivedWorkspaces: get().archivedWorkspaces.filter(
        (item) => item.id !== workspaceId
      ),
      workspaceProgress: Object.fromEntries(
        Object.entries(get().workspaceProgress).filter(
          ([id]) => id !== workspaceId
        )
      ),
      workspaceDeletionRevision: get().workspaceDeletionRevision + 1,
    });
  },

  reconcileDeletedWorkspaces: async (workspaceIds) => {
    const deletedIds = new Set(workspaceIds);
    const current = get();
    const remaining = current.workspaces.filter(
      (workspace) => !deletedIds.has(workspace.id)
    );
    const activeWasDeleted =
      current.activeWorkspaceId !== null &&
      deletedIds.has(current.activeWorkspaceId);
    if (activeWasDeleted) workspaceSelectionGeneration += 1;
    set({
      workspaces: remaining,
      archivedWorkspaces: current.archivedWorkspaces.filter(
        (workspace) => !deletedIds.has(workspace.id)
      ),
      workspaceDeletionRevision:
        current.workspaceDeletionRevision + (workspaceIds.length > 0 ? 1 : 0),
      workspaceProgress: Object.fromEntries(
        Object.entries(current.workspaceProgress).filter(
          ([workspaceId]) => !deletedIds.has(workspaceId)
        )
      ),
      ...(activeWasDeleted
        ? {
            activeWorkspaceId: null,
            nodes: [],
            nodeIndex: new Map(),
            edges: [],
            selectedNodeId: null,
            dueCards: [],
            documents: [],
          }
        : {}),
    });

    if (!activeWasDeleted) return;
    if (remaining.length > 0) {
      await get().selectWorkspace(remaining[0].id);
      return;
    }
    const documents = await listDocuments();
    set({ documents });
  },
});
