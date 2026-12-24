import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";

import type { WorkspaceProgressSummary } from "../db/repositories/workspaceRepo";
import {
  archiveCurriculumTree,
  deleteCurriculumTree,
  getCurriculumTreeProgressSummaries,
  linkCurriculumTreeWorkspace,
  renameCurriculumTree,
  restoreCurriculumTree,
  setCurriculumTreePinned,
  type CurriculumTreeProgressSummary,
} from "../db/repositories/curriculumTreeRepo";
import type { CurriculumTree, CurriculumTreeNode } from "../types/domain";

type MainView = "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar";

export type UseCurriculumTreeControllerArgs = {
  dbReady: boolean;
  mainView: MainView;
  workspaceProgress: Record<string, WorkspaceProgressSummary>;
  showToast: (message: string) => void;
  getActiveWorkspaceId: () => string | null;
};

export type UseCurriculumTreeControllerResult = {
  curriculumTrees: CurriculumTree[];
  setCurriculumTrees: Dispatch<SetStateAction<CurriculumTree[]>>;
  archivedCurriculumTrees: CurriculumTree[];
  setArchivedCurriculumTrees: Dispatch<SetStateAction<CurriculumTree[]>>;
  curriculumTreeProgress: Record<string, CurriculumTreeProgressSummary>;
  selectedCurriculumTreeId: string | null;
  setSelectedCurriculumTreeId: Dispatch<SetStateAction<string | null>>;
  isCreatingCurriculumTree: boolean;
  setIsCreatingCurriculumTree: Dispatch<SetStateAction<boolean>>;
  newWorkspacePrompt: string;
  setNewWorkspacePrompt: Dispatch<SetStateAction<string>>;
  pendingCurriculumNodeRef: MutableRefObject<CurriculumTreeNode | null>;
  linkPendingCurriculumWorkspace: () => Promise<void>;
  clearPendingCurriculumNode: () => void;
  selectCurriculumTree: (id: string) => void;
  toggleCurriculumTreePin: (id: string, pinned: boolean) => Promise<void>;
  renameCurriculumTreeTitle: (id: string, title: string) => Promise<void>;
  archiveCurriculumTreeById: (id: string) => Promise<void>;
  restoreCurriculumTreeById: (id: string) => Promise<void>;
  deleteArchivedCurriculumTreeById: (id: string) => Promise<void>;
  openNewCurriculumMap: () => void;
};

