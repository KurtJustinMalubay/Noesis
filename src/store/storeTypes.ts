import type { StoreApi } from "zustand";
import type {
  CanvasLayoutMode,
  GraphEdge,
  GraphNode,
  LessonPage,
  QuizAnswer,
  QuizDraft,
  QuizGenerationConfig,
  QuizGradingResult,
  QuizLanguage,
  QuizQuestion,
  Workspace,
} from "../types/domain";
import type {
  DueFlashcard,
  WorkspaceFlashcard,
} from "../db/repositories/flashcardRepo";
import type { StoredDocument } from "../db/repositories/documentRepo";
import type { WorkspaceProgressSummary } from "../db/repositories/workspaceRepo";
import type { QuizBatchProgress } from "../ai/quizService";
import type {
  CurriculumProgress,
  CurriculumSourceDocument,
  LessonGenerationStageState,
} from "../ai/curriculumService";
import type { ReviewGrade } from "../engine/sm2Scheduler";
import type { UserPreferences } from "../ai/keyStore";

export type ActiveModal =
  | "none"
  | "settings"
  | "archive"
  | "vault"
  | "review"
  | "diagnostic"
  | "completion"
  | "new_workspace"
  | "profile"
  | "quick_setup"
  | "privacy";

export interface GraphSnapshot {
  workspaceId: string;
  layoutMode: CanvasLayoutMode;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export type LessonRetryTarget =
  | { type: "start" }
  | { type: "generateNext" }
  | { type: "generateMore" }
  | { type: "regeneratePage"; pageIndex: number }
  | { type: "regenerateLesson" }
  | { type: "importPdf"; filePath: string };

export interface NoesisState {
  // Core entities
  workspaces: Workspace[];
  archivedWorkspaces: Workspace[];
  workspaceDeletionRevision: number;
  workspaceProgress: Record<string, WorkspaceProgressSummary>;
  activeWorkspaceId: string | null;
  nodes: GraphNode[];
  nodeIndex: Map<string, number>;
  edges: GraphEdge[];
  selectedNodeId: string | null;
  undoStack: GraphSnapshot[];
  redoStack: GraphSnapshot[];
  dueCards: DueFlashcard[];
  documents: StoredDocument[];

  // UI & navigation state
  activeModal: ActiveModal;
  isTutorOpen: boolean;
  isGeneratingCurriculum: boolean;
  curriculumAbortController: AbortController | null;
  curriculumProgress: CurriculumProgress | null;
  hydratingNodeIds: Set<string>;
  hydrationErrors: Map<string, string>;
  lessonRetryTargets: Map<string, LessonRetryTarget>;
  lessonGenerationText: Map<string, any>;
  lessonGenerationStage: Map<string, LessonGenerationStageState>;
  lessonPages: Map<string, LessonPage[]>;
  flashcardCounts: Map<string, number>;
  generatingFlashcardNodeIds: Set<string>;
  diagnosticQuestions: QuizQuestion[];
  diagnosticConfig: QuizGenerationConfig | null;
  diagnosticDraft: QuizDraft;
  diagnosticScore: number | null;
  isLoadingDiagnostic: boolean;
  diagnosticProgress: QuizBatchProgress | null;
  diagnosticAbortController: AbortController | null;
  isSubmittingDiagnostic: boolean;
  isConfiguringDiagnostic: boolean;
  diagnosticError: string | null;
  quizNodeIds: Set<string>;
  checkedQuizNodeIds: Set<string>;
  toastMessage: string | null;
  preferences: UserPreferences;

