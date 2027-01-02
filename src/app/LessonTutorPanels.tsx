import { Suspense, useMemo } from "react";
import { MessageSquareText } from "lucide-react";
import {
  LazyLessonReader as LessonReader,
  LazyTutorDrawer as TutorDrawer,
} from "./lazyViews";
import { AppErrorBoundary } from "../shared/layout/AppErrorBoundary";
import { ICON_STROKE_WIDTH } from "../shared/ui/Icon";
import { useIsMobileShell } from "../hooks/useIsMobileShell";
import { parseLessonOutline } from "../utils/lessonPages";
import type { GraphNode, LessonPage } from "../types/domain";
import type { LessonGenerationStageState } from "../ai/curriculumService";
import type { AppTheme } from "../ai/keyStore";
import type { TutorCommandRequest } from "../features/tutor/components/TutorDrawer";

type MainView = "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar";

type TutorSlashAction =
  | "new_workspace"
  | "new_curriculum"
  | "start_quiz"
  | "open_flashcards"
  | "open_vault";

export interface LessonTutorPanelsProps {
  lessonNode: GraphNode | null;
  selectedNode: GraphNode | null;
  mainView: MainView;
  theme: AppTheme;
  isExcalidrawLessonOpen: boolean;
  isModalOpen?: boolean;
  isTutorOpen: boolean;
  tutorPanelReady: boolean;
  hasOpenedTutor: boolean;
  flashcardsEnabled: boolean;
  excalidrawEnabled: boolean;
  studyCalendarEnabled: boolean;
  isLessonPanelOpen: boolean;
  isHydrating: boolean;
  hydrationError: string | null;
  generationStage: LessonGenerationStageState | null;
  lessonPages: LessonPage[];
  flashcardCount: number | null;
  isGeneratingFlashcards: boolean;
  hasSavedQuiz: boolean;
  isQuizAvailabilityLoaded: boolean;
  dashboardContext: string | null;
  userProfile: { name?: string; focus?: string; learningLevel?: string } | null;
  calendarWorkspaces: {
    id: string;
    title: string;
    unmasteredCount: number;
  }[];
  workspaceId: string | null;
  tutorCommandRequest: TutorCommandRequest | null;
  onSelectNode: (id: string | null) => void | Promise<void>;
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
  onToast: (message: string | null) => void;
  onTutorCommandHandled: (requestId: number) => void;
  onTutorThreadsUpdated: () => void;
  onTutorPanelReady: () => void;
  onCloseTutor: () => void;
  onRequestNewWorkspace: (prompt?: string) => void;
  onRequestNewCurriculum: () => void;
  onOpenFlashcards: () => void | Promise<void>;
  onOpenVault: () => void;
}

function getTutorShortcutLabel(): string {
  if (typeof navigator === "undefined") return "Ctrl J";
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent ||
    "";
  return /mac|iphone|ipad|ipod/i.test(platform) ? "⌘J" : "Ctrl J";
}

