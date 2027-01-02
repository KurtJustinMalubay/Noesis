import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  GitBranch,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Shapes,
  Trash2,
  X,
} from "lucide-react";
import { Excalidraw } from "@excalidraw/excalidraw";
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import { getDb } from "../../../db/client";
import { serializeDbWrite } from "../../../db/writeQueue";
import {
  createPluginBoard,
  listPluginBoards,
  savePluginBoardScene,
  setPluginBoardPinned,
  type PluginBoard,
} from "../../../db/repositories/pluginBoardRepo";
import { EXCALIDRAW_PLUGIN_ID } from "../../../plugins/registry";
import type { AppearanceMode } from "../../../ai/keyStore";
import type { GraphNode } from "../../../types/domain";
import { usePopupLayer } from "../../../hooks/usePopupLayer";
import { handleExcalidrawTrackpadZoom } from "../../../utils/excalidrawTrackpadZoom";
import { SidebarRecentList } from "../../workspace/components/SidebarRecentList";
import { SidebarRecentRow } from "../../workspace/components/SidebarRecentRow";
import { ConfirmDeleteModal } from "../../../shared/layout/ConfirmDeleteModal";
import { Button } from "../../../shared/ui/Button";
import { Dialog } from "../../../shared/ui/Dialog";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";

interface ExcalidrawWorkspaceProps {
  workspaceId: string;
  openBoardRequest: {
    workspaceId: string;
    nodeId: string;
    requestId: number;
  } | null;
  onBoardRequestHandled: (requestId: number) => void;
  selectedNode: GraphNode | null;
  nodes: GraphNode[];
  appearanceMode: AppearanceMode;
  sidebarPortalTarget: HTMLElement | null;
  sidebarCollapsed: boolean;
  createBoardRequest: number;
  onCreateBoardRequestHandled?: (requestId: number) => void;
  boardSearchQuery: string;
  onSelectNode: (nodeId: string | null) => Promise<void>;
  onToast: (message: string) => void;
}

const EMPTY_SCENE = JSON.stringify({
  elements: [],
  appState: {},
  files: {},
});

function parseScene(sceneJson: string): ExcalidrawInitialDataState {
  const parsed: unknown = JSON.parse(sceneJson);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("This board's saved scene is not a valid object.");
  }
  const scene = parsed as Record<string, unknown>;
  if (!Array.isArray(scene.elements)) {
    throw new Error("This board's saved scene has no valid elements list.");
  }
  if (
    scene.appState !== undefined &&
    (!scene.appState || typeof scene.appState !== "object")
  ) {
    throw new Error("This board's saved view settings are invalid.");
  }
  if (
    scene.files !== undefined &&
    (!scene.files || typeof scene.files !== "object")
  ) {
    throw new Error("This board's saved images are invalid.");
  }
  return parsed as ExcalidrawInitialDataState;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Local helpers kept here to respect Phase 5.4 file ownership; can move to pluginBoardRepo.ts.
async function renamePluginBoardRecord(
  id: string,
  title: string,
  updatedAt = Date.now()
): Promise<void> {
  const db = await getDb();
  const result = await serializeDbWrite(() =>
    db.execute(
      "UPDATE plugin_boards SET title = $1, updated_at = $2 WHERE id = $3",
      [title, updatedAt, id]
    )
  );
  if (result.rowsAffected === 0) {
    throw new Error("The Excalidraw board no longer exists.");
  }
}

async function deletePluginBoardRecord(id: string): Promise<void> {
  const db = await getDb();
  const result = await serializeDbWrite(() =>
    db.execute("DELETE FROM plugin_boards WHERE id = $1", [id])
  );
  if (result.rowsAffected === 0) {
    throw new Error("The Excalidraw board no longer exists.");
  }
}

