import { useState } from "react";
import { AnimatedPresence } from "../../../shared/layout/AnimatedPresence";
import { UnifiedArchiveModal } from "../../../shared/layout/UnifiedArchiveModal";
import { QuizArena } from "../../quiz/components/QuizArena";
import { AppErrorBoundary } from "../../../shared/layout/AppErrorBoundary";
import { NewWorkspaceModal } from "../../workspace/components/NewWorkspaceModal";
import { ReviewQueueModal } from "../../flashcards/components/ReviewQueueModal";
import { CompletionPromptModal } from "../../lesson/components/CompletionPromptModal";
import { DocumentVaultModal } from "../../documents/components/DocumentVaultModal";
import { SettingsModal } from "../../settings/components/SettingsModal";
import { QuickProfileModal } from "../../onboarding/components/QuickProfileModal";
import { QuickSetupModal } from "../../onboarding/components/QuickSetupModal";
import { PrivacyNoticeModal } from "../../../shared/layout/PrivacyNoticeModal";
import type { ActiveModal } from "../../../store/useNoesisStore";
import type { CurriculumTree, Workspace } from "../../../types/domain";
import type { WorkspaceDeletionSummary } from "../../../db/repositories/workspaceRepo";
import type {
  DueFlashcard,
  WorkspaceFlashcard,
} from "../../../db/repositories/flashcardRepo";
import type { StoredDocument } from "../../../db/repositories/documentRepo";
import type { ReviewGrade } from "../../../engine/sm2Scheduler";
import type {
  CurriculumProgress,
  CurriculumSourceDocument,
} from "../../../ai/curriculumService";
import type {
  GraphNode,
  QuizAnswer,
  QuizDraft,
  QuizGenerationConfig,
  QuizGradingResult,
  QuizLanguage,
  QuizQuestion,
} from "../../../types/domain";
import type { AppTheme, UserPreferences } from "../../../ai/keyStore";
import type { QuizBatchProgress } from "../../../ai/quizService";

