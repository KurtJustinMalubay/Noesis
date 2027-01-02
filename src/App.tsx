import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { useNoesisStore } from "./store/useNoesisStore";
import { usePluginStore } from "./plugins/pluginStore";
import {
  AI_USAGE_PLUGIN_ID,
  EXCALIDRAW_PLUGIN_ID,
  FLASHCARDS_PLUGIN_ID,
} from "./plugins/registry";
import { AppGuide } from "./features/guide/components/AppGuide";
import { useGuideController } from "./app/useGuideController";
import { useSidebarUiController } from "./app/useSidebarUiController";
import { useAppBootstrapController } from "./app/useAppBootstrapController";
import { WorkspaceOverlays } from "./app/WorkspaceOverlays";
import { AppGlobalOverlays } from "./app/AppGlobalOverlays";
import { AppSidebar } from "./app/AppSidebar";
import { MainWorkspaceContent } from "./app/MainWorkspaceContent";
import { PopupRoot } from "./shared/ui/PopupRoot";
import { isAndroidApp, SHELL_BREAKPOINT } from "./utils/platform";
import { getMotionProfile } from "./utils/motionProfile";
import { toUserErrorMessage } from "./utils/errors";
import type { GraphNode } from "./types/domain";
import { buildDashboardContextSummary } from "./db/repositories/dashboardRepo";
import {
  getReviewsCompletedToday,
  getWeeklyReviewConsistency,
} from "./ai/keyStore";

import { getWorkspaceDeletionSummary } from "./db/repositories/workspaceRepo";
import {
  createPluginBoard,
  listPluginBoards,
} from "./db/repositories/pluginBoardRepo";
import { useFullscreenController } from "./app/useFullscreenController";
import { useCurriculumTreeController } from "./app/useCurriculumTreeController";
import { useDashboardController } from "./app/useDashboardController";
import { useCalendarReminderChecker } from "./app/useCalendarReminderChecker";
import { useCalendarController } from "./app/useCalendarController";
import { useCalendarIntegration } from "./app/useCalendarIntegration";
import { getUnarchivedWorkspaces } from "./utils/workspaceArchive";
import {
  getImportantAppNotification,
  sendNativeNotification,
} from "./utils/nativeNotifications";
import { useNativeNotificationsController } from "./app/useNativeNotificationsController";
import { MiniAgendaView } from "./features/calendar/components/MiniAgendaView";
import { setTutorThreadPinned } from "./db/repositories/tutorRepo";
import { useTutorThreadsController } from "./app/useTutorThreadsController";
import { useMobileBackNavigation } from "./app/useMobileBackNavigation";
import { preloadAppViews } from "./app/lazyViews";

