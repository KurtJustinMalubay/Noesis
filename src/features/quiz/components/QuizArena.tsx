import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Code2,
  Expand,
  FileText,
  Mic,
  MicOff,
  Plus,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RotateCcw,
  Save,
  Shrink,
  Square,
  Target,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  isTtsSupported,
  speakWithAppVoice,
  startDictation,
  stopSpeaking,
} from "../../../utils/speech";
import { loadQuizPreferences, saveQuizPreferences } from "../../../ai/quizService";
import { parseLessonQuizBlueprint } from "../../../ai/lessonResponse";
import { gradeObjectiveQuizAnswer } from "../../../ai/diagnosticQuiz";
import type { QuizBatchProgress } from "../../../ai/quizService";
import type { AppTheme } from "../../../ai/keyStore";
import type {
  QuizAnswer,
  QuizDraft,
  QuizGenerationConfig,
  QuizGradingResult,
  QuizLanguage,
  QuizQuestion,
  QuizQuestionType,
} from "../../../types/domain";
import { parseExcalidrawScene } from "../../../utils/excalidrawScene";
import { parseQuizDiagramAnswer } from "../../../utils/quizDiagramAnswer";
import { DRAWIO_PLUGIN_ID } from "../../../plugins/registry";
import { usePluginStore } from "../../../plugins/pluginStore";
import { useDrawioRuntimeStore } from "../../../plugins/drawioRuntimeStore";
import { RichContent } from "../../../shared/ui/RichContent";
import { GenerationStatus } from "../../../shared/ui/GenerationStatus";
import {
  awardXp,
  getGamificationSnapshot,
  recordComboAchieved,
  recordRepairOrReview,
  recordSessionComplete,
} from "../../../db/repositories/gamificationRepo";
import { emitGamificationUpdate } from "../../../hooks/useGamification";
import { COMBO_THRESHOLD } from "../../../lib/gamification";
import { playCompleteCue, playCorrectCue, playMissCue } from "../../../lib/sound";
import { hapticError, hapticSuccess } from "../../../lib/haptics";
import { SessionPayoffPanel } from "./SessionPayoffPanel";

const CodeEditor = lazy(() =>
  import("../../../shared/ui/CodeEditor").then((module) => ({ default: module.CodeEditor }))
);
const QuizDiagramEditor = lazy(() =>
  import("./QuizDiagramEditor").then((module) => ({
    default: module.QuizDiagramEditor,
  }))
);

const FORMATS: Array<{ id: QuizQuestionType; label: string; detail: string }> = [
  { id: "mcq", label: "Multiple choice", detail: "Choose one answer" },
  { id: "true_false", label: "True or false", detail: "Check a statement" },
  { id: "multi_select", label: "Select all that apply", detail: "Choose every correct answer" },
  { id: "fill_blank", label: "Fill in the blank", detail: "Recall a key term or fact" },
  { id: "matching", label: "Matching", detail: "Connect related ideas" },
  { id: "ordering", label: "Ordering", detail: "Put steps in sequence" },
  { id: "open_ended", label: "Written response", detail: "Explain in your own words" },
  { id: "diagram", label: "Diagram", detail: "Build or edit a visual solution" },
  { id: "coding", label: "Coding", detail: "Write a solution" },
];

const LANGUAGES: Array<{ id: QuizLanguage; label: string }> = [
  { id: "auto", label: "Auto-detect from lesson" },
  { id: "C", label: "C" },
  { id: "C++", label: "C++" },
  { id: "C#", label: "C#" },
  { id: "Python", label: "Python" },
  { id: "Java", label: "Java" },
  { id: "JavaScript", label: "JavaScript" },
  { id: "TypeScript", label: "TypeScript" },
  { id: "Rust", label: "Rust" },
  { id: "SQL", label: "SQL" },
  { id: "Go", label: "Go" },
];

interface QuizArenaProps {
  nodeId: string | null;
  lessonTitle: string;
  quizBlueprintJson: string | null;
  theme: AppTheme;
  questions: QuizQuestion[];
  savedConfig: QuizGenerationConfig | null;
  savedDraft: QuizDraft;
  savedScore: number | null;
  isLoading: boolean;
  canCancelGeneration: boolean;
  generationProgress: QuizBatchProgress | null;
  isSubmitting: boolean;
  isConfiguring: boolean;
  error: string | null;
  passThreshold: number;
  onClose: () => void;
  onCancelGeneration: () => void;
  onConfigure: (nodeId: string) => void;
  onCancelConfiguration: () => void;
  onGenerate: (
    nodeId: string,
    config: QuizGenerationConfig,
    append?: boolean
  ) => Promise<void>;
  onSaveDraft: (nodeId: string, draft: QuizDraft) => Promise<void>;
  onResetAttempt: (nodeId: string) => Promise<void>;
  onSubmit: (
    nodeId: string,
    answers: Record<string, QuizAnswer>,
    languages: Record<string, QuizLanguage>
  ) => Promise<{ score: number; passed: boolean; results: QuizGradingResult[] }>;
  onToast: (message: string) => void;
  onAskTutorWhy?: (payload: {
    nodeId: string | null;
    question: QuizQuestion;
    userAnswer: QuizAnswer | undefined;
  }) => void;
}

function isAnswered(question: QuizQuestion, answer: QuizAnswer | undefined) {
  if (question.type === "diagram") {
    if (typeof answer !== "string") return false;
    const diagram = parseQuizDiagramAnswer(answer);
    if (diagram) {
      return diagram.mode === "mermaid"
        ? Boolean(diagram.mermaidSource.trim())
        : diagram.nodes.length > 0;
    }
    const scene = parseExcalidrawScene(answer);
    return Boolean(
      scene?.elements.some((element) => element.isDeleted !== true)
    );
  }
  if (question.type === "mcq" || question.type === "true_false") {
    return typeof answer === "number";
  }
  if (question.type === "multi_select") {
    return Array.isArray(answer) && answer.length > 0;
  }
  if (question.type === "matching") {
    return (
      Array.isArray(answer) &&
      answer.length === question.matchingPairs?.length &&
      answer.every((selection) => selection >= 0)
    );
  }
  if (question.type === "ordering") {
    return (
      Array.isArray(answer) && answer.length === question.orderItems?.length
    );
  }
  return typeof answer === "string" && answer.trim().length > 0;
}

function getDiagramAnswerSummary(answer: string): string {
  const diagram = parseQuizDiagramAnswer(answer);
  if (diagram?.mode === "mermaid") {
    const lines = diagram.mermaidSource
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    return `Mermaid diagram submitted (${lines.length} non-empty lines).`;
  }
  if (diagram?.mode === "canvas" || diagram?.mode === "drawio") {
    const labels = diagram.nodes
      .map((node) => node.data.label.trim())
      .filter(Boolean);
    return `Draw.io diagram submitted with ${diagram.nodes.length} nodes and ${diagram.edges.length} connections${
      labels.length ? `; labels: ${labels.join(", ")}` : ""
    }.`;
  }
  const scene = parseExcalidrawScene(answer);
  if (!scene) return "Invalid diagram answer.";
  const elements = scene.elements.filter(
    (element) => element.isDeleted !== true
  );
  if (!elements.length) return "No diagram elements submitted.";
  const labels = elements
    .flatMap((element) =>
      element.type === "text" ? [element.text.trim()] : []
    )
    .filter(Boolean);
  return `Previous-format diagram submitted with ${elements.length} elements${
    labels.length ? `; labels: ${labels.join(", ")}` : ""
  }.`;
}

function isChoiceQuestion(type: QuizQuestionType | undefined) {
  return (
    type === "mcq" || type === "true_false" || type === "multi_select"
  );
}

function sameQuizConfig(
  left: QuizGenerationConfig,
  right: QuizGenerationConfig
): boolean {
  return (
    left.formatMode === right.formatMode &&
    left.count === right.count &&
    left.language === right.language &&
    left.difficultyMode === right.difficultyMode &&
    left.formats.length === right.formats.length &&
    left.formats.every((format, index) => format === right.formats[index])
  );
}