interface ModalsProps {
  activeModal: ActiveModal;
  isQuickSetupRequired: boolean;
  onQuickSetupComplete: () => void;
  activeWorkspaceId: string | null;
  selectedNodeId: string | null;
  initialWorkspacePrompt?: string;
  selectedNodeTitle: string;
  wasMasteredOrDue?: boolean;
  quizBlueprintJson: string | null;
  theme: AppTheme;
  isGeneratingCurriculum: boolean;
  onCancelCurriculum: () => void;
  curriculumProgress: CurriculumProgress | null;
  masteryPassThreshold: UserPreferences["masteryPassThreshold"];
  dueCards: DueFlashcard[];
  reviewFilterNodeId?: string | null;
  flashcardNodes: GraphNode[];
  documents: StoredDocument[];
  diagnosticQuestions: QuizQuestion[];
  diagnosticConfig: QuizGenerationConfig | null;
  diagnosticDraft: QuizDraft;
  diagnosticScore: number | null;
  isLoadingDiagnostic: boolean;
  isGeneratingDiagnostic: boolean;
  diagnosticProgress: QuizBatchProgress | null;
  isSubmittingDiagnostic: boolean;
  isConfiguringDiagnostic: boolean;
  diagnosticError: string | null;
  onClose: () => void;
  onCreateWorkspace: (title: string, rootDomain?: string) => Promise<void>;
  onGenerateCurriculum: (
    topic: string,
    sourceDocument?: CurriculumSourceDocument
  ) => Promise<void>;
  onGradeCard: (card: DueFlashcard, grade: ReviewGrade) => Promise<void>;
  onLoadFlashcards: (workspaceId: string) => Promise<WorkspaceFlashcard[]>;
  onGenerateFlashcardsForTopic: (
    nodeId: string,
    topic: string
  ) => Promise<WorkspaceFlashcard[]>;
  onCreateFlashcard: (
    nodeId: string,
    front: string,
    back: string
  ) => Promise<WorkspaceFlashcard>;
  onEditFlashcard: (
    card: WorkspaceFlashcard,
    front: string,
    back: string
  ) => Promise<WorkspaceFlashcard>;
  onRemoveFlashcard: (card: WorkspaceFlashcard) => Promise<void>;
  onStartDiagnostic: (nodeId: string) => Promise<void>;
  onConfigureDiagnostic: (nodeId: string) => void;
  onCancelDiagnosticConfiguration: () => void;
  onCancelDiagnosticGeneration: () => void;
  onGenerateDiagnostic: (
    nodeId: string,
    config: QuizGenerationConfig,
    append?: boolean
  ) => Promise<void>;
  onSaveDiagnosticDraft: (nodeId: string, draft: QuizDraft) => Promise<void>;
  onResetDiagnosticAttempt: (nodeId: string) => Promise<void>;
  onSubmitDiagnostic: (
    nodeId: string,
    answers: Record<string, QuizAnswer>,
    languages: Record<string, QuizLanguage>
  ) => Promise<{ score: number; passed: boolean; results: QuizGradingResult[] }>;
  onAskTutorWhy?: (payload: {
    nodeId: string | null;
    question: QuizQuestion;
    userAnswer: QuizAnswer | undefined;
  }) => void;
  onQuizCacheCleared: () => void;
  onCompleteNode: (nodeId: string) => Promise<void>;
  onRefreshDocuments: () => Promise<void>;
  onRemoveDocument: (docId: string) => Promise<void>;
  onToast: (msg: string) => void;
  onOpenArchive: () => void;
  onOpenAiSettings?: () => void;
  onBackToSettings: () => void;
  onOpenGuide: () => void;
  newWorkspaceGuideHint?: string | null;
  archivedWorkspaces: Workspace[];
  archivedCurriculumTrees: CurriculumTree[];
  onRestoreWorkspace: (id: string) => Promise<void>;
  onPermanentlyDeleteWorkspace: (id: string) => Promise<void>;
  onGetWorkspaceDeleteSummary: (id: string) => Promise<WorkspaceDeletionSummary>;
  onRestoreCurriculumTree: (id: string) => Promise<void>;
  onDeleteCurriculumTree: (id: string) => Promise<void>;
  onRestoreConcept: (workspaceId: string, nodeId: string) => Promise<void>;
  onDeleteConcept: (workspaceId: string, nodeId: string) => Promise<void>;
  settingsGuideRequest: {
    section: "canvas" | "ai";
    requestId: number;
  } | null;
  onRegisterMobileBackHandler: (
    handler: (() => boolean) | null
  ) => void;
  settingsCloseRequest: number;
}

