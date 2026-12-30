import { Suspense } from "react";
import { Bot } from "lucide-react";
import {
  LazyLessonReader as LessonReader,
  LazyTutorDrawer as TutorDrawer,
} from "./lazyViews";
import { AppErrorBoundary } from "../shared/layout/AppErrorBoundary";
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
  return (
    <>
      <div
        className="right-drawer-track pointer-events-none absolute inset-0 z-20 overflow-hidden"
        aria-label="Lesson and tutor panels"
      >
        {lessonNode && (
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
          aria-label="Open tutor"
          title="Open tutor"
          data-canvas-view={
            mainView === "graph" || mainView === "curriculum" ? "true" : undefined
          }
          className={`group/tutor absolute right-0 z-30 inline-flex min-h-11 min-w-11 translate-x-0.5 items-center justify-center gap-0 rounded-l-full rounded-r-none border border-r-0 border-white/15 bg-[var(--color-accent-button)] pl-3 pr-2.5 text-xs font-semibold text-white shadow-[-4px_6px_18px_rgba(27,39,47,0.18)] hover:translate-x-0 hover:gap-2 hover:pl-3.5 hover:pr-4 hover:brightness-105 focus-visible:translate-x-0 focus-visible:gap-2 focus-visible:pl-3.5 focus-visible:pr-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] motion-safe:transition-[transform,padding,gap,filter,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-reduce:transform-none motion-reduce:transition-none ${
            mainView === "excalidraw"
              ? "bottom-24 shell:bottom-20"
              : mainView === "graph" || mainView === "curriculum"
                ? "bottom-[8.5rem] shell:bottom-5"
                : "bottom-[5.25rem] shell:bottom-5"
          }`}
          style={{ marginBottom: "max(0rem, env(safe-area-inset-bottom))" }}
        >
          <Bot
            className="h-4 w-4 shrink-0 motion-safe:transition-transform motion-safe:duration-200 group-hover/tutor:scale-105 motion-reduce:transform-none"
            aria-hidden="true"
          />
          <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 motion-safe:transition-[max-width,opacity] motion-safe:duration-200 group-hover/tutor:max-w-[5rem] group-hover/tutor:opacity-100 group-focus-visible/tutor:max-w-[5rem] group-focus-visible/tutor:opacity-100 motion-reduce:transition-none">
            Ask Tutor
          </span>
        </button>
      )}
    </>
  );
}
