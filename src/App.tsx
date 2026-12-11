import {
  useCallback,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Bot,
} from "lucide-react";
import { exit, onBackButtonPress } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { closeMiniAgendaWindow } from "./services/tauri/calendarIpc";
import { getDb } from "./db/client";
import { useNoesisStore } from "./store/useNoesisStore";
import { usePluginStore } from "./plugins/pluginStore";
import {
  AI_USAGE_PLUGIN_ID,
  EXCALIDRAW_PLUGIN_ID,
  FLASHCARDS_PLUGIN_ID,
  STUDY_CALENDAR_PLUGIN_ID,
} from "./plugins/registry";
import { DagCanvas } from "./components/DagCanvas";
import { DashboardView } from "./components/DashboardView";
import { WorkspaceSidebar } from "./components/WorkspaceSidebar";
import { MobileBottomNavigation } from "./components/MobileBottomNavigation";
import { ExitConfirmationModal } from "./components/ExitConfirmationModal";
import {
  AppGuide,
  type SettingsTourSection,
} from "./components/AppGuide";
import { AnimatedPresence } from "./components/AnimatedPresence";
import { BootSplash } from "./components/BootSplash";
import { NotificationConsentModal } from "./components/NotificationConsentModal";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { FloatingProgressHeader } from "./components/FloatingProgressHeader";
import { isAndroidApp } from "./utils/platform";
import {
  getMotionProfile,
  shouldReduceMotion,
} from "./utils/motionProfile";
import { getStartupOnboardingStep } from "./utils/onboarding";
import { toUserErrorMessage } from "./utils/errors";
import type {
  CurriculumTree,
  CurriculumTreeNode,
  GraphEdge,
  GraphNode,
} from "./types/domain";
import {
  buildDashboardContextSummary,
  getDashboardSnapshot,
  type DashboardSnapshot,
} from "./db/repositories/dashboardRepo";
import {
  getReviewsCompletedToday,
  getWeeklyReviewConsistency,
  initializeAiSettingsCredentials,
  type UserPreferences,
} from "./ai/keyStore";
import {
  AI_USAGE_UPDATED_EVENT,
  getAiUsageSummary,
  type AiUsageSummary,
} from "./ai/usage";
import { getWorkspaceDeletionSummary } from "./db/repositories/workspaceRepo";
import {
  createPluginBoard,
  listPluginBoards,
} from "./db/repositories/pluginBoardRepo";
import {
  setNativeFullscreen,
  toggleNativeFullscreen,
} from "./utils/windowControls";
import { CurriculumTreeDagView as CurriculumTreeView } from "./components/CurriculumTreeDagView";
import {
  archiveCurriculumTree,
  deleteCurriculumTree,
  getCurriculumTreeProgressSummaries,
  linkCurriculumTreeWorkspace,
  renameCurriculumTree,
  restoreCurriculumTree,
  setCurriculumTreePinned,
  type CurriculumTreeProgressSummary,
} from "./db/repositories/curriculumTreeRepo";
import { getCalendarEvents } from "./db/repositories/calendarRepo";
import { toLocalIsoDate, addIsoDays } from "./calendar/dateUtils";
import {
  CALENDAR_REMINDER_GRACE_MS,
  getDueCalendarReminders,
} from "./calendar/reminders";
import type { CalendarEvent } from "./calendar/types";
import { getUnarchivedWorkspaces } from "./utils/workspaceArchive";
import {
  getImportantAppNotification,
  grantNativeNotificationConsent,
  hasNativeNotificationConsent,
  requestNativeNotificationPermission,
  sendNativeNotification,
} from "./utils/nativeNotifications";
import StudyCalendarView from "./components/StudyCalendarView";
import { MiniAgendaView } from "./components/MiniAgendaView";
import {
  listRecentTutorThreads,
  setTutorThreadPinned,
  type TutorThread,
} from "./db/repositories/tutorRepo";
import type { TutorCommandRequest } from "./components/TutorDrawer";

const loadLessonReader = () => import("./components/LessonReader");
const loadTutorDrawer = () => import("./components/TutorDrawer");
const loadModals = () => import("./components/Modals");
const loadExcalidrawWorkspace = () =>
  import("./components/ExcalidrawWorkspace");

const LessonReader = lazy(() =>
  loadLessonReader().then((module) => ({
    default: module.LessonReader,
  }))
);
const TutorDrawer = lazy(() =>
  loadTutorDrawer().then((module) => ({
    default: module.TutorDrawer,
  }))
);
const Modals = lazy(() =>
  loadModals().then((module) => ({
    default: module.Modals,
  }))
);
const ExcalidrawWorkspace = lazy(() =>
  loadExcalidrawWorkspace().then((module) => ({
    default: module.ExcalidrawWorkspace,
  }))
);

const GUIDE_NODES: GraphNode[] = [
  {
    id: "guide-foundation",
    workspace_id: "guide-preview",
    title: "Learning science",
    summary_hint: "How people learn and remember",
    status: "unlocked",
    mastery_score: 0,
    in_degree_unmastered: 0,
    layer_index: 0,
    pos_x: 147,
    pos_y: 0,
    is_hydrated: 0,
    lesson_markdown: null,
    mermaid_diagram: null,
    source_citations: null,
    updated_at: 0,
    archived_at: null,
  },
  {
    id: "guide-attention",
    workspace_id: "guide-preview",
    title: "Attention",
    summary_hint: "Focus and distractions",
    status: "locked",
    mastery_score: 0,
    in_degree_unmastered: 1,
    layer_index: 1,
    pos_x: 0,
    pos_y: 206,
    is_hydrated: 0,
    lesson_markdown: null,
    mermaid_diagram: null,
    source_citations: null,
    updated_at: 0,
    archived_at: null,
  },
  {
    id: "guide-memory",
    workspace_id: "guide-preview",
    title: "Working memory",
    summary_hint: "How we hold information in mind",
    status: "locked",
    mastery_score: 0,
    in_degree_unmastered: 1,
    layer_index: 1,
    pos_x: 294,
    pos_y: 206,
    is_hydrated: 0,
    lesson_markdown: null,
    mermaid_diagram: null,
    source_citations: null,
    updated_at: 0,
    archived_at: null,
  },
  {
    id: "guide-recall",
    workspace_id: "guide-preview",
    title: "Active recall",
    summary_hint: "Practice retrieving what you learned",
    status: "locked",
    mastery_score: 0,
    in_degree_unmastered: 2,
    layer_index: 2,
    pos_x: 147,
    pos_y: 412,
    is_hydrated: 0,
    lesson_markdown: null,
    mermaid_diagram: null,
    source_citations: null,
    updated_at: 0,
    archived_at: null,
  },
];

const GUIDE_EDGES: GraphEdge[] = [
  {
    workspace_id: "guide-preview",
    source_id: "guide-foundation",
    target_id: "guide-attention",
  },
  {
    workspace_id: "guide-preview",
    source_id: "guide-foundation",
    target_id: "guide-memory",
  },
  {
    workspace_id: "guide-preview",
    source_id: "guide-attention",
    target_id: "guide-recall",
  },
  {
    workspace_id: "guide-preview",
    source_id: "guide-memory",
    target_id: "guide-recall",
  },
];