export function Modals({
  activeModal,
  isQuickSetupRequired,
  onQuickSetupComplete,
  activeWorkspaceId,
  selectedNodeId,
  initialWorkspacePrompt,
  selectedNodeTitle,
  wasMasteredOrDue = false,
  quizBlueprintJson,
  theme,
  isGeneratingCurriculum,
  onCancelCurriculum,
  curriculumProgress,
  masteryPassThreshold,
  dueCards,
  reviewFilterNodeId = null,
  flashcardNodes,
  documents,
  diagnosticQuestions,
  diagnosticConfig,
  diagnosticDraft,
  diagnosticScore,
  isLoadingDiagnostic,
  isGeneratingDiagnostic,
  diagnosticProgress,
  isSubmittingDiagnostic,
  isConfiguringDiagnostic,
  diagnosticError,
  onClose,
  onCreateWorkspace,
  onGenerateCurriculum,
  onGradeCard,
  onLoadFlashcards,
  onGenerateFlashcardsForTopic,
  onCreateFlashcard,
  onEditFlashcard,
  onRemoveFlashcard,
  onStartDiagnostic,
  onConfigureDiagnostic,
  onCancelDiagnosticConfiguration,
  onCancelDiagnosticGeneration,
  onGenerateDiagnostic,
  onSaveDiagnosticDraft,
  onResetDiagnosticAttempt,
  onSubmitDiagnostic,
  onAskTutorWhy,
  onQuizCacheCleared,
  onCompleteNode,
  onRefreshDocuments,
  onRemoveDocument,
  onToast,
  onOpenArchive,
  onOpenAiSettings,
  onBackToSettings,
  onOpenGuide,
  newWorkspaceGuideHint,
  archivedWorkspaces,
  archivedCurriculumTrees,
  onRestoreWorkspace,
  onPermanentlyDeleteWorkspace,
  onGetWorkspaceDeleteSummary,
  onRestoreCurriculumTree,
  onDeleteCurriculumTree,
  onRestoreConcept,
  onDeleteConcept,
  settingsGuideRequest,
  onRegisterMobileBackHandler,
  settingsCloseRequest,
}: ModalsProps) {
  const [backdropSettingsCloseRequest, setBackdropSettingsCloseRequest] =
    useState(0);

  const handleBackdropClick = () => {
    if (activeModal === "new_workspace" && isGeneratingCurriculum) return;
    if (activeModal === "privacy") return;
    if (activeModal === "quick_setup" && isQuickSetupRequired) return;
    if (activeModal === "settings") {
      setBackdropSettingsCloseRequest((count) => count + 1);
      return;
    }
    if (activeModal === "archive") {
      onBackToSettings();
      return;
    }
    onClose();
  };

  return (
    <>
      <AnimatedPresence
        present={
          activeModal !== "none" &&
          activeModal !== "diagnostic" &&
          activeModal !== "completion"
        }
        motion="modal"
        exitDuration={170}
        onBackdropClick={handleBackdropClick}
        className={`motion-modal-overlay fixed inset-0 z-[var(--z-modal)] flex items-end justify-center bg-[var(--color-scrim)] p-0 backdrop-blur-[2px] shell:items-center shell:p-4 ${
          activeModal === "settings" || activeModal === "quick_setup"
            ? "settings-modal-overlay"
            : activeModal === "review"
              ? "review-modal-overlay"
              : "modal-shell-sheet-overlay"
        }`}
      >
        {activeModal === "new_workspace" && (
          <NewWorkspaceModal
            isGenerating={isGeneratingCurriculum}
            progress={curriculumProgress}
            onCancel={onCancelCurriculum}
            onClose={onClose}
            onCreateWorkspace={onCreateWorkspace}
            onGenerate={onGenerateCurriculum}
            initialTopic={initialWorkspacePrompt ?? ""}
            onRefreshDocuments={onRefreshDocuments}
            onOpenAiSettings={onOpenAiSettings}
            onToast={onToast}
            guideHint={newWorkspaceGuideHint}
          />
        )}
        {activeModal === "review" && (
          <ReviewQueueModal
            workspaceId={activeWorkspaceId}
            selectedNodeId={selectedNodeId}
            filterNodeId={reviewFilterNodeId}
            nodes={flashcardNodes}
            dueCards={dueCards}
            onLoadFlashcards={onLoadFlashcards}
            onGenerateFlashcardsForTopic={onGenerateFlashcardsForTopic}
            onCreateFlashcard={onCreateFlashcard}
            onEditFlashcard={onEditFlashcard}
            onRemoveFlashcard={onRemoveFlashcard}
            onGrade={onGradeCard}
            onToast={onToast}
            onClose={onClose}
          />
        )}
        {activeModal === "vault" && (
          <DocumentVaultModal
            workspaceId={activeWorkspaceId}
            documents={documents}
            onRefresh={onRefreshDocuments}
            onRemove={onRemoveDocument}
            onToast={onToast}
            onClose={onClose}
          />
        )}
        {activeModal === "settings" && (
          <AppErrorBoundary
            title="Settings couldn't be displayed"
            description="Settings stopped unexpectedly. Close it and try again; the rest of Noesis remains available."
            theme={theme}
            onExit={onClose}
          >
            <SettingsModal
              onToast={onToast}
              onClose={onClose}
              onQuizCacheCleared={onQuizCacheCleared}
              onOpenArchive={onOpenArchive}
              onOpenGuide={onOpenGuide}
              guideSectionRequest={settingsGuideRequest}
              onRegisterMobileBackHandler={onRegisterMobileBackHandler}
              closeRequest={settingsCloseRequest + backdropSettingsCloseRequest}
            />
          </AppErrorBoundary>
        )}
        {activeModal === "archive" && (
          <UnifiedArchiveModal
            archivedWorkspaces={archivedWorkspaces}
            archivedCurriculumTrees={archivedCurriculumTrees}
            onRestoreWorkspace={onRestoreWorkspace}
            onPermanentlyDeleteWorkspace={onPermanentlyDeleteWorkspace}
            onGetWorkspaceDeleteSummary={onGetWorkspaceDeleteSummary}
            onRestoreCurriculumTree={onRestoreCurriculumTree}
            onDeleteCurriculumTree={onDeleteCurriculumTree}
            onRestoreConcept={onRestoreConcept}
            onDeleteConcept={onDeleteConcept}
            onClose={onBackToSettings}
            onToast={onToast}
          />
        )}
        {activeModal === "profile" && (
          <QuickProfileModal onClose={onClose} onToast={onToast} />
        )}
        {activeModal === "quick_setup" && (
          <QuickSetupModal
            isRequired={isQuickSetupRequired}
            onClose={onClose}
            onComplete={onQuickSetupComplete}
            onToast={onToast}
          />
        )}
        {activeModal === "privacy" && (
          <PrivacyNoticeModal onClose={onClose} onToast={onToast} />
        )}
      </AnimatedPresence>
      {activeModal === "completion" && (
        <CompletionPromptModal
          nodeId={selectedNodeId}
          wasMasteredOrDue={wasMasteredOrDue}
          onStartDiagnostic={onStartDiagnostic}
          onCompleteNode={onCompleteNode}
          onToast={onToast}
          onClose={onClose}
        />
      )}
      {activeModal === "diagnostic" && (
        <AppErrorBoundary
          key={selectedNodeId ?? "quiz"}
          title="Quiz view stopped unexpectedly"
          description="Return to the lesson and try again. The rest of Noesis remains available."
          theme={theme}
          onExit={onClose}
        >
          <QuizArena
            nodeId={selectedNodeId}
            lessonTitle={selectedNodeTitle}
            quizBlueprintJson={quizBlueprintJson}
            theme={theme}
            questions={diagnosticQuestions}
            savedConfig={diagnosticConfig}
            savedDraft={diagnosticDraft}
            savedScore={diagnosticScore}
            isLoading={isLoadingDiagnostic}
            canCancelGeneration={isGeneratingDiagnostic}
            generationProgress={diagnosticProgress}
            isSubmitting={isSubmittingDiagnostic}
            isConfiguring={isConfiguringDiagnostic}
            error={diagnosticError}
            passThreshold={masteryPassThreshold}
            onClose={onClose}
            wasMasteredOrDue={wasMasteredOrDue}
            onCancelGeneration={onCancelDiagnosticGeneration}
            onConfigure={onConfigureDiagnostic}
            onCancelConfiguration={onCancelDiagnosticConfiguration}
            onGenerate={onGenerateDiagnostic}
            onSaveDraft={onSaveDiagnosticDraft}
            onResetAttempt={onResetDiagnosticAttempt}
            onSubmit={onSubmitDiagnostic}
            onAskTutorWhy={onAskTutorWhy}
            onToast={onToast}
          />
        </AppErrorBoundary>
      )}
    </>
  );
}