export function LessonTutorPanels({
  lessonNode,
  selectedNode,
  mainView,
  theme,
  isExcalidrawLessonOpen,
  isModalOpen = false,
  isTutorOpen,
  tutorPanelReady,
  hasOpenedTutor,
  flashcardsEnabled,
  excalidrawEnabled,
  studyCalendarEnabled,
  isLessonPanelOpen,
  isHydrating,
  hydrationError,
  generationStage,
  lessonPages,
  flashcardCount,
  isGeneratingFlashcards,
  hasSavedQuiz,
  isQuizAvailabilityLoaded,
  dashboardContext,
  userProfile,
  calendarWorkspaces,
  workspaceId,
  tutorCommandRequest,
  onSelectNode,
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
  onToast,
  onTutorCommandHandled,
  onTutorThreadsUpdated,
  onTutorPanelReady,
  onCloseTutor,
  onRequestNewWorkspace,
  onRequestNewCurriculum,
  onOpenFlashcards,
  onOpenVault,
}: LessonTutorPanelsProps) {
  const tutorShortcut = useMemo(() => getTutorShortcutLabel(), []);
  const isMobileShell = useIsMobileShell();
  const isLessonCoveredByTutor = isMobileShell && isTutorOpen;

  return (
    <>
      <div
        className="right-drawer-track pointer-events-none absolute inset-0 z-[var(--z-drawer)] overflow-hidden shell:z-20"
        aria-label="Lesson and tutor panels"
      >
        {lessonNode && (
          <div
            inert={isLessonCoveredByTutor}
            aria-hidden={isLessonCoveredByTutor}
            className="contents"
          >
            <Suspense fallback={null}>
              <LessonReader
              node={lessonNode}
              theme={theme}
              isOpen={
                mainView === "graph"
                  ? Boolean(selectedNode)
                  : mainView === "excalidraw" && isExcalidrawLessonOpen
              }
              companionOpen={isTutorOpen && tutorPanelReady}
              isHydrating={isHydrating}
              hydrationError={hydrationError}
              generationStage={generationStage}
              lessonPages={lessonPages}
              lessonOutline={parseLessonOutline(lessonNode.lesson_outline_json)}
              flashcardCount={flashcardCount}
              flashcardsEnabled={flashcardsEnabled}
              isGeneratingFlashcards={isGeneratingFlashcards}
              hasSavedQuiz={hasSavedQuiz}
              isQuizAvailabilityLoaded={isQuizAvailabilityLoaded}
              onClose={() => {
                if (mainView === "graph") {
                  void onSelectNode(null);
                } else {
                  onCloseExcalidrawLesson();
                }
              }}
              onRetryLesson={() => onRetryLesson(lessonNode.id)}
              onStartLessonGeneration={() => onStartLessonGeneration(lessonNode.id)}
              onGenerateNextPage={() => onGenerateNextPage(lessonNode.id)}
              onGenerateMorePage={() => onGenerateMorePage(lessonNode.id)}
              onImportLessonPdf={(filePath) => onImportLessonPdf(lessonNode.id, filePath)}
              onRegenerateLesson={() => onRegenerateLesson(lessonNode.id)}
              onRegeneratePage={(pageIndex) => onRegeneratePage(lessonNode.id, pageIndex)}
              onGenerateFlashcards={() => onGenerateFlashcards(lessonNode.id)}
              onRequestCompletion={(id) => {
                if (selectedNode?.id === id) {
                  onRequestCompletion(id);
                }
              }}
              onStartDiagnostic={(id) => onStartDiagnostic(id)}
              onOpenVisualBoard={excalidrawEnabled ? onOpenVisualBoard : undefined}
              onOpenTutor={onOpenTutor}
              onToast={(message) => onToast(message)}
            />
            </Suspense>
          </div>
        )}

        {hasOpenedTutor && (
          <AppErrorBoundary
            key="tutor"
            title="Tutor couldn't be opened"
            description="The tutor panel stopped unexpectedly. Close it and try again. Your study space is still available."
            theme={theme}
            onExit={onCloseTutor}
          >
            <Suspense fallback={null}>
              <TutorDrawer
                isOpen={isTutorOpen}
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
                userProfile={userProfile}
                studyCalendarEnabled={studyCalendarEnabled}
                flashcardsEnabled={flashcardsEnabled}
                calendarWorkspaces={calendarWorkspaces}
                workspaceId={workspaceId}
                commandRequest={tutorCommandRequest}
                onCommandHandled={onTutorCommandHandled}
                onThreadsUpdated={onTutorThreadsUpdated}
                onSlashAction={(action: TutorSlashAction, arg?: string) => {
                  if (action === "new_workspace") {
                    onRequestNewWorkspace(arg);
                  } else if (action === "new_curriculum") {
                    onRequestNewCurriculum();
                  } else if (action === "start_quiz") {
                    const targetNode =
                      mainView === "excalidraw" ? lessonNode : selectedNode;
                    if (!targetNode) {
                      onToast("Open a lesson node first to start a quiz.");
                      return;
                    }
                    void onStartDiagnostic(targetNode.id);
                  } else if (action === "open_flashcards") {
                    void onOpenFlashcards();
                  } else if (action === "open_vault") {
                    onOpenVault();
                  }
                }}
                onPanelReady={onTutorPanelReady}
                onClose={onCloseTutor}
                onToast={onToast}
              />
            </Suspense>
          </AppErrorBoundary>
        )}
      </div>

      {!isTutorOpen && !isLessonPanelOpen && !isModalOpen && (
        <button
          type="button"
          data-guide="tutor"
          onClick={onOpenTutor}
          aria-label={`Open tutor (${tutorShortcut})`}
          title={`Open tutor (${tutorShortcut})`}
          className="group/tutor absolute bottom-4 right-4 z-30 hidden h-9 items-center gap-2 rounded-control border border-hairline bg-raised px-3 text-[13px] font-medium text-ink-1 shadow-card transition-colors duration-150 hover:border-strong-line hover:bg-overlay active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] motion-reduce:transition-none shell:inline-flex"
        >
          <MessageSquareText
            className="h-3.5 w-3.5 shrink-0 text-ink-3 transition-colors duration-150 group-hover/tutor:text-ink-1 motion-reduce:transition-none"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
          <span>Tutor</span>
          <span className="font-mono text-[11px] font-normal text-ink-4">
            {tutorShortcut}
          </span>
        </button>
      )}
    </>
  );
}