function MainApp() {
  const [dbReady, setDbReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [hasOpenedTutor, setHasOpenedTutor] = useState(false);
  const [tutorPanelReady, setTutorPanelReady] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    window.matchMedia("(max-width: 760px)").matches
  );
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const closeMobileMenu = useCallback(() => setIsMobileMenuOpen(false), []);
  const androidBackActionRef = useRef<(payload: { canGoBack: boolean }) => void>(
    () => {}
  );
  const settingsMobileBackHandlerRef = useRef<(() => boolean) | null>(null);
  const registerSettingsMobileBackHandler = useCallback(
    (handler: (() => boolean) | null) => {
      settingsMobileBackHandlerRef.current = handler;
    },
    []
  );
  const toggleMobileMenu = useCallback(
    () => setIsMobileMenuOpen((open) => !open),
    []
  );
  const [excalidrawSidebarTarget, setExcalidrawSidebarTarget] =
    useState<HTMLDivElement | null>(null);
  const [excalidrawCreateBoardRequest, setExcalidrawCreateBoardRequest] =
    useState(0);
  const [excalidrawBoardSearchQuery, setExcalidrawBoardSearchQuery] =
    useState("");
  const [mainView, setMainView] = useState<
    "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar"
  >("dashboard");
  const previousMainViewRef = useRef(mainView);
  const [dashboardSnapshot, setDashboardSnapshot] =
    useState<DashboardSnapshot | null>(null);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [aiUsage, setAiUsage] = useState<AiUsageSummary>(() =>
    getAiUsageSummary()
  );
  const [isDashboardLoading, setIsDashboardLoading] = useState(false);
  const [openArchiveRequest] = useState(0);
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
  const [isExitConfirmationOpen, setIsExitConfirmationOpen] = useState(false);
  const [settingsGuideRequest, setSettingsGuideRequest] = useState<{
    section: SettingsTourSection;
    requestId: number;
  } | null>(null);
  const [settingsCloseRequest, setSettingsCloseRequest] = useState(0);
  const [newWorkspacePrompt, setNewWorkspacePrompt] = useState("");
  const [isExcalidrawLessonOpen, setIsExcalidrawLessonOpen] = useState(false);
  const [lessonBoardOpenRequest, setLessonBoardOpenRequest] = useState<{
    workspaceId: string;
    nodeId: string;
    requestId: number;
  } | null>(null);
  const lessonBoardRequestIdRef = useRef(0);
  const [recentTutorThreads, setRecentTutorThreads] = useState<TutorThread[]>([]);
  const [tutorCommandRequest, setTutorCommandRequest] =
    useState<TutorCommandRequest | null>(null);
  const tutorCommandIdRef = useRef(0);
  const refreshRecentTutorThreads = useCallback(async () => {
    if (!dbReady) return;
    try {
      const threads = await listRecentTutorThreads(100);
      setRecentTutorThreads(threads);
    } catch {
      // Sidebar recent list is non-critical; ignore transient errors
    }
  }, [dbReady]);

  const handleTutorCommandHandled = useCallback((requestId: number) => {
    setTutorCommandRequest((current) =>
      current?.requestId === requestId ? null : current
    );
  }, []);
  const [sidebarMotion, setSidebarMotion] = useState<
    "collapse" | "expand" | null
  >(null);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [nativeNotificationsEnabled, setNativeNotificationsEnabled] = useState(
    () => hasNativeNotificationConsent()
  );
  const [isNotificationConsentOpen, setIsNotificationConsentOpen] =
    useState(false);
  const [notificationConsentError, setNotificationConsentError] = useState<
    string | null
  >(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hasOpenedGuide, setHasOpenedGuide] = useState(false);
  const [hasOpenedModal, setHasOpenedModal] = useState(false);
  const pendingViewAfterWorkspaceSelectRef = useRef<
    "dashboard" | "graph" | "curriculum" | "excalidraw" | null
  >(null);
  const bootedWorkspaceRef = useRef(false);
  const sidebarCollapsedRef = useRef(
    window.matchMedia("(max-width: 760px)").matches
  );
  const startupOnboardingEvaluated = useRef(false);
  const launchFullscreenApplied = useRef(false);
  const checkingCalendarReminders = useRef(false);
  const notificationPromptDismissed = useRef(false);
  const nativeNotificationsEnabledRef = useRef(nativeNotificationsEnabled);
  nativeNotificationsEnabledRef.current = nativeNotificationsEnabled;
  const pendingCurriculumNodeRef = useRef<CurriculumTreeNode | null>(null);
  const lastSelectedNodeRef = useRef<GraphNode | null>(null);
  const setExcalidrawSidebarSlot = useCallback(
    (element: HTMLDivElement | null) => setExcalidrawSidebarTarget(element),
    []
  );
  const store = useNoesisStore();

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void Promise.all([
        loadLessonReader(),
        loadTutorDrawer(),
        loadModals(),
        loadExcalidrawWorkspace(),
      ]).catch((error: unknown) => {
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
    void refreshRecentTutorThreads();
  }, [refreshRecentTutorThreads, store.isTutorOpen, mainView]);

  useEffect(() => {
    if (previousMainViewRef.current === mainView) return;
    previousMainViewRef.current = mainView;
    if (!window.matchMedia("(max-width: 760px)").matches) return;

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
  }, [dbReady, curriculumTrees, store.workspaceProgress, mainView]);
  const promptForNativeNotifications = useCallback(() => {
    if (
      !isTauri() ||
      nativeNotificationsEnabledRef.current ||
      notificationPromptDismissed.current
    ) {
      return;
    }
    notificationPromptDismissed.current = true;
    setNotificationConsentError(null);
    setIsNotificationConsentOpen(true);
  }, []);
  const activeWorkspaces = useMemo(
    () => getUnarchivedWorkspaces(store.workspaces),
    [store.workspaces]
  );
  const activeWorkspaceIdRef = useRef(store.activeWorkspaceId);
  const enabledPluginIds = usePluginStore((state) => state.enabledPluginIds);
  const excalidrawEnabled = enabledPluginIds.includes(EXCALIDRAW_PLUGIN_ID);
  const flashcardsEnabled = enabledPluginIds.includes(FLASHCARDS_PLUGIN_ID);
  const aiUsageEnabled = enabledPluginIds.includes(AI_USAGE_PLUGIN_ID);
  const studyCalendarEnabled = enabledPluginIds.includes(
    STUDY_CALENDAR_PLUGIN_ID
  );

  useEffect(() => {
    const notification = store.toastMessage
      ? getImportantAppNotification(store.toastMessage)
      : null;
    if (!notification) return;
    void sendNativeNotification(notification.title, notification.body);
  }, [store.toastMessage]);
  const settingsGuideRequestId = useRef(0);
  const openSettingsSectionFromGuide = useCallback(
    (section: SettingsTourSection) => {
      setSettingsGuideRequest({
        section,
        requestId: ++settingsGuideRequestId.current,
      });
      store.setActiveModal("settings");
    },
    [store.setActiveModal]
  );
  const closeSettingsFromGuide = useCallback(() => {
    setSettingsGuideRequest(null);
    setSettingsCloseRequest((request) => request + 1);
  }, []);
  const navigateGuideToView = useCallback(
    (view: "dashboard" | "graph" | "curriculum" | "calendar") => {
      setMainView(view);
      if (view !== "graph") store.setTutorOpen(false);
    },
    [store.setTutorOpen]
  );
  const enableNativeNotifications = useCallback(async () => {
    try {
      if (!(await requestNativeNotificationPermission())) {
        setNotificationConsentError(
          "Noesis can't show notifications until you allow them in your device settings."
        );
        return;
      }
    } catch (error) {
      setNotificationConsentError(
        `Couldn't request notification permission: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      return;
    }

    if (!grantNativeNotificationConsent()) {
      setNotificationConsentError(
        "Couldn't save your notification choice. Check local storage and try again."
      );
      return;
    }

    setNotificationConsentError(null);
    nativeNotificationsEnabledRef.current = true;
    setNativeNotificationsEnabled(true);
    setIsNotificationConsentOpen(false);
    store.showToast("Native notifications are enabled.");
  }, [store.showToast]);
  const requestExitConfirmation = useCallback(
    () => setIsExitConfirmationOpen(true),
    []
  );

  useEffect(() => {
    const refreshAiUsage = () => setAiUsage(getAiUsageSummary());
    window.addEventListener(AI_USAGE_UPDATED_EVENT, refreshAiUsage);
    refreshAiUsage();
    return () =>
      window.removeEventListener(AI_USAGE_UPDATED_EVENT, refreshAiUsage);
  }, []);

  useEffect(() => {
    if (!dbReady || mainView !== "dashboard") return;
    let cancelled = false;
    setIsDashboardLoading(true);
    void getDashboardSnapshot()
      .then((snapshot) => {
        if (!cancelled) {
          setDashboardSnapshot(snapshot);
        }
      })
      .catch(() => {
        // Keep the previous snapshot if a transient refresh fails.
      })
      .finally(() => {
        if (!cancelled) setIsDashboardLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    dbReady,
    mainView,
    store.workspaces.length,
    store.nodes.length,
    store.dueCards.length,
    curriculumTrees.length,
    store.activeModal,
  ]);

  useEffect(() => {
    if (!isTauri() || isAndroidApp() || studyCalendarEnabled) return;
    void closeMiniAgendaWindow().catch((error: unknown) =>
      store.showToast(
        `Couldn't close the mini agenda: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    );
  }, [studyCalendarEnabled, store.showToast]);

  useEffect(() => {
    if (!dbReady || !studyCalendarEnabled) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void listen<{ workspaceId: string; nodeId: string }>(
      "calendar:open-quiz",
      async ({ payload }) => {
        try {
          await store.selectWorkspace(payload.workspaceId);
          await store.selectNode(payload.nodeId);
          await store.openDiagnosticForNode(payload.nodeId);
          setMainView("graph");
        } catch (error) {
          store.showToast(
            `Couldn't open the scheduled quiz: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      }
    )
      .then((dispose) => {
        if (cancelled) dispose();
        else unlisten = dispose;
      })
      .catch((error: unknown) =>
        store.showToast(
          `Couldn't listen for scheduled quiz actions: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [
    dbReady,
    store.openDiagnosticForNode,
    store.selectNode,
    store.selectWorkspace,
    store.showToast,
    studyCalendarEnabled,
  ]);

  useEffect(() => {
    if (!dbReady || !studyCalendarEnabled) {
      setCalendarEvents([]);
      return;
    }

    let cancelled = false;
    const refreshCalendarData = async () => {
      const startDate = toLocalIsoDate(new Date());
      const endDate = addIsoDays(startDate, 42);
      try {
        const events = await getCalendarEvents(startDate, endDate);
        if (!cancelled) setCalendarEvents(events);
      } catch (error) {
        if (!cancelled) {
          store.showToast(
            `Couldn't load study calendar data: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      }
    };

    void refreshCalendarData();
    let unlisten: (() => void) | undefined;
    void listen("calendar:updated", () => void refreshCalendarData())
      .then((dispose) => {
        if (cancelled) dispose();
        else unlisten = dispose;
      })
      .catch((error: unknown) =>
        store.showToast(
          `Couldn't listen for calendar updates: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [dbReady, studyCalendarEnabled, store.showToast]);

  useEffect(() => {
    if (!dbReady || !studyCalendarEnabled || calendarEvents.length === 0) {
      return;
    }

    let active = true;
    const checkReminders = async () => {
      if (checkingCalendarReminders.current) return;
      checkingCalendarReminders.current = true;
      try {
        let sentKeys = new Set<string>();
        try {
          const serialized = localStorage.getItem(
            "noesis.calendar.reminder-sent.v1"
          );
          const stored = JSON.parse(serialized ?? "[]");
          if (!Array.isArray(stored)) {
            throw new Error("Stored calendar reminder keys are not an array.");
          }
          sentKeys = new Set(
            stored.filter((key): key is string => typeof key === "string")
          );
        } catch (error) {
          console.error("Could not read sent calendar reminders.", error);
        }

        const dueReminders = getDueCalendarReminders(
          calendarEvents,
          new Date(),
          sentKeys
        );
        for (const reminder of dueReminders) {
          if (!active) return;
          if (
            Date.now() - reminder.fireAt >
            CALENDAR_REMINDER_GRACE_MS
          ) {
            continue;
          }
          if (
            await sendNativeNotification(
              reminder.title,
              reminder.body
            )
          ) {
            sentKeys.add(reminder.key);
            try {
              localStorage.setItem(
                "noesis.calendar.reminder-sent.v1",
                JSON.stringify([...sentKeys].slice(-256))
              );
            } catch (error) {
              console.error("Could not save sent calendar reminders.", error);
            }
          }
        }
      } finally {
        checkingCalendarReminders.current = false;
      }
    };

    void checkReminders();
    const intervalId = window.setInterval(() => void checkReminders(), 15_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [calendarEvents, dbReady, studyCalendarEnabled]);

  const weeklyConsistency = useMemo(
    () => getWeeklyReviewConsistency(),
    [
      mainView,
      dashboardSnapshot,
      store.dueCards.length,
      store.activeModal,
    ]
  );

  const openGlobalReviewQueue = useCallback(async () => {
    if (store.dueCards.length === 0) {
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

  const nextDeadline = useMemo(() => {
    if (!studyCalendarEnabled) return null;
    const today = toLocalIsoDate(new Date());
    const latest = addIsoDays(today, 7);
    return (
      calendarEvents
        .filter(
          (event) =>
            !event.isCompleted &&
            (event.eventType === "exam" || event.eventType === "deadline") &&
            event.dueDate >= today &&
            event.dueDate <= latest
        )
        .sort(
          (left, right) =>
            left.dueDate.localeCompare(right.dueDate) ||
            (left.dueTime ?? "").localeCompare(right.dueTime ?? "")
        )[0] ?? null
    );
  }, [calendarEvents, studyCalendarEnabled]);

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
  const toggleSidebar = () => {
    const nextCollapsed = !sidebarCollapsedRef.current;
    sidebarCollapsedRef.current = nextCollapsed;
    setSidebarCollapsed(nextCollapsed);
    setSidebarMotion(
      shouldReduceMotion() || mainView === "excalidraw"
        ? null
        : nextCollapsed
          ? "collapse"
          : "expand"
    );
  };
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
  const navigateFromMobile = (view: typeof mainView) => {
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
  };
  const linkPendingCurriculumWorkspace = async () => {
    const node = pendingCurriculumNodeRef.current;
    const workspaceId = useNoesisStore.getState().activeWorkspaceId;
    if (!node || !workspaceId) return;
    await linkCurriculumTreeWorkspace(node.tree_id, node.id, workspaceId);
    pendingCurriculumNodeRef.current = null;
    setNewWorkspacePrompt("");
    store.showToast(`Linked "${node.title}" to its new study space.`);
  };

  useEffect(() => {
    let active = true;
    let credentialMigrationError: string | null = null;
    setBootError(null);
    initializeAiSettingsCredentials()
      .catch((error) => {
        credentialMigrationError = toUserErrorMessage(
          error,
          "Couldn't load secure AI settings."
        );
      })
      .then(() => getDb())
      .then(async () => {
        if (!active) return;
        await store.initAppData();
        if (active) {
          setDbReady(true);
          if (credentialMigrationError) {
            store.showToast(
              `Couldn't move AI credentials to secure storage: ${credentialMigrationError}`
            );
          }
        }
      })
      .catch((error) => {
        console.error("Noesis startup failed:", error);
        if (active) {
          setBootError(
            toUserErrorMessage(error, "Couldn't open the local database.")
          );
        }
      });
    return () => {
      active = false;
    };
  }, [bootAttempt]);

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

  useEffect(() => {
    if (!dbReady || launchFullscreenApplied.current) return;
    launchFullscreenApplied.current = true;
    if (!store.preferences.launchInFullscreen) return;
    void setNativeFullscreen(true)
      .then(setIsFullscreen)
      .catch((error) =>
        store.showToast(
          error instanceof Error ? error.message : String(error)
        )
      );
  }, [dbReady, store.preferences.launchInFullscreen]);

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
        void toggleNativeFullscreen()
          .then(setIsFullscreen)
          .catch((error) =>
            store.showToast(
              error instanceof Error ? error.message : String(error)
            )
          );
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
    if (mainView === "excalidraw") setSidebarMotion(null);
  }, [mainView]);

  useEffect(() => {
    if (!sidebarMotion) return;
    const fallback = window.setTimeout(() => setSidebarMotion(null), 300);
    return () => window.clearTimeout(fallback);
  }, [sidebarMotion]);

  useEffect(() => {
    if (mainView === "excalidraw") {
      setIsExcalidrawLessonOpen(Boolean(store.selectedNodeId));
    }
  }, [mainView, store.selectedNodeId]);

  useEffect(() => {
    if (isGuideOpen) setHasOpenedGuide(true);
  }, [isGuideOpen]);

  useEffect(() => {
    if (
      !dbReady ||
      startupOnboardingEvaluated.current ||
      store.activeModal !== "none"
    ) {
      return;
    }
    const onboardingStep = getStartupOnboardingStep(
      store.preferences.termsAcceptedVersion,
      store.preferences.quickSetupCompleted,
      store.preferences.showAppTutorial
    );
    if (onboardingStep === "terms") {
      store.setActiveModal("privacy");
      return;
    }
    startupOnboardingEvaluated.current = true;
    if (onboardingStep === "quick_setup") {
      store.setActiveModal("quick_setup");
    } else if (onboardingStep === "guide") {
      setIsGuideOpen(true);
    }
  }, [
    dbReady,
    store.activeModal,
    store.preferences.quickSetupCompleted,
    store.preferences.showAppTutorial,
    store.preferences.termsAcceptedVersion,
  ]);

  const closeGuide = () => {
    setIsGuideOpen(false);
  };
  const setGuideOnStartup = (show: boolean) => {
    void store
      .setPreferences({ ...store.preferences, showAppTutorial: show })
      .catch((error) =>
        store.showToast(error instanceof Error ? error.message : String(error))
      );
  };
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
  androidBackActionRef.current = ({ canGoBack }) => {
    if (isMobileMenuOpen) {
      closeMobileMenu();
      return;
    }
    if (isExitConfirmationOpen) {
      setIsExitConfirmationOpen(false);
      return;
    }
    if (isNotificationConsentOpen) {
      setIsNotificationConsentOpen(false);
      return;
    }
    if (isGuideOpen) {
      setIsGuideOpen(false);
      return;
    }
    if (
      store.activeModal === "quick_setup" &&
      !store.preferences.quickSetupCompleted
    ) {
      return;
    }
    if (
      store.activeModal === "settings" &&
      settingsMobileBackHandlerRef.current?.()
    ) {
      return;
    }
    if (store.isTutorOpen) {
      store.setTutorOpen(false);
      return;
    }
    if (store.activeModal !== "none") {
      store.setActiveModal("none");
      return;
    }
    if (mainView === "graph" && selectedNode) {
      void store.selectNode(null);
      return;
    }
    if (mainView === "excalidraw" && isExcalidrawLessonOpen) {
      setIsExcalidrawLessonOpen(false);
      return;
    }
    if (canGoBack) {
      window.history.back();
      return;
    }
    if (mainView !== "dashboard") {
      setMainView("dashboard");
      return;
    }
    setIsExitConfirmationOpen(true);
  };

  useEffect(() => {
    if (!isAndroidApp()) return;
    let disposed = false;
    let unregister: (() => Promise<void>) | undefined;
    void onBackButtonPress((payload) => {
      androidBackActionRef.current(payload);
    })
      .then((listener) => {
        if (disposed) {
          void listener.unregister();
          return;
        }
        unregister = () => listener.unregister();
      })
      .catch((error: unknown) => {
        if (!disposed) {
          store.showToast(
            `Couldn't enable Android back navigation: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      });
    return () => {
      disposed = true;
      void unregister?.();
    };
  }, [store.showToast]);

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
      className="app-shell relative flex h-screen w-screen overflow-hidden bg-[var(--color-app-bg)] text-[var(--color-ink)]"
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
            onClick={() => setBootAttempt((attempt) => attempt + 1)}
            className="mt-5 min-h-11 rounded-xl bg-[var(--color-accent-button)] px-5 text-sm font-semibold text-[var(--color-accent-foreground)] transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
          >
            Retry startup
          </button>
        </div>
      ) : dbReady ? (
        <>
          <div className="boot-app-content boot-app-content-ready flex h-full w-full">
            <WorkspaceSidebar
              collapsed={isMobileMenuOpen ? false : sidebarCollapsed}
              mobileOpen={isMobileMenuOpen}
              isLockedView={false}
              isExcalidrawActive={mainView === "excalidraw"}
              onExcalidrawSidebarSlotChange={setExcalidrawSidebarSlot}
              onNewExcalidrawBoard={() => {
                closeMobileMenu();
                setExcalidrawCreateBoardRequest((request) => request + 1)
              }}
              hasExcalidrawLesson={Boolean(lessonNode)}
              isExcalidrawLessonOpen={isExcalidrawLessonOpen}
              onToggleExcalidrawLesson={() =>
                setIsExcalidrawLessonOpen((open) => !open)
              }
              excalidrawBoardSearchQuery={excalidrawBoardSearchQuery}
              onExcalidrawBoardSearchQueryChange={
                setExcalidrawBoardSearchQuery
              }
              workspaces={activeWorkspaces}
              archivedWorkspaces={store.archivedWorkspaces}
              workspaceProgress={store.workspaceProgress}
              activeWorkspaceId={store.activeWorkspaceId}
              nodes={store.nodes}
              documentCount={store.documents.length}
              openArchiveRequest={openArchiveRequest}
              onToggle={() => {
                if (isMobileMenuOpen) closeMobileMenu();
                else toggleSidebar();
              }}
              onSelect={(id) => {
                closeMobileMenu();
                collapseTutorForSidebarNavigation();
                setMainView("graph");
                return store.selectWorkspace(id);
              }}
              onArchive={async (id) => {
                closeMobileMenu();
                await store.archiveWorkspace(id);
              }}
              onToggleWorkspacePin={store.setWorkspacePinned}
              onRestore={async (id) => {
                closeMobileMenu();
                await store.restoreWorkspace(id);
              }}
              onPermanentlyDelete={async (id) => {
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
              currentView={mainView}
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
              curriculumTrees={curriculumTrees}
              archivedCurriculumTrees={archivedCurriculumTrees}
              curriculumTreeProgress={curriculumTreeProgress}
              selectedCurriculumTreeId={selectedCurriculumTreeId}
              onSelectCurriculumTree={(id) => {
                closeMobileMenu();
                collapseTutorForSidebarNavigation();
                setSelectedCurriculumTreeId(id);
              }}
              onToggleCurriculumTreePin={async (id, pinned) => {
                const pinnedAt = await setCurriculumTreePinned(id, pinned);
                const update = (items: CurriculumTree[]) =>
                  items.map((item) =>
                    item.id === id ? { ...item, pinned_at: pinnedAt } : item
                  );
                setCurriculumTrees(update);
                setArchivedCurriculumTrees(update);
              }}
              onRenameCurriculumTree={async (id, title) => {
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
              }}
              onArchiveCurriculumTree={async (id) => {
                await archiveCurriculumTree(id);
                const target = curriculumTrees.find((item) => item.id === id);
                const remaining = curriculumTrees.filter(
                  (item) => item.id !== id
                );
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
              }}
              onRestoreCurriculumTree={async (id) => {
                await restoreCurriculumTree(id);
                const tree = archivedCurriculumTrees.find(
                  (item) => item.id === id
                );
                if (!tree) return;
                setArchivedCurriculumTrees((items) =>
                  items.filter((item) => item.id !== id)
                );
                setCurriculumTrees((items) =>
                  [{ ...tree, archived_at: null }, ...items].sort(
                    (left, right) => right.updated_at - left.updated_at
                  )
                );
              }}
              onDeleteArchivedCurriculumTree={async (id) => {
                await deleteCurriculumTree(id);
                setArchivedCurriculumTrees((items) =>
                  items.filter((item) => item.id !== id)
                );
              }}
              onNewCurriculumMap={() => {
                closeMobileMenu();
                collapseTutorForSidebarNavigation();
                setMainView("curriculum");
                setIsCreatingCurriculumTree(true);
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
                const pinnedAt = await setTutorThreadPinned(threadId, pinned);
                setRecentTutorThreads((threads) =>
                  threads.map((thread) =>
                    thread.id === threadId
                      ? { ...thread, pinned_at: pinnedAt }
                      : thread
                  )
                );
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
            {isMobileMenuOpen && (
              <button
                type="button"
                className="mobile-sidebar-backdrop"
                aria-hidden="true"
                tabIndex={-1}
                onClick={closeMobileMenu}
              />
            )}

            <div
              inert={isMobileMenuOpen}
              aria-hidden={isMobileMenuOpen}
              className="flex min-w-0 flex-1 flex-col"
              data-sidebar-motion={
                mainView === "excalidraw"
                  ? undefined
                  : sidebarMotion ?? undefined
              }
              onAnimationEnd={(event) => {
                const motion = event.currentTarget.dataset.sidebarMotion;
                if (
                  event.target === event.currentTarget &&
                  motion &&
                  event.animationName === `sidebar-shift-${motion}`
                ) {
                  setSidebarMotion(null);
                }
              }}
            >
        <main className="relative flex min-h-0 flex-1 overflow-x-hidden overflow-y-hidden">
          <div className="relative flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
            <div
              aria-hidden={mainView !== "curriculum"}
              inert={mainView !== "curriculum"}
              data-active={mainView === "curriculum"}
              className="app-page-panel absolute inset-0 flex h-full min-h-0 min-w-0"
            >
              <CurriculumTreeView
                isActive={mainView === "curriculum"}
                workspaces={activeWorkspaces}
                archivedWorkspaces={store.archivedWorkspaces}
                workspaceProgress={store.workspaceProgress}
                workspaceDeletionRevision={store.workspaceDeletionRevision}
                trees={curriculumTrees}
                onTreesChange={setCurriculumTrees}
                onArchivedTreesChange={setArchivedCurriculumTrees}
                selectedTreeId={selectedCurriculumTreeId}
                onSelectTree={setSelectedCurriculumTreeId}
                isCreatingTree={isCreatingCurriculumTree}
                onSetCreatingTree={setIsCreatingCurriculumTree}
                isNativeFullscreen={isFullscreen}
                showDots={store.preferences.showCanvasDots}
                edgeRouting={store.preferences.edgeRouting}
                nodeDensity={store.preferences.nodeDensity}
                onSelectWorkspace={async (workspaceId) => {
                  await store.selectWorkspace(workspaceId);
                  setMainView("graph");
                }}
                onRestoreWorkspace={store.restoreWorkspace}
                onDeletedWorkspaces={store.reconcileDeletedWorkspaces}
                onCreateWorkspaceForNode={(node) => {
                  pendingCurriculumNodeRef.current = node;
                  setNewWorkspacePrompt(
                    [node.title, node.summary_hint].filter(Boolean).join(": ")
                  );
                  setMainView("graph");
                  store.setActiveModal("new_workspace");
                }}
                onToast={store.showToast}
              />
            </div>
                <div
                  aria-hidden={mainView === "curriculum"}
                  inert={mainView === "curriculum"}
                  data-active={mainView !== "curriculum"}
                  data-excalidraw-canvas={mainView === "excalidraw"}
                  className="app-page-panel absolute inset-0 flex h-full min-h-0 min-w-0"
                >
                  {mainView === "calendar" ? (
                    <StudyCalendarView
                      activeWorkspaces={activeWorkspaces.map((workspace) => {
                        const progress = store.workspaceProgress[workspace.id];
                        return {
                          id: workspace.id,
                          title: workspace.title,
                          unmasteredCount: Math.max(
                            0,
                            (progress?.nodeCount ?? 0) -
                              (progress?.masteredCount ?? 0)
                          ),
                        };
                      })}
                      onToast={store.showToast}
                      onOpenWorkspace={async (workspaceId) => {
                        await store.selectWorkspace(workspaceId);
                        setMainView("graph");
                      }}
                      onStartQuiz={async (workspaceId, nodeId) => {
                        await store.selectWorkspace(workspaceId);
                        await store.selectNode(nodeId);
                        await store.openDiagnosticForNode(nodeId);
                        setMainView("graph");
                      }}
                    />
                  ) : mainView === "dashboard" ? (
                    <div className="min-w-0 flex-1">
                      <DashboardView
                        snapshot={dashboardSnapshot}
                        archivedWorkspaceIds={store.archivedWorkspaces.map(
                          (workspace) => workspace.id
                        )}
                        nextDeadline={nextDeadline}
                        onOpenCalendar={() => setMainView("calendar")}
                        aiUsage={aiUsage}
                        aiUsageEnabled={aiUsageEnabled}
                        isLoading={isDashboardLoading}
                        activeWorkspaceTitle={activeWorkspace?.title ?? null}
                        reviewsCompletedToday={getReviewsCompletedToday()}
                        dailyReviewLimit={store.preferences.dailyReviewLimit}
                        weeklyConsistency={weeklyConsistency}
                        flashcardsEnabled={flashcardsEnabled}
                        excalidrawEnabled={excalidrawEnabled}
                        profileName={store.preferences.profileName}
                        onOpenWorkspace={async (workspaceId) => {
                          await store.selectWorkspace(workspaceId);
                          setMainView("graph");
                        }}
                        onOpenWorkspaceView={async (workspaceId, view) => {
                          if (store.activeWorkspaceId !== workspaceId) {
                            pendingViewAfterWorkspaceSelectRef.current = view;
                            if (
                              view === "excalidraw" &&
                              !sidebarCollapsedRef.current
                            ) {
                              sidebarCollapsedRef.current = true;
                              setSidebarCollapsed(true);
                            }
                            await store.selectWorkspace(workspaceId);
                          }
                          if (view === "excalidraw") {
                            openExcalidrawView();
                          } else {
                            setMainView(view);
                          }
                        }}
                        onOpenConcept={async (workspaceId, nodeId) => {
                          await store.selectWorkspace(workspaceId);
                          await store.selectNode(nodeId);
                          setMainView("graph");
                        }}
                        onRetakeQuiz={async (workspaceId, nodeId) => {
                          if (store.activeWorkspaceId !== workspaceId) {
                            pendingViewAfterWorkspaceSelectRef.current =
                              "dashboard";
                            await store.selectWorkspace(workspaceId);
                          }
                          await store.selectNode(nodeId);
                          await store.resetDiagnosticAttempt(nodeId);
                          await store.openDiagnosticForNode(nodeId);
                        }}
                        onOpenCurriculumTree={(treeId) => {
                          setSelectedCurriculumTreeId(treeId);
                          setIsCreatingCurriculumTree(false);
                          setMainView("curriculum");
                        }}
                        onNewCurriculumMap={() => {
                          setIsCreatingCurriculumTree(true);
                          setMainView("curriculum");
                        }}
                        onOpenActiveWorkspace={() => setMainView("graph")}
                        onNewWorkspace={() =>
                          store.setActiveModal("new_workspace")
                        }
                        onOpenReview={() => void openGlobalReviewQueue()}
                        onOpenVault={() => store.setActiveModal("vault")}
                      />
                    </div>
                  ) : mainView === "excalidraw" ? (
                    activeWorkspace ? (
                      <div className="view-crossfade flex h-full min-h-0 min-w-0 flex-1">
                        <Suspense fallback={null}>
                          <ExcalidrawWorkspace
                            workspaceId={activeWorkspace.id}
                            openBoardRequest={lessonBoardOpenRequest}
                            onBoardRequestHandled={
                              handleLessonBoardRequestHandled
                            }
                            selectedNode={selectedNode}
                            nodes={store.nodes}
                            appearanceMode={store.preferences.appearanceMode}
                            sidebarPortalTarget={excalidrawSidebarTarget}
                            sidebarCollapsed={sidebarCollapsed}
                            createBoardRequest={excalidrawCreateBoardRequest}
                            onCreateBoardRequestHandled={(requestId) =>
                              setExcalidrawCreateBoardRequest((current) =>
                                current === requestId ? 0 : current
                              )
                            }
                            boardSearchQuery={excalidrawBoardSearchQuery}
                            onSelectNode={(nodeId) => store.selectNode(nodeId)}
                            onToast={store.showToast}
                          />
                        </Suspense>
                      </div>
                    ) : (
                      <div className="view-crossfade flex flex-1 items-center justify-center p-8 text-center">
                        <p className="max-w-sm text-xs leading-5 text-[var(--color-muted)]">
                          Select or create a study space before opening Excalidraw boards.
                        </p>
                      </div>
                    )
                  ) : !activeWorkspace ? (
                    <div
                      data-guide="canvas"
                      className="view-crossfade flex flex-1 flex-col items-center justify-center p-8 text-center"
                    >
                      {isGuideOpen ? (
                        <GuideDagPreview
                          showDots={store.preferences.showCanvasDots}
                          edgeRouting={store.preferences.edgeRouting}
                          nodeDensity={store.preferences.nodeDensity}
                        />
                      ) : (
                        <>
                          <p className="font-mono text-[10px] text-[var(--color-muted)]">
                            Study space
                          </p>
                          <h2 className="mt-3 text-xl font-semibold tracking-tight">
                            No study space selected
                          </h2>
                          <div className="mt-5 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => store.setActiveModal("new_workspace")}
                              className="rounded-lg bg-[var(--color-accent-button)] px-4 py-2.5 text-xs font-semibold text-white transition hover:brightness-95"
                            >
                              Create study space
                            </button>
                            <button
                              type="button"
                              onClick={() => store.setActiveModal("vault")}
                              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-4 py-2.5 text-xs font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]"
                            >
                              Add notes
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div
                      key={activeWorkspace.id}
                      data-guide="canvas"
                      className="view-crossfade relative min-w-0 flex-1"
                    >
                      <FloatingProgressHeader
                        title={activeWorkspace.title}
                        masteredCount={activeWorkspaceMasteredCount}
                        totalCount={store.nodes.length}
                        label="Study space"
                      />
                      {isGuideOpen && store.nodes.length === 0 ? (
                        <GuideDagPreview
                          showDots={store.preferences.showCanvasDots}
                          edgeRouting={store.preferences.edgeRouting}
                          nodeDensity={store.preferences.nodeDensity}
                        />
                      ) : (
                        <DagCanvas
                          isActive={mainView === "graph"}
                          workspaceId={activeWorkspace.id}
                          isNativeFullscreen={isFullscreen}
                          nodes={store.nodes}
                          edges={store.edges}
                          layoutMode={activeWorkspace.layout_mode}
                          selectedNodeId={store.selectedNodeId}
                          showDots={store.preferences.showCanvasDots}
                          edgeRouting={store.preferences.edgeRouting}
                          nodeDensity={store.preferences.nodeDensity}
                          onSelectNode={(id) => store.selectNode(id)}
                          quizNodeIds={store.quizNodeIds}
                          canUndo={store.undoStack.length > 0}
                          canRedo={store.redoStack.length > 0}
                          onSetLayoutMode={store.setCanvasLayoutMode}
                          onMoveNode={store.moveGraphNode}
                          onRealignGrid={store.realignGraphGrid}
                          onAddNode={store.addConceptNode}
                          onEditNode={store.editConceptNode}
                          onArchiveNode={store.archiveConceptNode}
                          onRestoreArchivedNode={store.restoreArchivedConceptNode}
                          onPermanentlyDeleteArchivedNode={
                            store.permanentlyDeleteArchivedConceptNode
                          }
                          onConnectNodes={store.connectConceptNodes}
                          onDisconnectNodes={store.disconnectConceptNodes}
                          onUndo={store.undoGraph}
                          onRedo={store.redoGraph}
                          onToast={store.showToast}
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
          <div
            className="right-drawer-track pointer-events-none absolute inset-0 z-20 overflow-hidden"
            aria-label="Lesson and tutor panels"
          >
            {lessonNode && (
              <Suspense fallback={null}>
                <LessonReader
                  node={lessonNode}
                  theme={store.preferences.theme}
                  isOpen={
                    mainView === "graph"
                      ? Boolean(selectedNode)
                      : mainView === "excalidraw" && isExcalidrawLessonOpen
                  }
                  companionOpen={store.isTutorOpen && tutorPanelReady}
                  isHydrating={store.hydratingNodeIds.has(lessonNode.id)}
                  hydrationError={
                    store.hydrationErrors.get(lessonNode.id) ?? null
                  }
                  generationPreview={
                    store.lessonGenerationText.get(lessonNode.id) ?? ""
                  }
                  flashcardCount={
                    store.flashcardCounts.get(lessonNode.id) ?? null
                  }
                  flashcardsEnabled={flashcardsEnabled}
                  isGeneratingFlashcards={store.generatingFlashcardNodeIds.has(
                    lessonNode.id
                  )}
                  hasSavedQuiz={store.quizNodeIds.has(lessonNode.id)}
                  isQuizAvailabilityLoaded={store.checkedQuizNodeIds.has(
                    lessonNode.id
                  )}
                  onClose={() => {
                    if (mainView === "graph") {
                      void store.selectNode(null);
                    } else {
                      setIsExcalidrawLessonOpen(false);
                    }
                  }}
                  onRetryHydration={() =>
                    lessonNode.is_hydrated === 1
                      ? void store.regenerateNodeLesson(lessonNode.id)
                      : void store.selectNode(lessonNode.id)
                  }
                  onRegenerateLesson={() =>
                    void store.regenerateNodeLesson(lessonNode.id)
                  }
                  onGenerateFlashcards={() =>
                    void store.generateNodeFlashcards(lessonNode.id)
                  }
                  onRequestCompletion={(id) => {
                    if (store.selectedNodeId === id) {
                      store.setActiveModal("completion");
                    }
                  }}
                  onStartDiagnostic={(id) =>
                    store.openDiagnosticForNode(id)
                  }
                  onOpenVisualBoard={
                    excalidrawEnabled ? openLessonVisualBoard : undefined
                  }
                  onOpenTutor={() => {
                    setHasOpenedTutor(true);
                    store.setTutorOpen(true);
                  }}
                  onToast={(message) => store.showToast(message)}
                />
              </Suspense>
            )}

            {hasOpenedTutor && (
              <AppErrorBoundary
                key="tutor"
                title="Tutor couldn't be opened"
                description="The tutor panel stopped unexpectedly. Close it and try again. Your study space is still available."
                theme={store.preferences.theme}
                onExit={() => store.setTutorOpen(false)}
              >
                <Suspense fallback={null}>
                  <TutorDrawer
                    isOpen={store.isTutorOpen}
                    activeLesson={
                      mainView === "dashboard"
                        ? null
                        : mainView === "excalidraw"
                          ? lessonNode
                          : selectedNode
                    }
                    activeNodeTitle={
                      mainView === "dashboard"
                        ? undefined
                        : (mainView === "excalidraw" ? lessonNode : selectedNode)
                            ?.title
                    }
                    dashboardContext={dashboardContext}
                    userProfile={{
                      name: store.preferences.profileName,
                      focus: store.preferences.profileFocus,
                      learningLevel: store.preferences.profileLearningLevel,
                    }}
                    studyCalendarEnabled={studyCalendarEnabled}
                    flashcardsEnabled={flashcardsEnabled}
                    calendarWorkspaces={activeWorkspaces.map((workspace) => {
                      const progress = store.workspaceProgress[workspace.id];
                      return {
                        id: workspace.id,
                        title: workspace.title,
                        unmasteredCount: Math.max(
                          0,
                          (progress?.nodeCount ?? 0) -
                            (progress?.masteredCount ?? 0)
                        ),
                      };
                    })}
                    workspaceId={store.activeWorkspaceId}
                    commandRequest={tutorCommandRequest}
                    onCommandHandled={handleTutorCommandHandled}
                    onThreadsUpdated={refreshRecentTutorThreads}
                    onSlashAction={(action, arg) => {
                      if (action === "new_workspace") {
                        if (arg) setNewWorkspacePrompt(arg);
                        setMainView("graph");
                        store.setActiveModal("new_workspace");
                      } else if (action === "new_curriculum") {
                        setMainView("curriculum");
                        setIsCreatingCurriculumTree(true);
                      } else if (action === "start_quiz") {
                        const targetNode =
                          mainView === "excalidraw" ? lessonNode : selectedNode;
                        if (!targetNode) {
                          store.showToast("Open a lesson node first to start a quiz.");
                          return;
                        }
                        void store.openDiagnosticForNode(targetNode.id);
                      } else if (action === "open_flashcards") {
                        void openGlobalReviewQueue();
                      } else if (action === "open_vault") {
                        store.setActiveModal("vault");
                      }
                    }}
                    onPanelReady={() => setTutorPanelReady(true)}
                    onClose={() => store.setTutorOpen(false)}
                    onToast={store.showToast}
                  />
                </Suspense>
              </AppErrorBoundary>
            )}
          </div>

          {!store.isTutorOpen && !isLessonPanelOpen && (
            <button
              type="button"
              data-guide="tutor"
              onClick={() => {
                setHasOpenedTutor(true);
                store.setTutorOpen(true);
              }}
              aria-label="Open tutor"
              title="Open tutor"
              data-canvas-view={
                mainView === "graph" || mainView === "curriculum"
                  ? "true"
                  : undefined
              }
              className={`group/tutor absolute right-0 z-30 inline-flex h-11 translate-x-0.5 items-center gap-0 rounded-l-full rounded-r-none border border-r-0 border-white/15 bg-[var(--color-accent-button)] pl-2.5 pr-2 text-xs font-semibold text-white shadow-[-4px_6px_18px_rgba(27,39,47,0.18)] hover:translate-x-0 hover:gap-2 hover:pl-3.5 hover:pr-4 hover:brightness-105 focus-visible:translate-x-0 focus-visible:gap-2 focus-visible:pl-3.5 focus-visible:pr-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] motion-safe:transition-[transform,padding,gap,filter,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-reduce:transform-none motion-reduce:transition-none ${
                mainView === "excalidraw" ? "bottom-20" : "bottom-5"
              }`}
            >
              <Bot className="h-4 w-4 shrink-0 motion-safe:transition-transform motion-safe:duration-200 group-hover/tutor:scale-105 motion-reduce:transform-none" aria-hidden="true" />
              <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 motion-safe:transition-[max-width,opacity] motion-safe:duration-200 group-hover/tutor:max-w-[5rem] group-hover/tutor:opacity-100 group-focus-visible/tutor:max-w-[5rem] group-focus-visible/tutor:opacity-100 motion-reduce:transition-none">
                Ask Tutor
              </span>
            </button>
          )}
        </main>
        <MobileBottomNavigation
          currentView={mainView}
          isMenuOpen={isMobileMenuOpen}
          studyCalendarEnabled={studyCalendarEnabled}
          onNavigate={navigateFromMobile}
          onToggleMenu={toggleMobileMenu}
          onCloseMenu={closeMobileMenu}
        />
        </div>
        </div>

          {(hasOpenedModal || store.activeModal !== "none") && (
            <Suspense fallback={null}>
              <Modals
            activeModal={store.activeModal}
            isQuickSetupRequired={!store.preferences.quickSetupCompleted}
            onQuickSetupComplete={() => setIsGuideOpen(true)}
            activeWorkspaceId={store.activeWorkspaceId}
            selectedNodeId={store.selectedNodeId}
            initialWorkspacePrompt={newWorkspacePrompt}
            selectedNodeTitle={selectedNode?.title ?? ""}
            quizBlueprintJson={selectedNode?.quiz_blueprint_json ?? null}
            theme={store.preferences.theme}
            isGeneratingCurriculum={store.isGeneratingCurriculum}
            curriculumProgress={store.curriculumProgress}
            masteryPassThreshold={store.preferences.masteryPassThreshold}
            dueCards={store.dueCards}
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
                pendingCurriculumNodeRef.current = null;
                setNewWorkspacePrompt("");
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
            onQuizCacheCleared={() => store.clearQuizAvailability()}
            onCompleteNode={(nodeId) =>
              store.markNodeMastered(nodeId, 1)
            }
            onRefreshDocuments={() => store.refreshDocuments()}
            onRemoveDocument={(docId) => store.removeDocument(docId)}
            onToast={(message) => store.showToast(message)}
            onOpenArchive={() => store.setActiveModal("archive")}
            onBackToSettings={() => store.setActiveModal("settings")}
            onOpenGuide={() => setIsGuideOpen(true)}
            onRegisterMobileBackHandler={registerSettingsMobileBackHandler}
            archivedWorkspaces={store.archivedWorkspaces}
            archivedCurriculumTrees={archivedCurriculumTrees}
            onRestoreWorkspace={store.restoreWorkspace}
            onPermanentlyDeleteWorkspace={store.permanentlyDeleteWorkspace}
            onGetWorkspaceDeleteSummary={getWorkspaceDeletionSummary}
            onRestoreCurriculumTree={async (id) => {
              await restoreCurriculumTree(id);
              const tree = archivedCurriculumTrees.find(
                (item) => item.id === id
              );
              if (!tree) return;
              setArchivedCurriculumTrees((items) =>
                items.filter((item) => item.id !== id)
              );
              setCurriculumTrees((items) =>
                [{ ...tree, archived_at: null }, ...items].sort(
                  (left, right) => right.updated_at - left.updated_at
                )
              );
            }}
            onDeleteCurriculumTree={async (id) => {
              await deleteCurriculumTree(id);
              setArchivedCurriculumTrees((items) =>
                items.filter((item) => item.id !== id)
              );
            }}
            onRestoreConcept={store.restoreArchivedConceptNode}
            onDeleteConcept={store.permanentlyDeleteArchivedConceptNode}
            settingsGuideRequest={settingsGuideRequest}
            settingsCloseRequest={settingsCloseRequest}
              />
            </Suspense>
          )}

          {(hasOpenedGuide || isGuideOpen) && (
            <AppGuide
              isOpen={isGuideOpen}
              currentView={mainView}
              onNavigate={navigateGuideToView}
              onOpenSettingsSection={openSettingsSectionFromGuide}
              onCloseSettings={closeSettingsFromGuide}
              studyCalendarEnabled={studyCalendarEnabled}
              excalidrawEnabled={excalidrawEnabled}
              activeWorkspaceId={store.activeWorkspaceId}
              onClose={closeGuide}
              showOnStartup={store.preferences.showAppTutorial}
              onShowOnStartupChange={setGuideOnStartup}
            />
          )}
        </>
      ) : null}
      {isExitConfirmationOpen && (
        <ExitConfirmationModal
          onCancel={() => setIsExitConfirmationOpen(false)}
          onConfirm={() => exit(0)}
          onError={(error) =>
            store.showToast(
              error instanceof Error ? error.message : String(error)
            )
          }
        />
      )}
      <BootSplash
        ready={dbReady || Boolean(bootError)}
        status={bootError ? "Can't open local data" : undefined}
      />
      <NotificationConsentModal
        isOpen={isNotificationConsentOpen}
        error={notificationConsentError}
        onEnable={enableNativeNotifications}
        onDismiss={() => {
          setNotificationConsentError(null);
          setIsNotificationConsentOpen(false);
        }}
      />
      <AnimatedPresence
        present={Boolean(store.toastMessage)}
        motion="toast"
        className="app-toast pointer-events-none fixed bottom-5 right-5 z-[9999]"
        exitDuration={170}
      >
        {store.toastMessage ? (
          <div
            role="status"
            aria-live="polite"
            className="max-w-md rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] px-4 py-2.5 text-xs font-medium text-[var(--color-ink)] shadow-[0_12px_36px_rgba(31,43,51,0.18)]"
          >
            {store.toastMessage}
          </div>
        ) : null}
      </AnimatedPresence>
    </div>
  );
}

function GuideDagPreview({
  showDots,
  edgeRouting,
  nodeDensity,
}: {
  showDots: boolean;
  edgeRouting: UserPreferences["edgeRouting"];
  nodeDensity: UserPreferences["nodeDensity"];
}) {
  return (
    <div
      aria-hidden="true"
      inert
      className="pointer-events-none h-full min-h-[440px] w-full overflow-hidden [&_[data-canvas-toolbar]]:hidden"
    >
      <DagCanvas
        workspaceId={null}
        isNativeFullscreen={false}
        nodes={GUIDE_NODES}
        edges={GUIDE_EDGES}
        layoutMode="auto"
        selectedNodeId={null}
        showDots={showDots}
        edgeRouting={edgeRouting}
        nodeDensity={nodeDensity}
        quizNodeIds={new Set()}
        canUndo={false}
        canRedo={false}
        onSelectNode={() => {}}
        onSetLayoutMode={async () => {}}
        onMoveNode={async () => {}}
        onRealignGrid={async () => {}}
        onAddNode={async () => "guide-preview"}
        onEditNode={async () => {}}
        onArchiveNode={async () => {}}
        onRestoreArchivedNode={async () => {}}
        onPermanentlyDeleteArchivedNode={async () => {}}
        onConnectNodes={async () => {}}
        onDisconnectNodes={async () => {}}
        onUndo={async () => {}}
        onRedo={async () => {}}
        onToast={() => {}}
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
