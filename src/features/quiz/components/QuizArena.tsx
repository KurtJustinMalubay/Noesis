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
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  FileText,
  Flame,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  Target,
  Timer,
  Volume2,
  VolumeX,
  Zap,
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
import { scrollWithinContainer } from "../../../utils/scrollWithinContainer";
import { DRAWIO_PLUGIN_ID } from "../../../plugins/registry";
import { usePluginStore } from "../../../plugins/pluginStore";
import { useDrawioRuntimeStore } from "../../../plugins/drawioRuntimeStore";
import { RichContent } from "../../../shared/ui/RichContent";
import { GenerationStatus } from "../../../shared/ui/GenerationStatus";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ProgressBar } from "../../../shared/ui/ProgressBar";
import { ScreenSpacePopover } from "../../../shared/ui/ScreenSpacePopover";
import { isQuizAutoAdvanceEnabled, useCalmMode } from "../../../lib/calmMode";
import {
  awardXp,
  getGamificationSnapshot,
  recordComboAchieved,
  recordRepairOrReview,
  recordSessionComplete,
} from "../../../db/repositories/gamificationRepo";
import { emitGamificationUpdate } from "../../../hooks/useGamification";
import { useFocusSprint } from "../../../hooks/useFocusSprint";
import {
  COMBO_THRESHOLD,
  INK_AMOUNTS,
  XP_AMOUNTS,
  getFlowLabel,
  getLocalDateKey,
  getScholarRank,
} from "../../../lib/gamification";
import {
  playComboCue,
  playCompleteCue,
  playCorrectCue,
  playMissCue,
} from "../../../lib/sound";
import { hapticError, hapticSuccess } from "../../../lib/haptics";
import { SessionPayoffPanel } from "./SessionPayoffPanel";
import type { PayoffBonusLine } from "../../../types/gamification";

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

const SESSION_LENGTH_OPTIONS: ReadonlyArray<{
  count: QuizGenerationConfig["count"];
  label: string;
}> = [
  { count: 3, label: "Quick 3" },
  { count: 5, label: "Standard 5" },
  { count: 8, label: "Deep 8" },
  { count: 10, label: "10" },
  { count: 12, label: "12" },
];

const SPRINT_PRESETS = [10, 20, 30] as const;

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

const POPOVER_Z_INDEX = 50;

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
  onNextConcept?: () => void;
  /**
   * True when this node was previously mastered or is currently due for repair.
   * Routes the completion award to `node_repair` (cycle-safe reference) instead
   * of the first-time `node_complete` award.
   */
  wasMasteredOrDue?: boolean;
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
  return type === "mcq" || type === "true_false" || type === "multi_select";
}

function isSingleColumnQuestion(type: QuizQuestionType | undefined) {
  return (
    isChoiceQuestion(type) ||
    type === "fill_blank" ||
    type === "matching" ||
    type === "ordering"
  );
}