function MainApp() {
  const [hasOpenedTutor, setHasOpenedTutor] = useState(false);
  const [tutorPanelReady, setTutorPanelReady] = useState(false);
  const [excalidrawCreateBoardRequest, setExcalidrawCreateBoardRequest] =
    useState(0);
  const [excalidrawBoardSearchQuery, setExcalidrawBoardSearchQuery] =
    useState("");
  const [mainView, setMainView] = useState<
    "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar"
  >("dashboard");
  const {
    isMobileMenuOpen,
    openMobileMenu,
    closeMobileMenu,
    toggleMobileMenu,
    sidebarCollapsed,
    setSidebarCollapsed,
    sidebarCollapsedRef,
    sidebarMotionDataValue,
    toggleSidebar,
    handleSidebarMotionAnimationEnd,
    excalidrawSidebarTarget,
    setExcalidrawSidebarSlot,
  } = useSidebarUiController({ mainView });
  const previousMainViewRef = useRef(mainView);
  const [openArchiveRequest] = useState(0);
  const [isExcalidrawLessonOpen, setIsExcalidrawLessonOpen] = useState(false);
  const [lessonBoardOpenRequest, setLessonBoardOpenRequest] = useState<{
    workspaceId: string;
    nodeId: string;
    requestId: number;
  } | null>(null);
  const lessonBoardRequestIdRef = useRef(0);
  const [hasOpenedModal, setHasOpenedModal] = useState(false);
  const pendingViewAfterWorkspaceSelectRef = useRef<
    "dashboard" | "graph" | "curriculum" | "excalidraw" | null
  >(null);
  const bootedWorkspaceRef = useRef(false);
  const lastSelectedNodeRef = useRef<GraphNode | null>(null);
  const store = useNoesisStore();
  const {
    isGuideOpen,
    setIsGuideOpen,
    hasOpenedGuide,
    settingsGuideRequest,
    setSettingsGuideRequest,
    settingsCloseRequest,
    openSettingsSectionFromGuide,
    closeSettingsFromGuide,
    navigateGuideToView,
    closeGuide,
    completeGuide,
    setGuideStepIndex,
    setGuideOnStartup,
  } = useGuideController({
    setActiveModal: store.setActiveModal,
    setTutorOpen: store.setTutorOpen,
    setMainView,
    preferences: store.preferences,
    setPreferences: store.setPreferences,
    showToast: store.showToast,
  });
  const { dbReady, bootError, retryBoot } = useAppBootstrapController({
    initAppData: store.initAppData,
    showToast: store.showToast,
    activeModal: store.activeModal,
    setActiveModal: store.setActiveModal,
    preferences: store.preferences,
    setIsGuideOpen,
  });
  const {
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
  } = useCurriculumTreeController({
    dbReady,
    mainView,
    workspaceProgress: store.workspaceProgress,
    showToast: store.showToast,
    getActiveWorkspaceId: () => useNoesisStore.getState().activeWorkspaceId,
  });
  const {
    isNotificationConsentOpen,
    setIsNotificationConsentOpen,
    notificationConsentError,
    setNotificationConsentError,
    isExitConfirmationOpen,
    setIsExitConfirmationOpen,
    enableNativeNotifications,
    requestExitConfirmation,
    promptForNativeNotifications,
    exitApp,
  } = useNativeNotificationsController(store.showToast);
  const {
    recentTutorThreads,
    tutorCommandRequest,
    setTutorCommandRequest,
    tutorCommandIdRef,
    refreshRecentTutorThreads,
    handleTutorCommandHandled,
  } = useTutorThreadsController({
    dbReady,
    isTutorOpen: store.isTutorOpen,
    mainView,
  });
  const { aiUsage, dashboardSnapshot, isDashboardLoading } = useDashboardController({
    dbReady,
    mainView,
    workspaceCount: store.workspaces.length,
    nodeCount: store.nodes.length,
    dueCardCount: store.dueCards.length,
    curriculumTreeCount: curriculumTrees.length,
    activeModal: store.activeModal,
  });
  const { isFullscreen, toggleFullscreen } = useFullscreenController({
    dbReady,
    launchInFullscreen: store.preferences.launchInFullscreen,
    showToast: store.showToast,
  });

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void preloadAppViews().catch((error: unknown) => {
        if (!cancelled) {
          store.showToast(
            toUserErrorMessage(
              error,
              "Couldn't load some screens. Reopen one to try again."
            )
          );
        }
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [store.showToast]);



  useEffect(() => {
    if (previousMainViewRef.current === mainView) return;
    previousMainViewRef.current = mainView;
    if (!window.matchMedia(`(max-width: ${SHELL_BREAKPOINT - 0.02}px)`).matches) return;

    store.setTutorOpen(false);
    setIsExcalidrawLessonOpen(false);
    if (store.selectedNodeId) void store.selectNode(null);
  }, [mainView, store.selectedNodeId, store.selectNode, store.setTutorOpen]);

  useEffect(() => {
    if (!dbReady || !store.activeWorkspaceId) return;
    const timer = window.setTimeout(() => {
      void store.refreshWorkspaces().catch((error) =>
        store.showToast(
          `Couldn't refresh study space recents: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      );
    }, 120);
    return () => window.clearTimeout(timer);
  }, [
    dbReady,
    store.activeWorkspaceId,
    store.nodes,
    store.edges,
    store.dueCards,
    store.documents,
    store.refreshWorkspaces,
    store.showToast,
  ]);

  const activeWorkspaces = useMemo(
    () => getUnarchivedWorkspaces(store.workspaces),
    [store.workspaces]
  );
  const activeWorkspaceIdRef = useRef(store.activeWorkspaceId);
  const enabledPluginIds = usePluginStore((state) => state.enabledPluginIds);
  const excalidrawEnabled = enabledPluginIds.includes(EXCALIDRAW_PLUGIN_ID);
  const flashcardsEnabled = enabledPluginIds.includes(FLASHCARDS_PLUGIN_ID);
  const aiUsageEnabled = enabledPluginIds.includes(AI_USAGE_PLUGIN_ID);
  const { calendarEvents, studyCalendarEnabled } = useCalendarController({
    dbReady,
    enabledPluginIds,
    showToast: store.showToast,
  });

  useEffect(() => {
    const notification = store.toastMessage
      ? getImportantAppNotification(store.toastMessage)
      : null;
    if (!notification) return;
    void sendNativeNotification(notification.title, notification.body);
  }, [store.toastMessage]);

  const { nextDeadline } = useCalendarIntegration({
    dbReady,
    studyCalendarEnabled,
    calendarEvents,
    selectWorkspace: store.selectWorkspace,
    selectNode: store.selectNode,
    openDiagnosticForNode: store.openDiagnosticForNode,
    setMainView,
    showToast: store.showToast,
  });

  useCalendarReminderChecker({
    dbReady,
    studyCalendarEnabled,
    calendarEvents,
  });

  const weeklyConsistency = useMemo(
    () => getWeeklyReviewConsistency(),
    [
      mainView,
      dashboardSnapshot,
      store.dueCards.length,
      store.activeModal,
    ]
  );

  const [reviewFilterNodeId, setReviewFilterNodeId] = useState<string | null>(null);

  const openGlobalReviewQueue = useCallback(async (nodeId?: string | null) => {
    setReviewFilterNodeId(nodeId ?? null);
    if (!nodeId && store.dueCards.length === 0) {
      const dueWorkspace = dashboardSnapshot?.workspaces.find(
        (ws) => ws.dueFlashcardCount > 0
      );
      if (dueWorkspace && dueWorkspace.id !== store.activeWorkspaceId) {
        if (mainView === "dashboard") {
          pendingViewAfterWorkspaceSelectRef.current = "dashboard";
        }
        await store.selectWorkspace(dueWorkspace.id);
      }
    }
    store.setActiveModal("review");
  }, [
    dashboardSnapshot,
    mainView,
    store.activeWorkspaceId,
    store.dueCards.length,
    store.selectWorkspace,
    store.setActiveModal,
  ]);

  const dashboardContext = useMemo(() => {
    if (mainView !== "dashboard" || !dashboardSnapshot) return null;
    return buildDashboardContextSummary(
      dashboardSnapshot,
      getReviewsCompletedToday(),
      store.preferences.dailyReviewLimit
    );
  }, [mainView, dashboardSnapshot, store.preferences.dailyReviewLimit]);

  const dueNodeIds = useMemo(
    () => new Set(store.dueCards.map((card) => card.node_id)),
    [store.dueCards]
  );

  useEffect(() => {
    if (!isTauri() || isAndroidApp()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        event.preventDefault();
        requestExitConfirmation();
      })
      .then((stopListening) => {
        if (disposed) stopListening();
        else unlisten = stopListening;
      })
      .catch((error: unknown) =>
        store.showToast(
          `Couldn't enable the close warning: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      );
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [requestExitConfirmation, store.showToast]);

  const collapseTutorForSidebarNavigation = () => {
    if (!store.isTutorOpen) return;
    setTutorCommandRequest({
      requestId: ++tutorCommandIdRef.current,
      action: "set_expanded",
      expanded: false,
    });
  };
  const openExcalidrawView = () => {
    if (sidebarCollapsedRef.current) {
      sidebarCollapsedRef.current = false;
      setSidebarCollapsed(false);
    }
    setMainView("excalidraw");
  };
  const openTopBarView = async (
    targetView: "graph" | "curriculum" | "excalidraw"
  ) => {
    if (targetView === "curriculum") {
      setIsCreatingCurriculumTree(false);
      setMainView("curriculum");
      return;
    }

    if (mainView === "dashboard" && !activeWorkspace) {
      if (activeWorkspaces.length > 0) {
        pendingViewAfterWorkspaceSelectRef.current = targetView;
        await store.selectWorkspace(activeWorkspaces[0].id);
        if (targetView === "excalidraw") {
          openExcalidrawView();
        } else {
          setMainView(targetView);
        }
        return;
      }
      if (targetView === "graph") {
        setMainView("graph");
        return;
      }
      if (targetView === "excalidraw") {
        store.setActiveModal("new_workspace");
        return;
      }
      setMainView(targetView);
      return;
    }

    if (targetView === "excalidraw") {
      openExcalidrawView();
    } else {
      setMainView(targetView);
    }
  };

  useEffect(() => {
    const motionNavigator = navigator as Navigator & {
      deviceMemory?: number;
    };
    document.documentElement.dataset.motionProfile =
      getMotionProfile(motionNavigator);
    return () => {
      delete document.documentElement.dataset.motionProfile;
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute(
      "data-theme",
      store.preferences.theme
    );
    document.documentElement.setAttribute(
      "data-font",
      store.preferences.fontFamily
    );
    document.documentElement.setAttribute(
      "data-high-contrast-text",
      String(store.preferences.highContrastText)
    );
    document.documentElement.setAttribute(
      "data-reduced-motion",
      String(store.preferences.reduceMotion)
    );
  }, [
    store.preferences.theme,
    store.preferences.fontFamily,
    store.preferences.highContrastText,
    store.preferences.reduceMotion,
  ]);

  const shortcutActionsRef = useRef({
    toggleTutor: () => {
      const currentStore = useNoesisStore.getState();
      if (currentStore.isTutorOpen) {
        currentStore.setTutorOpen(false);
        return;
      }
      setHasOpenedTutor(true);
      currentStore.setTutorOpen(true);
      setTutorCommandRequest({
        requestId: ++tutorCommandIdRef.current,
        action: "set_expanded",
        expanded: false,
      });
    },
    openNewExpandedChat: () => {
      const currentStore = useNoesisStore.getState();
      if (currentStore.isTutorOpen) {
        currentStore.setTutorOpen(false);
        return;
      }
      setHasOpenedTutor(true);
      currentStore.setTutorOpen(true);
      setTutorCommandRequest({
        requestId: ++tutorCommandIdRef.current,
        action: "set_expanded",
        expanded: true,
      });
    },
    toggleAppearanceMode: () => {
      const currentStore = useNoesisStore.getState();
      const nextMode =
        currentStore.preferences.appearanceMode === "dark" ? "light" : "dark";
      const nextTheme =
        nextMode === "dark"
          ? currentStore.preferences.lastDarkThemeId
          : currentStore.preferences.lastLightThemeId;
      void currentStore.setPreferences({
        ...currentStore.preferences,
        appearanceMode: nextMode,
        theme: nextTheme,
      });
    },
    navigateTo: (
      view: "dashboard" | "calendar" | "curriculum" | "graph" | "excalidraw"
    ) => {
      if (view === "calendar" && !studyCalendarEnabled) return;
      if (view === "excalidraw" && !excalidrawEnabled) return;
      if (view === "dashboard") {
        setMainView("dashboard");
      } else if (view === "calendar") {
        setMainView("calendar");
        promptForNativeNotifications();
      } else {
        void openTopBarView(view);
      }
    },
  });
  shortcutActionsRef.current = {
    toggleTutor: () => {
      const currentStore = useNoesisStore.getState();
      if (currentStore.isTutorOpen) {
        currentStore.setTutorOpen(false);
        return;
      }
      setHasOpenedTutor(true);
      currentStore.setTutorOpen(true);
      setTutorCommandRequest({
        requestId: ++tutorCommandIdRef.current,
        action: "set_expanded",
        expanded: false,
      });
    },
    openNewExpandedChat: () => {
      const currentStore = useNoesisStore.getState();
      if (currentStore.isTutorOpen) {
        currentStore.setTutorOpen(false);
        return;
      }
      setHasOpenedTutor(true);
      currentStore.setTutorOpen(true);
      setTutorCommandRequest({
        requestId: ++tutorCommandIdRef.current,
        action: "set_expanded",
        expanded: true,
      });
    },
    toggleAppearanceMode: () => {
      const currentStore = useNoesisStore.getState();
      const nextMode =
        currentStore.preferences.appearanceMode === "dark" ? "light" : "dark";
      const nextTheme =
        nextMode === "dark"
          ? currentStore.preferences.lastDarkThemeId
          : currentStore.preferences.lastLightThemeId;
      void currentStore.setPreferences({
        ...currentStore.preferences,
        appearanceMode: nextMode,
        theme: nextTheme,
      });
    },
    navigateTo: (
      view: "dashboard" | "calendar" | "curriculum" | "graph" | "excalidraw"
    ) => {
      if (view === "calendar" && !studyCalendarEnabled) return;
      if (view === "excalidraw" && !excalidrawEnabled) return;
      if (view === "dashboard") {
        setMainView("dashboard");
      } else if (view === "calendar") {
        setMainView("calendar");
        promptForNativeNotifications();
      } else {
        void openTopBarView(view);
      }
    },
  };

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const currentStore = useNoesisStore.getState();
      const target = event.target;
      const isEditingText =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          Boolean(
            target.closest("input, textarea, select, [contenteditable='true']")
          ));
      if (isEditingText) return;
      if (event.ctrlKey && event.key.toLowerCase() === "z") {
        if (currentStore.activeModal !== "none") return;
        event.preventDefault();
        const action = event.shiftKey
          ? currentStore.redoGraph
          : currentStore.undoGraph;
        void action().catch((error: unknown) =>
          currentStore.showToast(
            error instanceof Error ? error.message : String(error)
          )
        );
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "y") {
        if (currentStore.activeModal !== "none") return;
        event.preventDefault();
        void currentStore.redoGraph().catch((error: unknown) =>
          currentStore.showToast(
            error instanceof Error ? error.message : String(error)
          )
        );
        return;
      }
      if (
        event.key === "F11" ||
        (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "f")
      ) {
        event.preventDefault();
        void toggleFullscreen();
        return;
      }
      if (event.ctrlKey && event.key === "\\") {
        event.preventDefault();
        toggleSidebar();
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        store.setActiveModal("new_workspace");
        return;
      }
      if (event.ctrlKey && event.key === ",") {
        event.preventDefault();
        store.setActiveModal("settings");
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        if (event.shiftKey) {
          shortcutActionsRef.current.openNewExpandedChat();
        } else {
          shortcutActionsRef.current.toggleTutor();
        }
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "d"
      ) {
        event.preventDefault();
        shortcutActionsRef.current.toggleAppearanceMode();
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "v"
      ) {
        event.preventDefault();
        store.setActiveModal("vault");
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "a"
      ) {
        event.preventDefault();
        store.setActiveModal("archive");
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
        if (event.key.toLowerCase() === "j") {
          event.preventDefault();
          const current = useNoesisStore.getState();
          if (current.isTutorOpen) {
            current.setTutorOpen(false);
          } else {
            setHasOpenedTutor(true);
            current.setTutorOpen(true);
          }
          return;
        }
        const viewByDigit: Record<
          string,
          "dashboard" | "calendar" | "curriculum" | "graph" | "excalidraw"
        > = {
          "1": "dashboard",
          "2": "calendar",
          "3": "curriculum",
          "4": "graph",
          "5": "excalidraw",
        };
        const targetView = viewByDigit[event.key];
        if (targetView) {
          event.preventDefault();
          shortcutActionsRef.current.navigateTo(targetView);
        }
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    if (store.activeModal !== "none") setHasOpenedModal(true);
  }, [store.activeModal]);

  useEffect(() => {
    if (!excalidrawEnabled && mainView === "excalidraw") {
      setMainView("graph");
    }
  }, [excalidrawEnabled, mainView]);

  useEffect(() => {
    if (!dbReady) return;
    if (!bootedWorkspaceRef.current) {
      bootedWorkspaceRef.current = true;
      activeWorkspaceIdRef.current = store.activeWorkspaceId;
      return;
    }
    if (activeWorkspaceIdRef.current === store.activeWorkspaceId) return;
    activeWorkspaceIdRef.current = store.activeWorkspaceId;
    setLessonBoardOpenRequest(null);
    const nextView = pendingViewAfterWorkspaceSelectRef.current ?? "graph";
    pendingViewAfterWorkspaceSelectRef.current = null;
    setMainView(nextView);
  }, [dbReady, store.activeWorkspaceId]);



  useEffect(() => {
    if (mainView === "excalidraw") {
      setIsExcalidrawLessonOpen(Boolean(store.selectedNodeId));
    }
  }, [mainView, store.selectedNodeId]);


  const openLessonVisualBoard = async (node: GraphNode) => {
    const boards = await listPluginBoards(
      node.workspace_id,
      EXCALIDRAW_PLUGIN_ID
    );
    const existingBoard = boards.find((board) => board.node_id === node.id);
    if (!existingBoard) {
      const { convertToExcalidrawElements } =
        await import("@excalidraw/excalidraw");
      type SceneElements = ReturnType<typeof convertToExcalidrawElements>;
      const createTextStarter = () =>
        convertToExcalidrawElements([
          {
            type: "text",
            x: 120,
            y: 100,
            text: node.title,
            fontSize: 32,
          },
          {
            type: "text",
            x: 120,
            y: 170,
            text: node.summary_hint || "Add a visual explanation for this lesson.",
            fontSize: 18,
          },
        ]);
      let elements: SceneElements;
      let files: Record<string, unknown> = {};
      let conversionError: string | null = null;
      const mermaidDefinition = node.mermaid_diagram
        ?.replace(/^```mermaid\s*/i, "")
        .replace(/```$/g, "")
        .trim();

      if (mermaidDefinition) {
        try {
          const { parseMermaidToExcalidraw } = await import(
            "@excalidraw/mermaid-to-excalidraw"
          );
          const converted = await parseMermaidToExcalidraw(mermaidDefinition);
          elements = convertToExcalidrawElements(converted.elements);
          files = converted.files ?? {};
        } catch (error) {
          elements = createTextStarter();
          conversionError =
            error instanceof Error ? error.message : String(error);
        }
      } else {
        elements = createTextStarter();
      }

      const createdAt = Date.now();
      await createPluginBoard({
        id: crypto.randomUUID(),
        workspace_id: node.workspace_id,
        plugin_id: EXCALIDRAW_PLUGIN_ID,
        node_id: node.id,
        title: `${node.title} visual`,
        scene_json: JSON.stringify({
          elements,
          appState: {},
          files,
        }),
        created_at: createdAt,
      });
      store.showToast(
        conversionError
          ? `Diagram conversion failed; created a text-based board instead: ${conversionError}`
          : mermaidDefinition
            ? "Created an editable board from the lesson diagram."
            : "Created a visual starter board from the lesson."
      );
    } else {
      store.showToast("Opened this lesson's visual board.");
    }

    setLessonBoardOpenRequest({
      workspaceId: node.workspace_id,
      nodeId: node.id,
      requestId: ++lessonBoardRequestIdRef.current,
    });
    openExcalidrawView();
  };
  const handleLessonBoardRequestHandled = useCallback((requestId: number) => {
    setLessonBoardOpenRequest((current) =>
      current?.requestId === requestId ? null : current
    );
  }, []);

  const activeWorkspace =
    activeWorkspaces.find(
      (workspace) => workspace.id === store.activeWorkspaceId
    ) ?? null;
  const activeWorkspaceMasteredCount = store.nodes.filter(
    (node) => node.status === "mastered"
  ).length;
  const selectedNode =
    store.nodes.find((node) => node.id === store.selectedNodeId) ?? null;
  if (selectedNode) lastSelectedNodeRef.current = selectedNode;
  const lessonNode = selectedNode ?? lastSelectedNodeRef.current;
  const isLessonPanelOpen =
    mainView === "graph"
      ? Boolean(selectedNode)
      : mainView === "excalidraw" && isExcalidrawLessonOpen;
  const { registerSettingsMobileBackHandler } = useMobileBackNavigation({
    isMobileMenuOpen,
    closeMobileMenu,
    isExitConfirmationOpen,
    setIsExitConfirmationOpen,
    isNotificationConsentOpen,
    setIsNotificationConsentOpen,
    isGuideOpen,
    setIsGuideOpen,
    activeModal: store.activeModal,
    quickSetupCompleted: store.preferences.quickSetupCompleted,
    isTutorOpen: store.isTutorOpen,
    setTutorOpen: store.setTutorOpen,
    setActiveModal: store.setActiveModal,
    mainView,
    hasSelectedNode: Boolean(selectedNode),
    clearSelectedNode: () => store.selectNode(null),
    isExcalidrawLessonOpen,
    setIsExcalidrawLessonOpen,
    setMainView,
    showToast: store.showToast,
  });

  const appShellStyle: CSSProperties & { "--reading-scale": number } = {
    "--reading-scale": store.preferences.readingScale / 100,
  };
  return (
    <div
      data-theme={store.preferences.theme}
      data-font={store.preferences.fontFamily}
      data-reading-scale={store.preferences.readingScale}
      data-high-contrast-text={store.preferences.highContrastText}
      data-android-app={isAndroidApp()}
      data-mobile-menu-open={isMobileMenuOpen}
      style={appShellStyle}
      className="app-shell relative flex h-screen w-screen overflow-clip bg-[var(--color-app-bg)] text-[var(--color-ink)]"
    >
      {bootError ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
          <p className="text-lg font-semibold text-rose-700">
            Database Initialization Failed
          </p>
          <p className="mt-2 max-w-md text-xs text-[var(--color-muted)]">
            {bootError}
          </p>
          <button
            type="button"
            onClick={retryBoot}
            className="mt-5 min-h-11 rounded-xl bg-[var(--color-accent-button)] px-5 text-sm font-semibold text-[var(--color-accent-foreground)] transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
          >
            Retry startup
          </button>
        </div>
      ) : dbReady ? (
        <>
          <div className="boot-app-content boot-app-content-ready flex h-full min-h-0 w-full min-w-0 overflow-clip">
            <AppSidebar
              mainView={mainView}
              isMobileMenuOpen={isMobileMenuOpen}
              isLessonPanelOpen={isLessonPanelOpen}
              isTutorOpen={store.isTutorOpen}
              activeModal={store.activeModal}
              onOpenMobileNav={toggleMobileMenu}
              onOpenTutor={() => {
                setHasOpenedTutor(true);
                store.setTutorOpen(true);
              }}
              selectedCurriculumTreeId={selectedCurriculumTreeId}
              curriculumTrees={curriculumTrees}
              curriculumTreeProgress={curriculumTreeProgress}
              onCloseMobileMenu={closeMobileMenu}
              sidebarCollapsed={sidebarCollapsed}
              isLockedView={false}
              isExcalidrawActive={mainView === "excalidraw"}
              onExcalidrawSidebarSlotChange={setExcalidrawSidebarSlot}
              onNewExcalidrawBoard={() => {
                closeMobileMenu();
                setExcalidrawCreateBoardRequest((request) => request + 1);
              }}
              hasExcalidrawLesson={Boolean(lessonNode)}
              isExcalidrawLessonOpen={isExcalidrawLessonOpen}
              onToggleExcalidrawLesson={() =>
                setIsExcalidrawLessonOpen((open) => !open)
              }
              excalidrawBoardSearchQuery={excalidrawBoardSearchQuery}
              onExcalidrawBoardSearchQueryChange={setExcalidrawBoardSearchQuery}
              workspaces={activeWorkspaces}
              archivedWorkspaces={store.archivedWorkspaces}
              workspaceProgress={store.workspaceProgress}
              activeWorkspaceId={store.activeWorkspaceId}
              nodes={store.nodes}
              documentCount={store.documents.length}
              openArchiveRequest={openArchiveRequest}
              onToggleSidebar={toggleSidebar}
              onSelectWorkspace={(id) => {
                closeMobileMenu();
                collapseTutorForSidebarNavigation();
                setMainView("graph");
                return store.selectWorkspace(id);
              }}
              onArchiveWorkspace={async (id) => {
                closeMobileMenu();
                await store.archiveWorkspace(id);
              }}
              onToggleWorkspacePin={store.setWorkspacePinned}
              onRestoreWorkspace={async (id) => {
                closeMobileMenu();
                await store.restoreWorkspace(id);
              }}
              onPermanentlyDeleteWorkspace={async (id) => {
                closeMobileMenu();
                await store.permanentlyDeleteWorkspace(id);
              }}
              onGetDeleteSummary={getWorkspaceDeletionSummary}
              onNewWorkspace={() => {
                closeMobileMenu();
                collapseTutorForSidebarNavigation();
                setMainView("graph");
                store.setActiveModal("new_workspace");
              }}
              onReview={() => {
                closeMobileMenu();
                void openGlobalReviewQueue();
              }}
              flashcardsEnabled={flashcardsEnabled}
              isDashboardActive={
                mainView === "dashboard" || mainView === "calendar"
              }
              isCurriculumActive={mainView === "curriculum"}
              onNavigate={(view) => {
                closeMobileMenu();
                collapseTutorForSidebarNavigation();
                if (view === "dashboard") {
                  setMainView("dashboard");
                } else if (view === "calendar") {
                  setMainView("calendar");
                  promptForNativeNotifications();
                } else {
                  void openTopBarView(view);
                }
              }}
              studyCalendarEnabled={studyCalendarEnabled}
              excalidrawEnabled={excalidrawEnabled}
              archivedCurriculumTrees={archivedCurriculumTrees}
              onSelectCurriculumTree={(id) => {
                closeMobileMenu();
                collapseTutorForSidebarNavigation();
                selectCurriculumTree(id);
              }}
              onToggleCurriculumTreePin={toggleCurriculumTreePin}
              onRenameCurriculumTree={renameCurriculumTreeTitle}
              onArchiveCurriculumTree={archiveCurriculumTreeById}
              onRestoreCurriculumTree={restoreCurriculumTreeById}
              onDeleteArchivedCurriculumTree={deleteArchivedCurriculumTreeById}
              onNewCurriculumMap={() => {
                closeMobileMenu();
                collapseTutorForSidebarNavigation();
                setMainView("curriculum");
                openNewCurriculumMap();
              }}
              onNewChat={() => {
                closeMobileMenu();
                setHasOpenedTutor(true);
                store.setTutorOpen(true);
                setTutorCommandRequest({
                  requestId: ++tutorCommandIdRef.current,
                  action: "new_chat",
                  expanded: true,
                });
              }}
              appearanceMode={store.preferences.appearanceMode}
              onToggleAppearanceMode={() => {
                const nextMode =
                  store.preferences.appearanceMode === "dark" ? "light" : "dark";
                const nextTheme =
                  nextMode === "dark"
                    ? store.preferences.lastDarkThemeId
                    : store.preferences.lastLightThemeId;
                void store.setPreferences({
                  ...store.preferences,
                  appearanceMode: nextMode,
                  theme: nextTheme,
                });
              }}
              recentTutorThreads={recentTutorThreads}
              onToggleTutorThreadPin={async (threadId, pinned) => {
                await setTutorThreadPinned(threadId, pinned);
                void refreshRecentTutorThreads();
              }}
              onSelectTutorThread={(thread) => {
                closeMobileMenu();
                if (
                  thread.workspace_id &&
                  thread.workspace_id !== store.activeWorkspaceId
                ) {
                  void store.selectWorkspace(thread.workspace_id);
                }
                setHasOpenedTutor(true);
                store.setTutorOpen(true);
                setTutorCommandRequest({
                  requestId: ++tutorCommandIdRef.current,
                  action: "open_thread",
                  threadId: thread.id,
                  expanded: true,
                });
              }}
              onVault={() => {
                closeMobileMenu();
                store.setActiveModal("vault");
              }}
              onSettings={() => {
                closeMobileMenu();
                setSettingsGuideRequest(null);
                store.setActiveModal("settings");
              }}
              onEditProfile={() => {
                closeMobileMenu();
                store.setActiveModal("profile");
              }}
              profileName={store.preferences.profileName}
              profileFocus={store.preferences.profileFocus}
              profileAvatar={store.preferences.profileAvatar}
              onToast={(message) => store.showToast(message)}
            />

            <div
              inert={isMobileMenuOpen}
              aria-hidden={isMobileMenuOpen}
              className="flex min-h-0 min-w-0 flex-1 flex-col overflow-clip"
              data-sidebar-motion={sidebarMotionDataValue}
              onAnimationEnd={handleSidebarMotionAnimationEnd}
            >
        <MainWorkspaceContent
          mainView={mainView}
          isFullscreen={isFullscreen}
          isGuideOpen={isGuideOpen}
          activeWorkspaces={activeWorkspaces}
          archivedWorkspaces={store.archivedWorkspaces}
          workspaceProgress={store.workspaceProgress}
          workspaceDeletionRevision={store.workspaceDeletionRevision}
          curriculumTrees={curriculumTrees}
          onTreesChange={setCurriculumTrees}
          onArchivedTreesChange={setArchivedCurriculumTrees}
          selectedCurriculumTreeId={selectedCurriculumTreeId}
          onSelectTree={setSelectedCurriculumTreeId}
          isCreatingCurriculumTree={isCreatingCurriculumTree}
          onSetCreatingTree={setIsCreatingCurriculumTree}
          showCanvasDots={store.preferences.showCanvasDots}
          edgeRouting={store.preferences.edgeRouting}
          nodeDensity={store.preferences.nodeDensity}
          activeWorkspaceId={store.activeWorkspaceId}
          activeWorkspace={activeWorkspace}
          activeWorkspaceMasteredCount={activeWorkspaceMasteredCount}
          selectedNode={selectedNode}
          lessonNode={lessonNode}
          nodes={store.nodes}
          edges={store.edges}
          dueNodeIds={dueNodeIds}
          selectedNodeId={store.selectedNodeId}
          quizNodeIds={store.quizNodeIds}
          canUndo={store.undoStack.length > 0}
          canRedo={store.redoStack.length > 0}
          dashboardSnapshot={dashboardSnapshot}
          nextDeadline={nextDeadline}
          aiUsage={aiUsage}
          aiUsageEnabled={aiUsageEnabled}
          isDashboardLoading={isDashboardLoading}
          reviewsCompletedToday={getReviewsCompletedToday()}
          dailyReviewLimit={store.preferences.dailyReviewLimit}
          weeklyConsistency={weeklyConsistency}
          flashcardsEnabled={flashcardsEnabled}
          excalidrawEnabled={excalidrawEnabled}
          studyCalendarEnabled={studyCalendarEnabled}
          profileName={store.preferences.profileName}
          lessonBoardOpenRequest={lessonBoardOpenRequest}
          onLessonBoardRequestHandled={handleLessonBoardRequestHandled}
          excalidrawSidebarTarget={excalidrawSidebarTarget}
          sidebarCollapsed={sidebarCollapsed}
          appearanceMode={store.preferences.appearanceMode}
          excalidrawCreateBoardRequest={excalidrawCreateBoardRequest}
          onExcalidrawCreateBoardRequestHandled={(requestId) =>
            setExcalidrawCreateBoardRequest((current) =>
              current === requestId ? 0 : current
            )
          }
          excalidrawBoardSearchQuery={excalidrawBoardSearchQuery}
          isExcalidrawLessonOpen={isExcalidrawLessonOpen}
          isModalOpen={store.activeModal !== "none"}
          isTutorOpen={store.isTutorOpen}
          tutorPanelReady={tutorPanelReady}
          hasOpenedTutor={hasOpenedTutor}
          isLessonPanelOpen={isLessonPanelOpen}
          isLessonHydrating={Boolean(
            lessonNode && store.hydratingNodeIds.has(lessonNode.id)
          )}
          lessonHydrationError={
            lessonNode ? store.hydrationErrors.get(lessonNode.id) ?? null : null
          }
          lessonGenerationStage={
            lessonNode
              ? (store.lessonGenerationStage.get(lessonNode.id) ?? null)
              : null
          }
          lessonPages={
            lessonNode ? (store.lessonPages.get(lessonNode.id) ?? []) : []
          }
          flashcardCount={
            lessonNode ? (store.flashcardCounts.get(lessonNode.id) ?? null) : null
          }
          isGeneratingFlashcards={Boolean(
            lessonNode && store.generatingFlashcardNodeIds.has(lessonNode.id)
          )}
          hasSavedQuiz={Boolean(
            lessonNode && store.quizNodeIds.has(lessonNode.id)
          )}
          isQuizAvailabilityLoaded={Boolean(
            lessonNode && store.checkedQuizNodeIds.has(lessonNode.id)
          )}
          dashboardContext={dashboardContext}
          theme={store.preferences.theme}
          userProfile={{
            name: store.preferences.profileName,
            focus: store.preferences.profileFocus,
            learningLevel: store.preferences.profileLearningLevel,
          }}
          calendarWorkspaces={activeWorkspaces.map((workspace) => {
            const progress = store.workspaceProgress[workspace.id];
            return {
              id: workspace.id,
              title: workspace.title,
              unmasteredCount: Math.max(
                0,
                (progress?.nodeCount ?? 0) - (progress?.masteredCount ?? 0)
              ),
            };
          })}
          tutorCommandRequest={tutorCommandRequest}
          pendingCurriculumNodeRef={pendingCurriculumNodeRef}
          pendingViewAfterWorkspaceSelectRef={pendingViewAfterWorkspaceSelectRef}
          sidebarCollapsedRef={sidebarCollapsedRef}
          onSelectWorkspace={(workspaceId) => store.selectWorkspace(workspaceId)}
          onRestoreWorkspace={store.restoreWorkspace}
          onReconcileDeletedWorkspaces={store.reconcileDeletedWorkspaces}
          onToast={store.showToast}
          onSetMainView={setMainView}
          onSetNewWorkspacePrompt={setNewWorkspacePrompt}
          onSetActiveModal={store.setActiveModal}
          onSetSidebarCollapsed={setSidebarCollapsed}
          onOpenExcalidrawView={openExcalidrawView}
          onSelectNode={(nodeId) => store.selectNode(nodeId)}
          onOpenDiagnosticForNode={store.openDiagnosticForNode}
          onSetSelectedCurriculumTreeId={setSelectedCurriculumTreeId}
          onSetIsCreatingCurriculumTree={setIsCreatingCurriculumTree}
          onNewCurriculumMap={() => {
            openNewCurriculumMap();
            setMainView("curriculum");
          }}
          onOpenReview={(nodeId) => void openGlobalReviewQueue(nodeId)}
          onResetDiagnosticAttempt={store.resetDiagnosticAttempt}
          onSetLayoutMode={store.setCanvasLayoutMode}
          onMoveNode={store.moveGraphNode}
          onRealignGrid={store.realignGraphGrid}
          onAddNode={store.addConceptNode}
          onEditNode={store.editConceptNode}
          onArchiveNode={store.archiveConceptNode}
          onRestoreArchivedNode={store.restoreArchivedConceptNode}
          onPermanentlyDeleteArchivedNode={store.permanentlyDeleteArchivedConceptNode}
          onConnectNodes={store.connectConceptNodes}
          onDisconnectNodes={store.disconnectConceptNodes}
          onUndo={store.undoGraph}
          onRedo={store.redoGraph}
          onCloseExcalidrawLesson={() => setIsExcalidrawLessonOpen(false)}
          onRetryLesson={(nodeId) => {
            store.retryLessonWork(nodeId);
          }}
          onStartLessonGeneration={(nodeId) => {
            void store.startLessonGeneration(nodeId);
          }}
          onGenerateNextPage={(nodeId) => {
            void store.generateNextLessonPage(nodeId);
          }}
          onGenerateMorePage={(nodeId) => {
            void store.generateMoreLessonPage(nodeId);
          }}
          onImportLessonPdf={(nodeId, filePath) =>
            store.importLessonPdf(nodeId, filePath)
          }
          onRegenerateLesson={(nodeId) => {
            void store.regenerateNodeLesson(nodeId);
          }}
          onRegeneratePage={(nodeId, pageIndex) => {
            void store.regenerateLessonPage(nodeId, pageIndex);
          }}
          onGenerateFlashcards={(nodeId) => {
            void store.generateNodeFlashcards(nodeId);
          }}
          onRequestCompletion={(nodeId) => {
            if (store.selectedNodeId === nodeId) {
              store.setActiveModal("completion");
            }
          }}
          onStartDiagnostic={(nodeId) => {
            void store.openDiagnosticForNode(nodeId);
          }}
          onOpenVisualBoard={excalidrawEnabled ? openLessonVisualBoard : undefined}
          onOpenTutor={() => {
            setHasOpenedTutor(true);
            store.setTutorOpen(true);
          }}
          onTutorCommandHandled={handleTutorCommandHandled}
          onTutorThreadsUpdated={() => {
            void refreshRecentTutorThreads();
          }}
          onTutorPanelReady={() => setTutorPanelReady(true)}
          onCloseTutor={() => store.setTutorOpen(false)}
          onRequestNewWorkspace={(prompt) => {
            clearPendingCurriculumNode();
            setNewWorkspacePrompt(prompt ?? "");
            store.setActiveModal("new_workspace");
          }}
          onRequestNewCurriculum={() => {
            setMainView("curriculum");
            openNewCurriculumMap();
          }}
          onOpenFlashcards={() => {
            void openGlobalReviewQueue();
          }}
          onOpenVault={() => {
            store.setActiveModal("vault");
          }}
        />
        </div>
        </div>
          <PopupRoot />

          <WorkspaceOverlays
            hasOpenedModal={hasOpenedModal}
            activeModal={store.activeModal}
            isQuickSetupRequired={!store.preferences.quickSetupCompleted}
            onQuickSetupComplete={() => setIsGuideOpen(false)}
            activeWorkspaceId={store.activeWorkspaceId}
            selectedNodeId={store.selectedNodeId}
            initialWorkspacePrompt={newWorkspacePrompt}
            selectedNodeTitle={selectedNode?.title ?? ""}
            wasMasteredOrDue={Boolean(
              selectedNode &&
                (selectedNode.status === "mastered" ||
                  dueNodeIds.has(selectedNode.id))
            )}
            quizBlueprintJson={selectedNode?.quiz_blueprint_json ?? null}
            theme={store.preferences.theme}
            isGeneratingCurriculum={store.isGeneratingCurriculum}
            curriculumProgress={store.curriculumProgress}
            masteryPassThreshold={store.preferences.masteryPassThreshold}
            dueCards={store.dueCards}
            reviewFilterNodeId={reviewFilterNodeId}
            flashcardNodes={store.nodes}
            documents={store.documents}
            diagnosticQuestions={store.diagnosticQuestions}
            diagnosticConfig={store.diagnosticConfig}
            diagnosticDraft={store.diagnosticDraft}
            diagnosticScore={store.diagnosticScore}
            isLoadingDiagnostic={store.isLoadingDiagnostic}
            isGeneratingDiagnostic={Boolean(store.diagnosticAbortController)}
            diagnosticProgress={store.diagnosticProgress}
            isSubmittingDiagnostic={store.isSubmittingDiagnostic}
            isConfiguringDiagnostic={store.isConfiguringDiagnostic}
            diagnosticError={store.diagnosticError}
            onClose={() => {
              if (store.activeModal === "new_workspace") {
                clearPendingCurriculumNode();
                setNewWorkspacePrompt("");
              }
              if (store.activeModal === "review") {
                setReviewFilterNodeId(null);
              }
              store.setActiveModal("none");
            }}
            onCreateWorkspace={async (title, rootDomain) => {
              await store.createManualWorkspace(title, rootDomain);
              await linkPendingCurriculumWorkspace();
            }}
            onGenerateCurriculum={async (topic, sourceDocument) => {
              const generated = await store.generateNewCurriculum(
                topic,
                sourceDocument
              );
              if (generated) await linkPendingCurriculumWorkspace();
            }}
            onCancelCurriculum={() => store.cancelCurriculumGeneration()}
            onGradeCard={(card, grade) => store.gradeDueCard(card, grade)}
            onLoadFlashcards={store.loadWorkspaceFlashcards}
            onGenerateFlashcardsForTopic={(nodeId, topic) =>
              store.generateFlashcardsForTopic(nodeId, topic)
            }
            onCreateFlashcard={store.createFlashcard}
            onEditFlashcard={store.editFlashcard}
            onRemoveFlashcard={store.removeFlashcard}
            onStartDiagnostic={(nodeId) =>
              store.openDiagnosticForNode(nodeId)
            }
            onConfigureDiagnostic={(nodeId) =>
              store.configureDiagnosticForNode(nodeId)
            }
            onCancelDiagnosticConfiguration={() =>
              store.cancelDiagnosticConfiguration()
            }
            onCancelDiagnosticGeneration={() =>
              store.cancelDiagnosticGeneration()
            }
            onGenerateDiagnostic={(nodeId, config, append) =>
              store.generateConfiguredDiagnostic(nodeId, config, append)
            }
            onSaveDiagnosticDraft={(nodeId, draft) =>
              store.saveDiagnosticDraft(nodeId, draft)
            }
            onResetDiagnosticAttempt={(nodeId) =>
              store.resetDiagnosticAttempt(nodeId)
            }
            onSubmitDiagnostic={(nodeId, answers, languages) =>
              store.submitDiagnostic(nodeId, answers, languages)
            }
            onAskTutorWhy={({ nodeId, question, userAnswer }) => {
              const answerText =
                userAnswer === undefined
                  ? "(no answer recorded)"
                  : typeof userAnswer === "string"
                    ? userAnswer
                    : JSON.stringify(userAnswer);
              const prompt = `I missed this quiz question and want to understand why.\n\nQuestion: ${question.prompt}\nMy answer: ${answerText}\n\nPlease explain the right reasoning step by step without rushing.`;
              store.setActiveModal("none");
              setHasOpenedTutor(true);
              store.setTutorOpen(true);
              setTutorCommandRequest({
                requestId: ++tutorCommandIdRef.current,
                action: "ask_prompt",
                prompt,
                lessonNodeId: nodeId,
                expanded: false,
              });
            }}
            onQuizCacheCleared={() => store.clearQuizAvailability()}
            onCompleteNode={(nodeId) =>
              store.markNodeMastered(nodeId, 1)
            }
            onRefreshDocuments={() => store.refreshDocuments()}
            onRemoveDocument={(docId) => store.removeDocument(docId)}
            onToast={(message) => store.showToast(message)}
            onOpenArchive={() => store.setActiveModal("archive")}
            onOpenAiSettings={() => openSettingsSectionFromGuide("ai")}
            onBackToSettings={() => store.setActiveModal("settings")}
            onOpenGuide={() => {
              void store
                .setPreferences({
                  ...store.preferences,
                  guideCompleted: false,
                  guideStepIndex: 0,
                })
                .catch((error) =>
                  store.showToast(error instanceof Error ? error.message : String(error))
                );
              closeSettingsFromGuide();
              setIsGuideOpen(true);
            }}
            newWorkspaceGuideHint={
              isGuideOpen && store.activeModal === "new_workspace"
                ? "Create a study space here. The guide will continue automatically once you enter it."
                : null
            }
            onRegisterMobileBackHandler={registerSettingsMobileBackHandler}
            archivedWorkspaces={store.archivedWorkspaces}
            archivedCurriculumTrees={archivedCurriculumTrees}
            onRestoreWorkspace={store.restoreWorkspace}
            onPermanentlyDeleteWorkspace={store.permanentlyDeleteWorkspace}
            onGetWorkspaceDeleteSummary={getWorkspaceDeletionSummary}
            onRestoreCurriculumTree={restoreCurriculumTreeById}
            onDeleteCurriculumTree={deleteArchivedCurriculumTreeById}
            onRestoreConcept={store.restoreArchivedConceptNode}
            onDeleteConcept={store.permanentlyDeleteArchivedConceptNode}
            settingsGuideRequest={settingsGuideRequest}
            settingsCloseRequest={settingsCloseRequest}
              />

          {(hasOpenedGuide || isGuideOpen) && (
            <AppGuide
              isOpen={isGuideOpen}
              currentView={mainView}
              onNavigate={navigateGuideToView}
              onOpenSettingsSection={openSettingsSectionFromGuide}
              onCloseSettings={closeSettingsFromGuide}
              studyCalendarEnabled={studyCalendarEnabled}
              excalidrawEnabled={excalidrawEnabled}
              flashcardsEnabled={flashcardsEnabled}
              activeWorkspaceId={store.activeWorkspaceId}
              activeModal={store.activeModal}
              isMobileMenuOpen={isMobileMenuOpen}
              onOpenMobileMenu={openMobileMenu}
              isLessonPanelOpen={isLessonPanelOpen}
              isTutorOpen={store.isTutorOpen}
              isBlockedByOverlay={isNotificationConsentOpen || isExitConfirmationOpen}
              stepIndex={store.preferences.guideStepIndex}
              onStepIndexChange={setGuideStepIndex}
              onComplete={completeGuide}
              onClose={closeGuide}
              showOnStartup={store.preferences.showAppTutorial}
              onShowOnStartupChange={setGuideOnStartup}
            />
          )}
        </>
      ) : null}
      <AppGlobalOverlays
        isExitConfirmationOpen={isExitConfirmationOpen}
        onExitCancel={() => setIsExitConfirmationOpen(false)}
        onExitConfirm={() => exitApp()}
        onExitError={(error) =>
          store.showToast(error instanceof Error ? error.message : String(error))
        }
        bootReady={dbReady || Boolean(bootError)}
        bootStatus={bootError ? "Can't open local data" : undefined}
        isNotificationConsentOpen={isNotificationConsentOpen}
        notificationConsentError={notificationConsentError}
        onEnableNativeNotifications={enableNativeNotifications}
        onDismissNotificationConsent={() => {
          setNotificationConsentError(null);
          setIsNotificationConsentOpen(false);
        }}
        toastMessage={store.toastMessage}
      />
    </div>
  );
}

export default function App() {
  if (typeof window !== "undefined" && window.location.hash === "#mini-agenda") {
    return <MiniAgendaView />;
  }
  return <MainApp />;
}