export function QuizArena({
  nodeId,
  lessonTitle,
  quizBlueprintJson,
  theme,
  questions,
  savedConfig,
  savedDraft,
  savedScore,
  isLoading,
  canCancelGeneration,
  generationProgress,
  isSubmitting,
  isConfiguring,
  error,
  passThreshold,
  onClose,
  onCancelGeneration,
  onConfigure,
  onCancelConfiguration,
  onGenerate,
  onSaveDraft,
  onResetAttempt,
  onSubmit,
  onToast,
  onAskTutorWhy,
}: QuizArenaProps) {
  const isDrawioEnabled = usePluginStore((state) =>
    state.enabledPluginIds.includes(DRAWIO_PLUGIN_ID)
  );
  const drawioRuntimeStatus = useDrawioRuntimeStore((state) => state.status);
  const preferredQuizBlueprint = useMemo(
    () => parseLessonQuizBlueprint(quizBlueprintJson),
    [quizBlueprintJson]
  );
  const [config, setConfig] = useState(() => {
    const saved = loadQuizPreferences();
    return saved.formatMode === "recommended"
      ? {
          ...saved,
          formats: preferredQuizBlueprint.recommendedFormats,
        }
      : saved;
  });
  const answersRef = useRef<Record<string, QuizAnswer>>({
    ...savedDraft.answers,
  });
  const [answerVersion, setAnswerVersion] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(
    savedDraft.currentQuestionIndex
  );
  const [questionLanguages, setQuestionLanguages] = useState<
    Record<string, QuizLanguage>
  >(savedDraft.languageByQuestion ?? {});
  const [gradingResults, setGradingResults] = useState(
    savedDraft.results ?? []
  );
  const [gradingAnswers, setGradingAnswers] = useState<
    Record<string, QuizAnswer>
  >(savedDraft.gradingAnswers ?? {});
  const [score, setScore] = useState(savedScore ?? savedDraft.score ?? null);
  const [isSaving, setIsSaving] = useState(false);
  const [isComplete, setIsComplete] = useState(savedScore !== null);
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [isQuestionNavOpen, setIsQuestionNavOpen] = useState(false);
  const [isQuestionPromptOpen, setIsQuestionPromptOpen] = useState(true);
  const [isAppendingQuestions, setIsAppendingQuestions] = useState(false);
  const [speakingQuestionId, setSpeakingQuestionId] = useState<string | null>(
    null
  );
  const [isListeningAnswer, setIsListeningAnswer] = useState(false);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const stopDictationRef = useRef<(() => void) | null>(null);
  const dirtyRef = useRef(false);

  // Gamification (local session state; repo guards duplicate XP by referenceId).
  const [sessionXpGained, setSessionXpGained] = useState(0);
  const [comboCount, setComboCount] = useState(0);
  const [completedQuestTitles, setCompletedQuestTitles] = useState<string[]>([]);
  const [payoffSnapshot, setPayoffSnapshot] = useState<{
    dailyXp: number;
    dailyGoal: number;
  } | null>(null);
  const [answerFeedback, setAnswerFeedback] = useState<{
    questionId: string;
    kind: "correct" | "incorrect";
    message: string;
  } | null>(null);
  const awardedQuestionXpRef = useRef<Set<string>>(new Set());
  const awardedComboMilestonesRef = useRef<Set<number>>(new Set());
  const xpAwardInFlightRef = useRef<Set<string>>(new Set());
  const requeuedQuestionIdsRef = useRef<Set<string>>(new Set());
  const [retryQuestionIds, setRetryQuestionIds] = useState<string[]>([]);
  const [retryCursor, setRetryCursor] = useState(0);
  const [inRetryMode, setInRetryMode] = useState(false);
  const completionAwardedRef = useRef(false);

  const quizItems = useMemo(() => {
    return questions.map((question, index) => ({
      type: question.type,
      questionIndexes: [index],
    }));
  }, [questions]);
  const currentItemIndex = Math.max(
    0,
    quizItems.findIndex((item) => item.questionIndexes.includes(currentIndex))
  );
  const activeItem = quizItems[currentItemIndex] ?? null;
  const activeQuestion = questions[currentIndex] ?? null;
  const activeDiagramAnswer =
    activeQuestion?.type === "diagram"
      ? answersRef.current[activeQuestion.id]
      : null;
  const showStandaloneQuestionToggle =
    activeQuestion?.type !== "diagram" ||
    (typeof activeDiagramAnswer === "string" &&
      activeDiagramAnswer.length > 0 &&
      parseQuizDiagramAnswer(activeDiagramAnswer) === null);

  useEffect(() => {
    if (savedConfig) {
      const restored = {
        ...savedConfig,
        formatMode: savedConfig.formatMode ?? "custom",
        formats:
          savedConfig.formatMode === "recommended"
            ? preferredQuizBlueprint.recommendedFormats
            : savedConfig.formats,
      };
      setConfig((current) =>
        sameQuizConfig(current, restored) ? current : restored
      );
      saveQuizPreferences(restored);
    } else {
      const saved = loadQuizPreferences();
      const restored = {
        ...saved,
        formats:
          saved.formatMode === "recommended"
            ? preferredQuizBlueprint.recommendedFormats
            : saved.formats,
      };
      setConfig((current) =>
        sameQuizConfig(current, restored) ? current : restored
      );
    }
  }, [nodeId, savedConfig, preferredQuizBlueprint]);

  useEffect(() => {
    answersRef.current = { ...savedDraft.answers };
    setCurrentIndex(
      Math.min(
        Math.max(0, savedDraft.currentQuestionIndex),
        Math.max(0, questions.length - 1)
      )
    );
    setQuestionLanguages(savedDraft.languageByQuestion ?? {});
    setGradingResults(savedDraft.results ?? []);
    setGradingAnswers(savedDraft.gradingAnswers ?? {});
    setScore(savedScore ?? savedDraft.score ?? null);
    setIsComplete(savedScore !== null);
    dirtyRef.current = false;
    setAnswerVersion((version) => version + 1);
    // Reset session-local gamification UI when the quiz context changes.
    setSessionXpGained(0);
    setComboCount(0);
    setCompletedQuestTitles([]);
    setPayoffSnapshot(null);
    setAnswerFeedback(null);
    awardedQuestionXpRef.current.clear();
    awardedComboMilestonesRef.current.clear();
    xpAwardInFlightRef.current.clear();
    requeuedQuestionIdsRef.current.clear();
    setRetryQuestionIds([]);
    setRetryCursor(0);
    setInRetryMode(false);
    completionAwardedRef.current = savedScore !== null;
  }, [nodeId, questions]);

  useEffect(() => {
    setGradingResults(savedDraft.results ?? []);
    setGradingAnswers(savedDraft.gradingAnswers ?? {});
  }, [savedDraft.gradingAnswers, savedDraft.results]);

  useEffect(() => {
    saveQuizPreferences(config);
  }, [config]);

  useEffect(() => {
    if (!nodeId || isConfiguring || !questions.length || !dirtyRef.current) return;
    const timer = window.setTimeout(() => {
      dirtyRef.current = false;
      void onSaveDraft(nodeId, {
        ...savedDraft,
        answers: { ...answersRef.current },
        currentQuestionIndex: currentIndex,
        difficultyMode: config.difficultyMode ?? "medium",
        languageByQuestion: questionLanguages,
        results: gradingResults,
        gradingAnswers,
      }).catch((error: unknown) => {
        onToast(error instanceof Error ? error.message : String(error));
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [
    answerVersion,
    config.difficultyMode,
    currentIndex,
    isConfiguring,
    nodeId,
    onSaveDraft,
    onToast,
    questionLanguages,
    questions.length,
    gradingAnswers,
    gradingResults,
    savedDraft,
  ]);

  const createDraft = (): QuizDraft => ({
    ...savedDraft,
    answers: { ...answersRef.current },
    currentQuestionIndex: currentIndex,
    languageByQuestion: questionLanguages,
    difficultyMode: config.difficultyMode ?? "medium",
    results: gradingResults,
    gradingAnswers,
    score: score ?? undefined,
  });

  const updateAnswer = (questionId: string, answer: QuizAnswer) => {
    if (answersRef.current[questionId] === answer) return;
    answersRef.current[questionId] = answer;
    setGradingResults((current) =>
      current.filter((result) => result.id !== questionId)
    );
    setGradingAnswers((current) => {
      if (!(questionId in current)) return current;
      const next = { ...current };
      delete next[questionId];
      return next;
    });
    dirtyRef.current = true;
    setAnswerVersion((version) => version + 1);
  };

  const navigateToQuestion = (index: number) => {
    setCurrentIndex(index);
    dirtyRef.current = true;
    setAnswerVersion((version) => version + 1);
  };

  const navigateToItem = (index: number) => {
    const itemIndex = Math.min(Math.max(index, 0), quizItems.length - 1);
    const firstQuestionIndex = quizItems[itemIndex]?.questionIndexes[0];
    if (firstQuestionIndex !== undefined) navigateToQuestion(firstQuestionIndex);
  };

  const handleSaveDraft = async () => {
    if (!nodeId) return;
    setIsSaving(true);
    try {
      const draft = createDraft();
      await onSaveDraft(nodeId, draft);
      dirtyRef.current = false;
      onToast("Quiz draft saved.");
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSaving(false);
    }
  };

  const getObjectiveScore = useCallback(
    (question: QuizQuestion, answer: QuizAnswer | undefined): number | null => {
      return gradeObjectiveQuizAnswer(question, answer);
    },
    []
  );

  const awardQuestionXpOnce = useCallback(
    async (question: QuizQuestion) => {
      if (!nodeId) return;
      const ref = `quiz:${nodeId}:q:${question.id}`;
      if (awardedQuestionXpRef.current.has(ref) || xpAwardInFlightRef.current.has(ref)) return;
      xpAwardInFlightRef.current.add(ref);
      try {
        const result = await awardXp({
          eventType: "quiz_correct",
          referenceId: ref,
        });
        if (result.awarded > 0) {
          awardedQuestionXpRef.current.add(ref);
          setSessionXpGained((current) => current + result.awarded);
          setAnswerFeedback({
            questionId: question.id,
            kind: "correct",
            message: `Correct! +${result.awarded} XP`,
          });
          playCorrectCue();
          hapticSuccess();
          emitGamificationUpdate();
        } else if (result.progress) {
          // Duplicate/guarded by repo; mark locally to avoid repeat attempts.
          awardedQuestionXpRef.current.add(ref);
        }
      } catch {
        // Non-blocking: quiz flow should continue even if XP persistence fails.
      } finally {
        xpAwardInFlightRef.current.delete(ref);
      }
    },
    [nodeId]
  );

  const awardComboIfNeeded = useCallback(
    async (nextCombo: number, question: QuizQuestion) => {
      if (!nodeId) return;
      if (nextCombo < COMBO_THRESHOLD || nextCombo % COMBO_THRESHOLD !== 0) return;
      const milestone = nextCombo;
      if (awardedComboMilestonesRef.current.has(milestone)) return;
      const ref = `quiz:${nodeId}:combo:${milestone}:${question.id}`;
      if (xpAwardInFlightRef.current.has(ref)) return;
      xpAwardInFlightRef.current.add(ref);
      try {
        const result = await awardXp({
          eventType: "combo_bonus",
          referenceId: ref,
        });
        if (result.awarded > 0) {
          awardedComboMilestonesRef.current.add(milestone);
          setSessionXpGained((current) => current + result.awarded);
          setAnswerFeedback({
            questionId: question.id,
            kind: "correct",
            message: `Combo x${milestone}! +${result.awarded} XP bonus`,
          });
          emitGamificationUpdate();
          const questResult = await recordComboAchieved().catch(() => null);
          if (questResult?.completedNow?.length) {
            setCompletedQuestTitles((current) => [
              ...current,
              ...questResult.completedNow
                .map((q) => q.title)
                .filter((title) => !current.includes(title)),
            ]);
          }
        } else {
          awardedComboMilestonesRef.current.add(milestone);
        }
      } catch {
        // Non-blocking.
      } finally {
        xpAwardInFlightRef.current.delete(ref);
      }
    },
    [nodeId]
  );

  const finalizeCompletionRewards = useCallback(
    async (result: { score: number; passed: boolean }) => {
      if (!nodeId || completionAwardedRef.current) return;
      completionAwardedRef.current = true;
      try {
        if (result.passed) {
          // TODO(gamification): node_repair requires knowing prior mastery history; using node_complete as best effort.
          const xpResult = await awardXp({
            eventType: "node_complete",
            referenceId: nodeId,
          });
          if (xpResult.awarded > 0) {
            setSessionXpGained((current) => current + xpResult.awarded);
          }

          const sessionResult = await recordSessionComplete().catch(() => null);
          if (xpResult.awarded === 0) {
            await recordRepairOrReview(1).catch(() => null);
          }
          playCompleteCue();
          hapticSuccess();
          if (sessionResult?.completedNow?.length) {
            setCompletedQuestTitles((current) => [
              ...current,
              ...sessionResult.completedNow
                .map((q) => q.title)
                .filter((title) => !current.includes(title)),
            ]);
          }
        }

        const snapshot = await getGamificationSnapshot().catch(() => null);
        if (snapshot) {
          setPayoffSnapshot({
            dailyXp: snapshot.progress.dailyXp,
            dailyGoal: snapshot.progress.dailyGoal,
          });
          // Also surface any newly completed quests from snapshot if missed.
          const doneTitles = snapshot.quests.filter((q) => q.completed).map((q) => q.title);
          setCompletedQuestTitles((current) => {
            const merged = [...current];
            for (const title of doneTitles) {
              if (!merged.includes(title)) merged.push(title);
            }
            return merged;
          });
        }
        emitGamificationUpdate();
      } catch {
        // Non-blocking.
      }
    },
    [nodeId]
  );

  const handleAdvance = async () => {
    if (!activeQuestion) return;
    const answer = answersRef.current[activeQuestion.id];
    const objectiveScore = getObjectiveScore(activeQuestion, answer);

    let queuedRetryForCurrent = false;
    if (objectiveScore !== null && isAnswered(activeQuestion, answer)) {
      const isCorrect = objectiveScore >= 0.999;
      if (isCorrect) {
        const nextCombo = comboCount + 1;
        setComboCount(nextCombo);
        await awardQuestionXpOnce(activeQuestion);
        await awardComboIfNeeded(nextCombo, activeQuestion);
        // If this was a retry that is now correct, mark it resolved.
        requeuedQuestionIdsRef.current.delete(activeQuestion.id);
        setRetryQuestionIds((current) =>
          current.filter((id) => !(id === activeQuestion.id && !requeuedQuestionIdsRef.current.has(id)))
        );
      } else {
        setComboCount(0);
        setAnswerFeedback({
          questionId: activeQuestion.id,
          kind: "incorrect",
          message: "Not quite. Review it and try again.",
        });
        playMissCue();
        hapticError();
        // Re-queue missed question to the back of current run so it must be answered correctly.
        if (!requeuedQuestionIdsRef.current.has(activeQuestion.id)) {
          requeuedQuestionIdsRef.current.add(activeQuestion.id);
          setRetryQuestionIds((current) =>
            current.includes(activeQuestion.id) ? current : [...current, activeQuestion.id]
          );
        } else {
          // Already queued; keep it queued.
          setRetryQuestionIds((current) =>
            current.includes(activeQuestion.id) ? current : [...current, activeQuestion.id]
          );
        }
        queuedRetryForCurrent = true;
        // Clear answer so the learner must answer it again when it returns.
        const nextAnswers = { ...answersRef.current };
        delete nextAnswers[activeQuestion.id];
        answersRef.current = nextAnswers;
        setAnswerVersion((version) => version + 1);
        dirtyRef.current = true;
      }
    } else {
      // Non-objective or unanswered: no XP/combo side effects.
      if (answerFeedback?.questionId === activeQuestion.id) {
        setAnswerFeedback(null);
      }
    }

    if (inRetryMode) {
      const pending = Array.from(new Set(retryQuestionIds.filter((id) => requeuedQuestionIdsRef.current.has(id))));
      // If current was just re-queued again, keep it in pending.
      const effectivePending = queuedRetryForCurrent && !pending.includes(activeQuestion.id)
        ? [...pending, activeQuestion.id]
        : (pending.length > 0 ? pending : (queuedRetryForCurrent ? [activeQuestion.id] : []));
      const nextPos = retryCursor + 1;
      if (nextPos < effectivePending.length) {
        setRetryCursor(nextPos);
        const nextIndex = questions.findIndex((q) => q.id === effectivePending[nextPos]);
        if (nextIndex >= 0) navigateToQuestion(nextIndex);
        return;
      }
      if (effectivePending.length > 0) {
        // Loop to first unresolved (including one just requeued at end).
        setRetryQuestionIds(effectivePending);
        setRetryCursor(0);
        const nextIndex = questions.findIndex((q) => q.id === effectivePending[0]);
        if (nextIndex >= 0) navigateToQuestion(nextIndex);
        return;
      }
      // No unresolved retries remain.
      setInRetryMode(false);
      setRetryCursor(0);
      return;
    }

    // Normal phase.
    if (currentItemIndex < quizItems.length - 1) {
      navigateToItem(currentItemIndex + 1);
      return;
    }

    // End of main questions: enter retry mode if any unresolved retries exist.
    const pending = Array.from(new Set(
      (retryQuestionIds.includes(activeQuestion.id) || queuedRetryForCurrent
        ? [...retryQuestionIds, activeQuestion.id]
        : retryQuestionIds
      ).filter((id) => requeuedQuestionIdsRef.current.has(id))
    ));
    if (pending.length > 0) {
      setRetryQuestionIds(pending);
      setInRetryMode(true);
      setRetryCursor(0);
      const nextIndex = questions.findIndex((q) => q.id === pending[0]);
      if (nextIndex >= 0) {
        navigateToQuestion(nextIndex);
      }
    }
  };

  const handleSubmit = async () => {
    if (!nodeId || !canSubmit || isSubmitting) return;
    try {
      const result = await onSubmit(
        nodeId,
        { ...answersRef.current },
        questionLanguages
      );
      setScore(result.score);
      setGradingResults(result.results);
      setGradingAnswers({ ...answersRef.current });
      setIsComplete(true);
      dirtyRef.current = false;
      setAnswerFeedback(null);
      void finalizeCompletionRewards(result);
      onToast(
        result.passed
          ? "Quiz passed. Progress updated."
          : "Quiz submitted. Review the feedback and try again."
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    }
  };

  const handleRetake = async () => {
    if (!nodeId) return;
    try {
      await onResetAttempt(nodeId);
      answersRef.current = {};
      setCurrentIndex(0);
      setGradingResults([]);
      setGradingAnswers({});
      setScore(null);
      setIsComplete(false);
      dirtyRef.current = false;
      setAnswerVersion((version) => version + 1);
      setSessionXpGained(0);
      setComboCount(0);
      setCompletedQuestTitles([]);
      setPayoffSnapshot(null);
      setAnswerFeedback(null);
      awardedQuestionXpRef.current.clear();
      awardedComboMilestonesRef.current.clear();
      xpAwardInFlightRef.current.clear();
      requeuedQuestionIdsRef.current.clear();
      setRetryQuestionIds([]);
      setRetryCursor(0);
      setInRetryMode(false);
      completionAwardedRef.current = false;
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    }
  };

  const canSubmit =
    questions.length > 0 &&
    questions.every((question) =>
      isAnswered(question, answersRef.current[question.id])
    );
  const subjectiveResults = useMemo(
    () => new Map(gradingResults.map((result) => [result.id, result])),
    [gradingResults]
  );
  const answeredCount = questions.reduce(
    (count, question) =>
      count + (isAnswered(question, answersRef.current[question.id]) ? 1 : 0),
    0
  );
  const activeAnswered = activeQuestion
    ? isAnswered(activeQuestion, answersRef.current[activeQuestion.id])
    : false;
  const hasQuestionNavigation = quizItems.length > 1;

  useEffect(() => {
    if (activeItem?.type !== "mcq" || !activeQuestion) return;
    document
      .getElementById(`quiz-question-${activeQuestion.id}`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeItem?.type, activeQuestion?.id]);

  useEffect(() => {
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (
        document.querySelector(
          '[aria-modal="true"], [data-confirm-delete], [data-exit-confirmation]'
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  useEffect(() => {
    stopSpeaking();
    setSpeakingQuestionId(null);
    stopDictationRef.current?.();
    stopDictationRef.current = null;
    setIsListeningAnswer(false);
    setSpeechNotice(null);
  }, [activeQuestion?.id]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      stopDictationRef.current?.();
    };
  }, []);

  const toggleSpeakQuestion = (question: QuizQuestion) => {
    if (speakingQuestionId === question.id) {
      stopSpeaking();
      setSpeakingQuestionId(null);
      return;
    }
    setSpeechNotice(null);
    const optionsText = question.options?.length
      ? ` Options: ${question.options
          .map((opt, idx) => `${idx + 1}: ${opt}`)
          .join(". ")}`
      : "";
    speakWithAppVoice(`${question.prompt}${optionsText}`, {
      onStart: () => setSpeakingQuestionId(question.id),
      onEnd: () =>
        setSpeakingQuestionId((current) =>
          current === question.id ? null : current
        ),
      onError: (msg) => {
        setSpeakingQuestionId(null);
        setSpeechNotice(msg);
      },
    });
  };

  const toggleDictateAnswer = (questionId: string) => {
    if (isListeningAnswer) {
      stopDictationRef.current?.();
      stopDictationRef.current = null;
      setIsListeningAnswer(false);
      return;
    }
    setSpeechNotice(null);
    setIsListeningAnswer(true);
    stopDictationRef.current = startDictation({
      onFinalTranscript: (transcript) => {
        if (!transcript) return;
        const current = (answersRef.current[questionId] as string) ?? "";
        const next = current.trim()
          ? `${current.trimEnd()} ${transcript}`
          : transcript;
        updateAnswer(questionId, next);
      },
      onEnd: () => {
        stopDictationRef.current = null;
        setIsListeningAnswer(false);
      },
      onError: (msg) => {
        stopDictationRef.current = null;
        setIsListeningAnswer(false);
        setSpeechNotice(msg);
      },
    });
  };

  const handleArenaKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.target instanceof HTMLElement &&
      (["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName) ||
        event.target.isContentEditable)
    ) {
      return;
    }
    if (
      activeQuestion &&
      isChoiceQuestion(activeQuestion.type) &&
      /^[1-4]$/.test(event.key) &&
      activeQuestion.options &&
      Number(event.key) <= activeQuestion.options.length
    ) {
      const optionIndex = Number(event.key) - 1;
      if (activeQuestion.type === "multi_select") {
        const selected = answersRef.current[activeQuestion.id];
        const selectedIndices = Array.isArray(selected) ? selected : [];
        updateAnswer(
          activeQuestion.id,
          selectedIndices.includes(optionIndex)
            ? selectedIndices.filter((index) => index !== optionIndex)
            : [...selectedIndices, optionIndex]
        );
      } else {
        updateAnswer(activeQuestion.id, optionIndex);
      }
    }
  };

  const handleGenerate = () => {
    if (!nodeId || config.formats.length === 0) return;
    saveQuizPreferences(config);
    void onGenerate(nodeId, config, isAppendingQuestions);
  };

  const handleStartAppending = async () => {
    if (!nodeId || isLoading || isSubmitting) return;
    try {
      await onSaveDraft(nodeId, createDraft());
      setIsAppendingQuestions(true);
      onConfigure(nodeId);
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    }
  };

  const selectedLanguage = (question: QuizQuestion): QuizLanguage =>
    questionLanguages[question.id] ??
    (question.language && LANGUAGES.some((item) => item.id === question.language)
      ? (question.language as QuizLanguage)
      : config.language);

  const handleLanguageChange = (
    questionId: string,
    language: QuizLanguage
  ) => {
    const nextLanguages = { ...questionLanguages, [questionId]: language };
    setQuestionLanguages(nextLanguages);
    dirtyRef.current = true;
    setAnswerVersion((version) => version + 1);
  };

  return (
    <div
      data-theme={theme}
      onKeyDown={handleArenaKeyDown}
      className="quiz-arena-shell fixed inset-0 z-40 flex min-w-0 flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]"
    >
      <header className="quiz-arena-header relative z-10 flex min-h-16 items-center gap-4 border-b border-[var(--color-border)] bg-[var(--color-panel)] px-5 shadow-sm backdrop-blur">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-[var(--color-border)] px-3 py-2 text-xs font-semibold text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
          aria-label="Exit to lesson"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="quiz-compact-label">Exit</span>
          <span className="quiz-full-label">Exit to lesson</span>
        </button>
        <ClipboardCheck
          className="h-5 w-5 shrink-0 text-[var(--color-accent)]"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10px] font-semibold text-[var(--color-muted)]">
            Noesis quiz
          </p>
          <h1 className="truncate text-sm font-bold text-[var(--color-ink)]">
            {lessonTitle}
          </h1>
        </div>
        {!isLoading && !isConfiguring && questions.length > 0 && (
          <div className="hidden shrink-0 items-center gap-1 xl:flex">
            {hasQuestionNavigation && (
              <button
                type="button"
                onClick={() => setIsQuestionNavOpen((open) => !open)}
                aria-controls="quiz-question-navigation"
                aria-expanded={isQuestionNavOpen}
                aria-label={`${isQuestionNavOpen ? "Hide" : "Show"} question navigation`}
                title={`${isQuestionNavOpen ? "Hide" : "Show"} question navigation`}
                className="group/items inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-2.5 text-[11px] font-semibold text-[var(--color-ink)] motion-safe:transition-colors motion-safe:duration-150 hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] motion-reduce:transition-none"
              >
                <span className="relative h-4 w-4">
                  <PanelRightClose
                    className={`absolute inset-0 h-4 w-4 motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-reduce:transition-none ${
                      isQuestionNavOpen
                        ? "translate-x-0 opacity-100 group-hover/items:translate-x-px"
                        : "translate-x-px opacity-0"
                    }`}
                    aria-hidden="true"
                  />
                  <PanelRightOpen
                    className={`absolute inset-0 h-4 w-4 motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-reduce:transition-none ${
                      isQuestionNavOpen
                        ? "-translate-x-px opacity-0"
                        : "translate-x-0 opacity-100 group-hover/items:-translate-x-px"
                    }`}
                    aria-hidden="true"
                  />
                </span>
                Questions
              </button>
            )}
          </div>
        )}
        {!isConfiguring && questions.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => void handleStartAppending()}
              disabled={isLoading || isSubmitting}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-3 py-2 text-[11px] font-semibold transition hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="quiz-compact-label">Add</span>
              <span className="quiz-full-label">Add questions</span>
            </button>
            <button
              onClick={() => {
                setIsAppendingQuestions(false);
                if (nodeId) onConfigure(nodeId);
              }}
              disabled={isLoading || isSubmitting}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-3 py-2 text-[11px] font-semibold transition hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="quiz-compact-label">Reset</span>
              <span className="quiz-full-label">Regenerate quiz</span>
            </button>
          </>
        )}
      </header>

      {isLoading ? (
        <div className="flex flex-1 flex-col items-center justify-center">
          <GenerationStatus
            label="Preparing quiz…"
            detail={
              generationProgress && generationProgress.total > 1
                ? `Writing questions ${Math.min(
                    generationProgress.completed + 1,
                    generationProgress.total
                  )} of ${generationProgress.total}…`
                : "Making questions from your lesson."
            }
            progress={
              generationProgress && generationProgress.total > 1
                ? {
                    value: generationProgress.completed,
                    max: generationProgress.total,
                    label: "Quiz generation progress",
                  }
                : undefined
            }
            stop={
              canCancelGeneration ? (
                <button
                  type="button"
                  onClick={onCancelGeneration}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-[11px] font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop
                </button>
              ) : undefined
            }
            className="w-full max-w-sm"
          />
        </div>
      ) : isConfiguring ? (
        <div className="flex min-h-0 min-w-0 flex-1 items-start justify-center overflow-y-auto p-3 sm:p-5 md:items-center md:p-8">
          <section className="quiz-config-card w-full max-w-3xl rounded-3xl border border-[var(--color-border)] bg-[var(--color-panel)] p-4 shadow-xl sm:p-6 md:p-8">
            <div className="flex min-w-0 flex-wrap items-start gap-3 sm:flex-nowrap sm:gap-4">
              <ClipboardCheck
                className="h-5 w-5 shrink-0 text-[var(--color-accent)]"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold text-[var(--color-muted)]">
                  Quiz
                </p>
                <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">
                  {isAppendingQuestions
                    ? "Add questions"
                    : "Check your understanding"}
                </h2>
                <p className="mt-1 text-sm leading-6 text-[var(--color-muted)]">
                  {isAppendingQuestions
                    ? "Choose how many questions to add. Your existing questions and answers will stay."
                    : "Start with a balanced mix of question styles chosen for the lesson, or customize your quiz."}
                </p>
              </div>
              {questions.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setIsAppendingQuestions(false);
                    onCancelConfiguration();
                  }}
                  className="min-h-11 rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--color-hover)]"
                >
                  Back to quiz
                </button>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 px-4 py-3 text-xs"
              >
                <p className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                  {error}
                </p>
                <button
                  onClick={handleGenerate}
                  disabled={config.formats.length === 0}
                  className="shrink-0 rounded-lg bg-[var(--color-panel)] px-3 py-2 font-semibold hover:bg-[var(--color-hover)] disabled:opacity-50"
                >
                  Retry
                </button>
              </div>
            )}

            <div className="mt-7 rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[var(--color-ink)]">
                    {config.formatMode === "recommended"
                      ? "Recommended for this lesson"
                      : "Custom quiz"}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-[var(--color-muted)]">
                    {config.count}{" "}
                    {isAppendingQuestions ? "questions to add" : "questions"} ·{" "}
                    {config.formats
                      .map(
                        (format) =>
                          FORMATS.find((item) => item.id === format)?.label ??
                          format
                      )
                      .join(", ")}
                  </p>
                </div>
                <button
                  type="button"
                  aria-expanded={isCustomizeOpen}
                  aria-controls="quiz-customization"
                  onClick={() => setIsCustomizeOpen((open) => !open)}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-xs font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]"
                >
                  {isCustomizeOpen ? "Done customizing" : "Customize"}
                </button>
              </div>

              {isCustomizeOpen && (
                <div
                  id="quiz-customization"
                  className="mt-4 space-y-5 border-t border-[var(--color-border)] pt-4"
                >
                  <fieldset>
                    <legend className="text-xs font-semibold text-[var(--color-ink)]">
                      Question styles
                    </legend>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="mt-1 text-[11px] text-[var(--color-muted)]">
                          Choose a mix. Diagram tasks use a drawing canvas;
                          other formats can include diagrams to interpret.
                        </p>
                        {preferredQuizBlueprint.diagramFocus && (
                          <p className="mt-1 text-[11px] text-[var(--color-muted)]">
                            Lesson diagram focus:{" "}
                            {preferredQuizBlueprint.diagramFocus}
                          </p>
                        )}
                      </div>
                      {config.formatMode !== "recommended" && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((current) => ({
                              ...current,
                              formats: preferredQuizBlueprint.recommendedFormats,
                              formatMode: "recommended",
                            }))
                          }
                          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1.5 text-[10px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-hover)]"
                        >
                          Use lesson recommendations
                        </button>
                      )}
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {FORMATS.map((format) => {
                        const selected = config.formats.includes(format.id);
                        const limitReached =
                          !selected &&
                          config.formats.length >= config.count;
                        return (
                          <button
                            key={format.id}
                            type="button"
                            aria-pressed={selected}
                            disabled={limitReached}
                            onClick={() =>
                              setConfig((current) => {
                                const formats = selected
                                  ? current.formats.filter(
                                      (item) => item !== format.id
                                    )
                                  : [...current.formats, format.id];
                                if (formats.length === 0) return current;
                                return {
                                  ...current,
                                  formats,
                                  formatMode: "custom",
                                };
                              })
                            }
                            className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                              selected
                                ? "border-[var(--color-border-strong)] bg-[var(--color-accent-soft)]"
                                : "border-[var(--color-border)] bg-[var(--color-panel)] hover:bg-[var(--color-hover)]"
                            }`}
                          >
                            <span
                              className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${
                                selected
                                  ? "border-[var(--color-accent-button)] bg-[var(--color-accent-button)] text-[var(--color-accent-foreground)]"
                                  : "border-[var(--color-border-strong)]"
                              }`}
                            >
                              {selected && <Check className="h-3 w-3" />}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold text-[var(--color-ink)]">
                                {format.label}
                              </span>
                              <span className="mt-0.5 block text-[10px] text-[var(--color-muted)]">
                                {format.detail}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <label className="block text-xs font-semibold">
                      {isAppendingQuestions
                        ? "Questions to add"
                        : "Question count"}
                      <div className="mt-2 flex flex-wrap gap-2">
                        {([3, 5, 8, 10, 12] as const).map((count) => (
                          <button
                            key={count}
                            type="button"
                            aria-pressed={config.count === count}
                            onClick={() => setConfig({ ...config, count })}
                            className={`rounded-lg border px-4 py-2 text-xs font-semibold ${
                              config.count === count
                                ? "border-[var(--color-border-strong)] bg-[var(--color-accent-soft)] text-[var(--color-ink)]"
                                : "border-[var(--color-border)] hover:bg-[var(--color-hover)]"
                            }`}
                          >
                            {count}
                          </button>
                        ))}
                      </div>
                    </label>
                    {config.formats.includes("coding") && (
                      <label className="block text-xs font-semibold">
                        Coding language
                        <select
                          value={config.language}
                          onChange={(event) =>
                            setConfig({
                              ...config,
                              language: event.target.value as QuizLanguage,
                            })
                          }
                          className="mt-2 w-full min-w-0 max-w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2.5 text-xs"
                        >
                          {LANGUAGES.map((language) => (
                            <option key={language.id} value={language.id}>
                              {language.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="block text-xs font-semibold">
                      Difficulty
                      <select
                        value={config.difficultyMode ?? "medium"}
                        onChange={(event) =>
                          setConfig({
                            ...config,
                            difficultyMode: event.target.value as NonNullable<
                              QuizGenerationConfig["difficultyMode"]
                            >,
                          })
                        }
                        className="mt-2 w-full min-w-0 max-w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2.5 text-xs"
                      >
                        <option value="easy">Easy</option>
                        <option value="medium">Medium</option>
                        <option value="hard">Hard</option>
                        <option value="progressive">
                          Mixed: easy to hard
                        </option>
                        <option value="balanced">Mixed: balanced</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-5">
              <p className="text-[11px] text-[var(--color-muted)]">
                Quiz settings are saved on this device.
              </p>
              <button
                onClick={handleGenerate}
                disabled={!nodeId || config.formats.length === 0}
                className="btn-tactile inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--color-accent-button)] px-5 py-2.5 text-xs font-bold text-[var(--color-accent-foreground)] shadow-sm transition hover:-translate-y-0.5 hover:brightness-95 hover:shadow-md disabled:translate-y-0 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {isAppendingQuestions
                  ? `Add ${config.count} questions`
                  : "Start quiz"}
              </button>
            </div>
          </section>
        </div>
      ) : questions.length === 0 ? (
        <div className="m-auto max-w-md rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-6 text-center">
          <p className="text-sm font-semibold">No quiz questions are available.</p>
          {error && <p role="alert" className="mt-2 text-xs text-[var(--color-warning)]">{error}</p>}
          <button
            onClick={() => nodeId && onConfigure(nodeId)}
            className="mt-4 min-h-10 rounded-xl bg-[var(--color-accent-button)] px-4 py-2 text-xs font-bold text-[var(--color-accent-foreground)] shadow-sm"
          >
            Configure quiz
          </button>
        </div>
      ) : (
        <>
          {error && (
            <div role="alert" className="mx-5 mt-3 rounded-lg border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 px-3 py-2 text-xs">
              {error}
            </div>
          )}
          <main className="flex min-h-0 flex-1 overflow-hidden">
            {isComplete && score !== null ? (
              <QuizExamReview
                questions={questions}
                answers={answersRef.current}
                gradingResults={gradingResults}
                score={score}
                passThreshold={passThreshold}
                payoff={{
                  xpGained: sessionXpGained,
                  accuracyPercent: Math.round(score * 100),
                  dailyXp: payoffSnapshot?.dailyXp ?? 0,
                  dailyGoal: payoffSnapshot?.dailyGoal ?? 50,
                  completedQuestTitles,
                }}
                onRetake={() => void handleRetake()}
                onDrillWeakConcepts={() => {
                  if (nodeId) onConfigure(nodeId);
                  else void handleRetake();
                }}
              />
            ) : (
              <>
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              {isChoiceQuestion(activeItem?.type) ||
              activeItem?.type === "matching" ||
              activeItem?.type === "ordering" ? (
                <section className="min-w-0 flex-1 overflow-y-auto bg-[var(--color-canvas)] p-4 sm:p-6 lg:p-8">
                  <div className="mx-auto max-w-4xl">
                    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-bold text-[var(--color-muted)]">
                          Question {currentIndex + 1} of {questions.length}
                        </p>
                        <h2 className="mt-1 break-words text-xl font-bold text-[var(--color-ink)] [overflow-wrap:anywhere]">
                          {activeQuestion?.type === "multi_select"
                            ? "Select all that apply"
                            : activeQuestion?.type === "matching"
                              ? "Match the related ideas"
                              : activeQuestion?.type === "ordering"
                                ? "Put these in the right order"
                                : "Choose the best answer"}
                        </h2>
                      </div>
                      <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)]">
                        {inRetryMode ? "Retry round" : activeAnswered ? "Answered" : "In progress"}
                      </span>
                    </div>
                    <div className="space-y-5">
                      {activeItem.questionIndexes.map(
                        (questionIndex) => {
                          const question = questions[questionIndex];
                          const answer = answersRef.current[question.id];
                          const answered = isAnswered(question, answer);
                          const selectedOptions = Array.isArray(answer)
                            ? answer
                            : [];

                          return (
                            <article
                              id={`quiz-question-${question.id}`}
                              key={question.id}
                              className="scroll-mt-4 min-w-0 rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-4 shadow-sm sm:p-6"
                            >
                              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex min-w-0 flex-wrap items-center gap-2">
                                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--color-accent-button)] text-xs font-bold text-[var(--color-accent-foreground)]">
                                    {questionIndex + 1}
                                  </span>
                                  <span className="text-[10px] font-semibold text-[var(--color-muted)]">
                                    Question {questionIndex + 1}
                                  </span>
                                  <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 py-1 text-[9px] font-semibold text-[var(--color-muted)]">
                                    {(question.difficulty ?? "medium").replace(
                                      /^\w/,
                                      (letter) => letter.toUpperCase()
                                    )}
                                  </span>
                                </div>
                                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-[var(--color-muted)]">
                                  <span
                                    aria-hidden="true"
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      answered
                                        ? "bg-[var(--color-success)]"
                                        : "bg-[var(--color-border-strong)]"
                                    }`}
                                  />
                                  {answered ? "Answered" : "Not answered"}
                                </span>
                              </div>
                              {question.diagram && (
                                <RichContent className="prose prose-sm max-w-none">
                                  {`\`\`\`mermaid\n${question.diagram}\n\`\`\``}
                                </RichContent>
                              )}
                              <RichContent className="prose prose-sm max-w-none break-words text-[var(--color-ink)] [overflow-wrap:anywhere]">
                                {question.prompt}
                              </RichContent>
                              {question.type === "matching" ? (
                                <div className="mt-5 space-y-3">
                                  {(question.matchingPairs ?? []).map(
                                    (pair, pairIndex) => (
                                      <label
                                        key={`${question.id}-match-${pairIndex}`}
                                        className="grid min-w-0 items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
                                      >
                                        <span className="min-w-0 break-words text-sm font-medium [overflow-wrap:anywhere]">
                                          {pair.prompt}
                                        </span>
                                        <span className="hidden text-[var(--color-muted)] sm:block" aria-hidden="true">
                                          â†’
                                        </span>
                                        <select
                                          aria-label={`Match for ${pair.prompt}`}
                                          value={selectedOptions[pairIndex] ?? ""}
                                          disabled={isComplete || isSubmitting}
                                          onChange={(event) => {
                                            const next = Array.from(
                                              { length: question.matchingPairs?.length ?? 0 },
                                              (_, index) =>
                                                selectedOptions[index] ?? -1
                                            );
                                            next[pairIndex] = Number(event.target.value);
                                            updateAnswer(question.id, next);
                                          }}
                                          className="min-h-11 w-full min-w-0 max-w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 text-xs"
                                        >
                                          <option value="">Choose a match…</option>
                                          {(question.matchingOptions ?? []).map(
                                            (option, optionIndex) => (
                                              <option
                                                key={`${question.id}-match-option-${optionIndex}`}
                                                value={optionIndex}
                                                disabled={selectedOptions.some(
                                                  (selected, selectedIndex) =>
                                                    selectedIndex !== pairIndex &&
                                                    selected === optionIndex
                                                )}
                                              >
                                                {option}
                                              </option>
                                            )
                                          )}
                                        </select>
                                      </label>
                                    )
                                  )}
                                </div>
                              ) : question.type === "ordering" ? (
                                <ol className="mt-5 space-y-2">
                                  {(Array.isArray(answer)
                                    ? answer
                                    : (question.orderItems ?? []).map(
                                        (_, index) => index
                                      )
                                  ).map((itemIndex, position, sequence) => (
                                    <li
                                      key={`${question.id}-order-${itemIndex}`}
                                      className="flex min-w-0 items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-3 sm:gap-3"
                                    >
                                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--color-panel-subtle)] text-xs font-bold">
                                        {position + 1}
                                      </span>
                                      <span className="min-w-0 flex-1 text-sm">
                                        {question.orderItems?.[itemIndex]}
                                      </span>
                                      <div className="flex shrink-0 gap-1">
                                        <button
                                          type="button"
                                          aria-label={`Move step ${position + 1} up`}
                                          disabled={position === 0 || isComplete || isSubmitting}
                                          onClick={() => {
                                            const next = [...sequence];
                                            [next[position - 1], next[position]] = [
                                              next[position],
                                              next[position - 1],
                                            ];
                                            updateAnswer(question.id, next);
                                          }}
                                          className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--color-border)] disabled:opacity-40"
                                        >
                                          <ArrowUp className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={`Move step ${position + 1} down`}
                                          disabled={position === sequence.length - 1 || isComplete || isSubmitting}
                                          onClick={() => {
                                            const next = [...sequence];
                                            [next[position], next[position + 1]] = [
                                              next[position + 1],
                                              next[position],
                                            ];
                                            updateAnswer(question.id, next);
                                          }}
                                          className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--color-border)] disabled:opacity-40"
                                        >
                                          <ArrowDown className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </li>
                                  ))}
                                </ol>
                              ) : (
                              <div className="mt-4 space-y-2.5">
                                {(question.options ?? []).map(
                                  (option, optionIndex) => {
                                    const selected =
                                      question.type === "multi_select"
                                        ? selectedOptions.includes(optionIndex)
                                        : answer === optionIndex;
                                    const isCorrect =
                                      isComplete &&
                                      (question.type === "multi_select"
                                        ? question.answerIndices?.includes(optionIndex)
                                        : question.answerIndex === optionIndex);
                                    return (
                                      <button
                                        key={`${question.id}-${optionIndex}`}
                                        type="button"
                                        aria-pressed={selected}
                                        disabled={isComplete || isSubmitting}
                                        onClick={() => {
                                          setCurrentIndex(questionIndex);
                                          if (question.type === "multi_select") {
                                            const next = selected
                                              ? selectedOptions.filter(
                                                  (selectedIndex) =>
                                                    selectedIndex !== optionIndex
                                                )
                                              : [...selectedOptions, optionIndex];
                                            updateAnswer(question.id, next);
                                          } else {
                                            updateAnswer(question.id, optionIndex);
                                          }
                                        }}
                                        className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left text-sm transition sm:p-4 ${
                                          isCorrect
                                            ? "border-[var(--color-success)] bg-[var(--color-success)]/10"
                                            : selected
                                              ? "border-[var(--color-border-strong)] bg-[var(--color-accent-soft)] shadow-sm"
                                              : "border-[var(--color-border)] bg-[var(--color-panel)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-panel-subtle)]"
                                        }`}
                                      >
                                        <span className={`grid h-6 w-6 shrink-0 place-items-center border border-current text-[10px] font-bold ${
                                          question.type === "multi_select"
                                            ? "rounded-md"
                                            : "rounded-full"
                                        }`}>
                                          {question.type === "true_false"
                                            ? optionIndex === 0 ? "T" : "F"
                                            : optionIndex + 1}
                                        </span>
                                        <span className="min-w-0 flex-1 pt-0.5 [overflow-wrap:anywhere]">
                                          <RichContent inline>{option}</RichContent>
                                        </span>
                                        {isCorrect && (
                                          <Check className="mt-1 h-4 w-4 shrink-0 text-[var(--color-success)]" />
                                        )}
                                      </button>
                                    );
                                  }
                                )}
                              </div>
                              )}
                              {isComplete && question.explanation && (
                                <RichContent className="prose prose-sm mt-4 max-w-none rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4 text-[var(--color-muted)]">
                                  {question.explanation}
                                </RichContent>
                              )}
                              {!isComplete && answerFeedback?.questionId === question.id && (
                                <div
                                  className={`mt-4 rounded-xl border px-3 py-2 text-xs ${
                                    answerFeedback.kind === "correct"
                                      ? "border-[var(--color-success)]/40 bg-[var(--color-success)]/10 text-[var(--color-ink)]"
                                      : "border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 text-[var(--color-ink)]"
                                  }`}
                                  role="status"
                                  aria-live="polite"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="font-semibold">{answerFeedback.message}</p>
                                    {answerFeedback.kind === "incorrect" && onAskTutorWhy && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onAskTutorWhy({
                                            nodeId,
                                            question,
                                            userAnswer: answersRef.current[question.id],
                                          })
                                        }
                                        className="btn-tactile inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-hover)]"
                                      >
                                        Ask Tutor why
                                      </button>
                                    )}
                                  </div>
                                  {answerFeedback.kind === "incorrect" && (
                                    <p className="mt-1 text-[11px] text-[var(--color-muted)]">
                                      This question will come back before you finish.
                                    </p>
                                  )}
                                </div>
                              )}
                            </article>
                          );
                        }
                      )}
                    </div>
                  </div>
                </section>
              ) : (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:flex-row">
            <section
              id="quiz-question-details"
              aria-label="Question details"
              aria-hidden={!isQuestionPromptOpen}
              inert={!isQuestionPromptOpen}
              className={`min-h-0 min-w-0 shrink-0 overflow-y-auto overscroll-contain border-b border-[var(--color-border)] bg-[var(--color-panel)] select-text transition-[flex-basis,opacity,transform,padding] duration-300 ease-out motion-reduce:transition-none lg:border-b-0 lg:border-r ${
                isQuestionPromptOpen
                  ? "basis-[42%] translate-x-0 opacity-100 p-5 lg:basis-[42%] lg:p-8"
                  : "pointer-events-none basis-0 -translate-x-3 border-transparent p-0 opacity-0"
              }`}
            >
              {activeQuestion && (
                <div className="mx-auto min-w-0 max-w-2xl">
                  <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--color-ink)]">
                        Question {currentIndex + 1} of {questions.length}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--color-muted)]">
                        Your progress is saved as you go.
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1 text-[10px] font-semibold text-[var(--color-ink)]">
                        {inRetryMode ? "Retry round" : activeAnswered ? "Answered" : "In progress"}
                      </span>
                    </div>
                  </div>
                  <div className="mb-5 flex flex-wrap items-center gap-2 text-[10px] font-semibold text-[var(--color-ink)]">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--color-accent-button)] text-[var(--color-accent-foreground)]">
                      {activeQuestion.type === "coding" ? (
                        <Code2 className="h-4 w-4" />
                      ) : isChoiceQuestion(activeQuestion.type) ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <FileText className="h-4 w-4" />
                      )}
                    </span>
                    <span>
                      {FORMATS.find(
                        (format) => format.id === activeQuestion.type
                      )?.label ?? "Question"}
                    </span>
                    <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 py-0.5 text-[9px] text-[var(--color-muted)]">
                      {(activeQuestion.difficulty ?? "medium").toUpperCase()}
                    </span>
                    {isTtsSupported() && (
                      <button
                        type="button"
                        onClick={() => toggleSpeakQuestion(activeQuestion)}
                        aria-pressed={speakingQuestionId === activeQuestion.id}
                        aria-label={
                          speakingQuestionId === activeQuestion.id
                            ? "Stop reading question"
                            : "Read question aloud"
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold normal-case tracking-normal transition ${
                          speakingQuestionId === activeQuestion.id
                            ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                            : "border-[var(--color-border)] text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                        }`}
                      >
                        {speakingQuestionId === activeQuestion.id ? (
                          <VolumeX className="h-3.5 w-3.5" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                        {speakingQuestionId === activeQuestion.id
                          ? "Stop"
                          : "Listen"}
                      </button>
                    )}
                  </div>
                  {activeQuestion.diagram && (
                    <RichContent className="prose prose-sm max-w-none">
                      {`\`\`\`mermaid\n${activeQuestion.diagram}\n\`\`\``}
                    </RichContent>
                  )}
                  <RichContent className="prose prose-sm max-w-none text-[var(--color-ink)]">
                    {activeQuestion.prompt}
                  </RichContent>
                  {activeQuestion.testCases && (
                    <div className="mt-7 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4">
                      <h3 className="text-xs font-bold">Sample cases</h3>
                      <ol className="mt-2 list-inside list-decimal space-y-2 text-xs leading-5 text-[var(--color-muted)]">
                        {activeQuestion.testCases.map((testCase, index) => (
                          <li key={`${activeQuestion.id}-${index}`}>
                            <RichContent inline>{testCase}</RichContent>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {activeQuestion.rubric && (
                    <div className="mt-5 rounded-xl border border-[var(--color-border)] p-4">
                      <h3 className="text-xs font-bold">What weâ€™re looking for</h3>
                      <RichContent className="prose prose-xs mt-2 max-w-none text-[var(--color-muted)]">
                        {activeQuestion.rubric}
                      </RichContent>
                    </div>
                  )}
                </div>
              )}
            </section>

            <section
              id="quiz-answer-panel"
              aria-label="Question answer"
              className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-[var(--color-canvas)] p-4 transition-[flex-grow] duration-300 ease-out motion-reduce:transition-none lg:p-7"
            >
              {activeQuestion && showStandaloneQuestionToggle && (
                <div className="sticky top-0 z-10 -mx-4 flex justify-end bg-[var(--color-canvas)] px-4 lg:-mx-7 lg:px-7">
                  <button
                    type="button"
                    onClick={() =>
                      setIsQuestionPromptOpen((isOpen) => !isOpen)
                    }
                    aria-expanded={isQuestionPromptOpen}
                    aria-controls="quiz-question-details"
                    aria-label={
                      isQuestionPromptOpen
                        ? "Hide question details"
                        : "Show question details"
                    }
                    title={
                      isQuestionPromptOpen
                        ? "Hide question details"
                        : "Show question details"
                    }
                    className="grid h-8 w-8 place-items-center rounded-lg text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
                  >
                    {isQuestionPromptOpen ? (
                      <Expand className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Shrink className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              )}
              {activeQuestion && (
                <div
                  className={`mx-auto flex min-h-0 w-full flex-1 flex-col ${
                    activeQuestion.type === "diagram" ? "max-w-none" : "max-w-4xl"
                  }`}
                >
                  {!isComplete && answerFeedback?.questionId === activeQuestion.id && (
                    <div
                      className={`mb-3 rounded-xl border px-3 py-2 text-xs ${
                        answerFeedback.kind === "correct"
                          ? "border-[var(--color-success)]/40 bg-[var(--color-success)]/10 text-[var(--color-ink)]"
                          : "border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 text-[var(--color-ink)]"
                      }`}
                      role="status"
                      aria-live="polite"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">{answerFeedback.message}</p>
                        {answerFeedback.kind === "incorrect" && onAskTutorWhy && (
                          <button
                            type="button"
                            onClick={() =>
                              onAskTutorWhy({
                                nodeId,
                                question: activeQuestion,
                                userAnswer: answersRef.current[activeQuestion.id],
                              })
                            }
                            className="btn-tactile inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-hover)]"
                          >
                            Ask Tutor why
                          </button>
                        )}
                      </div>
                      {answerFeedback.kind === "incorrect" && (
                        <p className="mt-1 text-[11px] text-[var(--color-muted)]">
                          This question will come back before you finish.
                        </p>
                      )}
                    </div>
                  )}
                  {activeQuestion.type === "diagram" ? (
                    <div className="flex min-h-0 flex-1 flex-col">
                      <Suspense
                        fallback={
                          <div className="min-h-[320px] flex-1 animate-pulse rounded-xl bg-[var(--color-panel)]" />
                        }
                      >
                        <QuizDiagramEditor
                          key={activeQuestion.id}
                          value={
                            (answersRef.current[activeQuestion.id] as string) ??
                            ""
                          }
                          theme={theme}
                          disabled={isComplete || isSubmitting}
                          drawioEnabled={isDrawioEnabled}
                          drawioBaseUrl={drawioRuntimeStatus?.baseUrl ?? ""}
                          isQuestionPromptOpen={isQuestionPromptOpen}
                          onToggleQuestionPrompt={() =>
                            setIsQuestionPromptOpen((isOpen) => !isOpen)
                          }
                          onChange={(scene) =>
                            updateAnswer(activeQuestion.id, scene)
                          }
                        />
                      </Suspense>
                      {subjectiveResults.get(activeQuestion.id) && (
                        <div className="mt-3">
                          <GradingFeedback
                            result={subjectiveResults.get(activeQuestion.id)!}
                          />
                        </div>
                      )}
                    </div>
                  ) : activeQuestion.type === "open_ended" ||
                  activeQuestion.type === "fill_blank" ? (
                    <div className="flex min-h-0 flex-1 flex-col">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold">
                          {activeQuestion.type === "fill_blank"
                            ? "Your answer"
                            : "Your response"}
                        </label>
                        {activeQuestion.type === "open_ended" && (
                          <button
                          type="button"
                          disabled={isComplete || isSubmitting}
                          onClick={() => toggleDictateAnswer(activeQuestion.id)}
                          aria-pressed={isListeningAnswer}
                          aria-label={
                            isListeningAnswer
                              ? "Stop voice dictation"
                              : "Speak your response"
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                            isListeningAnswer
                              ? "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100"
                              : "border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                          }`}
                        >
                          {isListeningAnswer ? (
                            <MicOff className="h-3.5 w-3.5" />
                          ) : (
                            <Mic className="h-3.5 w-3.5" />
                          )}
                          {isListeningAnswer ? "Listening…" : "Speak"}
                          </button>
                        )}
                      </div>
                      {speechNotice && (
                        <p className="mb-2 text-[11px] text-amber-700">
                          {speechNotice}
                        </p>
                      )}
                      {activeQuestion.type === "fill_blank" ? (
                        <input
                          type="text"
                          value={
                            (answersRef.current[activeQuestion.id] as string) ?? ""
                          }
                          disabled={isComplete || isSubmitting}
                          onChange={(event) =>
                            updateAnswer(activeQuestion.id, event.target.value)
                          }
                          placeholder="Type your answer…"
                          className="min-h-12 w-full min-w-0 max-w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] px-4 text-sm outline-none focus:border-[var(--color-accent)]"
                        />
                      ) : (
                        <textarea
                          value={
                            (answersRef.current[activeQuestion.id] as string) ?? ""
                          }
                          disabled={isComplete || isSubmitting}
                          onChange={(event) =>
                            updateAnswer(activeQuestion.id, event.target.value)
                          }
                          placeholder="Explain your reasoning clearly…"
                          className="min-h-60 w-full min-w-0 max-w-full flex-1 resize-none rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-4 text-sm leading-6 outline-none focus:border-[var(--color-accent)]"
                        />
                      )}
                      <p className="mt-2 text-right text-[10px] text-[var(--color-muted)]">
                        {(answersRef.current[activeQuestion.id] as string ?? "").trim().split(/\s+/).filter(Boolean).length} words · {(answersRef.current[activeQuestion.id] as string ?? "").length} characters
                      </p>
                      {subjectiveResults.get(activeQuestion.id) && (
                        <div className="mt-3">
                          <GradingFeedback
                            result={subjectiveResults.get(activeQuestion.id)!}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div                     className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-3 py-2">
                        <label className="flex min-w-0 flex-1 items-center gap-2 text-[10px] font-semibold text-[var(--color-muted)]">
                          <span className="shrink-0">Language</span>
                          <select
                            value={selectedLanguage(activeQuestion)}
                            disabled={isComplete || isSubmitting}
                            onChange={(event) =>
                              handleLanguageChange(
                                activeQuestion.id,
                                event.target.value as QuizLanguage
                              )
                            }
                            className="min-w-0 max-w-full flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-2 py-1 text-xs normal-case tracking-normal text-[var(--color-ink)] sm:flex-initial"
                          >
                            {LANGUAGES.filter((language) => language.id !== "auto").map((language) => (
                              <option key={language.id} value={language.id}>{language.label}</option>
                            ))}
                          </select>
                        </label>
                        <button
                          disabled={isComplete || isSubmitting}
                          onClick={() =>
                            updateAnswer(
                              activeQuestion.id,
                              activeQuestion.starterCode ?? ""
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[10px] font-semibold text-[var(--color-muted)] hover:bg-[var(--color-hover)] disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reset Starter Code
                        </button>
                      </div>
                      <div className="min-h-[280px] flex-1 overflow-hidden">
                        <Suspense
                          fallback={
                            <div className="p-5 text-xs text-[var(--color-muted)]">
                              Loading editor…
                            </div>
                          }
                        >
                          <CodeEditor
                            language={selectedLanguage(activeQuestion)}
                            theme={theme}
                            value={
                              (answersRef.current[activeQuestion.id] as string) ??
                              activeQuestion.starterCode ??
                              ""
                            }
                            readOnly={isComplete || isSubmitting}
                            onChange={(value) =>
                              updateAnswer(activeQuestion.id, value)
                            }
                          />
                        </Suspense>
                      </div>
                      {subjectiveResults.get(activeQuestion.id) && (
                        <GradingFeedback
                          result={subjectiveResults.get(activeQuestion.id)!}
                          attached
                        />
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
                </div>
              )}
            </div>

            {hasQuestionNavigation && (
              <aside
                id="quiz-question-navigation"
                aria-label="Question navigation"
                aria-hidden={!isQuestionNavOpen}
                className={
                  isQuestionNavOpen
                    ? "hidden w-52 shrink-0 flex-col border-l border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4 xl:flex"
                    : "hidden"
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-bold text-[var(--color-ink)]">
                      Questions
                    </p>
                    <p className="mt-1 text-[11px] leading-4 text-[var(--color-muted)]">
                      Jump to a question.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsQuestionNavOpen(false)}
                    aria-label="Hide question navigation"
                    title="Hide question navigation"
                    className="-mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
                  >
                    <PanelRightClose className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                  <nav
                    aria-label="Questions"
                    className="mt-4 grid grid-cols-4 content-start gap-2"
                  >
                    {quizItems.map((item, itemIndex) => {
                      const answeredCountForItem = item.questionIndexes.reduce(
                        (count, questionIndex) =>
                          count +
                          (isAnswered(
                            questions[questionIndex],
                            answersRef.current[questions[questionIndex].id]
                          )
                            ? 1
                            : 0),
                        0
                      );
                      const isCompleteItem =
                        answeredCountForItem === item.questionIndexes.length;
                      const isCurrent = currentItemIndex === itemIndex;
                        return (
                          <button
                            key={`${item.type}-${item.questionIndexes.join("-")}`}
                            type="button"
                            onClick={() => navigateToItem(itemIndex)}
                            aria-current={isCurrent ? "step" : undefined}
                            aria-label={`Question ${itemIndex + 1}: ${
                              FORMATS.find((format) => format.id === item.type)
                                ?.label ?? "question"
                            }, ${
                              isCompleteItem ? "complete" : "incomplete"
                            }`}
                            className={`relative grid h-10 w-10 place-items-center rounded-lg border text-xs font-bold transition ${
                              isCurrent
                                ? "border-[var(--color-accent-button)] bg-[var(--color-accent-button)] text-[var(--color-accent-foreground)] shadow-sm"
                                : isCompleteItem
                                  ? "border-[var(--color-success)]/50 bg-[var(--color-success)]/10 text-[var(--color-ink)] hover:bg-[var(--color-success)]/20"
                                  : "border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-ink)] hover:bg-[var(--color-hover)]"
                            }`}
                          >
                            {itemIndex + 1}
                            <span
                              aria-hidden="true"
                              className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${
                                isCompleteItem
                                  ? "bg-[var(--color-success)]"
                                  : "bg-[var(--color-border-strong)]"
                              }`}
                            />
                          </button>
                        );
                    })}
                  </nav>
              </aside>
            )}
              </>
            )}
          </main>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] bg-[var(--color-panel)] px-5 py-3">
            <div className="min-w-0 text-xs text-[var(--color-muted)]">
              {isComplete && score !== null ? (
                <span
                  className={`font-semibold ${
                    score >= passThreshold / 100
                      ? "text-[var(--color-success)]"
                      : "text-[var(--color-warning)]"
                  }`}
                >
                  Score: {Math.round(score * 100)}% ·{" "}
                  {score >= passThreshold / 100
                    ? "Mastery achieved"
                    : `Pass score ${passThreshold}%`}
                  {" · "}
                  {(["easy", "medium", "hard"] as const)
                    .map(
                      (difficulty) =>
                        `${difficulty}: ${questions.filter((question) => question.difficulty === difficulty).length}`
                    )
                    .join(" / ")}
                </span>
              ) : (
                <>Answered {answeredCount} of {questions.length}</>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                disabled={currentItemIndex <= 0}
                onClick={() => navigateToItem(currentItemIndex - 1)}
                className="inline-flex min-w-0 items-center gap-1 rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--color-hover)] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span className="quiz-compact-label">Previous</span>
                <span className="quiz-full-label">Previous question</span>
              </button>
              <span className="min-w-12 text-center text-xs font-semibold text-[var(--color-muted)]">
                {currentItemIndex + 1} / {quizItems.length}
              </span>
              <button
                disabled={
                  !inRetryMode &&
                  currentItemIndex >= quizItems.length - 1 &&
                  retryQuestionIds.filter((id) => requeuedQuestionIdsRef.current.has(id)).length === 0
                }
                onClick={() => void handleAdvance()}
                className="btn-tactile inline-flex min-w-0 items-center gap-1 rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--color-hover)] disabled:opacity-40"
              >
                <span className="quiz-compact-label">Next</span>
                <span className="quiz-full-label">Next question</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                disabled={isSaving || isSubmitting}
                onClick={() => void handleSaveDraft()}
                className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--color-hover)] disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                {isSaving ? "Saving…" : (
                  <>
                    <span className="quiz-compact-label">Save</span>
                    <span className="quiz-full-label">Save draft</span>
                  </>
                )}
              </button>
              {!isComplete && (
                <button
                  disabled={!canSubmit || isSubmitting}
                  onClick={() => void handleSubmit()}
                  className="btn-tactile inline-flex min-h-10 min-w-0 items-center gap-1.5 rounded-xl bg-[var(--color-accent-button)] px-4 py-2 text-xs font-bold text-[var(--color-accent-foreground)] shadow-sm transition hover:-translate-y-0.5 hover:brightness-95 disabled:translate-y-0 disabled:opacity-40"
                >
                  {isSubmitting ? (
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border border-current border-t-transparent" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span className="quiz-compact-label">Submit</span>
                  <span className="quiz-full-label">Submit quiz</span>
                </button>
              )}
              {isComplete &&
                score !== null &&
                score < passThreshold / 100 && (
                  <button
                    onClick={() => void handleRetake()}
                    className="btn-tactile rounded-xl bg-[var(--color-accent-button)] px-4 py-2 text-xs font-bold text-[var(--color-accent-foreground)] shadow-sm transition hover:brightness-95"
                  >
                    Try again
                  </button>
                )}
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

function formatObjectiveAnswer(
  question: QuizQuestion,
  answer: QuizAnswer | undefined,
  correct: boolean
): string {
  if (question.type === "mcq" || question.type === "true_false") {
    const index = correct
      ? question.answerIndex
      : typeof answer === "number"
        ? answer
        : undefined;
    return index === undefined ? "" : question.options?.[index] ?? "";
  }
  if (question.type === "multi_select") {
    const indices = correct
      ? question.answerIndices ?? []
      : Array.isArray(answer)
        ? answer
        : [];
    return indices
      .map((index) => question.options?.[index])
      .filter((option): option is string => Boolean(option))
      .join(", ");
  }
  if (question.type === "matching") {
    const indices = correct
      ? question.matchingAnswerIndices ?? []
      : Array.isArray(answer)
        ? answer
        : [];
    return (question.matchingPairs ?? [])
      .map((pair, index) => {
        const selectedIndex = indices[index];
        const selected = question.matchingOptions?.[selectedIndex];
        return `${pair.prompt} â†’ ${selected ?? "Not matched"}`;
      })
      .join("\n");
  }
  if (question.type === "ordering") {
    const sequence = correct
      ? question.correctOrder ?? []
      : Array.isArray(answer)
        ? answer
        : [];
    return sequence
      .map((index, position) => {
        const item = question.orderItems?.[index];
        return item ? `${position + 1}. ${item}` : "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function QuizExamReview({
  questions,
  answers,
  gradingResults,
  score,
  passThreshold,
  payoff,
  onRetake,
  onDrillWeakConcepts,
}: {
  questions: QuizQuestion[];
  answers: Record<string, QuizAnswer>;
  gradingResults: QuizGradingResult[];
  score: number;
  passThreshold: number;
  payoff?: {
    xpGained: number;
    accuracyPercent: number;
    dailyXp: number;
    dailyGoal: number;
    completedQuestTitles: string[];
  };
  onRetake: () => void;
  onDrillWeakConcepts: () => void;
}) {
  const resultByQuestionId = useMemo(() => {
    const map = new Map<string, QuizGradingResult>();
    for (const item of gradingResults) {
      map.set(item.id, item);
    }
    return map;
  }, [gradingResults]);

  const evaluatedQuestions = questions.map((question) => {
    const answer = answers[question.id];
    const grading = resultByQuestionId.get(question.id);
    const objectiveScore = gradeObjectiveQuizAnswer(question, answer);
    const score = objectiveScore ?? grading?.score ?? 0;
    return {
      question,
      answer,
      grading,
      objectiveScore,
      isCorrect: score >= 0.7,
    };
  });

  const correctCount = evaluatedQuestions.filter((item) => item.isCorrect).length;
  const pct = Math.round(score * 100);
  const passed = pct >= passThreshold;

  const sageBoxStyle = {
    backgroundColor: "color-mix(in srgb, #4f7a65 11%, var(--color-panel))",
    borderColor: "color-mix(in srgb, #4f7a65 34%, transparent)",
    color: "#3f6553",
  } as const;

  const terracottaBoxStyle = {
    backgroundColor: "color-mix(in srgb, #b06348 11%, var(--color-panel))",
    borderColor: "color-mix(in srgb, #b06348 34%, transparent)",
    color: "#8f4c35",
  } as const;

  return (
    <section className="min-w-0 flex-1 overflow-y-auto bg-[var(--color-canvas)] p-4 select-text sm:p-6 lg:p-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-3xl font-bold tracking-tight tabular-nums text-[var(--color-ink)]">
                  {pct}%
                </span>
                <span
                  style={passed ? sageBoxStyle : terracottaBoxStyle}
                  className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                >
                  {passed ? "Mastery achieved" : `Below ${passThreshold}% target`}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                <span className="font-semibold text-[var(--color-ink)]">
                  {correctCount} / {questions.length}
                </span>{" "}
                correct · Quiz review
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRetake}
                className="btn-tactile inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] transition-colors duration-150 hover:border-[var(--color-accent)] hover:bg-[var(--color-hover)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retake quiz
              </button>
              <button
                type="button"
                onClick={onDrillWeakConcepts}
                className="btn-tactile inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-accent-button)] px-3.5 py-2 text-xs font-semibold text-[var(--color-accent-foreground)] shadow-sm transition hover:brightness-95"
              >
                <Target className="h-3.5 w-3.5" aria-hidden="true" />
                Practice weak topics
              </button>
            </div>
          </div>
        </div>

        {payoff && (
          <SessionPayoffPanel
            summary={payoff}
            title="Quiz complete"
          />
        )}

        <div className="space-y-4">
          {evaluatedQuestions.map(
            (
              { question, answer, grading, objectiveScore, isCorrect },
              index
            ) => {
              const yourObjectiveAnswer = formatObjectiveAnswer(
                question,
                answer,
                false
              );
              const correctObjectiveAnswer = formatObjectiveAnswer(
                question,
                answer,
                true
              );

              return (
                <article
                  key={question.id}
                  className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-5 shadow-sm sm:p-6"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 place-items-center rounded-lg bg-[var(--color-panel-subtle)] text-xs font-bold text-[var(--color-ink)]">
                        {index + 1}
                      </span>
                      <span className="text-[10px] font-semibold text-[var(--color-muted)]">
                        {FORMATS.find((format) => format.id === question.type)
                          ?.label ?? "Question"}
                      </span>
                      <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 py-0.5 text-[9px] font-semibold text-[var(--color-muted)]">
                        {(question.difficulty ?? "medium").replace(
                          /^\w/,
                          (letter) => letter.toUpperCase()
                        )}
                      </span>
                    </div>
                    <span
                      style={isCorrect ? sageBoxStyle : terracottaBoxStyle}
                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold"
                    >
                      {isCorrect
                        ? "Correct"
                        : objectiveScore !== null && objectiveScore > 0
                          ? "Partial credit"
                          : "Review"}
                    </span>
                  </div>

                  {question.diagram && (
                    <RichContent className="prose prose-sm max-w-none">
                      {`\`\`\`mermaid\n${question.diagram}\n\`\`\``}
                    </RichContent>
                  )}
                  <RichContent className="prose prose-sm max-w-none text-[var(--color-ink)]">
                    {question.prompt}
                  </RichContent>

                  {objectiveScore !== null ? (
                    <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                      <div
                        style={isCorrect ? sageBoxStyle : terracottaBoxStyle}
                        className="rounded-xl border p-3 text-xs"
                      >
                        <p className="text-[10px] font-bold opacity-80">
                          Your answer
                        </p>
                        <div className="mt-1 font-medium text-[var(--color-ink)]">
                          {yourObjectiveAnswer || (
                            <span className="italic opacity-75">
                              No answer selected
                            </span>
                          )}
                        </div>
                      </div>

                      {!isCorrect && correctObjectiveAnswer && (
                        <div
                          style={sageBoxStyle}
                          className="rounded-xl border p-3 text-xs"
                        >
                          <p className="text-[10px] font-bold opacity-80">
                            Correct answer
                          </p>
                          <p className="mt-1 whitespace-pre-line font-medium text-[var(--color-ink)]">
                            {correctObjectiveAnswer}
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4 space-y-2.5">
                      {typeof answer === "string" && answer.trim() && (
                        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3 text-xs">
                          <p className="text-[10px] font-bold text-[var(--color-muted)]">
                            Your response
                          </p>
                          <pre className="mt-1 whitespace-pre-wrap font-sans text-xs text-[var(--color-ink)]">
                            {question.type === "diagram"
                              ? getDiagramAnswerSummary(answer)
                              : answer}
                          </pre>
                        </div>
                      )}
                      {grading && <GradingFeedback result={grading} />}
                    </div>
                  )}

                  {question.explanation && (
                    <div className="mt-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4">
                      <p className="text-[10px] font-bold text-[var(--color-muted)]">
                        Explanation
                      </p>
                      <RichContent className="prose prose-sm mt-1.5 max-w-none text-[var(--color-ink)]">
                        {question.explanation}
                      </RichContent>
                    </div>
                  )}
                </article>
              );
            }
          )}
        </div>
      </div>
    </section>
  );
}

function GradingFeedback({
  result,
  attached = false,
}: {
  result: QuizGradingResult;
  attached?: boolean;
}) {
  return (
    <div
      className={
        attached
          ? "border-t border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3 text-xs"
          : "rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3.5 text-xs"
      }
    >
      <p className="font-semibold">
        Score: {Math.round(result.score * 100)}% ·{" "}
        {result.passed ? "Meets rubric" : "Needs revision"}
      </p>
      <RichContent className="prose prose-xs mt-1 max-w-none text-[var(--color-muted)]">
        {result.feedback}
      </RichContent>
      {result.optimalSolution && (
        <details className="disclosure-chevron mt-2">
          <summary className="cursor-pointer font-semibold">Reference solution</summary>
          <RichContent className="prose prose-xs mt-1 max-w-none text-[var(--color-muted)]">
            {result.optimalSolution}
          </RichContent>
        </details>
      )}
    </div>
  );
}