function isObjectiveQuestionType(type: QuizQuestionType | undefined) {
  return (
    type === "mcq" ||
    type === "true_false" ||
    type === "multi_select" ||
    type === "matching" ||
    type === "ordering"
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
  onNextConcept,
  wasMasteredOrDue = false,
}: QuizArenaProps) {
  const calmMode = useCalmMode();
  const sprint = useFocusSprint();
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
  const [isComplete, setIsComplete] = useState(savedScore !== null);
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [isJumpPopoverOpen, setIsJumpPopoverOpen] = useState(false);
  const [jumpAnchor, setJumpAnchor] = useState<DOMRect | null>(null);
  const [isQuizMoreOpen, setIsQuizMoreOpen] = useState(false);
  const [moreAnchor, setMoreAnchor] = useState<DOMRect | null>(null);
  const jumpButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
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
  const [sessionInkGained, setSessionInkGained] = useState(0);
  const [bonusLines, setBonusLines] = useState<PayoffBonusLine[]>([]);
  const usedTutorRef = useRef(false);
  const [comboCount, setComboCount] = useState(0);
  const [completedQuestTitles, setCompletedQuestTitles] = useState<string[]>([]);
  const [payoffSnapshot, setPayoffSnapshot] = useState<{
    dailyXp: number;
    dailyGoal: number;
    streakCount: number;
    streakFreezeEarned: boolean;
    previousDailyXp?: number;
    scholarRank?: string;
    inkEarned?: number;
    bonusLines?: PayoffBonusLine[];
  } | null>(null);
  const [isFinalizingRewards, setIsFinalizingRewards] = useState(false);
  const [isCheckingAnswer, setIsCheckingAnswer] = useState(false);
  const checkingRef = useRef(false);
  const [answerFeedback, setAnswerFeedback] = useState<{
    questionId: string;
    kind: "correct" | "incorrect";
    message: string;
    lastSubmittedAnswer: QuizAnswer | undefined;
  } | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const awardedQuestionXpRef = useRef<Set<string>>(new Set());
  const awardedComboMilestonesRef = useRef<Set<number>>(new Set());
  const xpAwardInFlightRef = useRef<Set<string>>(new Set());
  const checkedStatusRef = useRef<Map<string, "correct" | "incorrect">>(new Map());
  const [checkedStatusVersion, setCheckedStatusVersion] = useState(0);
  const completionAwardedRef = useRef(false);

  const cancelAutoAdvance = useCallback(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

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
    cancelAutoAdvance();
    checkingRef.current = false;
    setIsCheckingAnswer(false);
    setIsFinalizingRewards(false);
    setIsJumpPopoverOpen(false);
    setIsQuizMoreOpen(false);
    setSessionXpGained(0);
    setSessionInkGained(0);
    setBonusLines([]);
    setComboCount(0);
    setCompletedQuestTitles([]);
    setPayoffSnapshot(null);
    setAnswerFeedback(null);
    awardedQuestionXpRef.current.clear();
    awardedComboMilestonesRef.current.clear();
    xpAwardInFlightRef.current.clear();
    checkedStatusRef.current.clear();
    setCheckedStatusVersion((v) => v + 1);
    completionAwardedRef.current = savedScore !== null;
  }, [cancelAutoAdvance, nodeId, questions, savedDraft.currentQuestionIndex, savedDraft.answers, savedDraft.languageByQuestion, savedDraft.results, savedDraft.gradingAnswers, savedDraft.score, savedScore]);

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
    cancelAutoAdvance();
    answersRef.current[questionId] = answer;
    setAnswerFeedback((current) =>
      current?.questionId === questionId ? null : current
    );
    if (checkedStatusRef.current.has(questionId)) {
      checkedStatusRef.current.delete(questionId);
      setCheckedStatusVersion((v) => v + 1);
    }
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
    const clamped = Math.min(Math.max(index, 0), Math.max(0, questions.length - 1));
    cancelAutoAdvance();
    setAnswerFeedback(null);
    setCurrentIndex(clamped);
    dirtyRef.current = true;
    setAnswerVersion((version) => version + 1);
  };

  const getObjectiveScore = useCallback(
    (question: QuizQuestion, answer: QuizAnswer | undefined): number | null => {
      return gradeObjectiveQuizAnswer(question, answer);
    },
    []
  );

  const awardQuestionXpOnce = useCallback(
    async (question: QuizQuestion): Promise<number> => {
      if (!nodeId) return 0;
      const ref = `quiz:${nodeId}:q:${question.id}`;
      if (awardedQuestionXpRef.current.has(ref) || xpAwardInFlightRef.current.has(ref)) {
        return 0;
      }
      xpAwardInFlightRef.current.add(ref);
      try {
        const result = await awardXp({
          eventType: "quiz_correct",
          referenceId: ref,
        });
        if (result.awarded > 0) {
          awardedQuestionXpRef.current.add(ref);
          setSessionXpGained((current) => current + result.awarded);
          emitGamificationUpdate();
          return result.awarded;
        }
        if (result.progress) {
          awardedQuestionXpRef.current.add(ref);
        }
      } catch {
        // Non-blocking: quiz flow continues if XP persistence fails.
      } finally {
        xpAwardInFlightRef.current.delete(ref);
      }
      return 0;
    },
    [nodeId]
  );

  const awardComboIfNeeded = useCallback(
    async (nextCombo: number, question: QuizQuestion): Promise<number> => {
      if (!nodeId) return 0;
      if (nextCombo < COMBO_THRESHOLD || nextCombo % COMBO_THRESHOLD !== 0) return 0;
      const milestone = nextCombo;
      if (awardedComboMilestonesRef.current.has(milestone)) return 0;
      const ref = `quiz:${nodeId}:combo:${milestone}:${question.id}`;
      if (xpAwardInFlightRef.current.has(ref)) return 0;
      xpAwardInFlightRef.current.add(ref);
      try {
        const result = await awardXp({
          eventType: "combo_bonus",
          referenceId: ref,
        });
        if (result.awarded > 0) {
          awardedComboMilestonesRef.current.add(milestone);
          setSessionXpGained((current) => current + result.awarded);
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
          return result.awarded;
        }
        awardedComboMilestonesRef.current.add(milestone);
      } catch {
        // Non-blocking.
      } finally {
        xpAwardInFlightRef.current.delete(ref);
      }
      return 0;
    },
    [nodeId]
  );

  const finalizeCompletionRewards = useCallback(
    async (result: { score: number; passed: boolean }) => {
      if (!nodeId || completionAwardedRef.current) return;
      completionAwardedRef.current = true;
      let freezeEarned = false;
      let previousDailyXp: number | undefined;
      let finalInkEarned = 0;
      let finalBonusLines: PayoffBonusLine[] = [];
      try {
        const beforeSnapshot = await getGamificationSnapshot().catch(() => null);
        previousDailyXp = beforeSnapshot?.progress.dailyXp;

        if (result.passed) {
          const repairDateKey = getLocalDateKey();
          const xpResult = wasMasteredOrDue
            ? await awardXp({
                eventType: "node_repair",
                referenceId: `quiz-repair:${nodeId}:${repairDateKey}`,
              })
            : await awardXp({
                eventType: "node_complete",
                referenceId: nodeId,
              });
          if (xpResult.awarded > 0) {
            setSessionXpGained((current) => current + xpResult.awarded);
          }
          if (xpResult.inkAwarded > 0) {
            setSessionInkGained((current) => current + xpResult.inkAwarded);
          }
          if (xpResult.streakFreezeEarned) {
            freezeEarned = true;
          }

          const collectedBonuses: PayoffBonusLine[] = [];
          let extraInk = xpResult.inkAwarded;

          if (wasMasteredOrDue && xpResult.awarded > 0) {
            collectedBonuses.push({
              label: "Memory rescue",
              xp: XP_AMOUNTS.node_repair,
              ink: INK_AMOUNTS.node_repair,
            });
          }

          if (result.score >= 0.999 && questions.length >= 5) {
            const sweepRes = await awardXp({
              eventType: "clean_sweep",
              referenceId: `clean-sweep:${nodeId}:${repairDateKey}`,
              amount: XP_AMOUNTS.clean_sweep,
            }).catch(() => null);
            if (sweepRes && sweepRes.awarded > 0) {
              setSessionXpGained((c) => c + sweepRes.awarded);
              extraInk += sweepRes.inkAwarded;
              collectedBonuses.push({
                label: "Clean sweep (100%)",
                xp: sweepRes.awarded,
              });
            }
          }

          if (!usedTutorRef.current) {
            const unaidedRes = await awardXp({
              eventType: "unaided_bonus",
              referenceId: `unaided:${nodeId}:${repairDateKey}`,
              amount: XP_AMOUNTS.unaided_bonus,
            }).catch(() => null);
            if (unaidedRes && unaidedRes.awarded > 0) {
              setSessionXpGained((c) => c + unaidedRes.awarded);
              extraInk += unaidedRes.inkAwarded;
              collectedBonuses.push({
                label: "Unaided mastery",
                xp: unaidedRes.awarded,
              });
            }
          }

          if (collectedBonuses.length > 0) {
            setBonusLines(collectedBonuses);
            finalBonusLines = collectedBonuses;
          }
          finalInkEarned = extraInk;
          if (extraInk > xpResult.inkAwarded) {
            setSessionInkGained((c) => c + (extraInk - xpResult.inkAwarded));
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
            streakCount: snapshot.progress.streakCount,
            streakFreezeEarned: freezeEarned,
            previousDailyXp,
            scholarRank: getScholarRank(snapshot.progress.level),
            inkEarned: finalInkEarned,
            bonusLines: finalBonusLines,
          });
          const doneTitles = snapshot.quests
            .filter((q) => q.completed)
            .map((q) => q.title);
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
    [nodeId, questions.length, wasMasteredOrDue]
  );

  useEffect(() => {
    if (!isComplete || payoffSnapshot || isFinalizingRewards) return;
    let cancelled = false;
    void getGamificationSnapshot()
      .then((snapshot) => {
        if (cancelled) return;
        setPayoffSnapshot({
          dailyXp: snapshot.progress.dailyXp,
          dailyGoal: snapshot.progress.dailyGoal,
          streakCount: snapshot.progress.streakCount,
          streakFreezeEarned: false,
        });
        setCompletedQuestTitles(
          snapshot.quests.filter((q) => q.completed).map((q) => q.title)
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isComplete, payoffSnapshot, isFinalizingRewards]);

  const checkActiveQuestion = async () => {
    if (!activeQuestion || checkingRef.current) return;
    const answer = answersRef.current[activeQuestion.id];
    const objectiveScore = getObjectiveScore(activeQuestion, answer);
    if (objectiveScore === null || !isAnswered(activeQuestion, answer)) return;

    cancelAutoAdvance();
    checkingRef.current = true;
    setIsCheckingAnswer(true);
    try {
      const submittedAnswer = Array.isArray(answer) ? [...answer] : answer;
      const isCorrect = objectiveScore >= 0.999;

      if (isCorrect) {
        const nextCombo = comboCount + 1;
        setComboCount(nextCombo);
        checkedStatusRef.current.set(activeQuestion.id, "correct");
        setCheckedStatusVersion((v) => v + 1);

        const xpAwarded = await awardQuestionXpOnce(activeQuestion);
        const comboAwarded = await awardComboIfNeeded(nextCombo, activeQuestion);
        const totalAwarded = xpAwarded + comboAwarded;

        const message = calmMode
          ? "Correct!"
          : comboAwarded > 0
            ? `Combo ×${nextCombo}! +${totalAwarded} XP`
            : xpAwarded > 0
              ? `Correct! +${xpAwarded} XP`
              : "Correct!";

        playCorrectCue();
        if (nextCombo >= COMBO_THRESHOLD) {
          playComboCue(nextCombo);
        }
        hapticSuccess();
        setAnswerFeedback({
          questionId: activeQuestion.id,
          kind: "correct",
          message,
          lastSubmittedAnswer: submittedAnswer,
        });
      } else {
        setComboCount(0);
        // Keep the learner's selected answer intact so they can inspect it
        // and change it directly instead of losing their selection.
        checkedStatusRef.current.set(activeQuestion.id, "incorrect");
        setCheckedStatusVersion((v) => v + 1);

        playMissCue();
        hapticError();
        setAnswerFeedback({
          questionId: activeQuestion.id,
          kind: "incorrect",
          message:
            objectiveScore > 0
              ? "Almost — pick a different option to update your answer, or continue."
              : "Not quite — pick a different option to change your answer, or continue.",
          lastSubmittedAnswer: submittedAnswer,
        });
      }
    } finally {
      checkingRef.current = false;
      setIsCheckingAnswer(false);
    }
  };

  const canSubmit =
    questions.length > 0 &&
    questions.every((question) =>
      isAnswered(question, answersRef.current[question.id])
    );

  const handleSubmit = async () => {
    if (!nodeId || !canSubmit || isSubmitting) return;
    cancelAutoAdvance();
    try {
      const result = await onSubmit(
        nodeId,
        { ...answersRef.current },
        questionLanguages
      );
      setScore(result.score);
      setGradingResults(result.results);
      setGradingAnswers({ ...answersRef.current });
      dirtyRef.current = false;
      setAnswerFeedback(null);
      setIsJumpPopoverOpen(false);
      setIsQuizMoreOpen(false);
      setIsFinalizingRewards(true);
      setIsComplete(true);
      try {
        await finalizeCompletionRewards(result);
      } finally {
        setIsFinalizingRewards(false);
      }
      onToast(
        result.passed
          ? "Quiz passed. Progress updated."
          : "Quiz submitted. Review the feedback and try again."
      );
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    }
  };

  const handleNextOrSubmit = () => {
    if (isComplete || isSubmitting) return;
    if (currentIndex < questions.length - 1) {
      navigateToQuestion(currentIndex + 1);
      return;
    }
    if (canSubmit) {
      void handleSubmit();
      return;
    }
    const firstUnanswered = questions.findIndex(
      (q) => !isAnswered(q, answersRef.current[q.id])
    );
    if (firstUnanswered >= 0) {
      navigateToQuestion(firstUnanswered);
    }
  };

  const handleNextOrSubmitRef = useRef(handleNextOrSubmit);
  handleNextOrSubmitRef.current = handleNextOrSubmit;

  useEffect(() => {
    if (
      isComplete ||
      !answerFeedback ||
      answerFeedback.kind !== "correct" ||
      !isQuizAutoAdvanceEnabled()
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      handleNextOrSubmitRef.current();
    }, 800);
    autoAdvanceTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (autoAdvanceTimerRef.current === timer) {
        autoAdvanceTimerRef.current = null;
      }
    };
  }, [answerFeedback, isComplete]);

  const handleRetake = async () => {
    if (!nodeId) return;
    cancelAutoAdvance();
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
      setIsJumpPopoverOpen(false);
      setIsQuizMoreOpen(false);
      setIsFinalizingRewards(false);
      checkingRef.current = false;
      setIsCheckingAnswer(false);
      setSessionXpGained(0);
      setSessionInkGained(0);
      setBonusLines([]);
      setComboCount(0);
      setCompletedQuestTitles([]);
      setPayoffSnapshot(null);
      setAnswerFeedback(null);
      awardedQuestionXpRef.current.clear();
      awardedComboMilestonesRef.current.clear();
      xpAwardInFlightRef.current.clear();
      checkedStatusRef.current.clear();
      setCheckedStatusVersion((v) => v + 1);
      completionAwardedRef.current = false;
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    }
  };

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
  const isObjectiveActive = isObjectiveQuestionType(activeQuestion?.type);
  const hasFeedbackForActive = Boolean(
    activeQuestion && answerFeedback?.questionId === activeQuestion.id
  );
  const activeCheckedStatus = useMemo(() => {
    void checkedStatusVersion;
    return activeQuestion
      ? checkedStatusRef.current.get(activeQuestion.id) ?? null
      : null;
  }, [activeQuestion, checkedStatusVersion]);

  const canCheckActive = Boolean(
    isObjectiveActive &&
      activeAnswered &&
      !hasFeedbackForActive &&
      activeCheckedStatus === null
  );
  const isLastItem = currentIndex >= questions.length - 1;
  const hasQuestionNavigation = questions.length > 1;

  useEffect(() => {
    if (activeItemTypeScroll(activeQuestion?.type) && activeQuestion) {
      scrollWithinContainer(
        document.getElementById(`quiz-question-${activeQuestion.id}`),
        { block: "nearest", behavior: "smooth" }
      );
    }
  }, [activeQuestion?.id, activeQuestion?.type]);

  useEffect(() => {
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (isJumpPopoverOpen) {
        event.preventDefault();
        event.stopPropagation();
        setIsJumpPopoverOpen(false);
        return;
      }
      if (isQuizMoreOpen) {
        event.preventDefault();
        event.stopPropagation();
        setIsQuizMoreOpen(false);
        return;
      }
      if (
        document.querySelector(
          '[aria-modal="true"], [data-confirm-delete], [data-exit-confirmation]'
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      cancelAutoAdvance();
      onClose();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [cancelAutoAdvance, isJumpPopoverOpen, isQuizMoreOpen, onClose]);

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
      cancelAutoAdvance();
      stopSpeaking();
      stopDictationRef.current?.();
    };
  }, [cancelAutoAdvance]);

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
    if (isLoading || isConfiguring || isComplete) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (
      target &&
      (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.isContentEditable)
    ) {
      return;
    }
    if (
      event.key === "Enter" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey &&
      !event.repeat &&
      activeQuestion &&
      !(target && ["BUTTON", "A", "SUMMARY"].includes(target.tagName))
    ) {
      event.preventDefault();
      if (canCheckActive && !isCheckingAnswer) {
        void checkActiveQuestion();
      } else {
        handleNextOrSubmit();
      }
      return;
    }
    if (
      activeQuestion &&
      isChoiceQuestion(activeQuestion.type) &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      activeQuestion.options
    ) {
      const digitMatch = /^[1-4]$/.test(event.key)
        ? Number(event.key) - 1
        : -1;
      const letterMatch =
        activeQuestion.type !== "true_false" && /^[a-d]$/i.test(event.key)
          ? event.key.toLowerCase().charCodeAt(0) - 97
          : -1;
      const optionIndex = digitMatch >= 0 ? digitMatch : letterMatch;
      if (optionIndex >= 0 && optionIndex < activeQuestion.options.length) {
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

  const toggleMoreMenu = () => {
    if (isQuizMoreOpen) {
      setIsQuizMoreOpen(false);
      return;
    }
    setMoreAnchor(moreButtonRef.current?.getBoundingClientRect() ?? null);
    setIsQuizMoreOpen(true);
  };

  const toggleJumpPopover = () => {
    if (isJumpPopoverOpen) {
      setIsJumpPopoverOpen(false);
      return;
    }
    setJumpAnchor(jumpButtonRef.current?.getBoundingClientRect() ?? null);
    setIsJumpPopoverOpen(true);
  };

  const nextActionLabel = !isLastItem
    ? "Next"
    : canSubmit
      ? "Submit quiz"
      : "Next unanswered";

  const activeFormatLabel =
    FORMATS.find((format) => format.id === activeQuestion?.type)?.label ??
    "Question";

  return (
    <div
      data-theme={theme}
      onKeyDown={handleArenaKeyDown}
      className="quiz-arena-shell fixed inset-0 z-[var(--z-drawer)] flex min-w-0 flex-col bg-canvas text-ink-1"
    >
      {/* Clean 4-zone header: Exit · Title · Combo/XP · Actions menu */}
      <header className="quiz-arena-header relative z-10 flex min-h-14 items-center gap-2 border-b border-hairline bg-canvas px-3 shell:gap-3.5 shell:px-5">
        {!isLoading && !isConfiguring && !isComplete && questions.length > 0 && (
          <ProgressBar
            value={answeredCount}
            max={questions.length}
            size="md"
            ariaLabel="Quiz progress"
            className="pointer-events-none absolute inset-x-0 top-0 rounded-none"
          />
        )}

        <button
          type="button"
          onClick={() => {
            cancelAutoAdvance();
            onClose();
          }}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-control border border-hairline bg-transparent px-2.5 py-1.5 text-[12px] font-medium text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1"
          aria-label="Exit to lesson"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} />
          <span className="quiz-compact-label">Exit</span>
          <span className="quiz-full-label">Exit to lesson</span>
        </button>

        <div className="min-w-0 flex-1">
          <h1 className="truncate font-serif text-[17px] font-medium leading-tight tracking-[-0.015em] text-ink-1">
            {lessonTitle}
          </h1>
        </div>

        {!isLoading &&
          !isConfiguring &&
          !isComplete &&
          !calmMode &&
          (comboCount >= 2 || sessionXpGained > 0) && (
            <div
              className="hidden shrink-0 items-center gap-2 shell:flex"
              aria-live="polite"
            >
              {comboCount >= 2 && (
                <span className="inline-flex items-center gap-1 rounded-pill bg-[var(--color-streak-soft)] px-2 py-0.5 font-mono text-[11.5px] font-semibold tabular-nums text-streak">
                  <Flame
                    className="h-3.5 w-3.5 shrink-0 text-streak"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  {getFlowLabel(comboCount) ?? `×${comboCount}`}
                </span>
              )}
              {sessionXpGained > 0 && (
                <span className="inline-flex items-center gap-1 font-mono text-[12px] font-medium tabular-nums text-accent">
                  <Zap
                    className="h-3.5 w-3.5 shrink-0"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  +{sessionXpGained} XP
                </span>
              )}
            </div>
          )}

        {!isLoading && !isConfiguring && !isComplete && sprint.active && (
          <button
            type="button"
            onClick={() => (sprint.running ? sprint.pause() : sprint.resume())}
            aria-label={
              sprint.running
                ? `Pause focus sprint (${sprint.formattedRemaining})`
                : `Resume focus sprint (${sprint.formattedRemaining})`
            }
            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-control border border-accent/40 bg-accent-soft px-2 font-mono text-[11.5px] font-medium tabular-nums text-accent transition hover:opacity-85"
          >
            {sprint.running ? (
              <Pause className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            ) : (
              <Play className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            )}
            {sprint.formattedRemaining}
          </button>
        )}

        {!isConfiguring && questions.length > 0 && (
          <button
            ref={moreButtonRef}
            type="button"
            onClick={toggleMoreMenu}
            disabled={isLoading || isSubmitting}
            aria-haspopup="menu"
            aria-expanded={isQuizMoreOpen}
            aria-label="Quiz actions"
            title="Quiz actions"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-hairline text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:cursor-not-allowed disabled:opacity-50 shell:h-9 shell:w-9"
          >
            <MoreHorizontal
              className="h-4 w-4"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          </button>
        )}
      </header>

      {/* Body */}
      {isLoading ? (
        <div className="flex flex-1 flex-col items-center justify-center p-4">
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
                  className="btn-tactile btn-tactile-secondary inline-flex min-h-9 items-center gap-1.5 rounded-control px-3 py-1.5 text-[12px] font-medium"
                >
                  <Square
                    className="h-3 w-3 fill-current"
                    strokeWidth={ICON_STROKE_WIDTH}
                  />
                  Stop
                </button>
              ) : undefined
            }
            className="w-full max-w-sm"
          />
        </div>
      ) : isConfiguring ? (
        <div className="flex min-h-0 min-w-0 flex-1 items-start justify-center overflow-y-auto p-4 sm:p-6 md:items-center md:p-8">
          <section className="quiz-config-card w-full max-w-2xl rounded-card border border-hairline bg-raised p-5 shadow-card sm:p-7">
            <div className="flex min-w-0 flex-wrap items-start gap-3 sm:flex-nowrap">
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-ink-3">Quiz setup</p>
                <h2 className="mt-1 font-serif text-[24px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1">
                  {isAppendingQuestions
                    ? "Add questions"
                    : "Check your understanding"}
                </h2>
                <p className="mt-1.5 text-[13px] leading-5 text-ink-2">
                  {isAppendingQuestions
                    ? "Choose how many questions to add. Your existing questions and answers stay saved."
                    : "Start with a balanced mix chosen for this lesson, or customize the formats."}
                </p>
              </div>
              {questions.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setIsAppendingQuestions(false);
                    onCancelConfiguration();
                  }}
                  className="btn-tactile btn-tactile-secondary min-h-9 rounded-control px-3 py-1.5 text-[12px] font-medium"
                >
                  Back to quiz
                </button>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="mt-5 flex items-center justify-between gap-3 rounded-control border border-[color-mix(in_srgb,var(--color-warning)_36%,transparent)] bg-[var(--color-warning-soft)] px-3.5 py-2.5 text-[12px]"
              >
                <p className="min-w-0 flex-1 break-words text-ink-1 [overflow-wrap:anywhere]">
                  {error}
                </p>
                <button
                  onClick={handleGenerate}
                  disabled={config.formats.length === 0}
                  className="btn-tactile btn-tactile-secondary shrink-0 rounded-control px-3 py-1.5 text-[12px] font-medium disabled:opacity-50"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Single unified session length selector */}
            <div className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-medium text-ink-1">
                  {isAppendingQuestions ? "Questions to add" : "Session length"}
                </p>
                <span className="font-mono text-[12px] tabular-nums text-ink-3">
                  {config.count} questions
                </span>
              </div>
              <div
                role="group"
                aria-label="Question count"
                className="mt-2 flex flex-wrap gap-1.5"
              >
                {SESSION_LENGTH_OPTIONS.map((option) => {
                  const isActive = config.count === option.count;
                  return (
                    <button
                      key={option.count}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() =>
                        setConfig((current) => ({
                          ...current,
                          count: option.count,
                        }))
                      }
                      className={`min-h-10 flex-1 basis-[calc(33%-0.375rem)] whitespace-nowrap rounded-control border px-3 py-2 text-[13px] font-medium transition sm:flex-initial sm:basis-auto ${
                        isActive
                          ? "border-accent bg-[color-mix(in_srgb,var(--color-accent-soft)_60%,var(--surface-raised))] text-ink-1"
                          : "border-hairline bg-canvas text-ink-2 hover:border-strong-line hover:bg-[var(--color-hover)] hover:text-ink-1"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 border-t border-hairline pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium text-ink-1">
                    {config.formatMode === "recommended"
                      ? "Recommended for this lesson"
                      : "Custom quiz"}
                  </p>
                  <p className="mt-0.5 text-[12px] leading-5 text-ink-2">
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
                  className="btn-tactile btn-tactile-secondary rounded-control px-3 py-1.5 text-[12px] font-medium"
                >
                  {isCustomizeOpen ? "Done" : "Customize"}
                </button>
              </div>

              {isCustomizeOpen && (
                <div
                  id="quiz-customization"
                  className="mt-5 space-y-5 border-t border-hairline pt-5"
                >
                  <fieldset>
                    <legend className="text-[13px] font-medium text-ink-1">
                      Question styles
                    </legend>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="mt-1 text-[12px] text-ink-3">
                          Choose a mix. Diagram tasks use a drawing canvas;
                          other formats can include diagrams to interpret.
                        </p>
                        {preferredQuizBlueprint.diagramFocus && (
                          <p className="mt-1 text-[12px] text-ink-3">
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
                          className="btn-tactile btn-tactile-secondary rounded-control px-2.5 py-1 text-[12px] font-medium"
                        >
                          Use recommendations
                        </button>
                      )}
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {FORMATS.map((format) => {
                        const selected = config.formats.includes(format.id);
                        const limitReached =
                          !selected && config.formats.length >= config.count;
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
                            className={`flex min-h-12 items-center gap-3 rounded-control border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                              selected
                                ? "border-accent bg-[color-mix(in_srgb,var(--color-accent-soft)_55%,var(--surface-raised))]"
                                : "border-hairline bg-canvas hover:bg-[var(--color-hover)]"
                            }`}
                          >
                            <span
                              className={`grid h-4 w-4 shrink-0 place-items-center rounded-xs border ${
                                selected
                                  ? "border-accent bg-accent-btn text-accent-fg"
                                  : "border-strong-line bg-raised"
                              }`}
                            >
                              {selected && (
                                <Check
                                  className="h-3 w-3"
                                  strokeWidth={ICON_STROKE_WIDTH}
                                />
                              )}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-[13px] font-medium text-ink-1">
                                {format.label}
                              </span>
                              <span className="mt-0.5 block text-[11px] text-ink-3">
                                {format.detail}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                  <div className="grid gap-5 sm:grid-cols-2">
                    {config.formats.includes("coding") && (
                      <label className="block text-[13px] font-medium text-ink-1">
                        Coding language
                        <select
                          value={config.language}
                          onChange={(event) =>
                            setConfig({
                              ...config,
                              language: event.target.value as QuizLanguage,
                            })
                          }
                          className="mt-2 w-full min-w-0 max-w-full rounded-control border border-hairline bg-canvas px-3 py-2 text-[13px] text-ink-1 outline-none focus:border-strong-line"
                        >
                          {LANGUAGES.map((language) => (
                            <option key={language.id} value={language.id}>
                              {language.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="block text-[13px] font-medium text-ink-1">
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
                        className="mt-2 w-full min-w-0 max-w-full rounded-control border border-hairline bg-canvas px-3 py-2 text-[13px] text-ink-1 outline-none focus:border-strong-line"
                      >
                        <option value="easy">Easy</option>
                        <option value="medium">Medium</option>
                        <option value="hard">Hard</option>
                        <option value="progressive">Mixed: easy to hard</option>
                        <option value="balanced">Mixed: balanced</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
              <p className="text-[12px] text-ink-3">
                Quiz settings are saved on this device.
              </p>
              <button
                onClick={handleGenerate}
                disabled={!nodeId || config.formats.length === 0}
                className="btn-tactile btn-tactile-primary inline-flex min-h-11 items-center gap-2 rounded-control px-4 py-2 text-[13px] font-medium disabled:opacity-50 shell:min-h-9"
              >
                <Play className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} />
                {isAppendingQuestions
                  ? `Add ${config.count} questions`
                  : "Start quiz"}
              </button>
            </div>
          </section>
        </div>
      ) : questions.length === 0 ? (
        <div className="m-auto max-w-md rounded-card border border-hairline bg-raised p-6 text-center shadow-card">
          <p className="font-serif text-[20px] font-medium text-ink-1">
            No quiz questions available
          </p>
          {error && (
            <p role="alert" className="mt-2 text-[12px] text-warning">
              {error}
            </p>
          )}
          <button
            onClick={() => nodeId && onConfigure(nodeId)}
            className="btn-tactile btn-tactile-primary mt-4 min-h-10 rounded-control px-4 py-2 text-[13px] font-medium"
          >
            Configure quiz
          </button>
        </div>
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="mx-4 mt-3 rounded-control border border-[color-mix(in_srgb,var(--color-warning)_36%,transparent)] bg-[var(--color-warning-soft)] px-3 py-2 text-[12px] text-ink-1 sm:mx-5"
            >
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
                isLoadingPayoff={isFinalizingRewards}
                payoff={
                  payoffSnapshot
                    ? {
                        xpGained: sessionXpGained,
                        accuracyPercent: Math.round(score * 100),
                        dailyXp: payoffSnapshot.dailyXp,
                        dailyGoal: payoffSnapshot.dailyGoal,
                        completedQuestTitles,
                        streakCount: payoffSnapshot.streakCount,
                        streakFreezeEarned: payoffSnapshot.streakFreezeEarned,
                        previousDailyXp: payoffSnapshot.previousDailyXp,
                        scholarRank: payoffSnapshot.scholarRank,
                        inkEarned: sessionInkGained || payoffSnapshot.inkEarned,
                        bonusLines:
                          bonusLines.length > 0
                            ? bonusLines
                            : payoffSnapshot.bonusLines,
                      }
                    : undefined
                }
                wasMasteredOrDue={wasMasteredOrDue}
                onRetake={() => void handleRetake()}
                onDrillWeakConcepts={() => {
                  if (nodeId) onConfigure(nodeId);
                  else void handleRetake();
                }}
                onNextConcept={onNextConcept}
              />
            ) : activeQuestion && isSingleColumnQuestion(activeQuestion.type) ? (
              /* Single-column focal card for choice, fill_blank, matching, ordering */
              <section className="min-w-0 flex-1 overflow-y-auto bg-canvas px-4 py-6 sm:px-6 sm:py-9">
                <article
                  id={`quiz-question-${activeQuestion.id}`}
                  key={activeQuestion.id}
                  className="mx-auto max-w-2xl rounded-card border border-hairline bg-raised p-5 shadow-card sm:p-7"
                >
                  {/* Compact eyebrow row */}
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
                    <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-3">
                      <span className="font-mono font-medium tabular-nums text-ink-2">
                        Q{currentIndex + 1}
                      </span>
                      <span className="text-ink-4" aria-hidden="true">·</span>
                      <span>{activeFormatLabel}</span>
                      <span className="text-ink-4" aria-hidden="true">·</span>
                      <span>
                        {(activeQuestion.difficulty ?? "medium").replace(
                          /^\w/,
                          (letter) => letter.toUpperCase()
                        )}
                      </span>
                      {activeCheckedStatus === "incorrect" && (
                        <>
                          <span className="text-ink-4" aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-danger">
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-danger"
                            />
                            Needs retry
                          </span>
                        </>
                      )}
                      {activeCheckedStatus === "correct" && (
                        <>
                          <span className="text-ink-4" aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-success">
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-success"
                            />
                            Correct
                          </span>
                        </>
                      )}
                    </div>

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
                        className={`inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-[12px] font-medium transition ${
                          speakingQuestionId === activeQuestion.id
                            ? "bg-accent-soft text-accent"
                            : "text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
                        }`}
                      >
                        {speakingQuestionId === activeQuestion.id ? (
                          <VolumeX
                            className="h-3.5 w-3.5"
                            strokeWidth={ICON_STROKE_WIDTH}
                          />
                        ) : (
                          <Volume2
                            className="h-3.5 w-3.5"
                            strokeWidth={ICON_STROKE_WIDTH}
                          />
                        )}
                        {speakingQuestionId === activeQuestion.id
                          ? "Stop"
                          : "Listen"}
                      </button>
                    )}
                  </div>

                  {speechNotice && (
                    <p className="mb-3 text-[12px] text-warning">{speechNotice}</p>
                  )}

                  {activeQuestion.diagram && (
                    <RichContent className="prose mb-4 max-w-none">
                      {`\`\`\`mermaid\n${activeQuestion.diagram}\n\`\`\``}
                    </RichContent>
                  )}

                  {/* Primary focal prompt */}
                  <RichContent className="prose max-w-none break-words text-[16px] leading-[1.65] text-ink-1 sm:text-[17px] [overflow-wrap:anywhere]">
                    {activeQuestion.prompt}
                  </RichContent>

                  {/* Answer area */}
                  <SingleColumnAnswer
                    question={activeQuestion}
                    answer={answersRef.current[activeQuestion.id]}
                    feedbackForQuestion={
                      answerFeedback?.questionId === activeQuestion.id
                        ? answerFeedback
                        : null
                    }
                    checkedStatus={activeCheckedStatus}
                    disabled={isComplete || isSubmitting}
                    onUpdateAnswer={(next) =>
                      updateAnswer(activeQuestion.id, next)
                    }
                  />
                </article>
              </section>
            ) : (
              /* Dedicated split-pane for workspace formats: open_ended, coding, diagram */
              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:flex-row">
                <section
                  id="quiz-question-details"
                  aria-label="Question details"
                  aria-hidden={!isQuestionPromptOpen}
                  inert={!isQuestionPromptOpen}
                  className={`min-h-0 min-w-0 shrink-0 overflow-y-auto overscroll-contain border-b border-hairline bg-canvas select-text transition-[flex-basis,opacity,transform,padding] duration-300 ease-out motion-reduce:transition-none lg:border-b-0 lg:border-r ${
                    isQuestionPromptOpen
                      ? "basis-[40%] translate-x-0 p-5 opacity-100 lg:basis-[40%] lg:p-7"
                      : "pointer-events-none basis-0 -translate-x-3 border-transparent p-0 opacity-0"
                  }`}
                >
                  {activeQuestion && (
                    <div className="mx-auto min-w-0 max-w-2xl">
                      <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-hairline pb-3 text-[12px] text-ink-3">
                        <span className="grid h-6 w-6 place-items-center rounded-xs border border-hairline bg-well text-ink-2">
                          {activeQuestion.type === "coding" ? (
                            <Code2
                              className="h-3.5 w-3.5"
                              strokeWidth={ICON_STROKE_WIDTH}
                            />
                          ) : (
                            <FileText
                              className="h-3.5 w-3.5"
                              strokeWidth={ICON_STROKE_WIDTH}
                            />
                          )}
                        </span>
                        <span className="font-mono font-medium tabular-nums text-ink-2">
                          Q{currentIndex + 1}
                        </span>
                        <span className="text-ink-4" aria-hidden="true">·</span>
                        <span className="text-ink-2">{activeFormatLabel}</span>
                        <span className="text-ink-4" aria-hidden="true">·</span>
                        <span>
                          {(activeQuestion.difficulty ?? "medium").replace(
                            /^\w/,
                            (letter) => letter.toUpperCase()
                          )}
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
                            className={`ml-auto inline-flex items-center gap-1 rounded-control px-2 py-1 text-[12px] font-medium transition ${
                              speakingQuestionId === activeQuestion.id
                                ? "bg-accent-soft text-accent"
                                : "text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
                            }`}
                          >
                            {speakingQuestionId === activeQuestion.id ? (
                              <VolumeX
                                className="h-3.5 w-3.5"
                                strokeWidth={ICON_STROKE_WIDTH}
                              />
                            ) : (
                              <Volume2
                                className="h-3.5 w-3.5"
                                strokeWidth={ICON_STROKE_WIDTH}
                              />
                            )}
                            {speakingQuestionId === activeQuestion.id
                              ? "Stop"
                              : "Listen"}
                          </button>
                        )}
                      </div>

                      {activeQuestion.diagram && (
                        <RichContent className="prose mb-4 max-w-none">
                          {`\`\`\`mermaid\n${activeQuestion.diagram}\n\`\`\``}
                        </RichContent>
                      )}
                      <RichContent className="prose max-w-none text-[16px] leading-[1.65] text-ink-1">
                        {activeQuestion.prompt}
                      </RichContent>

                      {activeQuestion.testCases && (
                        <div className="mt-6 border-t border-hairline pt-4">
                          <h3 className="text-[13px] font-medium text-ink-1">
                            Sample cases
                          </h3>
                          <ol className="mt-2 list-inside list-decimal space-y-1.5 text-[13px] leading-5 text-ink-2">
                            {activeQuestion.testCases.map((testCase, index) => (
                              <li key={`${activeQuestion.id}-${index}`}>
                                <RichContent inline>{testCase}</RichContent>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}
                      {activeQuestion.rubric && (
                        <div className="mt-5 border-t border-hairline pt-4">
                          <h3 className="text-[13px] font-medium text-ink-1">
                            What we’re looking for
                          </h3>
                          <RichContent className="prose mt-1.5 max-w-none text-[13px] text-ink-2">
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
                  className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-canvas p-4 lg:p-6"
                >
                  {activeQuestion && (
                    <div
                      className={`mx-auto flex min-h-0 w-full flex-1 flex-col rounded-card border border-hairline bg-raised p-4 shadow-card sm:p-5 ${
                        activeQuestion.type === "diagram" ? "max-w-none" : "max-w-2xl"
                      }`}
                    >
                      {showStandaloneQuestionToggle && (
                        <div className="mb-2 flex items-center justify-between gap-2 border-b border-hairline pb-2">
                          <span className="text-[13px] font-medium text-ink-1">
                            {activeQuestion.type === "coding"
                              ? "Solution editor"
                              : "Your response"}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {activeQuestion.type === "open_ended" && (
                              <button
                                type="button"
                                disabled={isComplete || isSubmitting}
                                onClick={() =>
                                  toggleDictateAnswer(activeQuestion.id)
                                }
                                aria-pressed={isListeningAnswer}
                                aria-label={
                                  isListeningAnswer
                                    ? "Stop voice dictation"
                                    : "Speak your response"
                                }
                                className={`inline-flex items-center gap-1.5 rounded-control border px-2.5 py-1 text-[12px] font-medium transition disabled:opacity-50 ${
                                  isListeningAnswer
                                    ? "border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] text-danger hover:brightness-95"
                                    : "border-hairline bg-canvas text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                                }`}
                              >
                                {isListeningAnswer ? (
                                  <MicOff
                                    className="h-3.5 w-3.5"
                                    strokeWidth={ICON_STROKE_WIDTH}
                                  />
                                ) : (
                                  <Mic
                                    className="h-3.5 w-3.5"
                                    strokeWidth={ICON_STROKE_WIDTH}
                                  />
                                )}
                                {isListeningAnswer ? "Listening…" : "Speak"}
                              </button>
                            )}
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
                              className="grid h-8 w-8 place-items-center rounded-control text-ink-3 transition hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
                            >
                              {isQuestionPromptOpen ? (
                                <Maximize2
                                  className="h-4 w-4"
                                  strokeWidth={ICON_STROKE_WIDTH}
                                  aria-hidden="true"
                                />
                              ) : (
                                <Minimize2
                                  className="h-4 w-4"
                                  strokeWidth={ICON_STROKE_WIDTH}
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {activeQuestion.type === "diagram" ? (
                        <div className="flex min-h-0 flex-1 flex-col">
                          <Suspense
                            fallback={
                              <div className="min-h-[320px] flex-1 animate-pulse rounded-control bg-well" />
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
                      ) : activeQuestion.type === "open_ended" ? (
                        <div className="flex min-h-0 flex-1 flex-col">
                          {speechNotice && (
                            <p className="mb-2 text-[12px] text-warning">
                              {speechNotice}
                            </p>
                          )}
                          <textarea
                            value={
                              (answersRef.current[activeQuestion.id] as string) ??
                              ""
                            }
                            disabled={isComplete || isSubmitting}
                            onChange={(event) =>
                              updateAnswer(activeQuestion.id, event.target.value)
                            }
                            placeholder="Explain your reasoning clearly…"
                            className="min-h-60 w-full min-w-0 max-w-full flex-1 resize-none rounded-control border border-hairline bg-canvas p-4 text-[14px] leading-6 text-ink-1 outline-none focus:border-[var(--color-accent)]"
                          />
                          <p className="mt-2 text-right font-mono text-[11px] tabular-nums text-ink-3">
                            {((answersRef.current[activeQuestion.id] as string) ?? "")
                              .trim()
                              .split(/\s+/)
                              .filter(Boolean).length}{" "}
                            words ·{" "}
                            {((answersRef.current[activeQuestion.id] as string) ?? "")
                              .length}{" "}
                            chars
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
                        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-control border border-hairline bg-canvas">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-3 py-2">
                            <label className="flex min-w-0 flex-1 items-center gap-2 text-[12px] font-medium text-ink-3">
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
                                className="min-w-0 max-w-full flex-1 rounded-control border border-hairline bg-raised px-2 py-1 text-[12px] text-ink-1 outline-none focus:border-strong-line sm:flex-initial"
                              >
                                {LANGUAGES.filter(
                                  (language) => language.id !== "auto"
                                ).map((language) => (
                                  <option key={language.id} value={language.id}>
                                    {language.label}
                                  </option>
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
                              className="inline-flex items-center gap-1 rounded-control px-2 py-1 text-[12px] font-medium text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:opacity-50"
                            >
                              <RotateCcw
                                className="h-3 w-3"
                                strokeWidth={ICON_STROKE_WIDTH}
                              />
                              Reset starter code
                            </button>
                          </div>
                          <div className="min-h-[280px] flex-1 overflow-hidden">
                            <Suspense
                              fallback={
                                <div className="p-5 text-[12px] text-ink-3">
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
          </main>

          {/* Non-covering feedback strip stacked directly above the footer */}
          {!isComplete && answerFeedback && activeQuestion && (
            <div
              role="status"
              aria-live="polite"
              className={`relative z-10 border-t border-hairline px-4 py-2.5 sm:px-6 ${
                answerFeedback.kind === "correct"
                  ? "bg-[var(--color-success-soft)]"
                  : "animate-answer-shake bg-[var(--color-danger-soft)]"
              }`}
            >
              <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${
                      answerFeedback.kind === "correct"
                        ? "bg-success text-accent-fg"
                        : "bg-danger text-[var(--color-danger-foreground)]"
                    }`}
                  >
                    {answerFeedback.kind === "correct" ? (
                      <Check className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} />
                    ) : (
                      <RotateCcw
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                    )}
                  </span>
                  <p className="min-w-0 text-[13px] font-medium leading-5 text-ink-1">
                    {answerFeedback.message}
                  </p>
                </div>
                {answerFeedback.kind === "incorrect" && onAskTutorWhy && (
                  <button
                    type="button"
                    onClick={() => {
                      usedTutorRef.current = true;
                      onAskTutorWhy({
                        nodeId,
                        question: activeQuestion,
                        userAnswer: answerFeedback.lastSubmittedAnswer,
                      });
                    }}
                    className="btn-tactile btn-tactile-secondary inline-flex min-h-8 shrink-0 items-center gap-1 rounded-control px-2.5 py-1 text-[12px] font-medium"
                  >
                    Ask Tutor why
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Always-visible, non-mutating footer navigation */}
          {!isComplete && (
            <footer className="relative z-20 border-t border-hairline bg-canvas px-2 py-2 pb-2 shell:px-5 shell:py-2.5 shell:pb-[calc(0.625rem+env(safe-area-inset-bottom))]">
              <div className="mx-auto flex w-full max-w-full items-center justify-between gap-1 rounded-card border border-hairline bg-raised p-1 shadow-card shell:w-fit">
                <button
                  type="button"
                  disabled={currentIndex <= 0 || isSubmitting}
                  onClick={() => navigateToQuestion(currentIndex - 1)}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-control px-2 text-[13px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-ink-2 shell:min-h-9 shell:min-w-0 shell:px-3"
                  aria-label="Previous question"
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} />
                  <span className="hidden shell:inline">Previous</span>
                </button>

                <span aria-hidden="true" className="h-5 w-px shrink-0 bg-hairline" />

                <button
                  ref={jumpButtonRef}
                  type="button"
                  disabled={!hasQuestionNavigation}
                  onClick={toggleJumpPopover}
                  aria-expanded={isJumpPopoverOpen}
                  aria-haspopup="dialog"
                  aria-label={`Jump to question (${currentIndex + 1} of ${questions.length}, ${answeredCount} answered)`}
                  className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-control px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-default disabled:hover:bg-transparent sm:px-3"
                >
                  {questions.length <= 12 && (
                    <span
                      aria-hidden="true"
                      className="hidden items-center gap-1 shell:inline-flex"
                    >
                      {questions.map((question, index) => {
                        const isCurrent = index === currentIndex;
                        const answeredForItem = isAnswered(
                          question,
                          answersRef.current[question.id]
                        );
                        void checkedStatusVersion;
                        const checked =
                          checkedStatusRef.current.get(question.id) ?? null;
                        return (
                          <span
                            key={question.id}
                            className={`h-1.5 rounded-full transition-all duration-150 ${
                              isCurrent
                                ? "w-3.5 bg-accent"
                                : checked === "incorrect"
                                  ? "w-1.5 bg-danger"
                                  : checked === "correct" || answeredForItem
                                    ? "w-1.5 bg-success"
                                    : "w-1.5 bg-[var(--border-strong)]"
                            }`}
                          />
                        );
                      })}
                    </span>
                  )}
                  <span className="font-mono text-[12px] font-medium tabular-nums text-ink-1">
                    {currentIndex + 1}/{questions.length}
                  </span>
                  {hasQuestionNavigation && (
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-ink-3 transition-transform duration-150 ${
                        isJumpPopoverOpen ? "rotate-180" : ""
                      }`}
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  )}
                </button>

                <span aria-hidden="true" className="h-5 w-px shrink-0 bg-hairline" />

                <div className="flex shrink-0 items-center gap-1">
                  {canCheckActive && (
                    <button
                      type="button"
                      disabled={isCheckingAnswer || isSubmitting}
                      onClick={() => void checkActiveQuestion()}
                      className="inline-flex min-h-9 items-center gap-1 rounded-control bg-accent-soft px-3 text-[13px] font-medium text-accent transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-40"
                    >
                      {isCheckingAnswer ? (
                        <span className="h-3.5 w-3.5 animate-spin rounded-full border border-current border-t-transparent" />
                      ) : (
                        <Check
                          className="h-3.5 w-3.5"
                          strokeWidth={ICON_STROKE_WIDTH}
                        />
                      )}
                      <span>{isCheckingAnswer ? "Checking…" : "Check"}</span>
                    </button>
                  )}

                  {canSubmit && !isLastItem && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleSubmit()}
                      className="hidden min-h-9 items-center gap-1 rounded-control px-2.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-40 shell:inline-flex"
                    >
                      <Check
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                      <span>Submit</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleNextOrSubmit}
                    className="btn-tactile btn-tactile-primary inline-flex min-h-9 items-center gap-1 rounded-control px-3.5 text-[13px] font-medium disabled:opacity-40"
                  >
                    {isSubmitting && isLastItem && canSubmit ? (
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border border-current border-t-transparent" />
                    ) : isLastItem && canSubmit ? (
                      <Check
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                    ) : null}
                    <span>{nextActionLabel}</span>
                    {!(isLastItem && canSubmit) && (
                      <ChevronRight
                        className="h-4 w-4"
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                    )}
                  </button>
                </div>
              </div>
            </footer>
          )}
        </>
      )}

      {/* Unified header actions menu */}
      <ScreenSpacePopover
        open={isQuizMoreOpen}
        anchorRect={moreAnchor}
        onClose={() => setIsQuizMoreOpen(false)}
        zIndex={POPOVER_Z_INDEX}
        width={220}
        role="menu"
        excludeRefs={[moreButtonRef]}
        className="rounded-card border border-hairline bg-overlay p-1.5 shadow-overlay"
      >
        <div className="px-2 pb-1.5 pt-1">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3">
            <Timer
              className="h-3 w-3"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
            Focus sprint
          </div>
          {sprint.active ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (sprint.running) sprint.pause();
                else sprint.resume();
                setIsQuizMoreOpen(false);
              }}
              className="flex min-h-9 w-full items-center justify-between rounded-control bg-accent-soft px-2.5 py-1.5 text-[12px] font-medium text-accent hover:opacity-85"
            >
              <span>{sprint.running ? "Pause timer" : "Resume timer"}</span>
              <span className="font-mono tabular-nums">
                {sprint.formattedRemaining}
              </span>
            </button>
          ) : (
            <div className="flex gap-1">
              {SPRINT_PRESETS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    sprint.start(minutes, {
                      workspaceId: undefined,
                      nodeId: nodeId ?? undefined,
                      label: lessonTitle,
                    });
                    setIsQuizMoreOpen(false);
                  }}
                  className="min-h-8 flex-1 rounded-control border border-hairline bg-canvas text-[12px] font-medium tabular-nums text-ink-1 transition hover:bg-[var(--color-hover)]"
                >
                  {minutes}m
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="my-1 border-t border-hairline" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setIsQuizMoreOpen(false);
            void handleStartAppending();
          }}
          disabled={isLoading || isSubmitting}
          className="flex min-h-10 w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-[13px] font-medium text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus
            className="h-4 w-4 shrink-0"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
          Add questions
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setIsQuizMoreOpen(false);
            setIsAppendingQuestions(false);
            if (nodeId) onConfigure(nodeId);
          }}
          disabled={isLoading || isSubmitting}
          className="flex min-h-10 w-full items-center gap-2 rounded-control px-2.5 py-2 text-left text-[13px] font-medium text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RotateCcw
            className="h-4 w-4 shrink-0"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
          Regenerate quiz
        </button>
      </ScreenSpacePopover>

      {/* Single unified question navigator popover */}
      <ScreenSpacePopover
        open={isJumpPopoverOpen && hasQuestionNavigation}
        anchorRect={jumpAnchor}
        onClose={() => setIsJumpPopoverOpen(false)}
        zIndex={POPOVER_Z_INDEX}
        width={260}
        role="dialog"
        excludeRefs={[jumpButtonRef]}
        className="rounded-card border border-hairline bg-overlay p-3 shadow-overlay"
      >
        <div className="mb-2.5 flex items-center justify-between text-[12px]">
          <span className="font-medium text-ink-1">Jump to question</span>
          <span className="font-mono tabular-nums text-ink-3">
            {answeredCount} / {questions.length} answered
          </span>
        </div>
        <div className="grid max-h-56 grid-cols-5 gap-1.5 overflow-y-auto p-0.5">
          {questions.map((question, index) => {
            const answeredForItem = isAnswered(
              question,
              answersRef.current[question.id]
            );
            void checkedStatusVersion;
            const checked = checkedStatusRef.current.get(question.id) ?? null;
            const isCurrent = currentIndex === index;
            return (
              <button
                key={question.id}
                type="button"
                aria-current={isCurrent ? "step" : undefined}
                aria-label={`Question ${index + 1}, ${
                  checked === "incorrect"
                    ? "needs retry"
                    : checked === "correct"
                      ? "correct"
                      : answeredForItem
                        ? "answered"
                        : "unanswered"
                }`}
                onClick={() => {
                  setIsJumpPopoverOpen(false);
                  navigateToQuestion(index);
                }}
                className={`relative grid h-11 w-full place-items-center rounded-control border font-mono text-[12px] font-medium tabular-nums transition shell:h-9 ${
                  isCurrent
                    ? "border-accent bg-accent-btn text-accent-fg"
                    : checked === "incorrect"
                      ? "border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] text-ink-1 hover:brightness-95"
                      : checked === "correct" || answeredForItem
                        ? "border-[color-mix(in_srgb,var(--color-success)_42%,transparent)] bg-[var(--color-success-soft)] text-ink-1 hover:brightness-95"
                        : "border-hairline bg-raised text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                }`}
              >
                {index + 1}
              </button>
            );
          })}
        </div>
      </ScreenSpacePopover>
    </div>
  );
}

function activeItemTypeScroll(type: QuizQuestionType | undefined): boolean {
  return type === "mcq";
}

function SingleColumnAnswer({
  question,
  answer,
  feedbackForQuestion,
  checkedStatus,
  disabled,
  onUpdateAnswer,
}: {
  question: QuizQuestion;
  answer: QuizAnswer | undefined;
  feedbackForQuestion: {
    questionId: string;
    kind: "correct" | "incorrect";
    message: string;
    lastSubmittedAnswer: QuizAnswer | undefined;
  } | null;
  checkedStatus: "correct" | "incorrect" | null;
  disabled: boolean;
  onUpdateAnswer: (next: QuizAnswer) => void;
}) {
  const selectedOptions = Array.isArray(answer) ? answer : [];

  if (question.type === "fill_blank") {
    return (
      <div className="mt-5">
        <label className="mb-1.5 block text-[12px] font-medium text-ink-2">
          Your answer
        </label>
        <input
          type="text"
          value={typeof answer === "string" ? answer : ""}
          disabled={disabled}
          onChange={(event) => onUpdateAnswer(event.target.value)}
          placeholder="Type your answer…"
          className="min-h-12 w-full min-w-0 max-w-full rounded-control border border-hairline bg-canvas px-4 text-[14px] text-ink-1 outline-none transition-colors focus:border-[var(--color-accent)]"
        />
      </div>
    );
  }

  if (question.type === "matching") {
    return (
      <div className="mt-5 space-y-2">
        {(question.matchingPairs ?? []).map((pair, pairIndex) => (
          <label
            key={`${question.id}-match-${pairIndex}`}
            className="grid min-w-0 items-center gap-2 rounded-control border border-hairline bg-canvas p-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
          >
            <span className="min-w-0 break-words text-[14px] font-medium text-ink-1 [overflow-wrap:anywhere]">
              {pair.prompt}
            </span>
            <span className="hidden text-ink-3 sm:block" aria-hidden="true">
              →
            </span>
            <select
              aria-label={`Match for ${pair.prompt}`}
              value={selectedOptions[pairIndex] ?? ""}
              disabled={disabled}
              onChange={(event) => {
                const next = Array.from(
                  { length: question.matchingPairs?.length ?? 0 },
                  (_, index) => selectedOptions[index] ?? -1
                );
                next[pairIndex] = Number(event.target.value);
                onUpdateAnswer(next);
              }}
              className="min-h-11 w-full min-w-0 max-w-full rounded-control border border-hairline bg-raised px-3 text-[13px] text-ink-1 outline-none focus:border-strong-line shell:min-h-9"
            >
              <option value="">Choose a match…</option>
              {(question.matchingOptions ?? []).map((option, optionIndex) => (
                <option
                  key={`${question.id}-match-option-${optionIndex}`}
                  value={optionIndex}
                  disabled={selectedOptions.some(
                    (selected, selectedIndex) =>
                      selectedIndex !== pairIndex && selected === optionIndex
                  )}
                >
                  {option}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    );
  }

  if (question.type === "ordering") {
    const sequence = Array.isArray(answer)
      ? answer
      : (question.orderItems ?? []).map((_, index) => index);
    return (
      <ol className="mt-5 space-y-2">
        {sequence.map((itemIndex, position) => (
          <li
            key={`${question.id}-order-${itemIndex}`}
            className="flex min-w-0 items-center gap-3 rounded-control border border-hairline bg-canvas p-3"
          >
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-xs border border-hairline bg-well font-mono text-[11px] font-medium tabular-nums text-ink-3">
              {position + 1}
            </span>
            <span className="min-w-0 flex-1 text-[14px] text-ink-1">
              {question.orderItems?.[itemIndex]}
            </span>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                aria-label={`Move step ${position + 1} up`}
                disabled={position === 0 || disabled}
                onClick={() => {
                  const next = [...sequence];
                  [next[position - 1], next[position]] = [
                    next[position],
                    next[position - 1],
                  ];
                  onUpdateAnswer(next);
                }}
                className="grid h-11 w-11 place-items-center rounded-control border border-hairline bg-raised text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:opacity-40 shell:h-8 shell:w-8"
              >
                <ArrowUp className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} />
              </button>
              <button
                type="button"
                aria-label={`Move step ${position + 1} down`}
                disabled={position === sequence.length - 1 || disabled}
                onClick={() => {
                  const next = [...sequence];
                  [next[position], next[position + 1]] = [
                    next[position + 1],
                    next[position],
                  ];
                  onUpdateAnswer(next);
                }}
                className="grid h-11 w-11 place-items-center rounded-control border border-hairline bg-raised text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:opacity-40 shell:h-8 shell:w-8"
              >
                <ArrowDown
                  className="h-3.5 w-3.5"
                  strokeWidth={ICON_STROKE_WIDTH}
                />
              </button>
            </div>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <div className="mt-5 space-y-2">
      {(question.options ?? []).map((option, optionIndex) => {
        const selected =
          question.type === "multi_select"
            ? selectedOptions.includes(optionIndex)
            : answer === optionIndex;
        const isFeedbackCorrect =
          selected && (checkedStatus === "correct" || feedbackForQuestion?.kind === "correct");
        const isFeedbackIncorrect =
          selected &&
          (checkedStatus === "incorrect" || feedbackForQuestion?.kind === "incorrect");
        const keycapLabel =
          question.type === "true_false"
            ? optionIndex === 0
              ? "T"
              : "F"
            : String.fromCharCode(65 + optionIndex);

        return (
          <button
            key={`${question.id}-${optionIndex}`}
            type="button"
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => {
              if (question.type === "multi_select") {
                const next = selected
                  ? selectedOptions.filter(
                      (selectedIndex) => selectedIndex !== optionIndex
                    )
                  : [...selectedOptions, optionIndex];
                onUpdateAnswer(next);
              } else {
                onUpdateAnswer(optionIndex);
              }
            }}
            className={`flex min-h-12 w-full items-start gap-3 rounded-control border px-4 py-3.5 text-left text-[14px] leading-6 transition ${
              isFeedbackCorrect
                ? "border-[color-mix(in_srgb,var(--color-success)_55%,transparent)] bg-[var(--color-success-soft)] text-ink-1"
                : isFeedbackIncorrect
                  ? "animate-answer-shake border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] text-ink-1"
                  : selected
                    ? "border-accent bg-[color-mix(in_srgb,var(--color-accent-soft)_50%,var(--surface-raised))] text-ink-1"
                    : "border-hairline bg-canvas text-ink-1 hover:border-strong-line hover:bg-[var(--color-hover)]"
            }`}
          >
            <span
              className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-xs border font-mono text-[11px] font-medium ${
                isFeedbackCorrect
                  ? "border-success bg-success text-accent-fg"
                  : isFeedbackIncorrect
                    ? "border-danger bg-danger text-[var(--color-danger-foreground)]"
                    : selected
                      ? "border-accent bg-accent-btn text-accent-fg"
                      : "border-hairline bg-well text-ink-3"
              }`}
            >
              {keycapLabel}
            </span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <RichContent inline>{option}</RichContent>
            </span>
            {isFeedbackCorrect && (
              <Check
                className="mt-1 h-4 w-4 shrink-0 text-success"
                strokeWidth={ICON_STROKE_WIDTH}
              />
            )}
          </button>
        );
      })}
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
        return `${pair.prompt} → ${selected ?? "Not matched"}`;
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
  isLoadingPayoff = false,
  wasMasteredOrDue = false,
  onRetake,
  onDrillWeakConcepts,
  onNextConcept,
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
    streakCount?: number;
    streakFreezeEarned?: boolean;
    previousDailyXp?: number;
    scholarRank?: string;
    inkEarned?: number;
    bonusLines?: PayoffBonusLine[];
  };
  isLoadingPayoff?: boolean;
  wasMasteredOrDue?: boolean;
  onRetake: () => void;
  onDrillWeakConcepts: () => void;
  onNextConcept?: () => void;
}) {
  const [reviewFilter, setReviewFilter] = useState<"all" | "missed">("all");

  const resultByQuestionId = useMemo(() => {
    const map = new Map<string, QuizGradingResult>();
    for (const item of gradingResults) {
      map.set(item.id, item);
    }
    return map;
  }, [gradingResults]);

  const evaluatedQuestions = questions.map((question, originalIndex) => {
    const answer = answers[question.id];
    const grading = resultByQuestionId.get(question.id);
    const objectiveScore = gradeObjectiveQuizAnswer(question, answer);
    const itemScore = objectiveScore ?? grading?.score ?? 0;
    return {
      question,
      originalIndex,
      answer,
      grading,
      objectiveScore,
      isCorrect: itemScore >= 0.7,
    };
  });

  const correctCount = evaluatedQuestions.filter((item) => item.isCorrect).length;
  const missedCount = evaluatedQuestions.length - correctCount;
  const visibleQuestions =
    reviewFilter === "missed"
      ? evaluatedQuestions.filter((item) => !item.isCorrect)
      : evaluatedQuestions;

  const pct = Math.round(score * 100);
  const passed = pct >= passThreshold;
  const scoreSummary = `${correctCount} / ${questions.length} correct`;

  const successBoxStyle = {
    backgroundColor: "color-mix(in srgb, var(--color-success) 11%, var(--surface-raised))",
    borderColor: "color-mix(in srgb, var(--color-success) 34%, transparent)",
    color: "var(--color-success)",
  } as const;

  const partialBoxStyle = {
    backgroundColor: "color-mix(in srgb, var(--color-warning) 12%, var(--surface-raised))",
    borderColor: "color-mix(in srgb, var(--color-warning) 36%, transparent)",
    color: "var(--color-warning)",
  } as const;

  const dangerBoxStyle = {
    backgroundColor: "color-mix(in srgb, var(--color-danger) 10%, var(--surface-raised))",
    borderColor: "color-mix(in srgb, var(--color-danger) 32%, transparent)",
    color: "var(--color-danger)",
  } as const;

  const secondaryActions = (
    <>
      <button
        type="button"
        onClick={onRetake}
        className="btn-tactile btn-tactile-secondary inline-flex min-h-10 items-center gap-1.5 rounded-control px-3 py-1.5 text-[12px] font-medium shell:min-h-9"
      >
        <RotateCcw className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} />
        Retake quiz
      </button>
      <button
        type="button"
        onClick={onDrillWeakConcepts}
        className="btn-tactile btn-tactile-secondary inline-flex min-h-10 items-center gap-1.5 rounded-control px-3 py-1.5 text-[12px] font-medium shell:min-h-9"
      >
        <Target
          className="h-3.5 w-3.5"
          strokeWidth={ICON_STROKE_WIDTH}
          aria-hidden="true"
        />
        Practice weak topics
      </button>
    </>
  );

  return (
    <section className="min-w-0 flex-1 overflow-y-auto bg-canvas px-4 py-7 select-text sm:px-6 lg:py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        {/* Single unified top summary card */}
        {isLoadingPayoff ? (
          <div
            role="status"
            aria-label="Loading quiz summary"
            className="rounded-card border border-hairline bg-raised p-6 shadow-card"
          >
            <div className="mx-auto h-16 w-16 animate-pulse rounded-full bg-well" />
            <div className="mx-auto mt-4 h-5 w-40 animate-pulse rounded-xs bg-well" />
            <div className="mt-5 h-12 w-full animate-pulse rounded-card bg-well" />
          </div>
        ) : payoff ? (
          <SessionPayoffPanel
            summary={payoff}
            title={
              !passed
                ? "Review complete"
                : wasMasteredOrDue
                  ? "Concept repaired"
                  : "Concept mastered"
            }
            scoreSummary={scoreSummary}
            passed={passed}
            passThreshold={passThreshold}
            streakCount={payoff.streakCount}
            streakFreezeEarned={payoff.streakFreezeEarned}
            previousDailyXp={payoff.previousDailyXp}
            scholarRank={payoff.scholarRank}
            inkEarned={payoff.inkEarned}
            bonusLines={payoff.bonusLines}
            onNextAction={onNextConcept}
            nextActionLabel="Continue to next concept"
            secondaryActions={secondaryActions}
          />
        ) : (
          <SessionPayoffPanel
            summary={{
              xpGained: 0,
              accuracyPercent: pct,
              dailyXp: 0,
              dailyGoal: 50,
              completedQuestTitles: [],
            }}
            title={passed ? "Quiz passed" : "Review complete"}
            scoreSummary={scoreSummary}
            passed={passed}
            passThreshold={passThreshold}
            onNextAction={onNextConcept}
            nextActionLabel="Continue to next concept"
            secondaryActions={secondaryActions}
          />
        )}

        {/* Underline filter tabs for question breakdown */}
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Filter quiz review"
            className="flex items-center gap-5 border-b border-hairline"
          >
            <button
              type="button"
              role="tab"
              aria-selected={reviewFilter === "all"}
              onClick={() => setReviewFilter("all")}
              className={`-mb-px inline-flex min-h-10 items-center gap-1.5 border-b-2 pb-2 text-[13px] font-medium transition-colors hover:bg-[var(--color-hover)] ${
                reviewFilter === "all"
                  ? "border-accent text-ink-1"
                  : "border-transparent text-ink-3 hover:text-ink-1"
              }`}
            >
              All
              <span className="font-mono text-[11px] tabular-nums text-ink-3">
                {questions.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={reviewFilter === "missed"}
              onClick={() => setReviewFilter("missed")}
              className={`-mb-px inline-flex min-h-10 items-center gap-1.5 border-b-2 pb-2 text-[13px] font-medium transition-colors hover:bg-[var(--color-hover)] ${
                reviewFilter === "missed"
                  ? "border-accent text-ink-1"
                  : "border-transparent text-ink-3 hover:text-ink-1"
              }`}
            >
              Missed
              <span className="font-mono text-[11px] tabular-nums text-ink-3">
                {missedCount}
              </span>
            </button>
          </div>

          {visibleQuestions.length === 0 ? (
            <div className="rounded-card border border-hairline bg-raised p-6 text-center shadow-card">
              <p className="font-serif text-[16px] text-ink-1">
                No missed questions
              </p>
              <p className="mt-1 text-[13px] text-ink-3">
                Every question met the rubric.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleQuestions.map(
                ({
                  question,
                  originalIndex,
                  answer,
                  grading,
                  objectiveScore,
                  isCorrect,
                }) => {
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
                  const isPartial =
                    !isCorrect && objectiveScore !== null && objectiveScore > 0;
                  const statusBoxStyle = isCorrect
                    ? successBoxStyle
                    : isPartial
                      ? partialBoxStyle
                      : dangerBoxStyle;

                  return (
                    <article
                      key={question.id}
                      className="rounded-card border border-hairline bg-raised p-5 shadow-card"
                    >
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
                        <div className="flex items-center gap-2 text-[12px] text-ink-3">
                          <span className="grid h-6 w-6 place-items-center rounded-xs border border-hairline bg-well font-mono text-[11px] font-medium tabular-nums text-ink-2">
                            {originalIndex + 1}
                          </span>
                          <span>
                            {FORMATS.find((format) => format.id === question.type)
                              ?.label ?? "Question"}
                          </span>
                          <span>
                            ·{" "}
                            {(question.difficulty ?? "medium").replace(
                              /^\w/,
                              (letter) => letter.toUpperCase()
                            )}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${
                              isCorrect
                                ? "bg-success"
                                : isPartial
                                  ? "bg-warning"
                                  : "bg-danger"
                            }`}
                          />
                          {isCorrect
                            ? "Correct"
                            : isPartial
                              ? "Partial credit"
                              : "Review"}
                        </span>
                      </div>

                      {question.diagram && (
                        <RichContent className="prose mb-3 max-w-none">
                          {`\`\`\`mermaid\n${question.diagram}\n\`\`\``}
                        </RichContent>
                      )}
                      <RichContent className="prose max-w-none text-[14px] leading-[1.6] text-ink-1">
                        {question.prompt}
                      </RichContent>

                      {objectiveScore !== null ? (
                        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                          <div
                            style={statusBoxStyle}
                            className="rounded-control border p-3 text-[12px]"
                          >
                            <p className="text-[11px] font-medium opacity-80">
                              Your answer
                            </p>
                            <div className="mt-1 font-medium text-ink-1">
                              {yourObjectiveAnswer || (
                                <span className="italic opacity-75">
                                  No answer selected
                                </span>
                              )}
                            </div>
                          </div>

                          {!isCorrect && correctObjectiveAnswer && (
                            <div
                              style={successBoxStyle}
                              className="rounded-control border p-3 text-[12px]"
                            >
                              <p className="text-[11px] font-medium opacity-80">
                                Correct answer
                              </p>
                              <p className="mt-1 whitespace-pre-line font-medium text-ink-1">
                                {correctObjectiveAnswer}
                              </p>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="mt-4 space-y-2.5">
                          {typeof answer === "string" && answer.trim() && (
                            <div className="rounded-control border border-hairline bg-well p-3 text-[12px]">
                              <p className="text-[11px] font-medium text-ink-3">
                                Your response
                              </p>
                              <pre className="mt-1 whitespace-pre-wrap font-sans text-[13px] text-ink-1">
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
                        <div className="mt-4 border-t border-hairline pt-3">
                          <p className="text-[12px] font-medium text-ink-3">
                            Explanation
                          </p>
                          <RichContent className="prose mt-1 max-w-none text-[13px] text-ink-2">
                            {question.explanation}
                          </RichContent>
                        </div>
                      )}
                    </article>
                  );
                }
              )}
            </div>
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
          ? "border-t border-hairline bg-well p-3 text-[12px]"
          : "rounded-control border border-hairline bg-well p-3.5 text-[12px]"
      }
    >
      <p className="font-medium text-ink-1">
        Score:{" "}
        <span className="font-mono tabular-nums">
          {Math.round(result.score * 100)}%
        </span>{" "}
        · {result.passed ? "Meets rubric" : "Needs revision"}
      </p>
      <RichContent className="prose mt-1 max-w-none text-[12px] text-ink-2">
        {result.feedback}
      </RichContent>
      {result.optimalSolution && (
        <details className="disclosure-chevron mt-2">
          <summary className="cursor-pointer font-medium text-ink-1">
            Reference solution
          </summary>
          <RichContent className="prose mt-1 max-w-none text-[12px] text-ink-2">
            {result.optimalSolution}
          </RichContent>
        </details>
      )}
    </div>
  );
}
