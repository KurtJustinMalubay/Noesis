import { useEffect, useMemo, useRef, useState, type ComponentType, type UIEvent } from "react";
import {
  Archive,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  Database,
  FolderKanban,
  GitBranch,
  GraduationCap,
  Home,
  Layers,
  LoaderCircle,
  MessageSquareText,
  Moon,
  MoreHorizontal,
  Pin,
  PanelLeftClose,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings,
  SquarePen,
  Sun,
  Trash2,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { ExcalidrawIcon } from "../../../shared/ui/ExcalidrawIcon";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ScreenSpacePopover } from "../../../shared/ui/ScreenSpacePopover";
import { MOBILE_SHELL_MEDIA_QUERY } from "../../../utils/platform";
import { SidebarSectionHeader } from "./SidebarSectionHeader";
import { SidebarRecentList } from "./SidebarRecentList";
import { SidebarRecentRow } from "./SidebarRecentRow";
import type { CurriculumTree, GraphNode, Workspace } from "../../../types/domain";
import noesisLogo from "../../../assets/noesis-nobg.svg";
import { useDebouncedValue } from "../../../hooks/useDebouncedValue";
import { ConfirmDeleteModal } from "../../../shared/layout/ConfirmDeleteModal";
import { SidebarMomentumCard } from "../../../shared/layout/MomentumStrip";
import type {
  WorkspaceDeletionSummary,
  WorkspaceProgressSummary,
} from "../../../db/repositories/workspaceRepo";
import type { CurriculumTreeProgressSummary } from "../../../db/repositories/curriculumTreeRepo";
import type { TutorThread } from "../../../db/repositories/tutorRepo";

interface WorkspaceSidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  isLockedView: boolean;
  isExcalidrawActive: boolean;
  onExcalidrawSidebarSlotChange: (element: HTMLDivElement | null) => void;
  onNewExcalidrawBoard: () => void;
  hasExcalidrawLesson: boolean;
  isExcalidrawLessonOpen: boolean;
  onToggleExcalidrawLesson: () => void;
  excalidrawBoardSearchQuery: string;
  onExcalidrawBoardSearchQueryChange: (query: string) => void;
  workspaces: Workspace[];
  archivedWorkspaces: Workspace[];
  workspaceProgress: Record<string, WorkspaceProgressSummary>;
  activeWorkspaceId: string | null;
  nodes: GraphNode[];
  documentCount: number;
  openArchiveRequest: number;
  onToggle: () => void;
  onSelect: (id: string) => Promise<void>;
  onArchive: (id: string) => Promise<void>;
  onToggleWorkspacePin: (id: string, pinned: boolean) => Promise<void>;
  onRestore: (id: string) => Promise<void>;
  onPermanentlyDelete: (id: string) => Promise<void>;
  onGetDeleteSummary: (id: string) => Promise<WorkspaceDeletionSummary>;
  onNewWorkspace: () => void;
  onReview: () => void;
  flashcardsEnabled: boolean;
  isDashboardActive: boolean;
  isCurriculumActive: boolean;
  currentView: "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar";
  onNavigate: (
    view: "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar"
  ) => void;
  studyCalendarEnabled: boolean;
  excalidrawEnabled: boolean;
  curriculumTrees: CurriculumTree[];
  archivedCurriculumTrees: CurriculumTree[];
  curriculumTreeProgress: Record<string, CurriculumTreeProgressSummary>;
  selectedCurriculumTreeId: string | null;
  onSelectCurriculumTree: (id: string) => void;
  onToggleCurriculumTreePin: (
    id: string,
    pinned: boolean
  ) => Promise<void>;
  onRenameCurriculumTree: (id: string, title: string) => Promise<void>;
  onArchiveCurriculumTree: (id: string) => Promise<void>;
  onRestoreCurriculumTree: (id: string) => Promise<void>;
  onDeleteArchivedCurriculumTree: (id: string) => Promise<void>;
  onNewCurriculumMap: () => void;
  onNewChat: () => void;
  appearanceMode: "light" | "dark";
  onToggleAppearanceMode: () => void;
  recentTutorThreads: TutorThread[];
  onToggleTutorThreadPin: (
    threadId: string,
    pinned: boolean
  ) => Promise<void>;
  onSelectTutorThread: (thread: TutorThread) => void;
  onVault: () => void;
  onSettings: () => void;
  onEditProfile: () => void;
  profileName: string;
  profileFocus: string;
  profileAvatar: string;
  onToast: (message: string) => void;
}

const RECENT_PAGE_SIZE = 10;
const RECENT_COMPACT_COUNT = 5;