  // Actions
  initAppData: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  selectWorkspace: (workspaceId: string) => Promise<void>;
  createManualWorkspace: (title: string, rootDomain?: string) => Promise<void>;
  generateNewCurriculum: (
    topicPrompt: string,
    sourceDocument?: CurriculumSourceDocument
  ) => Promise<boolean>;
  cancelCurriculumGeneration: () => void;
  archiveWorkspace: (workspaceId: string) => Promise<void>;
  setWorkspacePinned: (workspaceId: string, pinned: boolean) => Promise<void>;
  restoreWorkspace: (workspaceId: string) => Promise<void>;
  permanentlyDeleteWorkspace: (workspaceId: string) => Promise<void>;
  reconcileDeletedWorkspaces: (workspaceIds: string[]) => Promise<void>;
  setCanvasLayoutMode: (mode: CanvasLayoutMode) => Promise<void>;
  moveGraphNode: (nodeId: string, x: number, y: number) => Promise<void>;
  realignGraphGrid: () => Promise<void>;
  addConceptNode: (input: {
    title: string;
    summary: string;
    x: number;
    y: number;
  }) => Promise<string>;
  editConceptNode: (
    nodeId: string,
    title: string,
    summary: string
  ) => Promise<void>;
  archiveConceptNode: (nodeId: string) => Promise<void>;
  restoreArchivedConceptNode: (
    workspaceId: string,
    nodeId: string
  ) => Promise<void>;
  permanentlyDeleteArchivedConceptNode: (
    workspaceId: string,
    nodeId: string
  ) => Promise<void>;
  connectConceptNodes: (sourceId: string, targetId: string) => Promise<void>;
  disconnectConceptNodes: (sourceId: string, targetId: string) => Promise<void>;
  undoGraph: () => Promise<void>;
  redoGraph: () => Promise<void>;
  selectNode: (nodeId: string | null) => Promise<void>;
  retryLessonWork: (nodeId: string) => void;
  startLessonGeneration: (nodeId: string) => Promise<void>;
  generateNextLessonPage: (nodeId: string) => Promise<void>;
  generateMoreLessonPage: (nodeId: string) => Promise<void>;
  regenerateLessonPage: (nodeId: string, pageIndex: number) => Promise<void>;
  regenerateNodeLesson: (nodeId: string) => Promise<void>;
  importLessonPdf: (nodeId: string, filePath: string) => Promise<void>;
  generateNodeFlashcards: (nodeId: string) => Promise<void>;
  generateFlashcardsForTopic: (
    nodeId: string,
    topic: string
  ) => Promise<WorkspaceFlashcard[]>;
  markNodeMastered: (nodeId: string, score?: number) => Promise<void>;
  openDiagnosticForNode: (nodeId: string) => Promise<void>;
  configureDiagnosticForNode: (nodeId: string) => void;
  cancelDiagnosticConfiguration: () => void;
  generateConfiguredDiagnostic: (
    nodeId: string,
    config: QuizGenerationConfig,
    append?: boolean
  ) => Promise<void>;
  cancelDiagnosticGeneration: () => void;
  saveDiagnosticDraft: (nodeId: string, draft: QuizDraft) => Promise<void>;
  resetDiagnosticAttempt: (nodeId: string) => Promise<void>;
  submitDiagnostic: (
    nodeId: string,
    answers: Record<string, QuizAnswer>,
    languages?: Record<string, QuizLanguage>
  ) => Promise<{ score: number; passed: boolean; results: QuizGradingResult[] }>;
  refreshNodeQuizAvailability: (nodeId: string) => Promise<void>;
  clearQuizAvailability: () => void;
  gradeDueCard: (card: DueFlashcard, grade: ReviewGrade) => Promise<void>;
  loadWorkspaceFlashcards: (
    workspaceId: string
  ) => Promise<WorkspaceFlashcard[]>;
  createFlashcard: (
    nodeId: string,
    front: string,
    back: string
  ) => Promise<WorkspaceFlashcard>;
  editFlashcard: (
    card: WorkspaceFlashcard,
    front: string,
    back: string
  ) => Promise<WorkspaceFlashcard>;
  removeFlashcard: (card: WorkspaceFlashcard) => Promise<void>;
  refreshDocuments: () => Promise<void>;
  removeDocument: (docId: string) => Promise<void>;
  setActiveModal: (modal: ActiveModal) => void;
  setTutorOpen: (open: boolean) => void;
  setPreferences: (preferences: UserPreferences) => Promise<void>;
  showToast: (msg: string | null) => void;
}

export type SetState = StoreApi<NoesisState>["setState"];
export type GetState = StoreApi<NoesisState>["getState"];