export function useCurriculumTreeController({
  dbReady,
  mainView,
  workspaceProgress,
  showToast,
  getActiveWorkspaceId,
}: UseCurriculumTreeControllerArgs): UseCurriculumTreeControllerResult {
  const [curriculumTrees, setCurriculumTrees] = useState<CurriculumTree[]>([]);
  const [archivedCurriculumTrees, setArchivedCurriculumTrees] = useState<
    CurriculumTree[]
  >([]);
  const [curriculumTreeProgress, setCurriculumTreeProgress] = useState<
    Record<string, CurriculumTreeProgressSummary>
  >({});
  const [selectedCurriculumTreeId, setSelectedCurriculumTreeId] = useState<
    string | null
  >(null);
  const [isCreatingCurriculumTree, setIsCreatingCurriculumTree] =
    useState(false);
  const [newWorkspacePrompt, setNewWorkspacePrompt] = useState("");
  const pendingCurriculumNodeRef = useRef<CurriculumTreeNode | null>(null);

  useEffect(() => {
    if (!dbReady) return;
    let cancelled = false;
    void getCurriculumTreeProgressSummaries()
      .then((summaries) => {
        if (!cancelled) {
          setCurriculumTreeProgress(summaries);
        }
      })
      .catch(() => {
        // Sidebar progress summary is non-critical; ignore transient errors
      });
    return () => {
      cancelled = true;
    };
  }, [dbReady, curriculumTrees, workspaceProgress, mainView]);

  const linkPendingCurriculumWorkspace = useCallback(async () => {
    const node = pendingCurriculumNodeRef.current;
    const workspaceId = getActiveWorkspaceId();
    if (!node || !workspaceId) return;
    await linkCurriculumTreeWorkspace(node.tree_id, node.id, workspaceId);
    pendingCurriculumNodeRef.current = null;
    setNewWorkspacePrompt("");
    showToast(`Linked "${node.title}" to its new study space.`);
  }, [getActiveWorkspaceId, showToast]);

  const clearPendingCurriculumNode = useCallback(() => {
    pendingCurriculumNodeRef.current = null;
  }, []);

  const selectCurriculumTree = useCallback((id: string) => {
    setSelectedCurriculumTreeId(id);
  }, []);

  const toggleCurriculumTreePin = useCallback(async (id: string, pinned: boolean) => {
    const pinnedAt = await setCurriculumTreePinned(id, pinned);
    const update = (items: CurriculumTree[]) =>
      items.map((item) =>
        item.id === id ? { ...item, pinned_at: pinnedAt } : item
      );
    setCurriculumTrees(update);
    setArchivedCurriculumTrees(update);
  }, []);

  const renameCurriculumTreeTitle = useCallback(
    async (id: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      await renameCurriculumTree(id, trimmed);
      const now = Date.now();
      setCurriculumTrees((items) =>
        items.map((item) =>
          item.id === id
            ? { ...item, title: trimmed, updated_at: now }
            : item
        )
      );
    },
    []
  );

  const archiveCurriculumTreeById = useCallback(
    async (id: string) => {
      await archiveCurriculumTree(id);
      const target = curriculumTrees.find((item) => item.id === id);
      const remaining = curriculumTrees.filter((item) => item.id !== id);
      setCurriculumTrees(remaining);
      if (target) {
        setArchivedCurriculumTrees((items) => [
          { ...target, archived_at: Date.now() },
          ...items,
        ]);
      }
      if (selectedCurriculumTreeId === id) {
        setSelectedCurriculumTreeId(remaining[0]?.id ?? null);
      }
    },
    [curriculumTrees, selectedCurriculumTreeId]
  );

  const restoreCurriculumTreeById = useCallback(
    async (id: string) => {
      await restoreCurriculumTree(id);
      const tree = archivedCurriculumTrees.find((item) => item.id === id);
      if (!tree) return;
      setArchivedCurriculumTrees((items) =>
        items.filter((item) => item.id !== id)
      );
      setCurriculumTrees((items) =>
        [{ ...tree, archived_at: null }, ...items].sort(
          (left, right) => right.updated_at - left.updated_at
        )
      );
    },
    [archivedCurriculumTrees]
  );

  const deleteArchivedCurriculumTreeById = useCallback(async (id: string) => {
    await deleteCurriculumTree(id);
    setArchivedCurriculumTrees((items) =>
      items.filter((item) => item.id !== id)
    );
  }, []);

  const openNewCurriculumMap = useCallback(() => {
    setIsCreatingCurriculumTree(true);
  }, []);

  return {
    curriculumTrees,
    setCurriculumTrees,
    archivedCurriculumTrees,
    setArchivedCurriculumTrees,
    curriculumTreeProgress,
    selectedCurriculumTreeId,
    setSelectedCurriculumTreeId,
    isCreatingCurriculumTree,
    setIsCreatingCurriculumTree,
    newWorkspacePrompt,
    setNewWorkspacePrompt,
    pendingCurriculumNodeRef,
    linkPendingCurriculumWorkspace,
    clearPendingCurriculumNode,
    selectCurriculumTree,
    toggleCurriculumTreePin,
    renameCurriculumTreeTitle,
    archiveCurriculumTreeById,
    restoreCurriculumTreeById,
    deleteArchivedCurriculumTreeById,
    openNewCurriculumMap,
  };
}
