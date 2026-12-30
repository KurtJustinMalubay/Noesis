import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  GitBranch,
  LoaderCircle,
  Pin,
  Plus,
  Shapes,
  X,
} from "lucide-react";
import { Excalidraw } from "@excalidraw/excalidraw";
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
  ExcalidrawProps,
} from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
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
import { handleExcalidrawTrackpadZoom } from "../../../utils/excalidrawTrackpadZoom";
import { SidebarRecentList } from "../../workspace/components/SidebarRecentList";
import { SidebarRecentRow } from "../../workspace/components/SidebarRecentRow";
import { Dialog } from "../../../shared/ui/Dialog";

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
  onSelectNode: _onSelectNode,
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

  useEffect(() => {
    if (!isNewBoardModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isCreatingBoard) {
        setIsNewBoardModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isNewBoardModalOpen, isCreatingBoard]);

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
            className={`mobile-action-control rounded p-1 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-selected)] hover:text-[var(--color-accent)] group-hover:opacity-100 focus-visible:opacity-100 disabled:cursor-wait disabled:opacity-50 ${
              isPinned ? "opacity-100 text-[var(--color-accent)]" : ""
            }`}
          >
            {updatingPinnedBoardId === board.id ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Pin className="h-3.5 w-3.5" />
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
          <aside className="flex w-full min-w-0 shrink-0 flex-col bg-[var(--color-sidebar)]">
            <div className={sidebarCollapsed ? "space-y-2 py-1" : "space-y-2"}>
          {loadError &&
            (sidebarCollapsed ? (
              <div
                role="alert"
                title={`Couldn't load boards: ${loadError}`}
                className="mx-auto grid h-10 w-10 place-items-center rounded-lg text-rose-700"
              >
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">Couldn't load boards: {loadError}</span>
              </div>
            ) : (
              <p
                role="alert"
                className="rounded-lg border border-rose-300 bg-rose-50 p-2 text-[10px] leading-4 text-rose-800"
              >
                Couldn't load boards: {loadError}
              </p>
            ))}
          {!sidebarCollapsed &&
            boardsLoaded &&
            !loadError &&
            workspaceBoards.length === 0 && (
            <p className="px-2.5 text-[11px] leading-5 text-[var(--color-muted)]">
              Select New board to create a board.
            </p>
          )}
          {!sidebarCollapsed &&
            boardsLoaded &&
            !loadError &&
            workspaceBoards.length > 0 &&
            visibleBoards.length === 0 && (
              <p className="px-2.5 py-3 text-[11px] text-[var(--color-muted)]">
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
        className="excalidraw-workspace flex h-full min-h-0 min-w-0 flex-1 bg-[var(--color-panel)]"
      >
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
            <div className="flex h-full items-center justify-center p-8 text-center">
              <p className="max-w-md text-xs leading-5 text-rose-700">
                Couldn't open this board: {sceneError}
              </p>
            </div>
          ) : activeBoard ? (
            <SceneValidator
              board={activeBoard}
              onError={setSceneError}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center">
              <Shapes className="h-8 w-8 text-[var(--color-muted)]" />
              <p className="mt-3 text-sm font-semibold">Your boards</p>
              <p className="mt-1 max-w-xs text-[11px] leading-5 text-[var(--color-muted)]">
                Create a board to sketch diagrams and notes.
              </p>
              <button
                type="button"
                onClick={() => setIsNewBoardModalOpen(true)}
                className="btn-tactile btn-tactile-primary mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New board
              </button>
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
        backdropClassName="bg-[#253641]/25 backdrop-blur-[3px]"
        panelClassName="w-full max-w-sm rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5 text-[var(--color-ink)] shadow-[0_24px_70px_rgba(27,39,47,0.2)]"
      >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Plus className="h-4 w-4 text-[var(--color-accent)]" />
                <span id="new-excalidraw-board-title">New board</span>
              </div>
              <button
                type="button"
                disabled={isCreatingBoard}
                onClick={() => setIsNewBoardModalOpen(false)}
                aria-label="Close new board dialog"
                className="rounded-lg p-1 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <p className="text-[11px] font-semibold text-[var(--color-ink)]">
                  Concept
                </p>
                {nodes.length === 0 ? (
                  <p className="mt-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-2 text-[11px] text-[var(--color-muted)]">
                    No concepts in this study space yet.
                  </p>
                ) : (
                  <div
                    role="listbox"
                    aria-label="Select concept for new board"
                    className="mt-1.5 max-h-48 space-y-0.5 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-canvas)] p-1"
                  >
                    {nodes.map((node) => {
                      const active = newBoardNodeId === node.id;
                      return (
                        <button
                          key={node.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => setNewBoardNodeId(node.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                            active
                              ? "bg-[var(--color-selected)] font-semibold text-[var(--color-ink)]"
                              : "text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
                            <span className="truncate">{node.title}</span>
                          </span>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <label className="block text-[11px] font-semibold text-[var(--color-ink)]">
                Board name{" "}
                <span className="font-normal text-[var(--color-muted)]">
                  (optional)
                </span>
                <input
                  type="text"
                  maxLength={100}
                  value={newBoardTitle}
                  onChange={(event) => setNewBoardTitle(event.target.value)}
                  placeholder={(() => {
                    const selected = nodes.find((n) => n.id === newBoardNodeId);
                    return selected ? `${selected.title} board` : "Untitled board";
                  })()}
                  className="mt-1.5 w-full select-text rounded-xl border border-[var(--color-border)] bg-[var(--color-canvas)] px-3 py-2 text-xs font-normal text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)]"
                />
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={isCreatingBoard}
                onClick={() => setIsNewBoardModalOpen(false)}
                className="rounded-lg px-3.5 py-2 text-xs font-medium text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isCreatingBoard}
                onClick={() => void handleConfirmNewBoard()}
                className="rounded-lg bg-[var(--color-accent-button)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-95 disabled:opacity-50"
              >
                {isCreatingBoard ? "Creating…" : "Create board"}
              </button>
            </div>
      </Dialog>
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