export function ExcalidrawWorkspace({
  workspaceId,
  openBoardRequest,
  onBoardRequestHandled,
  selectedNode,
  nodes,
  appearanceMode,
  sidebarPortalTarget,
  sidebarCollapsed,
  createBoardRequest,
  onCreateBoardRequestHandled,
  boardSearchQuery,
  onSelectNode,
  onToast,
}: ExcalidrawWorkspaceProps) {
  const [boards, setBoards] = useState<PluginBoard[]>([]);
  const [activeBoardId, setActiveBoardId] = useState<string | null>(null);
  const [boardsLoaded, setBoardsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const [isRecentBoardsCollapsed, setIsRecentBoardsCollapsed] =
    useState(false);
  const [updatingPinnedBoardId, setUpdatingPinnedBoardId] = useState<
    string | null
  >(null);
  const pendingSceneRef = useRef<{
    boardId: string;
    sceneJson: string;
    updatedAt: number;
    contentChanged: boolean;
  } | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const initialFollowAppliedRef = useRef(false);
  const lastFollowedNodeIdRef = useRef<string | null>(selectedNode?.id ?? null);
  const handledBoardRequestRef = useRef<number | null>(null);
  const handledCreateBoardRequestRef = useRef(0);
  const excalidrawAPIRef = useRef<ExcalidrawImperativeAPI | null>(null);

  const activeBoard =
    boards.find((board) => board.id === activeBoardId) ?? null;
  const initialData = useMemo(() => {
    if (!activeBoard) return null;
    try {
      return parseScene(activeBoard.scene_json);
    } catch {
      return null;
    }
  }, [activeBoard?.id, activeBoard?.scene_json]);

  const savePendingScene = () => {
    const pending = pendingSceneRef.current;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingSceneRef.current = null;
    if (!pending) return;
    void savePluginBoardScene(
      pending.boardId,
      pending.sceneJson,
      pending.updatedAt,
      pending.contentChanged
    )
      .then(() =>
        setBoards((items) =>
          items
            .map((item) =>
              item.id === pending.boardId
                ? {
                    ...item,
                    scene_json: pending.sceneJson,
                    updated_at: pending.contentChanged
                      ? pending.updatedAt
                      : item.updated_at,
                  }
                : item
            )
            .sort(
              (left, right) =>
                right.updated_at - left.updated_at ||
                right.created_at - left.created_at
            )
        )
      )
      .catch((error) =>
        onToast(`Couldn't save board: ${errorMessage(error)}`)
      );
  };

  const activateBoard = (board: PluginBoard) => {
    savePendingScene();
    setActiveBoardId(board.id);
    setSceneError(null);
  };

  const toggleBoardPin = async (board: PluginBoard, pinned: boolean) => {
    if (updatingPinnedBoardId) return;
    setUpdatingPinnedBoardId(board.id);
    try {
      const pinnedAt = await setPluginBoardPinned(board.id, pinned);
      setBoards((items) =>
        items.map((item) =>
          item.id === board.id ? { ...item, pinned_at: pinnedAt } : item
        )
      );
      onToast(
        pinned
          ? `Pinned "${board.title}".`
          : `Unpinned "${board.title}".`
      );
    } catch (error) {
      console.error("Unable to update pinned Excalidraw board.", error);
      onToast(`Couldn't update the pinned board: ${errorMessage(error)}`);
    } finally {
      setUpdatingPinnedBoardId(null);
    }
  };

  const activateBoardForNode = (nodeId: string | null) => {
    const board =
      boards.find((item) => item.node_id === nodeId) ?? null;
    if (board) activateBoard(board);
    else {
      savePendingScene();
      setActiveBoardId(null);
      setSceneError(null);
    }
  };

  useEffect(() => {
    let active = true;
    initialFollowAppliedRef.current = false;
    setBoardsLoaded(false);
    setLoadError(null);
    setActiveBoardId(null);
    listPluginBoards(workspaceId, EXCALIDRAW_PLUGIN_ID)
      .then((loadedBoards) => {
        if (active) setBoards(loadedBoards);
      })
      .catch((error) => {
        if (active) setLoadError(errorMessage(error));
      })
      .finally(() => {
        if (active) setBoardsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

  useEffect(() => {
    if (!boardsLoaded) return;
    const nodeId = selectedNode?.id ?? null;
    if (!initialFollowAppliedRef.current) {
      initialFollowAppliedRef.current = true;
      lastFollowedNodeIdRef.current = nodeId;
      activateBoardForNode(nodeId);
      return;
    }
    if (lastFollowedNodeIdRef.current === nodeId) return;
    lastFollowedNodeIdRef.current = nodeId;
    activateBoardForNode(nodeId);
  }, [boardsLoaded, boards, selectedNode?.id]);

  useEffect(() => {
    if (
      !boardsLoaded ||
      !openBoardRequest ||
      openBoardRequest.workspaceId !== workspaceId ||
      handledBoardRequestRef.current === openBoardRequest.requestId
    ) {
      return;
    }

    handledBoardRequestRef.current = openBoardRequest.requestId;
    let active = true;
    listPluginBoards(workspaceId, EXCALIDRAW_PLUGIN_ID)
      .then((loadedBoards) => {
        if (!active) return;
        const board = loadedBoards.find(
          (item) => item.node_id === openBoardRequest.nodeId
        );
        if (!board) {
          throw new Error("Couldn't load the lesson board.");
        }
        savePendingScene();
        setBoards(loadedBoards);
        setActiveBoardId(board.id);
        setSceneError(null);
        onBoardRequestHandled(openBoardRequest.requestId);
      })
      .catch((error) => {
        if (active) {
          onToast(`Couldn't open lesson board: ${errorMessage(error)}`);
          onBoardRequestHandled(openBoardRequest.requestId);
        }
      });

    return () => {
      active = false;
    };
  }, [
    boardsLoaded,
    openBoardRequest?.requestId,
    workspaceId,
    onToast,
    onBoardRequestHandled,
  ]);

  useEffect(
    () => () => {
      const pending = pendingSceneRef.current;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (pending) {
        void savePluginBoardScene(
          pending.boardId,
          pending.sceneJson,
          pending.updatedAt,
          pending.contentChanged
        ).catch((error) =>
          onToast(`Couldn't save board: ${errorMessage(error)}`)
        );
      }
    },
    []
  );

  const createBoard = async (node: GraphNode | null, customTitle?: string) => {
    savePendingScene();
    const now = Date.now();
    const boardId = crypto.randomUUID();
    const resolvedTitle =
      customTitle?.trim() ||
      (node ? `${node.title} board` : "Untitled board");
    try {
      await createPluginBoard({
        id: boardId,
        workspace_id: workspaceId,
        plugin_id: EXCALIDRAW_PLUGIN_ID,
        node_id: node?.id ?? null,
        title: resolvedTitle,
        scene_json: EMPTY_SCENE,
        created_at: now,
      });
      const refreshedBoards = await listPluginBoards(
        workspaceId,
        EXCALIDRAW_PLUGIN_ID
      );
      setBoards(refreshedBoards);
      const createdBoard = refreshedBoards.find(
        (board) => board.id === boardId
      );
      if (!createdBoard) {
        throw new Error("Couldn't load the new board.");
      }
      setActiveBoardId(createdBoard.id);
      setSceneError(null);
    } catch (error) {
      onToast(`Couldn't create board: ${errorMessage(error)}`);
    }
  };

  useEffect(() => {
    if (
      !boardsLoaded ||
      createBoardRequest === 0 ||
      handledCreateBoardRequestRef.current === createBoardRequest
    ) {
      return;
    }

    handledCreateBoardRequestRef.current = createBoardRequest;
    setNewBoardNodeId(selectedNode?.id ?? nodes[0]?.id ?? "");
    setNewBoardTitle("");
    setIsNewBoardModalOpen(true);
    onCreateBoardRequestHandled?.(createBoardRequest);
  }, [boardsLoaded, createBoardRequest, selectedNode?.id, nodes, onCreateBoardRequestHandled]);

  const handleSceneChange = (
    boardId: string,
    elements: Parameters<NonNullable<ExcalidrawProps["onChange"]>>[0],
    appState: Parameters<NonNullable<ExcalidrawProps["onChange"]>>[1],
    files: Parameters<NonNullable<ExcalidrawProps["onChange"]>>[2]
  ) => {
    const updatedAt = Date.now();
    const savedBoard = boards.find((board) => board.id === boardId);
    let contentChanged = true;
    if (savedBoard) {
      try {
        const savedScene = parseScene(savedBoard.scene_json);
        contentChanged =
          JSON.stringify(savedScene.elements) !== JSON.stringify(elements) ||
          JSON.stringify(savedScene.files ?? {}) !== JSON.stringify(files);
      } catch {
        contentChanged = true;
      }
    }
    const sceneJson = JSON.stringify({
      elements,
      appState: {
        viewBackgroundColor: appState.viewBackgroundColor,
        scrollX: appState.scrollX,
        scrollY: appState.scrollY,
        zoom: appState.zoom,
        gridSize: appState.gridSize,
      },
      files,
    });
    pendingSceneRef.current = {
      boardId,
      sceneJson,
      updatedAt,
      contentChanged,
    };
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(savePendingScene, 500);
  };

  const workspaceBoards = boards;
  const normalizedBoardSearch = boardSearchQuery.trim().toLocaleLowerCase();
  const [isNewBoardModalOpen, setIsNewBoardModalOpen] = useState(false);
  const [newBoardNodeId, setNewBoardNodeId] = useState<string>(
    selectedNode?.id ?? nodes[0]?.id ?? ""
  );
  const [newBoardTitle, setNewBoardTitle] = useState("");
  const [isCreatingBoard, setIsCreatingBoard] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [renamingBoard, setRenamingBoard] = useState<PluginBoard | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [renameError, setRenameError] = useState("");
  const [isRenamingBoard, setIsRenamingBoard] = useState(false);
  const [deletingBoard, setDeletingBoard] = useState<PluginBoard | null>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const closeMoreMenu = useCallback(() => setIsMoreMenuOpen(false), []);
  usePopupLayer(isMoreMenuOpen, closeMoreMenu);

  useEffect(() => {
    if (!isMoreMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && moreMenuRef.current?.contains(target)) return;
      setIsMoreMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isMoreMenuOpen]);

  useEffect(() => {
    setIsMoreMenuOpen(false);
  }, [activeBoardId]);

  const openNewBoardModal = () => {
    setIsMoreMenuOpen(false);
    setNewBoardNodeId(selectedNode?.id ?? nodes[0]?.id ?? "");
    setNewBoardTitle("");
    setIsNewBoardModalOpen(true);
  };

  const openRenameBoardModal = (board: PluginBoard) => {
    setIsMoreMenuOpen(false);
    setRenameTitle(board.title);
    setRenameError("");
    setRenamingBoard(board);
  };

  const handleConfirmRenameBoard = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!renamingBoard || isRenamingBoard) return;
    const trimmed = renameTitle.trim();
    if (!trimmed) {
      setRenameError("Enter a board name.");
      return;
    }
    setIsRenamingBoard(true);
    setRenameError("");
    const updatedAt = Date.now();
    try {
      await renamePluginBoardRecord(renamingBoard.id, trimmed, updatedAt);
      setBoards((items) =>
        items
          .map((item) =>
            item.id === renamingBoard.id
              ? { ...item, title: trimmed, updated_at: updatedAt }
              : item
          )
          .sort(
            (left, right) =>
              right.updated_at - left.updated_at ||
              right.created_at - left.created_at
          )
      );
      setRenamingBoard(null);
      onToast(`Renamed board to "${trimmed}".`);
    } catch (error) {
      onToast(`Couldn't rename board: ${errorMessage(error)}`);
    } finally {
      setIsRenamingBoard(false);
    }
  };

  const handleConfirmDeleteBoard = async () => {
    if (!deletingBoard) return;
    const target = deletingBoard;
    if (pendingSceneRef.current?.boardId === target.id) {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingSceneRef.current = null;
    }
    await deletePluginBoardRecord(target.id);
    const remaining = boards.filter((board) => board.id !== target.id);
    setBoards(remaining);
    if (activeBoardId === target.id) {
      setActiveBoardId(remaining[0]?.id ?? null);
      setSceneError(null);
    }
    setDeletingBoard(null);
    onToast(`Deleted "${target.title}".`);
  };

  const handleResetCorruptBoard = async (board: PluginBoard) => {
    const updatedAt = Date.now();
    try {
      await savePluginBoardScene(board.id, EMPTY_SCENE, updatedAt, true);
      setBoards((items) =>
        items.map((item) =>
          item.id === board.id
            ? { ...item, scene_json: EMPTY_SCENE, updated_at: updatedAt }
            : item
        )
      );
      setSceneError(null);
      onToast(`Reset "${board.title}" to a blank board.`);
    } catch (error) {
      onToast(`Couldn't reset board: ${errorMessage(error)}`);
    }
  };

  const handleConfirmNewBoard = async () => {
    if (isCreatingBoard) return;
    const chosenNode =
      nodes.find((node) => node.id === newBoardNodeId) ?? null;
    setIsCreatingBoard(true);
    try {
      await createBoard(chosenNode, newBoardTitle);
      setIsNewBoardModalOpen(false);
    } finally {
      setIsCreatingBoard(false);
    }
  };

  const matchesBoardSearch = (board: PluginBoard) =>
    sidebarCollapsed ||
    normalizedBoardSearch.length === 0 ||
    `${board.title} ${board.node_title ?? ""}`
      .toLocaleLowerCase()
      .includes(normalizedBoardSearch);
  const visibleBoards = workspaceBoards.filter(matchesBoardSearch);
  const pinnedBoards = visibleBoards
    .filter((board) => board.pinned_at !== null)
    .sort(
      (left, right) =>
        (right.pinned_at ?? 0) - (left.pinned_at ?? 0) ||
        right.updated_at - left.updated_at
    );
  const recentBoards = visibleBoards
    .filter((board) => board.pinned_at === null)
    .sort(
      (left, right) =>
        right.updated_at - left.updated_at ||
        right.created_at - left.created_at
    );
  const renderBoardRow = (board: PluginBoard) => {
    const subtitle =
      board.node_title ??
      (board.node_id === null ? "Board" : "Deleted concept");
    const isPinned = board.pinned_at !== null;
    return (
      <SidebarRecentRow
        title={board.title}
        subtitle={subtitle}
        active={board.id === activeBoardId}
        collapsed={sidebarCollapsed}
        pinned={isPinned}
        onSelect={() => activateBoard(board)}
        actions={
          <button
            type="button"
            disabled={updatingPinnedBoardId !== null}
            onClick={() => void toggleBoardPin(board, !isPinned)}
            title={isPinned ? "Unpin board" : "Pin board"}
            aria-label={`${isPinned ? "Unpin" : "Pin"} ${board.title}`}
            className={`mobile-action-control rounded-xs p-1 text-ink-3 opacity-0 transition hover:bg-[var(--color-selected)] hover:text-accent group-hover:opacity-100 focus-visible:opacity-100 disabled:cursor-wait disabled:opacity-50 ${
              isPinned ? "opacity-100 text-accent" : ""
            }`}
          >
            {updatingPinnedBoardId === board.id ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            ) : (
              <Pin className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            )}
          </button>
        }
      />
    );
  };

  return (
    <>
      {sidebarPortalTarget &&
        createPortal(
          <aside className="flex w-full min-w-0 shrink-0 flex-col bg-rail">
            <div className={sidebarCollapsed ? "space-y-2 py-1" : "space-y-2"}>
          {loadError &&
            (sidebarCollapsed ? (
              <div
                role="alert"
                title={`Couldn't load boards: ${loadError}`}
                className="mx-auto grid h-10 w-10 place-items-center rounded-control text-danger"
              >
                <AlertTriangle className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                <span className="sr-only">Couldn't load boards: {loadError}</span>
              </div>
            ) : (
              <p
                role="alert"
                className="rounded-card border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] p-2 text-[12px] leading-4 text-danger"
              >
                Couldn't load boards: {loadError}
              </p>
            ))}
          {!sidebarCollapsed &&
            boardsLoaded &&
            !loadError &&
            workspaceBoards.length === 0 && (
            <p className="px-2.5 text-[12px] leading-5 text-ink-3">
              Select New board to create a board.
            </p>
          )}
          {!sidebarCollapsed &&
            boardsLoaded &&
            !loadError &&
            workspaceBoards.length > 0 &&
            visibleBoards.length === 0 && (
              <p className="px-2.5 py-3 text-[12px] text-ink-3">
                No boards match "{boardSearchQuery.trim()}".
              </p>
            )}
              <div className="space-y-0">
                <SidebarRecentList
                  items={[...pinnedBoards, ...recentBoards]}
                  getKey={(board) => board.id}
                  isPinned={(board) => board.pinned_at !== null}
                  sidebarCollapsed={sidebarCollapsed}
                  recentCollapsed={isRecentBoardsCollapsed}
                  onRecentCollapsedChange={setIsRecentBoardsCollapsed}
                  renderItem={renderBoardRow}
                />
              </div>
            </div>
          </aside>,
          sidebarPortalTarget
        )}

      <div
        className="excalidraw-workspace flex h-full min-h-0 min-w-0 flex-1 flex-col bg-raised pt-[calc(48px+env(safe-area-inset-top))] pb-[env(safe-area-inset-bottom)] shell:pt-0 shell:pb-0"
      >
        {(activeBoard || workspaceBoards.length > 0) && (
          <div
            className={`${
              activeBoard ? "flex" : "flex shell:hidden"
            } min-h-12 shrink-0 items-center justify-between gap-2 border-b border-hairline bg-canvas px-3 py-1.5 shell:min-h-10 shell:px-4 shell:py-1`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {workspaceBoards.length > 1 || (!activeBoard && workspaceBoards.length > 0) ? (
                <div className="relative min-w-0 max-w-[260px]">
                  <select
                    aria-label="Switch board"
                    value={activeBoard?.id ?? ""}
                    onChange={(event) => {
                      const next = workspaceBoards.find(
                        (board) => board.id === event.target.value
                      );
                      if (next) activateBoard(next);
                    }}
                    className="min-h-11 w-full max-w-[260px] appearance-none truncate rounded-control border border-transparent bg-transparent py-1 pl-2 pr-7 text-[13px] font-medium text-ink-1 outline-none transition-colors hover:bg-[var(--color-hover)] focus:border-strong-line focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-8"
                  >
                    {!activeBoard && (
                      <option value="">Select a board…</option>
                    )}
                    {workspaceBoards.map((board) => (
                      <option key={board.id} value={board.id}>
                        {board.title}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                </div>
              ) : (
                <span className="truncate px-1 text-[13px] font-medium text-ink-1">
                  {activeBoard?.title}
                </span>
              )}
              {activeBoard?.node_id && (() => {
                const linkedNode = nodes.find(
                  (node) => node.id === activeBoard.node_id
                );
                if (!linkedNode) return null;
                return (
                  <button
                    type="button"
                    onClick={() => void onSelectNode(linkedNode.id)}
                    className="hidden min-w-0 max-w-[200px] items-center gap-1 rounded-control px-2 py-1 text-[12px] text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:inline-flex"
                    title={`Open concept: ${linkedNode.title}`}
                  >
                    <GitBranch
                      className="h-3 w-3 shrink-0"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                    <span className="truncate">{linkedNode.title}</span>
                  </button>
                );
              })()}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={openNewBoardModal}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                <span>
                  New<span className="hidden sm:inline"> board</span>
                </span>
              </Button>

              {activeBoard && (
                <div ref={moreMenuRef} className="relative">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Board actions"
                    aria-haspopup="menu"
                    aria-expanded={isMoreMenuOpen}
                    onClick={() => setIsMoreMenuOpen((open) => !open)}
                  >
                    <MoreHorizontal className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  </Button>
                  {isMoreMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Board options"
                      className="absolute right-0 top-full z-40 mt-1.5 w-44 rounded-card border border-hairline bg-overlay p-1 shadow-overlay"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => openRenameBoardModal(activeBoard)}
                        className="flex min-h-11 w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] shell:min-h-8"
                      >
                        <Pencil className="h-3.5 w-3.5 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                        Rename board
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          setDeletingBoard(activeBoard);
                        }}
                        className="flex min-h-11 w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-[13px] font-medium text-danger transition-colors hover:bg-[var(--color-danger-soft)] shell:min-h-8"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                        Delete board
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div
          className="relative h-full min-h-0 min-w-0 w-full flex-1"
          onWheelCapture={(event) =>
            handleExcalidrawTrackpadZoom(event, excalidrawAPIRef.current)
          }
        >
          {activeBoard && initialData ? (
            <Excalidraw
              key={activeBoard.id}
              initialData={initialData}
              excalidrawAPI={(api) => {
                excalidrawAPIRef.current = api;
              }}
              theme={appearanceMode}
              onChange={(elements, appState, files) =>
                handleSceneChange(
                  activeBoard.id,
                  elements,
                  appState,
                  files
                )
              }
            />
          ) : activeBoard && sceneError ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
              <p className="max-w-md text-[13px] leading-5 text-danger">
                Couldn't open this board: {sceneError}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleResetCorruptBoard(activeBoard)}
                >
                  Reset board
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setDeletingBoard(activeBoard)}
                >
                  Delete board
                </Button>
              </div>
            </div>
          ) : activeBoard ? (
            <SceneValidator
              board={activeBoard}
              onError={setSceneError}
            />
          ) : !boardsLoaded ? (
            <div className="flex h-full items-center justify-center bg-canvas p-8 text-center">
              <div className="flex items-center gap-2 text-[13px] text-ink-3">
                <LoaderCircle
                  className="h-4 w-4 animate-spin"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
                <span>Loading boards…</span>
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center bg-canvas p-8 text-center">
              <div className="flex max-w-sm flex-col items-center rounded-card border border-hairline bg-raised px-6 py-7 shadow-card">
                <Shapes className="h-7 w-7 text-ink-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                <h2 className="mt-3 font-serif text-[20px] font-medium tracking-[-0.015em] text-ink-1">
                  Your boards
                </h2>
                <p className="mt-1 max-w-xs text-[13px] leading-5 text-ink-2">
                  Create a board to sketch diagrams and notes.
                </p>
                <Button
                  variant="primary"
                  className="mt-4"
                  onClick={openNewBoardModal}
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  New board
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <Dialog
        open={isNewBoardModalOpen}
        onClose={() => {
          if (!isCreatingBoard) setIsNewBoardModalOpen(false);
        }}
        titleId="new-excalidraw-board-title"
        preventClose={isCreatingBoard}
        mobilePresentation="sheet"
        backdropClassName="bg-[var(--color-scrim)] backdrop-blur-[2px]"
        panelClassName="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-t-sheet border border-b-0 border-hairline bg-overlay p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink-1 shadow-overlay shell:rounded-modal shell:border-b shell:pb-5"
      >
        <div className="flex items-center justify-between">
          <h2
            id="new-excalidraw-board-title"
            className="font-serif text-[20px] font-medium tracking-[-0.015em] text-ink-1"
          >
            New board
          </h2>
          <Button
            variant="ghost"
            size="icon"
            disabled={isCreatingBoard}
            onClick={() => setIsNewBoardModalOpen(false)}
            aria-label="Close new board dialog"
          >
            <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </Button>
        </div>

        <div className="mt-4 space-y-3.5">
          <div>
            <p className="text-[13px] font-medium text-ink-1">Concept</p>
            {nodes.length === 0 ? (
              <p className="mt-1.5 rounded-control border border-hairline bg-well px-3 py-2 text-[12px] text-ink-3">
                No concepts in this study space yet.
              </p>
            ) : (
              <div
                role="listbox"
                aria-label="Select concept for new board"
                className="mt-1.5 max-h-48 divide-y divide-hairline overflow-y-auto rounded-card border border-hairline bg-well p-1"
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={newBoardNodeId === ""}
                  onClick={() => setNewBoardNodeId("")}
                  className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-left text-[13px] transition-colors shell:min-h-8 ${
                    newBoardNodeId === ""
                      ? "bg-[var(--color-selected)] font-medium text-ink-1"
                      : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Shapes className="h-3.5 w-3.5 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    <span className="truncate">General board (no concept)</span>
                  </span>
                  {newBoardNodeId === "" && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  )}
                </button>
                {nodes.map((node) => {
                  const active = newBoardNodeId === node.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => setNewBoardNodeId(node.id)}
                      className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-left text-[13px] transition-colors shell:min-h-8 ${
                        active
                          ? "bg-[var(--color-selected)] font-medium text-ink-1"
                          : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <GitBranch className="h-3.5 w-3.5 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                        <span className="truncate">{node.title}</span>
                      </span>
                      {active && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <label className="block text-[13px] font-medium text-ink-1">
            Board name{" "}
            <span className="font-normal text-ink-3">(optional)</span>
            <input
              type="text"
              maxLength={100}
              value={newBoardTitle}
              onChange={(event) => setNewBoardTitle(event.target.value)}
              placeholder={(() => {
                const selected = nodes.find((n) => n.id === newBoardNodeId);
                return selected ? `${selected.title} board` : "Untitled board";
              })()}
              className="mt-1.5 w-full select-text rounded-control border border-hairline bg-well px-3 py-2 text-[14px] font-normal text-ink-1 outline-none placeholder:text-ink-3 focus:border-[var(--color-accent)]"
            />
          </label>
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-3.5">
          <Button
            variant="ghost"
            disabled={isCreatingBoard}
            onClick={() => setIsNewBoardModalOpen(false)}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={isCreatingBoard}
            onClick={() => void handleConfirmNewBoard()}
          >
            {isCreatingBoard ? "Creating…" : "Create board"}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={renamingBoard !== null}
        onClose={() => {
          if (!isRenamingBoard) {
            setRenamingBoard(null);
            setRenameError("");
          }
        }}
        titleId="rename-excalidraw-board-title"
        preventClose={isRenamingBoard}
        mobilePresentation="sheet"
        backdropClassName="bg-[var(--color-scrim)] backdrop-blur-[2px]"
        panelClassName="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-t-sheet border border-b-0 border-hairline bg-overlay p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink-1 shadow-overlay shell:rounded-modal shell:border-b shell:pb-5"
      >
        <form onSubmit={(event) => void handleConfirmRenameBoard(event)}>
          <div className="flex items-center justify-between">
            <h2
              id="rename-excalidraw-board-title"
              className="font-serif text-[20px] font-medium tracking-[-0.015em] text-ink-1"
            >
              Rename board
            </h2>
            <Button
              variant="ghost"
              size="icon"
              disabled={isRenamingBoard}
              onClick={() => {
                setRenamingBoard(null);
                setRenameError("");
              }}
              aria-label="Close rename board dialog"
            >
              <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </Button>
          </div>
          <label className="mt-4 block text-[13px] font-medium text-ink-1">
            Board name
            <input
              type="text"
              maxLength={100}
              value={renameTitle}
              onChange={(event) => {
                setRenameTitle(event.target.value);
                if (renameError) setRenameError("");
              }}
              className="mt-1.5 min-h-11 w-full select-text rounded-control border border-hairline bg-well px-3 py-2 text-[16px] font-normal text-ink-1 outline-none placeholder:text-ink-3 focus:border-[var(--color-accent)] shell:min-h-0 shell:text-[14px]"
            />
          </label>
          {renameError && (
            <p role="alert" className="mt-2 text-[12px] text-danger">
              {renameError}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2 border-t border-hairline pt-3.5">
            <Button
              variant="ghost"
              disabled={isRenamingBoard}
              onClick={() => {
                setRenamingBoard(null);
                setRenameError("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={isRenamingBoard}
            >
              {isRenamingBoard ? "Saving…" : "Save name"}
            </Button>
          </div>
        </form>
      </Dialog>

      {deletingBoard && (
        <ConfirmDeleteModal
          title="Delete board?"
          itemName={deletingBoard.title}
          description="This permanently removes this board and its drawing. This can't be undone."
          deleteLabel="Delete board"
          onCancel={() => setDeletingBoard(null)}
          onConfirm={handleConfirmDeleteBoard}
          onError={(error) =>
            onToast(`Couldn't delete board: ${errorMessage(error)}`)
          }
        />
      )}
    </>
  );
}

function SceneValidator({
  board,
  onError,
}: {
  board: PluginBoard;
  onError: (message: string) => void;
}) {
  useEffect(() => {
    try {
      parseScene(board.scene_json);
    } catch (error) {
      onError(errorMessage(error));
    }
  }, [board, onError]);
  return null;
}





