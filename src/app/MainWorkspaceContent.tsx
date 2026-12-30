import { Suspense, lazy, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { CurriculumTreeDagView } from "../features/canvas/components/CurriculumTreeDagView";
import { DashboardView } from "../features/workspace/components/DashboardView";
import { DagCanvas } from "../features/canvas/components/DagCanvas";
import { StudyPathView } from "../features/canvas/components/StudyPathView";
import { PathMapToggle, type StudyViewMode } from "../features/canvas/components/PathMapToggle";
import { GuideDagPreview } from "../features/guide/components/GuideDagPreview";
import StudyCalendarView from "../features/calendar/components/StudyCalendarView";
import { FloatingProgressHeader } from "../shared/layout/FloatingProgressHeader";
import { LessonTutorPanels } from "./LessonTutorPanels";
import type { DashboardSnapshot } from "../db/repositories/dashboardRepo";
import type { AiUsageSummary } from "../ai/usage";
import type { CalendarEvent } from "../calendar/types";
import type { TutorCommandRequest } from "../features/tutor/components/TutorDrawer";
import type { CurriculumTree, CurriculumTreeNode, GraphNode } from "../types/domain";
import type { GraphEdge } from "../types/graph";
import type { Workspace } from "../types/workspace";
import type { LessonPage } from "../types/lesson";
import type { LessonGenerationStageState } from "../ai/curriculumService";
import type { AppTheme, AppearanceMode, UserPreferences, WeeklyConsistencyDay } from "../ai/keyStore";
import type { CanvasLayoutMode } from "../types/domain";

const ExcalidrawWorkspace = lazy(() =>
  import("../features/excalidraw/components/ExcalidrawWorkspace").then((module) => ({
    default: module.ExcalidrawWorkspace,
  }))
);

export type MainView = "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar";

type WorkspaceProgressSummary = {
  nodeCount: number;
  masteredCount: number;
};

type WorkspaceProgressMap = Record<string, WorkspaceProgressSummary>;

type LessonBoardOpenRequest = {
  workspaceId: string;
  nodeId: string;
  requestId: number;
} | null;

export interface MainWorkspaceContentProps {
  mainView: MainView;
  isFullscreen: boolean;
  isGuideOpen: boolean;

  // Curriculum
  activeWorkspaces: Workspace[];
  archivedWorkspaces: Workspace[];
  workspaceProgress: WorkspaceProgressMap;
  workspaceDeletionRevision: number;
  curriculumTrees: CurriculumTree[];
  onTreesChange: Dispatch<SetStateAction<CurriculumTree[]>>;
  onArchivedTreesChange: Dispatch<SetStateAction<CurriculumTree[]>>;
  selectedCurriculumTreeId: string | null;
  onSelectTree: Dispatch<SetStateAction<string | null>>;
  isCreatingCurriculumTree: boolean;
  onSetCreatingTree: Dispatch<SetStateAction<boolean>>;
  showCanvasDots: boolean;
  edgeRouting: UserPreferences["edgeRouting"];
  nodeDensity: UserPreferences["nodeDensity"];

  // Workspace / graph
  activeWorkspaceId: string | null;
  activeWorkspace: Workspace | null;
  activeWorkspaceMasteredCount: number;
  selectedNode: GraphNode | null;
  lessonNode: GraphNode | null;
  nodes: GraphNode[];
  edges: GraphEdge[];
  dueNodeIds?: ReadonlySet<string>;
  selectedNodeId: string | null;
  quizNodeIds: Set<string>;
  canUndo: boolean;
  canRedo: boolean;

  // Dashboard / calendar
  dashboardSnapshot: DashboardSnapshot | null;
  nextDeadline: CalendarEvent | null;
  aiUsage: AiUsageSummary;
  aiUsageEnabled: boolean;
  isDashboardLoading: boolean;
  reviewsCompletedToday: number;
  dailyReviewLimit: number;
  weeklyConsistency: WeeklyConsistencyDay[];
  flashcardsEnabled: boolean;
  excalidrawEnabled: boolean;
  studyCalendarEnabled: boolean;
  profileName: string | undefined;

  // Excalidraw
  lessonBoardOpenRequest: LessonBoardOpenRequest;
  onLessonBoardRequestHandled: (requestId: number) => void;
  excalidrawSidebarTarget: HTMLDivElement | null;
  sidebarCollapsed: boolean;
  appearanceMode: AppearanceMode;
  excalidrawCreateBoardRequest: number;
  onExcalidrawCreateBoardRequestHandled: (requestId: number) => void;
  excalidrawBoardSearchQuery: string;

  // Lesson/tutor panel state
  isExcalidrawLessonOpen: boolean;
  isModalOpen?: boolean;
  isTutorOpen: boolean;
  tutorPanelReady: boolean;
  hasOpenedTutor: boolean;
  isLessonPanelOpen: boolean;
  isLessonHydrating: boolean;
  lessonHydrationError: string | null;
  lessonGenerationStage: LessonGenerationStageState | null;
  lessonPages: LessonPage[];
  flashcardCount: number | null;
  isGeneratingFlashcards: boolean;
  hasSavedQuiz: boolean;
  isQuizAvailabilityLoaded: boolean;
  dashboardContext: string | null;
  theme: AppTheme;
  userProfile: { name?: string; focus?: string; learningLevel?: string };
  calendarWorkspaces: { id: string; title: string; unmasteredCount: number }[];
  tutorCommandRequest: TutorCommandRequest | null;

  // Refs (mutable, owned by App)
  pendingCurriculumNodeRef: MutableRefObject<CurriculumTreeNode | null>;
  pendingViewAfterWorkspaceSelectRef: MutableRefObject<"dashboard" | "graph" | "excalidraw" | "curriculum" | null>;
  sidebarCollapsedRef: MutableRefObject<boolean>;

  // Handlers
  onSelectWorkspace: (workspaceId: string) => Promise<void>;
  onRestoreWorkspace: (workspaceId: string) => Promise<void>;
  onReconcileDeletedWorkspaces: (workspaceIds: string[]) => Promise<void>;
  onToast: (message: string | null) => void;
  onSetMainView: (view: MainView) => void;
  onSetNewWorkspacePrompt: (prompt: string) => void;
  onSetActiveModal: (modal: "new_workspace" | "vault" | "completion") => void;
  onSetSidebarCollapsed: (collapsed: boolean) => void;
  onOpenExcalidrawView: () => void;
  onSelectNode: (nodeId: string | null) => void | Promise<void>;
  onOpenDiagnosticForNode: (nodeId: string) => Promise<void>;
  onSetSelectedCurriculumTreeId: (id: string | null) => void;
  onSetIsCreatingCurriculumTree: (creating: boolean) => void;
  onNewCurriculumMap: () => void;
  onOpenReview: () => void | Promise<void>;
  onResetDiagnosticAttempt: (nodeId: string) => Promise<void>;

  // Dag canvas handlers
  onSetLayoutMode: (mode: CanvasLayoutMode) => Promise<void>;
  onMoveNode: (nodeId: string, x: number, y: number) => Promise<void>;
  onRealignGrid: () => Promise<void>;
  onAddNode: (input: { title: string; summary: string; x: number; y: number }) => Promise<string>;
  onEditNode: (nodeId: string, title: string, summary: string) => Promise<void>;
  onArchiveNode: (nodeId: string) => Promise<void>;
  onRestoreArchivedNode: (workspaceId: string, nodeId: string) => Promise<void>;
  onPermanentlyDeleteArchivedNode: (workspaceId: string, nodeId: string) => Promise<void>;
  onConnectNodes: (sourceId: string, targetId: string) => Promise<void>;
  onDisconnectNodes: (sourceId: string, targetId: string) => Promise<void>;
  onUndo: () => Promise<void>;
  onRedo: () => Promise<void>;

  // Lesson/tutor handlers
  onCloseExcalidrawLesson: () => void;
  onRetryLesson: (nodeId: string) => void;
  onStartLessonGeneration: (nodeId: string) => void;
  onGenerateNextPage: (nodeId: string) => void;
  onGenerateMorePage: (nodeId: string) => void;
  onImportLessonPdf: (nodeId: string, filePath: string) => Promise<void>;
  onRegenerateLesson: (nodeId: string) => void;
  onRegeneratePage: (nodeId: string, pageIndex: number) => void;
  onGenerateFlashcards: (nodeId: string) => void;
  onRequestCompletion: (nodeId: string) => void;
  onStartDiagnostic: (nodeId: string) => void | Promise<void>;
  onOpenVisualBoard?: (node: GraphNode) => Promise<void>;
  onOpenTutor: () => void;
  onTutorCommandHandled: (requestId: number) => void;
  onTutorThreadsUpdated: () => void;
  onTutorPanelReady: () => void;
  onCloseTutor: () => void;
  onRequestNewWorkspace: (prompt?: string) => void;
  onRequestNewCurriculum: () => void;
  onOpenFlashcards: () => void | Promise<void>;
  onOpenVault: () => void;
}

export function MainWorkspaceContent(props: MainWorkspaceContentProps) {
  const [studyViewMode, setStudyViewMode] = useState<StudyViewMode>(() => {
    if (typeof window === "undefined") return "path";
    try {
      const saved = window.localStorage.getItem("noesis.studyViewMode");
      if (saved === "path" || saved === "map") return saved;
    } catch {
      // ignore storage read errors
    }
    return window.matchMedia("(max-width: 767px)").matches ? "path" : "path";
  });
  const handleStudyViewModeChange = (mode: StudyViewMode) => {
    setStudyViewMode(mode);
    try {
      window.localStorage.setItem("noesis.studyViewMode", mode);
    } catch {
      // ignore storage write errors
    }
  };
  const [pathPreviewNodeId, setPathPreviewNodeId] = useState<string | null>(null);

  const {
    mainView,
    isFullscreen,
    isGuideOpen,
    isModalOpen = false,
    activeWorkspaces,
    archivedWorkspaces,
    workspaceProgress,
    workspaceDeletionRevision,
    curriculumTrees,
    onTreesChange,
    onArchivedTreesChange,
    selectedCurriculumTreeId,
    onSelectTree,
    isCreatingCurriculumTree,
    onSetCreatingTree,
    showCanvasDots,
    edgeRouting,
    nodeDensity,
    activeWorkspaceId,
    activeWorkspace,
    activeWorkspaceMasteredCount,
    selectedNode,
    lessonNode,
    nodes,
    edges,
    dueNodeIds,
    selectedNodeId,
    quizNodeIds,
    canUndo,
    canRedo,
    dashboardSnapshot,
    nextDeadline,
    aiUsage,
    aiUsageEnabled,
    isDashboardLoading,
    reviewsCompletedToday,
    dailyReviewLimit,
    weeklyConsistency,
    flashcardsEnabled,
    excalidrawEnabled,
    studyCalendarEnabled,
    profileName,
    lessonBoardOpenRequest,
    onLessonBoardRequestHandled,
    excalidrawSidebarTarget,
    sidebarCollapsed,
    appearanceMode,
    excalidrawCreateBoardRequest,
    onExcalidrawCreateBoardRequestHandled,
    excalidrawBoardSearchQuery,
    isExcalidrawLessonOpen,
    isTutorOpen,
    tutorPanelReady,
    hasOpenedTutor,
    isLessonPanelOpen,
    isLessonHydrating,
    lessonHydrationError,
    lessonGenerationStage,
    lessonPages,
    flashcardCount,
    isGeneratingFlashcards,
    hasSavedQuiz,
    isQuizAvailabilityLoaded,
    dashboardContext,
    theme,
    userProfile,
    calendarWorkspaces,
    tutorCommandRequest,
    pendingCurriculumNodeRef,
    pendingViewAfterWorkspaceSelectRef,
    sidebarCollapsedRef,
    onSelectWorkspace,
    onRestoreWorkspace,
    onReconcileDeletedWorkspaces,
    onToast,
    onSetMainView,
    onSetNewWorkspacePrompt,
    onSetActiveModal,
    onSetSidebarCollapsed,
    onOpenExcalidrawView,
    onSelectNode,
    onOpenDiagnosticForNode,
    onSetSelectedCurriculumTreeId,
    onSetIsCreatingCurriculumTree,
    onNewCurriculumMap,
    onOpenReview,
    onResetDiagnosticAttempt,
    onSetLayoutMode,
    onMoveNode,
    onRealignGrid,
    onAddNode,
    onEditNode,
    onArchiveNode,
    onRestoreArchivedNode,
    onPermanentlyDeleteArchivedNode,
    onConnectNodes,
    onDisconnectNodes,
    onUndo,
    onRedo,
    onCloseExcalidrawLesson,
    onRetryLesson,
    onStartLessonGeneration,
    onGenerateNextPage,
    onGenerateMorePage,
    onImportLessonPdf,
    onRegenerateLesson,
    onRegeneratePage,
    onGenerateFlashcards,
    onRequestCompletion,
    onStartDiagnostic,
    onOpenVisualBoard,
    onOpenTutor,
    onTutorCommandHandled,
    onTutorThreadsUpdated,
    onTutorPanelReady,
    onCloseTutor,
    onRequestNewWorkspace,
    onRequestNewCurriculum,
    onOpenFlashcards,
    onOpenVault,
  } = props;

  return (
    <main className="relative flex min-h-0 flex-1 overflow-x-hidden overflow-y-hidden">
      <div className="relative flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
        <div
          aria-hidden={mainView !== "curriculum"}
          inert={mainView !== "curriculum"}
          data-active={mainView === "curriculum"}
          className="app-page-panel absolute inset-0 flex h-full min-h-0 min-w-0"
        >
          <CurriculumTreeDagView
            isActive={mainView === "curriculum"}
            workspaces={activeWorkspaces}
            archivedWorkspaces={archivedWorkspaces}
            workspaceProgress={workspaceProgress}
            workspaceDeletionRevision={workspaceDeletionRevision}
            trees={curriculumTrees}
            onTreesChange={onTreesChange}
            onArchivedTreesChange={onArchivedTreesChange}
            selectedTreeId={selectedCurriculumTreeId}
            onSelectTree={onSelectTree}
            isCreatingTree={isCreatingCurriculumTree}
            onSetCreatingTree={onSetCreatingTree}
            isNativeFullscreen={isFullscreen}
            showDots={showCanvasDots}
            edgeRouting={edgeRouting}
            nodeDensity={nodeDensity}
            onSelectWorkspace={async (workspaceId) => {
              await onSelectWorkspace(workspaceId);
              onSetMainView("graph");
            }}
            onRestoreWorkspace={onRestoreWorkspace}
            onDeletedWorkspaces={onReconcileDeletedWorkspaces}
            onCreateWorkspaceForNode={(node) => {
              pendingCurriculumNodeRef.current = node;
              onSetNewWorkspacePrompt(
                [node.title, node.summary_hint].filter(Boolean).join(": ")
              );
              onSetMainView("graph");
              onSetActiveModal("new_workspace");
            }}
            onToast={onToast}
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
                const progress = workspaceProgress[workspace.id];
                return {
                  id: workspace.id,
                  title: workspace.title,
                  unmasteredCount: Math.max(
                    0,
                    (progress?.nodeCount ?? 0) - (progress?.masteredCount ?? 0)
                  ),
                };
              })}
              onToast={onToast}
              onOpenWorkspace={async (workspaceId) => {
                await onSelectWorkspace(workspaceId);
                onSetMainView("graph");
              }}
              onStartQuiz={async (workspaceId, nodeId) => {
                await onSelectWorkspace(workspaceId);
                await onSelectNode(nodeId);
                await onOpenDiagnosticForNode(nodeId);
                onSetMainView("graph");
              }}
            />
          ) : mainView === "dashboard" ? (
            <div className="min-w-0 flex-1">
              <DashboardView
                snapshot={dashboardSnapshot}
                archivedWorkspaceIds={archivedWorkspaces.map((workspace) => workspace.id)}
                nextDeadline={nextDeadline}
                onOpenCalendar={() => onSetMainView("calendar")}
                aiUsage={aiUsage}
                aiUsageEnabled={aiUsageEnabled}
                isLoading={isDashboardLoading}
                activeWorkspaceTitle={activeWorkspace?.title ?? null}
                reviewsCompletedToday={reviewsCompletedToday}
                dailyReviewLimit={dailyReviewLimit}
                weeklyConsistency={weeklyConsistency}
                flashcardsEnabled={flashcardsEnabled}
                excalidrawEnabled={excalidrawEnabled}
                profileName={profileName}
                onOpenWorkspace={async (workspaceId) => {
                  await onSelectWorkspace(workspaceId);
                  onSetMainView("graph");
                }}
                onOpenWorkspaceView={async (workspaceId, view) => {
                  if (activeWorkspaceId !== workspaceId) {
                    pendingViewAfterWorkspaceSelectRef.current = view;
                    if (view === "excalidraw" && !sidebarCollapsedRef.current) {
                      sidebarCollapsedRef.current = true;
                      onSetSidebarCollapsed(true);
                    }
                    await onSelectWorkspace(workspaceId);
                  }
                  if (view === "excalidraw") {
                    onOpenExcalidrawView();
                  } else {
                    onSetMainView(view);
                  }
                }}
                onOpenConcept={async (workspaceId, nodeId) => {
                  await onSelectWorkspace(workspaceId);
                  await onSelectNode(nodeId);
                  onSetMainView("graph");
                }}
                onRetakeQuiz={async (workspaceId, nodeId) => {
                  if (activeWorkspaceId !== workspaceId) {
                    pendingViewAfterWorkspaceSelectRef.current = "dashboard";
                    await onSelectWorkspace(workspaceId);
                  }
                  await onSelectNode(nodeId);
                  await onResetDiagnosticAttempt(nodeId);
                  await onOpenDiagnosticForNode(nodeId);
                }}
                onOpenCurriculumTree={(treeId) => {
                  onSetSelectedCurriculumTreeId(treeId);
                  onSetIsCreatingCurriculumTree(false);
                  onSetMainView("curriculum");
                }}
                onNewCurriculumMap={onNewCurriculumMap}
                onOpenActiveWorkspace={() => onSetMainView("graph")}
                onNewWorkspace={() => onSetActiveModal("new_workspace")}
                onOpenReview={() => void onOpenReview()}
                onOpenVault={() => onSetActiveModal("vault")}
              />
            </div>
          ) : mainView === "excalidraw" ? (
            activeWorkspace ? (
              <div className="view-crossfade flex h-full min-h-0 min-w-0 flex-1">
                <Suspense fallback={null}>
                  <ExcalidrawWorkspace
                    workspaceId={activeWorkspace.id}
                    openBoardRequest={lessonBoardOpenRequest}
                    onBoardRequestHandled={onLessonBoardRequestHandled}
                    selectedNode={selectedNode}
                    nodes={nodes}
                    appearanceMode={appearanceMode}
                    sidebarPortalTarget={excalidrawSidebarTarget}
                    sidebarCollapsed={sidebarCollapsed}
                    createBoardRequest={excalidrawCreateBoardRequest}
                    onCreateBoardRequestHandled={onExcalidrawCreateBoardRequestHandled}
                    boardSearchQuery={excalidrawBoardSearchQuery}
                    onSelectNode={async (nodeId) => {
                      await onSelectNode(nodeId);
                    }}
                    onToast={onToast}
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
                  showDots={showCanvasDots}
                  edgeRouting={edgeRouting}
                  nodeDensity={nodeDensity}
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
                      onClick={() => onSetActiveModal("new_workspace")}
                      className="rounded-lg bg-[var(--color-accent-button)] px-4 py-2.5 text-xs font-semibold text-white transition hover:brightness-95"
                    >
                      Create study space
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetActiveModal("vault")}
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
              className="view-crossfade relative flex min-w-0 flex-1 flex-col"
            >
              {/* Mobile in-flow sub-header (prevents floating pills from overlapping Trail progress) */}
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-canvas)] px-3 pb-2 pt-[calc(env(safe-area-inset-top)+3.25rem)] shell:hidden">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-xs font-semibold text-[var(--color-ink)]">
                    {activeWorkspace.title}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
                    {activeWorkspaceMasteredCount}/{nodes.length}
                  </span>
                </div>
                {!isLessonPanelOpen && (
                  <PathMapToggle mode={studyViewMode} onChange={handleStudyViewModeChange} />
                )}
              </div>

              {/* Desktop floating pills */}
              <div className="hidden shell:block">
                <FloatingProgressHeader
                  title={activeWorkspace.title}
                  masteredCount={activeWorkspaceMasteredCount}
                  totalCount={nodes.length}
                  label="Study space"
                />
                {!isLessonPanelOpen && (
                  <div className="absolute right-4 top-4 z-20">
                    <PathMapToggle mode={studyViewMode} onChange={handleStudyViewModeChange} />
                  </div>
                )}
              </div>

              {isGuideOpen && nodes.length === 0 ? (
                <GuideDagPreview
                  showDots={showCanvasDots}
                  edgeRouting={edgeRouting}
                  nodeDensity={nodeDensity}
                />
              ) : studyViewMode === "path" ? (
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
                    nodes={nodes}
                    edges={edges}
                    dueNodeIds={dueNodeIds}
                    selectedNodeId={pathPreviewNodeId ?? selectedNodeId}
                    onSelectNode={(id) => setPathPreviewNodeId(id)}
                    onStartNode={(id) => {
                      setPathPreviewNodeId(id);
                      if (dueNodeIds?.has(id) && flashcardsEnabled) {
                        void onOpenReview();
                        return;
                      }
                      void onSelectNode(id);
                    }}
                  />
                </div>
              ) : (
                <DagCanvas
                  isActive={mainView === "graph"}
                  workspaceId={activeWorkspace.id}
                  isNativeFullscreen={isFullscreen}
                  nodes={nodes}
                  edges={edges}
                  layoutMode={activeWorkspace.layout_mode}
                  selectedNodeId={selectedNodeId}
                  showDots={showCanvasDots}
                  edgeRouting={edgeRouting}
                  nodeDensity={nodeDensity}
                  onSelectNode={(id) => onSelectNode(id)}
                  quizNodeIds={quizNodeIds}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  onSetLayoutMode={onSetLayoutMode}
                  onMoveNode={onMoveNode}
                  onRealignGrid={onRealignGrid}
                  onAddNode={onAddNode}
                  onEditNode={onEditNode}
                  onArchiveNode={onArchiveNode}
                  onRestoreArchivedNode={onRestoreArchivedNode}
                  onPermanentlyDeleteArchivedNode={onPermanentlyDeleteArchivedNode}
                  onConnectNodes={onConnectNodes}
                  onDisconnectNodes={onDisconnectNodes}
                  onUndo={onUndo}
                  onRedo={onRedo}
                  onToast={onToast}
                />
              )}
            </div>
          )}
        </div>
      </div>
      <LessonTutorPanels
        lessonNode={lessonNode}
        selectedNode={selectedNode}
        mainView={mainView}
        theme={theme}
        isExcalidrawLessonOpen={isExcalidrawLessonOpen}
        isModalOpen={isModalOpen}
        isTutorOpen={isTutorOpen}
        tutorPanelReady={tutorPanelReady}
        hasOpenedTutor={hasOpenedTutor}
        flashcardsEnabled={flashcardsEnabled}
        excalidrawEnabled={excalidrawEnabled}
        studyCalendarEnabled={studyCalendarEnabled}
        isLessonPanelOpen={isLessonPanelOpen}
        isHydrating={isLessonHydrating}
        hydrationError={lessonHydrationError}
        generationStage={lessonGenerationStage}
        lessonPages={lessonPages}
        flashcardCount={flashcardCount}
        isGeneratingFlashcards={isGeneratingFlashcards}
        hasSavedQuiz={hasSavedQuiz}
        isQuizAvailabilityLoaded={isQuizAvailabilityLoaded}
        dashboardContext={dashboardContext}
        userProfile={userProfile}
        calendarWorkspaces={calendarWorkspaces}
        workspaceId={activeWorkspaceId}
        tutorCommandRequest={tutorCommandRequest}
        onSelectNode={(nodeId) => {
          void onSelectNode(nodeId);
        }}
        onCloseExcalidrawLesson={onCloseExcalidrawLesson}
        onRetryLesson={onRetryLesson}
        onStartLessonGeneration={onStartLessonGeneration}
        onGenerateNextPage={onGenerateNextPage}
        onGenerateMorePage={onGenerateMorePage}
        onImportLessonPdf={onImportLessonPdf}
        onRegenerateLesson={onRegenerateLesson}
        onRegeneratePage={onRegeneratePage}
        onGenerateFlashcards={onGenerateFlashcards}
        onRequestCompletion={onRequestCompletion}
        onStartDiagnostic={onStartDiagnostic}
        onOpenVisualBoard={onOpenVisualBoard}
        onOpenTutor={onOpenTutor}
        onToast={(message) => onToast(message)}
        onTutorCommandHandled={onTutorCommandHandled}
        onTutorThreadsUpdated={onTutorThreadsUpdated}
        onTutorPanelReady={onTutorPanelReady}
        onCloseTutor={onCloseTutor}
        onRequestNewWorkspace={onRequestNewWorkspace}
        onRequestNewCurriculum={onRequestNewCurriculum}
        onOpenFlashcards={onOpenFlashcards}
        onOpenVault={onOpenVault}
      />
    </main>
  );
}