export function WorkspaceSidebar({
  collapsed,
  mobileOpen,
  isLockedView,
  isExcalidrawActive,
  onExcalidrawSidebarSlotChange,
  onNewExcalidrawBoard,
  hasExcalidrawLesson,
  isExcalidrawLessonOpen,
  onToggleExcalidrawLesson,
  excalidrawBoardSearchQuery,
  onExcalidrawBoardSearchQueryChange,
  workspaces,
  archivedWorkspaces,
  workspaceProgress,
  activeWorkspaceId,
  nodes,
  documentCount,
  openArchiveRequest,
  onToggle,
  onSelect,
  onArchive,
  onToggleWorkspacePin,
  onRestore,
  onPermanentlyDelete,
  onGetDeleteSummary,
  onNewWorkspace,
  onReview,
  flashcardsEnabled,
  isDashboardActive,
  isCurriculumActive,
  currentView,
  onNavigate,
  studyCalendarEnabled,
  excalidrawEnabled,
  curriculumTrees,
  archivedCurriculumTrees,
  curriculumTreeProgress,
  selectedCurriculumTreeId,
  onSelectCurriculumTree,
  onToggleCurriculumTreePin,
  onRenameCurriculumTree,
  onArchiveCurriculumTree,
  onRestoreCurriculumTree,
  onDeleteArchivedCurriculumTree,
  onNewCurriculumMap,
  onNewChat,
  appearanceMode,
  onToggleAppearanceMode,
  recentTutorThreads,
  onToggleTutorThreadPin,
  onSelectTutorThread,
  onVault,
  onSettings,
  onEditProfile,
  profileName,
  profileFocus,
  profileAvatar,
  onToast,
}: WorkspaceSidebarProps) {
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    window.matchMedia(MOBILE_SHELL_MEDIA_QUERY).matches
  );
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [visibleRecentLimit, setVisibleRecentLimit] = useState(RECENT_PAGE_SIZE);
  const [isPinnedCollapsed, setIsPinnedCollapsed] = useState(false);
  const [isRecentCollapsed, setIsRecentCollapsed] = useState(false);
  const [isWorkspaceRecentCollapsed, setIsWorkspaceRecentCollapsed] =
    useState(false);
  const [isCurriculumRecentCollapsed, setIsCurriculumRecentCollapsed] =
    useState(false);
  const [isRecentExpanded, setIsRecentExpanded] = useState(false);
  const [updatingPinnedThreadId, setUpdatingPinnedThreadId] = useState<
    string | null
  >(null);
  const [updatingPinnedWorkspaceId, setUpdatingPinnedWorkspaceId] = useState<
    string | null
  >(null);
  const [
    updatingPinnedCurriculumTreeId,
    setUpdatingPinnedCurriculumTreeId,
  ] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [curriculumQuery, setCurriculumQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const [showArchivedWorkspaces, setShowArchivedWorkspaces] = useState(false);
  const [showArchivedCurriculumTrees, setShowArchivedCurriculumTrees] =
    useState(false);
  const [curriculumTreeToDelete, setCurriculumTreeToDelete] =
    useState<CurriculumTree | null>(null);
  const [curriculumTreeToArchive, setCurriculumTreeToArchive] =
    useState<CurriculumTree | null>(null);
  const [editingCurriculumTreeId, setEditingCurriculumTreeId] = useState<
    string | null
  >(null);
  const [curriculumTitleDraft, setCurriculumTitleDraft] = useState("");
  const [isSavingCurriculumAction, setIsSavingCurriculumAction] =
    useState(false);
  const [isDeletingCurriculumTree, setIsDeletingCurriculumTree] =
    useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    sidebar
      .querySelector<HTMLButtonElement>('[aria-label="Close navigation menu"]')
      ?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        sidebar.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter(
        (element) =>
          element.getClientRects().length > 0 &&
          element.getAttribute("aria-hidden") !== "true"
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeElement = document.activeElement;
      if (
        event.shiftKey &&
        (activeElement === first || !sidebar.contains(activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (activeElement === last || !sidebar.contains(activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };

    sidebar.addEventListener("keydown", handleKeyDown);
    return () => sidebar.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);
  const [confirmationTarget, setConfirmationTarget] = useState<{
    workspace: Workspace;
    summary: WorkspaceDeletionSummary;
    action: "archive" | "delete";
  } | null>(null);
  const [loadingWorkspaceAction, setLoadingWorkspaceAction] = useState<{
    id: string;
    action: "archive" | "delete" | "restore";
  } | null>(null);
  const [loadingWorkspaceId, setLoadingWorkspaceId] = useState<string | null>(
    null
  );
  const [isWorkspaceProgressVisible, setIsWorkspaceProgressVisible] =
    useState(false);
  const workspaceProgressTimerRef = useRef<number | null>(null);
  const workspaceProgressVisibleAtRef = useRef<number | null>(null);
  const debouncedQuery = useDebouncedValue(query);
  const debouncedCurriculumQuery = useDebouncedValue(curriculumQuery);
  const filteredWorkspaces = useMemo(() => {
    const normalizedQuery = debouncedQuery.trim().toLowerCase();
    if (!normalizedQuery) return workspaces;
    return workspaces.filter(
      (workspace) =>
        workspace.title.toLowerCase().includes(normalizedQuery) ||
        workspace.root_domain.toLowerCase().includes(normalizedQuery)
    );
  }, [debouncedQuery, workspaces]);
  const filteredArchivedWorkspaces = useMemo(() => {
    const normalizedQuery = debouncedQuery.trim().toLowerCase();
    if (!normalizedQuery) return archivedWorkspaces;
    return archivedWorkspaces.filter(
      (workspace) =>
        workspace.title.toLowerCase().includes(normalizedQuery) ||
        workspace.root_domain.toLowerCase().includes(normalizedQuery)
    );
  }, [archivedWorkspaces, debouncedQuery]);
  const filteredCurriculumTrees = useMemo(() => {
    const normalizedQuery = debouncedCurriculumQuery.trim().toLowerCase();
    if (!normalizedQuery) return curriculumTrees;
    return curriculumTrees.filter((tree) =>
      tree.title.toLowerCase().includes(normalizedQuery)
    );
  }, [curriculumTrees, debouncedCurriculumQuery]);
  const pinnedWorkspaces = useMemo(
    () =>
      filteredWorkspaces
        .filter((workspace) => workspace.pinned_at !== null)
        .sort(
          (left, right) =>
            (right.pinned_at ?? 0) - (left.pinned_at ?? 0) ||
            right.updated_at - left.updated_at
        ),
    [filteredWorkspaces]
  );
  const recentWorkspaces = useMemo(
    () =>
      filteredWorkspaces
        .filter((workspace) => workspace.pinned_at === null)
        .sort((left, right) => right.updated_at - left.updated_at),
    [filteredWorkspaces]
  );
  const pinnedCurriculumTrees = useMemo(
    () =>
      filteredCurriculumTrees
        .filter((tree) => tree.pinned_at !== null)
        .sort(
          (left, right) =>
            (right.pinned_at ?? 0) - (left.pinned_at ?? 0) ||
            right.updated_at - left.updated_at
        ),
    [filteredCurriculumTrees]
  );
  const recentCurriculumTrees = useMemo(
    () =>
      filteredCurriculumTrees
        .filter((tree) => tree.pinned_at === null)
        .sort((left, right) => right.updated_at - left.updated_at),
    [filteredCurriculumTrees]
  );
  const visibleCurriculumTrees = useMemo(
    () => [...pinnedCurriculumTrees, ...recentCurriculumTrees],
    [pinnedCurriculumTrees, recentCurriculumTrees]
  );
  const visibleWorkspaceList = useMemo(
    () => [
      ...pinnedWorkspaces,
      ...recentWorkspaces.slice(
        0,
        isRecentExpanded || debouncedQuery.trim()
          ? visibleRecentLimit
          : RECENT_COMPACT_COUNT
      ),
    ],
    [
      debouncedQuery,
      isRecentExpanded,
      pinnedWorkspaces,
      recentWorkspaces,
      visibleRecentLimit,
    ]
  );
  const filteredArchivedCurriculumTrees = useMemo(() => {
    const normalizedQuery = debouncedCurriculumQuery.trim().toLowerCase();
    if (!normalizedQuery) return archivedCurriculumTrees;
    return archivedCurriculumTrees.filter((tree) =>
      tree.title.toLowerCase().includes(normalizedQuery)
    );
  }, [archivedCurriculumTrees, debouncedCurriculumQuery]);

  useEffect(
    () => () => {
      if (workspaceProgressTimerRef.current !== null) {
        window.clearTimeout(workspaceProgressTimerRef.current);
      }
    },
    []
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_SHELL_MEDIA_QUERY);
    const updateViewport = () => setIsCompactViewport(mediaQuery.matches);
    mediaQuery.addEventListener("change", updateViewport);
    return () => mediaQuery.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    if (isCompactViewport && !collapsed && !mobileOpen) onToggle();
  }, [isCompactViewport]);

  useEffect(() => {
    if (isSearchOpen && !collapsed) searchInputRef.current?.focus();
  }, [collapsed, isSearchOpen]);

  useEffect(() => {
    if (openArchiveRequest === 0) return;
    if (isCurriculumActive) setShowArchivedCurriculumTrees(true);
    else setShowArchivedWorkspaces(true);
  }, [isCurriculumActive, openArchiveRequest]);

  useEffect(() => {
    setVisibleRecentLimit(RECENT_PAGE_SIZE);
  }, [isDashboardActive, debouncedQuery]);

  const filteredTutorThreads = useMemo(() => {
    const needle = debouncedQuery.trim().toLowerCase();
    if (!needle) return recentTutorThreads;
    return recentTutorThreads.filter((thread) =>
      thread.title.toLowerCase().includes(needle)
    );
  }, [recentTutorThreads, debouncedQuery]);
  const pinnedTutorThreads = useMemo(
    () => filteredTutorThreads.filter((thread) => thread.pinned_at !== null),
    [filteredTutorThreads]
  );
  const filteredRecentTutorThreads = useMemo(
    () => filteredTutorThreads.filter((thread) => thread.pinned_at === null),
    [filteredTutorThreads]
  );

  const handleRecentScroll = (
    event: UIEvent<HTMLDivElement>,
    totalCount: number
  ) => {
    const container = event.currentTarget;
    if (
      container.scrollTop + container.clientHeight >=
      container.scrollHeight - 40
    ) {
      setVisibleRecentLimit((limit) =>
        limit < totalCount ? Math.min(totalCount, limit + RECENT_PAGE_SIZE) : limit
      );
    }
  };

  const handleSharedScroll = (event: UIEvent<HTMLDivElement>) => {
    if (isDashboardActive) {
      handleRecentScroll(event, filteredRecentTutorThreads.length);
    } else if (
      !isCurriculumActive &&
      !isExcalidrawActive &&
      !showArchivedWorkspaces
    ) {
      handleRecentScroll(event, recentWorkspaces.length);
    }
  };

  const toggleTutorThreadPin = async (
    thread: TutorThread,
    pinned: boolean
  ) => {
    if (updatingPinnedThreadId) return;
    setUpdatingPinnedThreadId(thread.id);
    try {
      await onToggleTutorThreadPin(thread.id, pinned);
      onToast(
        pinned
          ? `Pinned "${thread.title}".`
          : `Unpinned "${thread.title}".`
      );
    } catch (error) {
      console.error("Unable to update pinned tutor chat.", error);
      onToast("Couldn't update the pinned chat. Try again.");
    } finally {
      setUpdatingPinnedThreadId(null);
    }
  };

  const toggleWorkspacePin = async (
    workspace: Workspace,
    pinned: boolean
  ) => {
    if (updatingPinnedWorkspaceId) return;
    setUpdatingPinnedWorkspaceId(workspace.id);
    try {
      await onToggleWorkspacePin(workspace.id, pinned);
      onToast(
        pinned
          ? `Pinned study space "${workspace.title}".`
          : `Unpinned study space "${workspace.title}".`
      );
    } catch (error) {
      console.error("Unable to update pinned study space.", error);
      onToast("Couldn't update the pinned study space. Try again.");
    } finally {
      setUpdatingPinnedWorkspaceId(null);
    }
  };

  const toggleCurriculumTreePin = async (
    tree: CurriculumTree,
    pinned: boolean
  ) => {
    if (updatingPinnedCurriculumTreeId) return;
    setUpdatingPinnedCurriculumTreeId(tree.id);
    try {
      await onToggleCurriculumTreePin(tree.id, pinned);
      onToast(
        pinned ? `Pinned "${tree.title}".` : `Unpinned "${tree.title}".`
      );
    } catch (error) {
      console.error("Unable to update pinned curriculum map.", error);
      onToast("Couldn't update the pinned map. Try again.");
    } finally {
      setUpdatingPinnedCurriculumTreeId(null);
    }
  };

  const renderTutorThreadRow = (thread: TutorThread, isPinned: boolean) => (
    <div
      key={thread.id}
      className={`group relative flex w-full items-center rounded-control text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 ${
        collapsed ? "mb-0.5 justify-center" : "min-h-11 gap-1 px-1 shell:min-h-8"
      }`}
    >
      <button
        type="button"
        onClick={() => onSelectTutorThread(thread)}
        title={thread.title}
        className={`flex min-w-0 items-center rounded-control text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] ${
          collapsed
            ? "mx-auto h-9 w-9 justify-center"
            : "min-h-11 flex-1 gap-2 px-1.5 shell:min-h-8"
        }`}
      >
        <MessageSquareText
          className="h-3.5 w-3.5 shrink-0 text-ink-3"
          strokeWidth={ICON_STROKE_WIDTH}
          aria-hidden="true"
        />
        {!collapsed && (
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-1">
            {thread.title}
          </span>
        )}
      </button>
      {!collapsed && (
        <button
          type="button"
          onClick={() => void toggleTutorThreadPin(thread, !isPinned)}
          disabled={updatingPinnedThreadId !== null}
          title={isPinned ? "Unpin chat" : "Pin chat"}
          aria-label={`${isPinned ? "Unpin" : "Pin"} chat ${thread.title}`}
          className={`mobile-action-control grid h-7 w-7 shrink-0 place-items-center rounded-control transition hover:bg-[var(--color-selected)] disabled:cursor-wait disabled:opacity-60 ${
            isPinned
              ? "text-accent"
              : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          }`}
        >
          {updatingPinnedThreadId === thread.id ? (
            <LoaderCircle
              className="h-3.5 w-3.5 animate-spin"
              aria-hidden="true"
            />
          ) : (
            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      )}
      {collapsed && isPinned && (
        <Pin
          className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-accent"
          aria-label="Pinned chat"
        />
      )}
    </div>
  );

  const toggleSidebarSearch = () => {
    if (isSearchOpen) {
      setIsSearchOpen(false);
      setQuery("");
      setCurriculumQuery("");
      onExcalidrawBoardSearchQueryChange("");
      return;
    }
    if (collapsed) onToggle();
    setIsSearchOpen(true);
  };

  const selectWorkspace = async (id: string) => {
    if (loadingWorkspaceId) return;
    setLoadingWorkspaceId(id);
    setIsWorkspaceProgressVisible(false);
    workspaceProgressVisibleAtRef.current = null;
    workspaceProgressTimerRef.current = window.setTimeout(() => {
      workspaceProgressVisibleAtRef.current = Date.now();
      setIsWorkspaceProgressVisible(true);
    }, 160);
    try {
      await onSelect(id);
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    } finally {
      if (workspaceProgressTimerRef.current !== null) {
        window.clearTimeout(workspaceProgressTimerRef.current);
        workspaceProgressTimerRef.current = null;
      }
      const visibleAt = workspaceProgressVisibleAtRef.current;
      if (visibleAt !== null) {
        const remainingVisibleTime = Math.max(
          0,
          200 - (Date.now() - visibleAt)
        );
        if (remainingVisibleTime > 0) {
          await new Promise((resolve) =>
            window.setTimeout(resolve, remainingVisibleTime)
          );
        }
      }
      workspaceProgressVisibleAtRef.current = null;
      setLoadingWorkspaceId(null);
      setIsWorkspaceProgressVisible(false);
    }
  };

  const requestWorkspaceAction = async (
    workspace: Workspace,
    action: "archive" | "delete"
  ) => {
    if (loadingWorkspaceAction) return;
    setLoadingWorkspaceAction({ id: workspace.id, action });
    try {
      const summary = await onGetDeleteSummary(workspace.id);
      setConfirmationTarget({ workspace, summary, action });
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    } finally {
      setLoadingWorkspaceAction(null);
    }
  };

  const confirmWorkspaceAction = async () => {
    if (!confirmationTarget) return;
    const { workspace, action } = confirmationTarget;
    if (action === "archive") {
      await onArchive(workspace.id);
      onToast(`Moved "${workspace.title}" to Archive.`);
      return;
    }
    await onPermanentlyDelete(workspace.id);
    onToast(`Permanently deleted "${workspace.title}".`);
  };

  const restoreArchivedWorkspace = async (workspace: Workspace) => {
    if (loadingWorkspaceAction) return;
    setLoadingWorkspaceAction({ id: workspace.id, action: "restore" });
    try {
      await onRestore(workspace.id);
      onToast(`Restored "${workspace.title}".`);
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    } finally {
      setLoadingWorkspaceAction(null);
    }
  };

  const restoreArchivedCurriculumTree = async (tree: CurriculumTree) => {
    try {
      await onRestoreCurriculumTree(tree.id);
      onToast(`Restored "${tree.title}".`);
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    }
  };

  const permanentlyDeleteCurriculumTree = async () => {
    if (!curriculumTreeToDelete || isDeletingCurriculumTree) return;
    setIsDeletingCurriculumTree(true);
    try {
      await onDeleteArchivedCurriculumTree(curriculumTreeToDelete.id);
      onToast(`Permanently deleted "${curriculumTreeToDelete.title}".`);
      setCurriculumTreeToDelete(null);
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    } finally {
      setIsDeletingCurriculumTree(false);
    }
  };

  const masteredCount = nodes.filter((node) => node.status === "mastered").length;

  return (
    <>
    <aside
      id="app-sidebar-navigation"
      ref={sidebarRef}
      role={mobileOpen ? "dialog" : undefined}
      aria-modal={mobileOpen || undefined}
      aria-label={mobileOpen ? "Navigation menu" : "App sidebar"}
      data-collapsed={collapsed}
      data-locked-view={isLockedView}
      className={`relative z-20 flex h-full shrink-0 flex-col overflow-hidden border-r border-hairline bg-rail ${
        collapsed ? "w-16" : "w-[280px]"
      }`}
    >
      {/* Brand header */}
      <header className="relative h-14 shrink-0">
        <div
          className={`absolute top-1/2 flex -translate-y-1/2 items-center gap-2.5 ${
            isLockedView ? "left-1/2 -translate-x-1/2" : "left-3.5"
          }`}
        >
          {!isLockedView && collapsed ? (
            <button
              type="button"
              onClick={onToggle}
              title="Expand sidebar (Ctrl + \\)"
              aria-label="Expand sidebar"
              className="group/expand flex h-8 w-8 items-center justify-center rounded-control transition hover:ring-2 hover:ring-[var(--color-focus-ring)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
            >
              <img
                src={noesisLogo}
                alt=""
                className="h-7 w-7 object-contain motion-safe:transition-transform motion-safe:duration-150 group-hover/expand:scale-105 motion-reduce:transform-none"
              />
            </button>
          ) : (
            <img
              src={noesisLogo}
              alt=""
              className="h-7 w-7 shrink-0 object-contain"
            />
          )}
          <span
            aria-hidden={collapsed || isLockedView}
            className={`sidebar-crossfade sidebar-mobile-slim-hide text-[14px] font-semibold tracking-[-0.015em] text-ink-1 ${
              collapsed || isLockedView
                ? "pointer-events-none -translate-x-2 opacity-0"
                : "translate-x-0 opacity-100"
            }`}
          >
            Noesis
          </span>
        </div>
        {!isLockedView && (
          <div
            className={`absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5 motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-reduce:transition-none ${
              collapsed
                ? "pointer-events-none translate-x-2 opacity-0"
                : "translate-x-0 opacity-100"
            }`}
          >
            <button
              type="button"
              onClick={onToggleAppearanceMode}
              aria-label={
                appearanceMode === "dark"
                  ? "Switch to light mode"
                  : "Switch to dark mode"
              }
              title={
                appearanceMode === "dark"
                  ? "Switch to light mode"
                  : "Switch to dark mode"
              }
              tabIndex={collapsed ? -1 : 0}
              aria-hidden={collapsed}
              className="inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
            >
              {appearanceMode === "dark" ? (
                <Sun className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={toggleSidebarSearch}
              aria-label={isSearchOpen ? "Close search" : "Search"}
              title={isSearchOpen ? "Close search" : "Search"}
              aria-pressed={isSearchOpen}
              tabIndex={collapsed ? -1 : 0}
              aria-hidden={collapsed}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-control transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] ${
                isSearchOpen
                  ? "bg-[var(--color-selected)] text-accent"
                  : "text-ink-3"
              }`}
            >
              <Search className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onToggle}
              className="group/collapse inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
              title={
                mobileOpen ? "Close navigation menu" : "Collapse sidebar (Ctrl + \\)"
              }
              aria-label={mobileOpen ? "Close navigation menu" : "Collapse sidebar"}
              tabIndex={collapsed ? -1 : 0}
              aria-hidden={collapsed}
            >
              {mobileOpen ? (
                <X
                  strokeWidth={ICON_STROKE_WIDTH}
                  className="h-4 w-4"
                  aria-hidden="true"
                />
              ) : (
                <PanelLeftClose
                  strokeWidth={ICON_STROKE_WIDTH}
                  className="h-4 w-4 motion-safe:transition-transform motion-safe:duration-150 group-hover/collapse:-translate-x-px motion-reduce:transform-none motion-reduce:transition-none"
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        )}
      </header>

      {!isLockedView && (
        <>
        <div
          className="mobile-native-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain"
          onScroll={handleSharedScroll}
        >
        <div className="px-2 pt-1.5">
          <SidebarAction
            collapsed={collapsed}
            icon={SquarePen}
            label="New chat"
            guide="new-chat"
            onClick={onNewChat}
          />
        </div>
        {collapsed && (
          <div className="px-2 pt-1">
            <button
              type="button"
              onClick={toggleSidebarSearch}
              aria-label={isSearchOpen ? "Close search" : "Search"}
              aria-pressed={isSearchOpen}
              title={isSearchOpen ? "Close search" : "Search"}
              className={`mx-auto flex h-9 w-9 items-center justify-center rounded-control transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] ${
                isSearchOpen
                  ? "bg-[var(--color-selected)] text-accent"
                  : "text-ink-2"
              }`}
            >
              <Search className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </button>
          </div>
        )}
        <>
          <div
            aria-hidden="true"
            className={`my-2 border-t border-hairline ${
              collapsed ? "mx-2" : "mx-3"
            }`}
          />
          <nav
            aria-label="Main navigation"
            className="shrink-0 space-y-0.5 px-2 py-0.5"
          >
            <SidebarAction
              collapsed={collapsed}
              icon={Home}
              label="Home"
              guide="dashboard-tab"
              active={currentView === "dashboard"}
              ariaPressed={currentView === "dashboard"}
              onClick={() => onNavigate("dashboard")}
            />
            <SidebarAction
              collapsed={collapsed}
              icon={BookOpen}
              label="Study"
              guide="workspace-tab"
              active={currentView === "graph"}
              ariaPressed={currentView === "graph"}
              onClick={() => onNavigate("graph")}
            />
            <SidebarAction
              collapsed={collapsed}
              icon={GraduationCap}
              label="Learn"
              guide="curriculum-tab"
              active={currentView === "curriculum"}
              ariaPressed={currentView === "curriculum"}
              onClick={() => onNavigate("curriculum")}
            />
            {flashcardsEnabled && (
              <SidebarAction
                collapsed={collapsed}
                icon={Layers}
                label="Review"
                guide="review-tab"
                onClick={onReview}
              />
            )}
            {studyCalendarEnabled && (
              <SidebarAction
                collapsed={collapsed}
                icon={CalendarDays}
                label="Calendar"
                guide="calendar-tab"
                active={currentView === "calendar"}
                ariaPressed={currentView === "calendar"}
                onClick={() => onNavigate("calendar")}
              />
            )}
            {excalidrawEnabled && (
              <SidebarAction
                collapsed={collapsed}
                icon={ExcalidrawIcon}
                label="Excalidraw"
                guide="excalidraw-tab"
                active={currentView === "excalidraw"}
                ariaPressed={currentView === "excalidraw"}
                onClick={() => onNavigate("excalidraw")}
              />
            )}
          </nav>
          <div
            aria-hidden="true"
            className={`my-2 border-t border-hairline ${
              collapsed ? "mx-2" : "mx-3"
            }`}
          />
          <div className="space-y-0.5 px-2 py-0.5">
            {!collapsed && (
              <div className="px-2.5 pb-1 pt-0.5 text-[12px] font-medium text-ink-3">
                Tools
              </div>
            )}
            <SidebarAction
              collapsed={collapsed}
              icon={Database}
              label="Document vault"
              badge={documentCount || undefined}
              guide="vault"
              onClick={onVault}
            />
          </div>
          {(!isDashboardActive || !collapsed || filteredTutorThreads.length > 0) && (
            <div
              aria-hidden="true"
              className={`my-2 border-t border-hairline ${
                collapsed ? "mx-2" : "mx-3"
              }`}
            />
          )}
        </>
        {!isDashboardActive && !collapsed && (
          <div
            className="mx-2 mb-1 flex h-7 items-center gap-2 px-2.5 text-ink-3"
            title={
              isCurriculumActive
                ? "Curriculum maps"
                : isExcalidrawActive
                  ? "Boards"
                  : "Study spaces"
            }
          >
            {isCurriculumActive ? (
              <GitBranch className="h-3.5 w-3.5 shrink-0" />
            ) : isExcalidrawActive ? (
              <ExcalidrawIcon className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <FolderKanban className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate text-[12px] font-medium text-ink-3">
              {isCurriculumActive
                ? "Curriculum maps"
                : isExcalidrawActive
                  ? "Boards"
                  : "Study spaces"}
            </span>
          </div>
        )}

        {!isDashboardActive && (
          <div className="space-y-0.5 px-2 pb-1.5">
            <SidebarAction
              collapsed={collapsed}
              icon={Plus}
              label={
                isCurriculumActive
                  ? "New curriculum map"
                  : isExcalidrawActive
                    ? "New board"
                    : "New study space"
              }
              guide={
                isCurriculumActive
                  ? "new-map"
                  : isExcalidrawActive
                    ? undefined
                    : "new-dag"
              }
              onClick={
                isCurriculumActive
                  ? onNewCurriculumMap
                  : isExcalidrawActive
                    ? onNewExcalidrawBoard
                    : onNewWorkspace
              }
            />
            {!isLockedView && isExcalidrawActive && hasExcalidrawLesson && (
              <SidebarAction
                collapsed={collapsed}
                icon={GraduationCap}
                label="Lesson"
                active={isExcalidrawLessonOpen}
                ariaPressed={isExcalidrawLessonOpen}
                onClick={onToggleExcalidrawLesson}
              />
            )}
          </div>
        )}

        {isSearchOpen && !collapsed && (
          <div className="px-2 pt-2">
            <div className="flex min-h-11 items-center gap-2 rounded-control border border-hairline bg-well px-2.5 text-ink-3 outline-none transition-colors focus-within:border-accent shell:h-9 shell:min-h-0">
              <Search className="h-3.5 w-3.5 shrink-0" />
              <input
                ref={searchInputRef}
                value={
                  isExcalidrawActive
                    ? excalidrawBoardSearchQuery
                    : isCurriculumActive
                      ? curriculumQuery
                      : query
                }
                onChange={(event) =>
                  isExcalidrawActive
                    ? onExcalidrawBoardSearchQueryChange(event.target.value)
                    : isCurriculumActive
                      ? setCurriculumQuery(event.target.value)
                      : setQuery(event.target.value)
                }
                aria-label={
                  isExcalidrawActive
                    ? "Search Excalidraw boards"
                    : isCurriculumActive
                      ? showArchivedCurriculumTrees
                        ? "Search archived curriculum maps"
                        : "Search curriculum maps"
                      : showArchivedWorkspaces
                        ? "Search archived study spaces"
                        : "Search study spaces"
                }
                placeholder={
                  isExcalidrawActive
                    ? "Search boards"
                    : isCurriculumActive
                      ? showArchivedCurriculumTrees
                        ? "Search archive"
                        : "Search curriculum maps"
                      : showArchivedWorkspaces
                        ? "Search archive"
                        : "Search study spaces"
                }
                className="min-w-0 flex-1 select-text bg-transparent text-[16px] text-ink-1 outline-none placeholder:text-ink-3 shell:text-[13px]"
              />
              <button
                type="button"
                onClick={toggleSidebarSearch}
                aria-label="Close search"
                title="Close search"
                className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xs text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:mr-0 shell:h-auto shell:w-auto shell:p-1"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

      <div className="mt-2 flex flex-col px-2">
        {isDashboardActive ? (
          <>
            {(filteredTutorThreads.length > 0 || !collapsed) && (
              <div>
                {!collapsed && pinnedTutorThreads.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsPinnedCollapsed((prev) => !prev)}
                    aria-expanded={!isPinnedCollapsed}
                    className="flex min-h-11 w-full shrink-0 items-center gap-1 rounded-control px-2.5 py-1.5 text-left text-[12px] font-medium text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-0"
                  >
                    <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Pinned</span>
                    <ChevronDown
                      className={`h-3 w-3 shrink-0 text-ink-4 transition-transform duration-150 ${
                        isPinnedCollapsed ? "-rotate-90" : ""
                      }`}
                    />
                  </button>
                )}
                {(!isPinnedCollapsed || collapsed) &&
                  pinnedTutorThreads.map((thread) =>
                    renderTutorThreadRow(thread, true)
                  )}
                {!collapsed && (
                  <SidebarSectionHeader
                    label="Recent"
                    expanded={!isRecentCollapsed}
                    onToggle={() => setIsRecentCollapsed((prev) => !prev)}
                  />
                )}
                {(!isRecentCollapsed || collapsed) && (
                  <>
                    {filteredRecentTutorThreads
                      .slice(
                        0,
                        isRecentExpanded || debouncedQuery.trim()
                          ? visibleRecentLimit
                          : RECENT_COMPACT_COUNT
                      )
                      .map((thread) => renderTutorThreadRow(thread, false))}
                    {!collapsed &&
                      !debouncedQuery.trim() &&
                      filteredRecentTutorThreads.length >
                        RECENT_COMPACT_COUNT && (
                        <button
                          type="button"
                          onClick={() => setIsRecentExpanded((prev) => !prev)}
                          className="mt-0.5 flex min-h-11 w-full items-center gap-1.5 rounded-control px-2.5 text-[12px] font-medium text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-8"
                        >
                          <ChevronDown
                            className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                              isRecentExpanded ? "rotate-180" : ""
                            }`}
                          />
                          <span>
                            {isRecentExpanded ? "Show less" : "Show more"}
                          </span>
                        </button>
                      )}
                    {!collapsed &&
                      filteredRecentTutorThreads.length === 0 &&
                      pinnedTutorThreads.length === 0 && (
                        <p className="px-2.5 py-3 text-[12px] leading-5 text-ink-3">
                          {recentTutorThreads.length
                            ? "No recent chats match"
                            : "No tutor chats yet."}
                        </p>
                      )}
                  </>
                )}
              </div>
            )}
          </>
        ) : isExcalidrawActive ? (
          <div
            ref={onExcalidrawSidebarSlotChange}
            className="w-full"
          />
        ) : isCurriculumActive ? (
          <>
            {!collapsed && showArchivedCurriculumTrees && (
              <button
                type="button"
                onClick={() => setShowArchivedCurriculumTrees(false)}
                className="mb-1.5 flex min-h-11 w-full shrink-0 items-center gap-1.5 rounded-control px-2.5 py-1.5 text-left text-[12px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-8"
              >
                <ChevronLeft className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Back to recent
              </button>
            )}
            <div>
            {!showArchivedCurriculumTrees && (
              <SidebarRecentList
                items={visibleCurriculumTrees}
                getKey={(tree) => tree.id}
                isPinned={(tree) => tree.pinned_at !== null}
                sidebarCollapsed={collapsed}
                recentCollapsed={isCurriculumRecentCollapsed}
                onRecentCollapsedChange={setIsCurriculumRecentCollapsed}
                renderItem={(tree, isPinned) => {
                  const isSelected = selectedCurriculumTreeId === tree.id;
                  const isEditingThis = editingCurriculumTreeId === tree.id;
                  const summary = curriculumTreeProgress[tree.id];
                  const linked = summary?.linkedSubjectCount ?? 0;
                  const total = summary?.totalSubjectCount ?? 0;
                  const nodeCount = summary?.nodeCount ?? 0;
                  const masteredCount = summary?.masteredCount ?? 0;
                  const progress =
                    nodeCount > 0 ? masteredCount / nodeCount : 0;
                  if (isEditingThis && !collapsed) {
                    return (
                      <div
                        className={`group relative flex min-h-11 w-full items-center rounded-control px-2.5 py-1.5 shell:min-h-8 ${
                          isSelected
                            ? "bg-[var(--color-selected)] text-ink-1"
                            : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                        }`}
                      >
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            const trimmed = curriculumTitleDraft.trim();
                            if (!trimmed || isSavingCurriculumAction) return;
                            setIsSavingCurriculumAction(true);
                            void onRenameCurriculumTree(tree.id, trimmed)
                              .then(() => {
                                setEditingCurriculumTreeId(null);
                                onToast(`Renamed map to "${trimmed}".`);
                              })
                              .catch((error) =>
                                onToast(
                                  error instanceof Error
                                    ? error.message
                                    : String(error)
                                )
                              )
                              .finally(() =>
                                setIsSavingCurriculumAction(false)
                              );
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1.5"
                        >
                          <input
                            autoFocus
                            value={curriculumTitleDraft}
                            onChange={(event) =>
                              setCurriculumTitleDraft(event.target.value)
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Escape") {
                                event.stopPropagation();
                                setEditingCurriculumTreeId(null);
                              }
                            }}
                            maxLength={120}
                            aria-label="Curriculum map title"
                            className="min-h-11 min-w-0 flex-1 rounded-control border border-hairline bg-well px-2.5 py-1.5 text-[16px] font-medium text-ink-1 outline-none focus:border-accent shell:min-h-0 shell:px-2 shell:py-1 shell:text-[12px]"
                          />
                          <button
                            type="submit"
                            disabled={
                              isSavingCurriculumAction ||
                              !curriculumTitleDraft.trim()
                            }
                            className="min-h-11 shrink-0 rounded-control bg-accent-btn px-3 py-1 text-[13px] font-medium text-accent-fg disabled:opacity-50 shell:min-h-0 shell:px-2 shell:text-[12px]"
                          >
                            Save
                          </button>
                        </form>
                      </div>
                    );
                  }
                  return (
                    <SidebarRecentRow
                      title={tree.title}
                      subtitle={
                        total > 0
                          ? linked === 0
                            ? `${total} subject${total !== 1 ? "s" : ""}`
                            : `${linked} of ${total} linked`
                          : undefined
                      }
                      active={isSelected}
                      collapsed={collapsed}
                      pinned={isPinned}
                      progress={nodeCount > 0 ? progress : undefined}
                      icon={GitBranch}
                      onSelect={() => onSelectCurriculumTree(tree.id)}
                      actions={
                        <>
                          <div className="hidden items-center gap-0.5 shell:flex">
                            <button
                              type="button"
                              disabled={updatingPinnedCurriculumTreeId !== null}
                              onClick={() =>
                                void toggleCurriculumTreePin(tree, !isPinned)
                              }
                              title={`${isPinned ? "Unpin map" : "Pin map"} ${tree.title}`}
                              aria-label={`${isPinned ? "Unpin map" : "Pin map"} ${tree.title}`}
                              className={`rounded-control p-1 transition hover:bg-[var(--color-selected)] disabled:cursor-wait disabled:opacity-60 ${
                                isPinned
                                  ? "text-accent"
                                  : "text-ink-3 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                              }`}
                            >
                              {updatingPinnedCurriculumTreeId === tree.id ? (
                                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Pin className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onSelectCurriculumTree(tree.id);
                                setCurriculumTitleDraft(tree.title);
                                setEditingCurriculumTreeId(tree.id);
                              }}
                              title={`Edit curriculum map ${tree.title}`}
                              aria-label={`Edit curriculum map ${tree.title}`}
                              className="rounded-control p-1 text-ink-3 opacity-0 hover:bg-[var(--color-hover)] hover:text-ink-1 group-hover:opacity-100 focus-visible:opacity-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setCurriculumTreeToArchive(tree)}
                              title={`Archive curriculum map ${tree.title}`}
                              aria-label={`Archive curriculum map ${tree.title}`}
                              className="rounded-control p-1 text-ink-3 opacity-0 hover:bg-[var(--color-hover)] hover:text-ink-1 group-hover:opacity-100 focus-visible:opacity-100"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <MobileSidebarRowMenu
                            label={`Actions for ${tree.title}`}
                            items={[
                              {
                                label: isPinned ? "Unpin map" : "Pin map",
                                icon: Pin,
                                disabled: updatingPinnedCurriculumTreeId !== null,
                                onSelect: () => void toggleCurriculumTreePin(tree, !isPinned),
                              },
                              {
                                label: "Rename",
                                icon: Pencil,
                                onSelect: () => {
                                  onSelectCurriculumTree(tree.id);
                                  setCurriculumTitleDraft(tree.title);
                                  setEditingCurriculumTreeId(tree.id);
                                },
                              },
                              {
                                label: "Archive",
                                icon: Archive,
                                onSelect: () => setCurriculumTreeToArchive(tree),
                              },
                            ]}
                          />
                        </>
                      }
                    />
                  );
                }}
              />
            )}
            {showArchivedCurriculumTrees &&
              filteredArchivedCurriculumTrees.map((tree) => (
                <div
                  key={tree.id}
                  className={`group relative flex min-h-11 w-full items-center rounded-control text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-8 ${
                    collapsed ? "mb-1 justify-center" : "mb-0.5 px-2.5"
                  }`}
                >
                  <Archive className="h-3.5 w-3.5 shrink-0 text-ink-3" />
                  {!collapsed && tree.pinned_at !== null && (
                    <Pin
                      className="ml-1 h-3 w-3 shrink-0 text-accent"
                      aria-label="Pinned. Restoring keeps it pinned."
                    />
                  )}
                  {!collapsed && (
                    <span
                      title={tree.title}
                      className="min-w-0 flex-1 truncate pl-2 text-[13px] font-medium"
                    >
                      {tree.title}
                    </span>
                  )}
                  {!collapsed && (
                    <span className="ml-auto flex shrink-0 items-center gap-1.5 shell:gap-0.5">
                      <button
                        type="button"
                        onClick={() => void restoreArchivedCurriculumTree(tree)}
                        title={`Restore curriculum map ${tree.title}`}
                        aria-label={`Restore curriculum map ${tree.title}`}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-ink-3 hover:bg-[var(--color-selected)] hover:text-ink-1 shell:min-h-0 shell:min-w-0 shell:p-1"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCurriculumTreeToDelete(tree)}
                        title={`Delete curriculum map "${tree.title}" permanently`}
                        aria-label={`Delete curriculum map "${tree.title}" permanently`}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-ink-3 hover:bg-[var(--color-hover)] hover:text-danger shell:min-h-0 shell:min-w-0 shell:p-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  )}
                </div>
              ))}
            {!collapsed &&
              (showArchivedCurriculumTrees
                ? filteredArchivedCurriculumTrees.length === 0
                : filteredCurriculumTrees.length === 0) && (
              <p className="px-2.5 py-3 text-[12px] leading-5 text-ink-3">
                {showArchivedCurriculumTrees
                  ? archivedCurriculumTrees.length
                    ? "No archived curriculum maps match"
                    : "No archived curriculum maps"
                  : curriculumTrees.length
                    ? "No curriculum maps match"
                    : "No curriculum maps yet."}
              </p>
            )}
            </div>
          </>
        ) : showArchivedWorkspaces ? (
          <>
            {!collapsed && (
              <button
                type="button"
                onClick={() => setShowArchivedWorkspaces(false)}
                className="mb-1.5 flex min-h-11 w-full shrink-0 items-center gap-1.5 rounded-control px-2.5 py-1.5 text-left text-[12px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-8"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back to recent
              </button>
            )}
            <div>
            {filteredArchivedWorkspaces.map((workspace) => (
              <div
                key={workspace.id}
                className={`group relative flex w-full items-center rounded-control text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 ${
                  collapsed ? "mb-1 justify-center" : "mb-0.5"
                }`}
              >
                <div
                  title={collapsed ? workspace.title : undefined}
                  className={`flex min-w-0 items-center gap-2 overflow-hidden py-1.5 ${
                    collapsed
                      ? "h-9 w-9 justify-center px-0"
                      : "min-h-11 flex-1 px-2.5 shell:min-h-8"
                  }`}
                >
                  <Archive className="h-3.5 w-3.5 shrink-0 text-ink-3" />
                  {!collapsed && workspace.pinned_at !== null && (
                    <Pin
                      className="ml-1 h-3 w-3 shrink-0 text-accent"
                      aria-label="Pinned. Restoring keeps it pinned."
                    />
                  )}
                  {!collapsed && (
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink-1">
                        {workspace.title}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-ink-3">
                        {workspace.root_domain}
                      </span>
                    </span>
                  )}
                </div>
                {!collapsed && (
                  <div className="mr-1 flex shrink-0 items-center gap-1.5 shell:gap-0.5">
                    <button
                      type="button"
                      disabled={loadingWorkspaceAction !== null}
                      onClick={() => void restoreArchivedWorkspace(workspace)}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-ink-3 hover:bg-[var(--color-selected)] hover:text-ink-1 disabled:opacity-50 shell:min-h-0 shell:min-w-0 shell:p-1"
                      title={`Restore study space ${workspace.title}`}
                      aria-label={`Restore study space ${workspace.title}`}
                    >
                      {loadingWorkspaceAction?.id === workspace.id &&
                      loadingWorkspaceAction.action === "restore" ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={loadingWorkspaceAction !== null}
                      onClick={() =>
                        void requestWorkspaceAction(workspace, "delete")
                      }
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-ink-3 hover:bg-[var(--color-hover)] hover:text-danger disabled:opacity-50 shell:min-h-0 shell:min-w-0 shell:p-1"
                      title={`Delete study space "${workspace.title}" permanently`}
                      aria-label={`Delete study space "${workspace.title}" permanently`}
                    >
                      {loadingWorkspaceAction?.id === workspace.id &&
                      loadingWorkspaceAction.action === "delete" ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            ))}
            {!collapsed && filteredArchivedWorkspaces.length === 0 && (
              <p className="px-2.5 py-3 text-[12px] text-ink-3">
                {archivedWorkspaces.length
                  ? "No archived study spaces match"
                  : "No archived study spaces"}
              </p>
            )}
            </div>
          </>
        ) : (
          <>
            {isWorkspaceProgressVisible && loadingWorkspaceId && (
              <div
                role="status"
                className={`mb-2 shrink-0 rounded-control border border-hairline bg-well px-2.5 py-2 ${
                  collapsed ? "mx-1" : "mx-0.5"
                }`}
              >
                {!collapsed && (
                  <p className="mb-1.5 truncate text-[12px] font-medium text-ink-2">
                    Opening{" "}
                    {workspaces.find(
                      (workspace) => workspace.id === loadingWorkspaceId
                    )?.title ?? "study space"}
                  </p>
                )}
                <div
                  role="progressbar"
                  aria-label="Opening study space"
                  className="workspace-loading-track h-[2px] overflow-hidden rounded-full bg-canvas"
                >
                  <span className="workspace-loading-indicator block h-full w-[38%] rounded-full bg-accent" />
                </div>
              </div>
            )}
              <div>
                <SidebarRecentList
                  items={visibleWorkspaceList}
                  getKey={(workspace) => workspace.id}
                  isPinned={(workspace) => workspace.pinned_at !== null}
                  sidebarCollapsed={collapsed}
                  recentCollapsed={isWorkspaceRecentCollapsed}
                  onRecentCollapsedChange={setIsWorkspaceRecentCollapsed}
                  recentFooter={
                    !debouncedQuery.trim() &&
                    recentWorkspaces.length > RECENT_COMPACT_COUNT ? (
                      <button
                        type="button"
                        onClick={() => setIsRecentExpanded((prev) => !prev)}
                        className="mt-0.5 flex min-h-11 w-full items-center gap-1.5 rounded-control px-2.5 text-[12px] font-medium text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-8"
                      >
                        <ChevronDown
                          className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                            isRecentExpanded ? "rotate-180" : ""
                          }`}
                        />
                        <span>
                          {isRecentExpanded ? "Show less" : "Show more"}
                        </span>
                      </button>
                    ) : null
                  }
                  emptyState={
                    filteredWorkspaces.length === 0 ? (
                      <p className="px-2.5 py-3 text-[12px] text-ink-3">
                        {workspaces.length ? "No matches" : "No study spaces yet"}
                      </p>
                    ) : null
                  }
                  renderItem={(workspace, isPinned) => {
                    const active =
                      !isDashboardActive &&
                      !isCurriculumActive &&
                      workspace.id === activeWorkspaceId;
                    const isLoading =
                      isWorkspaceProgressVisible &&
                      workspace.id === loadingWorkspaceId;
                    const summary = workspaceProgress[workspace.id];
                    const progressNodeCount = active
                      ? nodes.length
                      : (summary?.nodeCount ?? 0);
                    const progressMasteredCount = active
                      ? masteredCount
                      : (summary?.masteredCount ?? 0);
                    const progress =
                      progressNodeCount > 0
                        ? progressMasteredCount / progressNodeCount
                        : 0;
                    return (
                      <SidebarRecentRow
                        title={workspace.title}
                        subtitle={
                          isLoading
                            ? "Opening study space…"
                            : workspace.root_domain
                        }
                        active={active}
                        collapsed={collapsed}
                        pinned={isPinned}
                        loading={isLoading}
                        disabled={loadingWorkspaceId !== null}
                        progress={
                          progressNodeCount > 0 ? progress : undefined
                        }
                        onSelect={() => void selectWorkspace(workspace.id)}
                        actions={
                          <>
                            <div className="hidden items-center gap-0.5 shell:flex">
                              <button
                                type="button"
                                disabled={updatingPinnedWorkspaceId !== null}
                                onClick={() =>
                                  void toggleWorkspacePin(workspace, !isPinned)
                                }
                                className={`rounded-control p-1 opacity-0 transition hover:bg-[var(--color-selected)] group-hover:opacity-100 focus-visible:opacity-100 disabled:cursor-wait disabled:opacity-50 ${
                                  isPinned
                                    ? "opacity-100 text-accent"
                                    : "text-ink-3 hover:text-ink-1"
                                }`}
                                title={`${isPinned ? "Unpin study space" : "Pin study space"} ${workspace.title}`}
                                aria-label={`${isPinned ? "Unpin study space" : "Pin study space"} ${workspace.title}`}
                              >
                                {updatingPinnedWorkspaceId === workspace.id ? (
                                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Pin className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={loadingWorkspaceAction !== null}
                                onClick={() =>
                                  void requestWorkspaceAction(
                                    workspace,
                                    "archive"
                                  )
                                }
                                className="rounded-control p-1 text-ink-3 opacity-0 transition hover:bg-[var(--color-selected)] hover:text-ink-1 group-hover:opacity-100 focus-visible:opacity-100 disabled:cursor-wait disabled:opacity-50"
                                title={`Archive study space ${workspace.title}`}
                                aria-label={`Archive study space ${workspace.title}`}
                              >
                                {loadingWorkspaceAction?.id === workspace.id &&
                                loadingWorkspaceAction.action === "archive" ? (
                                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Archive className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                            <MobileSidebarRowMenu
                              label={`Actions for ${workspace.title}`}
                              items={[
                                {
                                  label: isPinned ? "Unpin study space" : "Pin study space",
                                  icon: Pin,
                                  disabled: updatingPinnedWorkspaceId !== null,
                                  onSelect: () => void toggleWorkspacePin(workspace, !isPinned),
                                },
                                {
                                  label: "Archive",
                                  icon: Archive,
                                  disabled: loadingWorkspaceAction !== null,
                                  onSelect: () => void requestWorkspaceAction(workspace, "archive"),
                                },
                              ]}
                            />
                          </>
                        }
                      />
                    );
                  }}
                />
            </div>
          </>
        )}
      </div>
        </div>
        </>
      )}

      <div className="mt-auto shrink-0 border-t border-[color-mix(in_srgb,var(--border-hairline)_55%,transparent)]">
        <div className="hidden shell:block">
          <SidebarMomentumCard
            collapsed={collapsed}
            onNavigateHome={() => onNavigate("dashboard")}
          />
        </div>

        <div
          role="group"
          aria-label="Account"
          className={`flex shrink-0 items-center py-2 ${
            collapsed ? "flex-col-reverse gap-1.5 px-2" : "gap-1.5 px-2"
          }`}
        >
        <button
          type="button"
          data-guide="profile"
          onClick={onEditProfile}
          title={collapsed ? profileName || "Profile" : undefined}
          aria-label={collapsed ? profileName || "Profile" : "Edit profile"}
          className={`flex min-w-0 items-center overflow-hidden rounded-control text-left transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] ${
            collapsed
              ? "h-9 w-9 justify-center"
              : "min-h-11 flex-1 gap-2.5 px-2 py-1.5 shell:min-h-9"
          }`}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--color-accent-soft)] text-[11px] font-medium text-accent">
            {profileAvatar ? (
              <img
                src={profileAvatar}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              profileName.trim().charAt(0).toUpperCase() || (
                <UserRound className="h-3.5 w-3.5" />
              )
            )}
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium leading-tight text-ink-1">
                {profileName.trim() || "Your profile"}
              </span>
              {profileFocus.trim() ? (
                <span className="mt-0.5 block truncate text-[12px] leading-tight text-ink-3">
                  {profileFocus.trim()}
                </span>
              ) : null}
            </span>
          )}
        </button>
        <button
          type="button"
          data-guide="settings"
          onClick={onSettings}
          title="Settings"
          aria-label="Settings"
          className={`flex shrink-0 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] ${
            collapsed ? "h-9 w-9" : "h-11 w-11 shell:h-9 shell:w-9"
          }`}
        >
          <Settings className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
        </button>
      </div>
      </div>

    </aside>
    {confirmationTarget && (
      <ConfirmDeleteModal
        mode={confirmationTarget.action}
        title={
          confirmationTarget.action === "archive"
            ? "Archive study space?"
            : "Delete study space permanently?"
        }
        itemName={confirmationTarget.workspace.title}
        description={
          confirmationTarget.action === "archive"
            ? "It leaves Recent and stays in Archive. You can restore it later."
            : "This removes the archived study space and its data permanently. This can't be undone."
        }
        impactItems={[
          {
            label: "Concepts",
            value: confirmationTarget.summary.conceptCount,
          },
          {
            label: "Lessons ready",
            value: confirmationTarget.summary.hydratedLessonCount,
          },
          {
            label: "Flashcards",
            value: confirmationTarget.summary.flashcardCount,
          },
          {
            label: "Worked examples",
            value: confirmationTarget.summary.workedExampleCount,
          },
          {
            label: "Quiz attempts",
            value: confirmationTarget.summary.quizAttemptCount,
          },
        ]}
        deleteLabel={
          confirmationTarget.action === "archive"
            ? "Archive study space"
            : "Delete permanently"
        }
        onCancel={() => setConfirmationTarget(null)}
        onConfirm={confirmWorkspaceAction}
        onError={(error) =>
          onToast(error instanceof Error ? error.message : String(error))
        }
      />
    )}
    {curriculumTreeToArchive && (
      <ConfirmDeleteModal
        title="Archive curriculum map?"
        itemName={curriculumTreeToArchive.title}
        description="The map and its subjects can be restored later. Linked study spaces stay unchanged."
        mode="archive"
        deleteLabel="Archive"
        onCancel={() => setCurriculumTreeToArchive(null)}
        onConfirm={async () => {
          const target = curriculumTreeToArchive;
          await onArchiveCurriculumTree(target.id);
          setCurriculumTreeToArchive(null);
          onToast(`Moved "${target.title}" to Archive. Linked study spaces were kept.`);
        }}
        onError={(error) =>
          onToast(error instanceof Error ? error.message : String(error))
        }
      />
    )}
    {curriculumTreeToDelete && (
      <ConfirmDeleteModal
        title="Delete curriculum map permanently?"
        itemName={curriculumTreeToDelete.title}
        description="This removes the archived map and its subjects. Linked study spaces and all their study data are kept."
        mode="delete"
        deleteLabel="Permanently delete"
        confirmationPhrase={curriculumTreeToDelete.title}
        onCancel={() => setCurriculumTreeToDelete(null)}
        onConfirm={permanentlyDeleteCurriculumTree}
        onError={(error) =>
          onToast(error instanceof Error ? error.message : String(error))
        }
      />
    )}
    </>
  );
}
function SidebarAction({
  collapsed,
  icon: Icon,
  label,
  badge,
  guide,
  active = false,
  ariaPressed,
  danger = false,
  onClick,
}: {
  collapsed: boolean;
  icon: LucideIcon | ComponentType<{ className?: string }>;
  label: string;
  badge?: number;
  guide?: string;
  active?: boolean;
  ariaPressed?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-guide={guide}
      data-sidebar-action
      data-collapsed={collapsed}
      onClick={onClick}
      aria-pressed={ariaPressed}
      aria-current={active ? "page" : undefined}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      className={`relative flex items-center overflow-hidden rounded-control text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] ${
        danger
          ? "text-danger hover:bg-[var(--color-hover)]"
          : active
            ? "bg-[var(--color-selected)] text-ink-1"
            : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
      } ${
        collapsed
          ? "mx-auto h-9 w-9 justify-center"
          : "min-h-11 w-full gap-2.5 px-2.5 shell:min-h-8"
      }`}
    >
      <span
        className={`flex h-4 w-4 shrink-0 items-center justify-center ${
          active && !danger ? "text-accent" : ""
        }`}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span
        className={`sidebar-crossfade ${
          collapsed
            ? "pointer-events-none absolute left-10 translate-x-2 opacity-0"
            : "flex-1 translate-x-0 text-left opacity-100"
        }`}
        aria-hidden={collapsed}
      >
        {label}
      </span>
      {badge !== undefined && (
        <span
          className={`font-mono tabular-nums ${
            collapsed
              ? "absolute right-0.5 top-0.5 rounded-xs bg-well px-1 text-[10px] leading-tight text-ink-2"
              : "text-[11px] font-normal text-ink-3"
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

function MobileSidebarRowMenu({
  label,
  items,
}: {
  label: string;
  items: Array<{
    label: string;
    icon: LucideIcon;
    disabled?: boolean;
    onSelect: () => void;
  }>;
}) {
  const [open, setOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="shrink-0 shell:hidden">
      <button
        ref={triggerRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            setAnchorRect(triggerRef.current?.getBoundingClientRect() ?? null);
            setOpen(true);
          }
        }}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex h-11 w-11 items-center justify-center rounded-control text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
      </button>
      <ScreenSpacePopover
        open={open}
        anchorRect={anchorRect}
        onClose={() => setOpen(false)}
        zIndex={90}
        width={184}
        offset={4}
        excludeRefs={[triggerRef]}
        className="rounded-card border border-hairline bg-overlay p-1 shadow-overlay"
      >
        {items.map((item) => {
          const ItemIcon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={(event) => {
                event.stopPropagation();
                setOpen(false);
                item.onSelect();
              }}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-control px-3 text-left text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-50"
            >
              <ItemIcon className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </ScreenSpacePopover>
    </div>
  );
}






