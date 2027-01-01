import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  CheckCircle2,
  Layers,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { isTtsSupported, speakWithAppVoice, stopSpeaking } from "../../../utils/speech";
import { isBrowserDevPreview } from "../../../db/client";
import type {
  DueFlashcard,
  WorkspaceFlashcard,
} from "../../../db/repositories/flashcardRepo";
import {
  awardXp,
  getGamificationSnapshot,
} from "../../../db/repositories/gamificationRepo";
import {
  scheduleNextReview,
  type ReviewGrade,
} from "../../../engine/sm2Scheduler";
import {
  emitGamificationUpdate,
  useGamification,
} from "../../../hooks/useGamification";
import { getLocalDateKey } from "../../../lib/gamification";
import { useCalmMode } from "../../../lib/calmMode";
import { hapticError, hapticSuccess, hapticTap } from "../../../lib/haptics";
import { playCorrectCue, playMissCue, playTapCue } from "../../../lib/sound";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ProgressBar } from "../../../shared/ui/ProgressBar";
import { Button } from "../../../shared/ui/Button";
import { RichContent } from "../../../shared/ui/RichContent";
import { settingsDropdownClass } from "../../settings/components/settings/SettingsPrimitives";
import type { GraphNode } from "../../../types/domain";
import { SessionPayoffPanel } from "../../quiz/components/SessionPayoffPanel";

function formatReviewInterval(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo`;
  const years = Number((days / 365).toFixed(1));
  return `${years}y`;
}

function getIntervalPreview(card: DueFlashcard, grade: ReviewGrade): string {
  const scheduled = scheduleNextReview(card, grade, 0);
  return formatReviewInterval(scheduled.next_review_at);
}

const GRADE_OPTIONS: ReadonlyArray<{
  grade: ReviewGrade;
  label: string;
  keycap: string;
  description: string;
  labelClassName: string;
}> = [
  {
    grade: 0,
    label: "Again",
    keycap: "1",
    description: "Show again soon",
    labelClassName: "text-danger",
  },
  {
    grade: 1,
    label: "Hard",
    keycap: "2",
    description: "Remembered with effort",
    labelClassName: "text-warning",
  },
  {
    grade: 2,
    label: "Good",
    keycap: "3",
    description: "Remembered",
    labelClassName: "text-accent",
  },
  {
    grade: 3,
    label: "Easy",
    keycap: "4",
    description: "Very easy",
    labelClassName: "text-success",
  },
];

export interface ReviewQueueModalProps {
  workspaceId: string | null;
  selectedNodeId: string | null;
  filterNodeId?: string | null;
  nodes: GraphNode[];
  dueCards: DueFlashcard[];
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
  onGrade: (card: DueFlashcard, grade: ReviewGrade) => Promise<void>;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export function ReviewQueueModal({
  workspaceId,
  selectedNodeId,
  filterNodeId = null,
  nodes,
  dueCards,
  onLoadFlashcards,
  onGenerateFlashcardsForTopic,
  onCreateFlashcard,
  onEditFlashcard,
  onRemoveFlashcard,
  onGrade,
  onToast,
  onClose,
}: ReviewQueueModalProps) {
  const gamification = useGamification();
  const calmMode = useCalmMode();
  const [activeView, setActiveView] = useState<"study" | "library">("study");
  const [activeFilterNodeId, setActiveFilterNodeId] = useState<string | null>(
    filterNodeId ?? null
  );
  const [fallbackFromTitle, setFallbackFromTitle] = useState<string | null>(
    null
  );
  const [revealed, setRevealed] = useState(false);
  const [answerVisible, setAnswerVisible] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  // In-session pacing cap: null means the whole due queue; otherwise the
  // session ends once `reviewedCount` reaches the cap.
  const [sessionCap, setSessionCap] = useState<number | null>(null);
  const [xpCueNonce, setXpCueNonce] = useState(0);
  const xpCueTimerRef = useRef<number | null>(null);
  const [recalledCount, setRecalledCount] = useState(0);
  const [deckBonusAwarded, setDeckBonusAwarded] = useState(false);
  const [payoffSnapshot, setPayoffSnapshot] = useState<{
    dailyXp: number;
    dailyGoal: number;
    streakCount: number;
    completedQuestTitles: string[];
  } | null>(null);
  const [isGrading, setIsGrading] = useState(false);
  const [libraryCards, setLibraryCards] = useState<WorkspaceFlashcard[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [editingCard, setEditingCard] = useState<WorkspaceFlashcard | null>(
    null
  );
  const [returnToStudyAfterEdit, setReturnToStudyAfterEdit] = useState(false);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null
  );
  const [isSpeakingCard, setIsSpeakingCard] = useState(false);
  const [formNodeId, setFormNodeId] = useState(nodes[0]?.id ?? "");
  const [frontDraft, setFrontDraft] = useState("");
  const [backDraft, setBackDraft] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingCard, setIsSavingCard] = useState(false);
  const [isAiGeneratorOpen, setIsAiGeneratorOpen] = useState(false);
  const [aiNodeId, setAiNodeId] = useState(
    selectedNodeId ?? nodes[0]?.id ?? ""
  );
  const [aiTopic, setAiTopic] = useState("");
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiGenerationError, setAiGenerationError] = useState<string | null>(
    null
  );
  const dialogRef = useRef<HTMLDivElement>(null);
  const isGradingRef = useRef(false);
  const deckBonusAttemptedRef = useRef(false);

  useEffect(() => {
    setActiveFilterNodeId(filterNodeId ?? null);
    setFallbackFromTitle(null);
  }, [filterNodeId]);

  const matchingFilteredCards = useMemo(
    () =>
      activeFilterNodeId
        ? dueCards.filter((card) => card.node_id === activeFilterNodeId)
        : dueCards,
    [activeFilterNodeId, dueCards]
  );

  useEffect(() => {
    if (
      activeFilterNodeId &&
      reviewedCount === 0 &&
      dueCards.length > 0 &&
      matchingFilteredCards.length === 0
    ) {
      const missingTitle =
        nodes.find((node) => node.id === activeFilterNodeId)?.title ?? null;
      setFallbackFromTitle(missingTitle ?? "this concept");
      setActiveFilterNodeId(null);
    }
  }, [
    activeFilterNodeId,
    dueCards.length,
    matchingFilteredCards.length,
    nodes,
    reviewedCount,
  ]);

  const effectiveDueCards = activeFilterNodeId
    ? matchingFilteredCards
    : dueCards;
  const showPacingSelector =
    effectiveDueCards.length > 10 && reviewedCount === 0;
  const isSessionCapReached =
    sessionCap !== null && reviewedCount >= sessionCap;
  // The parent refreshes and shrinks `dueCards` after every grade, so the cap is
  // enforced by review count rather than by slicing the live queue.
  const current = isSessionCapReached ? undefined : effectiveDueCards[0];
  const chooseSessionCap = (choice: 5 | 15 | "all") => {
    if (choice === "all") {
      setSessionCap(null);
      return;
    }
    setSessionCap(Math.min(choice, effectiveDueCards.length));
  };
  const filterNodeTitle = activeFilterNodeId
    ? nodes.find((node) => node.id === activeFilterNodeId)?.title ??
      matchingFilteredCards[0]?.node_title ??
      "Selected concept"
    : null;

  const intervalPreviews = useMemo(() => {
    if (!current) return null;
    return {
      0: getIntervalPreview(current, 0),
      1: getIntervalPreview(current, 1),
      2: getIntervalPreview(current, 2),
      3: getIntervalPreview(current, 3),
    } as Record<ReviewGrade, string>;
  }, [current]);

  useEffect(() => {
    stopSpeaking();
    setIsSpeakingCard(false);
  }, [current?.id, revealed]);

  useEffect(() => {
    if (!revealed) {
      setAnswerVisible(false);
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      setAnswerVisible(true);
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [revealed, current?.id]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      if (xpCueTimerRef.current !== null) {
        window.clearTimeout(xpCueTimerRef.current);
      }
    };
  }, []);

  const totalCards = reviewedCount + effectiveDueCards.length;
  const displayTotal = sessionCap ?? totalCards;
  const availableNodes = nodes.filter((node) => !node.archived_at);
  const filteredCards = libraryCards.filter((card) => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return (
      !query ||
      card.front.toLocaleLowerCase().includes(query) ||
      card.back.toLocaleLowerCase().includes(query) ||
      card.node_title.toLocaleLowerCase().includes(query)
    );
  });

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!workspaceId) {
      setLibraryCards([]);
      return;
    }

    let isCurrent = true;
    setIsLoadingLibrary(true);
    setLibraryError(null);
    onLoadFlashcards(workspaceId)
      .then((cards) => {
        if (isCurrent) setLibraryCards(cards);
      })
      .catch((error: unknown) => {
        if (isCurrent) {
          setLibraryError(
            error instanceof Error ? error.message : String(error)
          );
        }
      })
      .finally(() => {
        if (isCurrent) setIsLoadingLibrary(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [workspaceId, onLoadFlashcards]);

  useEffect(() => {
    if (
      activeView !== "study" ||
      current ||
      reviewedCount === 0 ||
      deckBonusAttemptedRef.current
    ) {
      return;
    }
    deckBonusAttemptedRef.current = true;
    if (isBrowserDevPreview()) return;

    const shouldAwardBonus = reviewedCount >= 2 || dueCards.length === 0;
    void (async () => {
      let bonusAwarded = false;
      if (shouldAwardBonus) {
        try {
          const result = await awardXp({
            eventType: "node_repair",
            amount: 10,
            referenceId: `flashcard-deck:${getLocalDateKey()}`,
          });
          bonusAwarded = result.awarded > 0;
          if (bonusAwarded) {
            setDeckBonusAwarded(true);
          }
        } catch (error) {
          console.warn("Flashcard deck completion bonus failed:", error);
        }
      }
      try {
        const snapshot = await getGamificationSnapshot();
        setPayoffSnapshot({
          dailyXp: snapshot.progress.dailyXp,
          dailyGoal: snapshot.progress.dailyGoal,
          streakCount: snapshot.progress.streakCount,
          completedQuestTitles: snapshot.quests
            .filter((quest) => quest.completed)
            .map((quest) => quest.title),
        });
      } catch (error) {
        console.warn("Failed to refresh payoff snapshot:", error);
      }
      if (bonusAwarded) {
        emitGamificationUpdate();
      }
    })();
  }, [activeView, current, dueCards.length, reviewedCount]);

  const handleReveal = useCallback(() => {
    if (revealed) return;
    hapticTap();
    playTapCue();
    setRevealed(true);
  }, [revealed]);

  const handleCardSurfaceKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>
  ) => {
    if (revealed) return;
    if (event.key === "Enter" || event.code === "Space") {
      event.preventDefault();
      event.stopPropagation();
      handleReveal();
    }
  };

  const handleRate = useCallback(
    async (grade: ReviewGrade) => {
      if (!current || isGradingRef.current) return;
      isGradingRef.current = true;
      setIsGrading(true);
      try {
        await onGrade(current, grade);
        if (grade === 0) {
          hapticError();
          playMissCue();
        } else if (grade === 1) {
          hapticTap();
        } else {
          hapticSuccess();
          playCorrectCue();
        }
        setReviewedCount((count) => count + 1);
        if (grade >= 1) {
          setRecalledCount((count) => count + 1);
        }
        if (!calmMode) {
          setXpCueNonce((nonce) => nonce + 1);
          if (xpCueTimerRef.current !== null) {
            window.clearTimeout(xpCueTimerRef.current);
          }
          xpCueTimerRef.current = window.setTimeout(() => {
            setXpCueNonce(0);
            xpCueTimerRef.current = null;
          }, 950);
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : String(err));
      } finally {
        setRevealed(false);
        isGradingRef.current = false;
        setIsGrading(false);
      }
    },
    [calmMode, current, onGrade, onToast]
  );

  useEffect(() => {
    if (activeView !== "study" || !current) return;

    const handleStudyKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditingText =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          Boolean(
            target.closest(
              "input, textarea, select, [contenteditable='true']"
            )
          ));
      if (isEditingText) return;

      if (event.code === "Space") {
        event.preventDefault();
        event.stopPropagation();
        if (!revealed) handleReveal();
      } else if (revealed && /^[1-4]$/.test(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        const gradeByKey: Record<string, ReviewGrade> = {
          "1": 0,
          "2": 1,
          "3": 2,
          "4": 3,
        };
        void handleRate(gradeByKey[event.key]);
      }
    };

    window.addEventListener("keydown", handleStudyKeyDown);
    return () => window.removeEventListener("keydown", handleStudyKeyDown);
  }, [activeView, current, handleRate, handleReveal, revealed]);

  const startCreating = () => {
    setReturnToStudyAfterEdit(false);
    setEditingCard(null);
    setIsCreating(true);
    setFormNodeId(availableNodes[0]?.id ?? "");
    setFrontDraft("");
    setBackDraft("");
    setFormError(null);
    setConfirmingDeleteId(null);
  };

  const startEditing = (card: WorkspaceFlashcard, fromStudy = false) => {
    setReturnToStudyAfterEdit(fromStudy);
    setIsCreating(false);
    setEditingCard(card);
    setFormNodeId(card.node_id);
    setFrontDraft(card.front);
    setBackDraft(card.back);
    setFormError(null);
    setConfirmingDeleteId(null);
  };

  const retryLibraryLoad = () => {
    if (!workspaceId) return;
    setIsLoadingLibrary(true);
    setLibraryError(null);
    onLoadFlashcards(workspaceId)
      .then(setLibraryCards)
      .catch((error: unknown) =>
        setLibraryError(error instanceof Error ? error.message : String(error))
      )
      .finally(() => setIsLoadingLibrary(false));
  };

  const closeEditor = useCallback(() => {
    const shouldReturnToStudy = returnToStudyAfterEdit;
    setIsCreating(false);
    setEditingCard(null);
    setFormError(null);
    setReturnToStudyAfterEdit(false);
    if (shouldReturnToStudy) {
      setActiveView("study");
    }
  }, [returnToStudyAfterEdit]);

  const handleSaveCard = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const front = frontDraft.trim();
    const back = backDraft.trim();
    if (!front || !back) {
      setFormError("Add both a prompt and an answer before saving.");
      return;
    }
    if (!editingCard && !formNodeId) {
      setFormError("Choose a lesson for this card.");
      return;
    }

    setIsSavingCard(true);
    setFormError(null);
    try {
      const savedCard = editingCard
        ? await onEditFlashcard(editingCard, front, back)
        : await onCreateFlashcard(formNodeId, front, back);
      setLibraryCards((cards) =>
        editingCard
          ? cards.map((card) =>
              card.id === savedCard.id ? savedCard : card
            )
          : [...cards, savedCard].sort((a, b) =>
              a.node_title.localeCompare(b.node_title)
            )
      );
      closeEditor();
      onToast(editingCard ? "Flashcard updated." : "Flashcard added.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSavingCard(false);
    }
  };

  const handleRemoveCard = async (card: WorkspaceFlashcard) => {
    try {
      await onRemoveFlashcard(card);
      setLibraryCards((cards) => cards.filter((item) => item.id !== card.id));
      setConfirmingDeleteId(null);
      onToast("Flashcard removed.");
    } catch (error) {
      setLibraryError(
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  const handleGenerateAiFlashcards = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (!aiNodeId || isGeneratingAi) return;
    setIsGeneratingAi(true);
    setAiGenerationError(null);
    try {
      const generated = await onGenerateFlashcardsForTopic(aiNodeId, aiTopic);
      setLibraryCards((cards) =>
        [...cards, ...generated].sort((a, b) =>
          a.node_title.localeCompare(b.node_title)
        )
      );
      setAiTopic("");
      setIsAiGeneratorOpen(false);
      onToast(`Generated ${generated.length} flashcards.`);
    } catch (error) {
      setAiGenerationError(
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setIsGeneratingAi(false);
    }
  };

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (
        document.querySelector(
          "[data-confirm-delete], [data-exit-confirmation]"
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (isCreating || editingCard) closeEditor();
      else onClose();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [closeEditor, editingCard, isCreating, onClose]);

  const payoffDailyXp =
    payoffSnapshot?.dailyXp ?? gamification.progress?.dailyXp ?? 0;
  const payoffDailyGoal =
    payoffSnapshot?.dailyGoal ?? gamification.progress?.dailyGoal ?? 50;
  const payoffStreakCount =
    payoffSnapshot?.streakCount ?? gamification.progress?.streakCount ?? 0;
  const payoffCompletedQuestTitles =
    payoffSnapshot?.completedQuestTitles ??
    gamification.quests
      .filter((quest) => quest.completed)
      .map((quest) => quest.title);
  const payoffXpGained = reviewedCount * 2 + (deckBonusAwarded ? 10 : 0);
  const recallPercent = Math.round(
    (recalledCount / Math.max(1, reviewedCount)) * 100
  );

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="flashcards-title"
      tabIndex={-1}
      className="flex max-h-[92vh] min-h-[min(680px,88vh)] w-full max-w-3xl flex-col overflow-hidden rounded-modal border border-hairline bg-canvas text-ink-1 shadow-overlay outline-none"
    >
      <div aria-hidden="true" className="mobile-sheet-handle" />
      <header className="shrink-0 border-b border-hairline bg-canvas px-5 py-3.5 sm:px-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="flashcards-title"
            className="font-serif text-[20px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1"
          >
            Flashcards
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close flashcards"
            className="inline-flex min-h-11 min-w-11 shell:min-h-8 shell:min-w-8 items-center justify-center rounded-control text-ink-3 transition hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
          >
            <X
              className="h-4 w-4"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          </button>
        </div>
        <div className="mt-3">
          <div
            role="group"
            aria-label="Flashcard activity"
            className="grid w-full grid-cols-2 rounded-control border border-hairline bg-well p-0.5 shell:inline-flex shell:w-auto"
          >
            <button
              type="button"
              aria-pressed={activeView === "study"}
              onClick={() => {
                setReturnToStudyAfterEdit(false);
                setIsCreating(false);
                setEditingCard(null);
                setFormError(null);
                setActiveView("study");
              }}
              className={`rounded-xs px-3.5 py-1.5 text-[13px] font-medium tabular-nums transition ${
                activeView === "study"
                  ? "bg-raised text-ink-1 border border-hairline"
                  : "border border-transparent text-ink-2 hover:text-ink-1"
              }`}
            >
              Study ({effectiveDueCards.length})
            </button>
            <button
              type="button"
              aria-pressed={activeView === "library"}
              onClick={() => setActiveView("library")}
              className={`rounded-xs px-3.5 py-1.5 text-[13px] font-medium tabular-nums transition ${
                activeView === "library"
                  ? "bg-raised text-ink-1 border border-hairline"
                  : "border border-transparent text-ink-2 hover:text-ink-1"
              }`}
            >
              {isLoadingLibrary ? "Browse" : `Browse (${libraryCards.length})`}
            </button>
          </div>
        </div>
      </header>

      <main className="mobile-native-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6">
        {activeView === "study" ? (
          <>
            <div className="mx-auto mb-5 max-w-2xl">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-3">
                <span className="font-mono tabular-nums">
                  {current
                    ? `${reviewedCount + 1} / ${displayTotal}`
                    : reviewedCount
                      ? "Session complete"
                      : "0 due"}
                </span>
                {activeFilterNodeId && filterNodeTitle ? (
                  <span className="inline-flex max-w-full items-center gap-2 text-[12px] text-ink-2">
                    <span className="truncate">{filterNodeTitle}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveFilterNodeId(null);
                        setFallbackFromTitle(null);
                      }}
                      className="shrink-0 font-medium text-accent underline underline-offset-2 transition hover:bg-transparent hover:opacity-80"
                    >
                      Show all
                    </button>
                  </span>
                ) : (
                  fallbackFromTitle &&
                  current && (
                    <span
                      title={`No due cards for ${fallbackFromTitle}`}
                      className="max-w-full truncate text-[12px] text-ink-3"
                    >
                      Showing all due cards
                    </span>
                  )
                )}
              </div>
              <ProgressBar
                value={reviewedCount}
                max={Math.max(1, displayTotal)}
                size="md"
                ariaLabel="Flashcard session progress"
              />
            </div>

            {showPacingSelector && (
              <div className="mx-auto mb-4 w-full max-w-2xl">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-hairline bg-raised px-3 py-2.5 shadow-card">
                  <span className="text-[12px] font-medium text-ink-3">
                    Session pace
                  </span>
                  <div
                    className="flex flex-1 flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="Session length"
                  >
                    {([
                      { choice: 5 as const, label: "Quick 5" },
                      { choice: 15 as const, label: "Focus 15" },
                    ]).map((option) => {
                      const cappedValue = Math.min(
                        option.choice,
                        effectiveDueCards.length
                      );
                      const isActive = sessionCap === cappedValue;
                      return (
                        <button
                          key={option.choice}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => chooseSessionCap(option.choice)}
                          className={`min-h-9 rounded-control border px-3 py-1.5 text-[12px] font-medium transition ${
                            isActive
                              ? "border-accent bg-[color-mix(in_srgb,var(--color-accent-soft)_60%,var(--surface-raised))] text-ink-1"
                              : "border-hairline bg-canvas text-ink-2 hover:border-strong-line hover:bg-[var(--color-hover)] hover:text-ink-1"
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      aria-pressed={sessionCap === null}
                      onClick={() => chooseSessionCap("all")}
                      className={`min-h-9 rounded-control border px-3 py-1.5 text-[12px] font-medium transition ${
                        sessionCap === null
                          ? "border-accent bg-[color-mix(in_srgb,var(--color-accent-soft)_60%,var(--surface-raised))] text-ink-1"
                          : "border-hairline bg-canvas text-ink-2 hover:border-strong-line hover:bg-[var(--color-hover)] hover:text-ink-1"
                      }`}
                    >
                      All ({effectiveDueCards.length})
                    </button>
                  </div>
                </div>
              </div>
            )}

            {!current ? (
              reviewedCount > 0 ? (
                <div className="mx-auto max-w-xl space-y-4 py-2">
                  <SessionPayoffPanel
                    title="Review complete"
                    summary={{
                      xpGained: payoffXpGained,
                      accuracyPercent: recallPercent,
                      dailyXp: payoffDailyXp,
                      dailyGoal: payoffDailyGoal,
                      completedQuestTitles: payoffCompletedQuestTitles,
                    }}
                  />
                  <p className="text-center text-[12px] text-ink-3">
                    You reviewed {reviewedCount} card
                    {reviewedCount === 1 ? "" : "s"}
                    {payoffStreakCount > 0
                      ? ` · ${payoffStreakCount}-day streak`
                      : ""}
                    .
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={onClose}
                      className="btn-tactile btn-tactile-primary min-h-11 shell:min-h-9 rounded-control px-4 py-2 text-[13px] font-medium"
                    >
                      Done
                    </button>
                    {activeFilterNodeId && dueCards.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          deckBonusAttemptedRef.current = false;
                          setActiveFilterNodeId(null);
                          setFallbackFromTitle(null);
                        }}
                        className="btn-tactile btn-tactile-secondary min-h-11 shell:min-h-9 rounded-control px-4 py-2 text-[13px] font-medium tabular-nums"
                      >
                        Show all due ({dueCards.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveView("library")}
                      className="btn-tactile btn-tactile-secondary min-h-11 shell:min-h-9 rounded-control px-4 py-2 text-[13px] font-medium"
                    >
                      Browse cards
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView("library");
                        startCreating();
                      }}
                      disabled={availableNodes.length === 0}
                      className="btn-tactile btn-tactile-secondary inline-flex min-h-11 shell:min-h-9 items-center gap-1.5 rounded-control px-4 py-2 text-[13px] font-medium disabled:opacity-50"
                    >
                      <Plus
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                      Add card
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mx-auto flex min-h-[260px] max-w-2xl flex-col items-center justify-center rounded-card border border-dashed border-strong-line bg-well px-6 py-10 text-center">
                  <CheckCircle2
                    className="h-6 w-6 text-success"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  <h3 className="mt-3 font-serif text-[22px] font-medium tracking-[-0.02em] text-ink-1">
                    You're all caught up
                  </h3>
                  <p className="mt-1 max-w-md text-[13px] leading-5 text-ink-2">
                    No cards are due right now.
                  </p>
                  <div className="mt-6 flex flex-col items-center gap-3">
                    <Button
                      variant="primary"
                      size="lg"
                      onClick={onClose}
                      className="min-w-[200px]"
                    >
                      Done
                    </Button>
                    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                      <button
                        type="button"
                        onClick={() => setActiveView("library")}
                        className="inline-flex min-h-11 shell:min-h-9 items-center rounded-control px-2 py-1.5 text-[13px] font-medium text-ink-2 underline-offset-2 transition hover:text-ink-1 hover:underline"
                      >
                        Browse cards
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveView("library");
                          startCreating();
                        }}
                        disabled={availableNodes.length === 0}
                        className="inline-flex min-h-11 shell:min-h-9 items-center gap-1.5 rounded-control px-2 py-1.5 text-[13px] font-medium text-ink-2 underline-offset-2 transition hover:text-ink-1 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus
                          className="h-3.5 w-3.5"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                        Add card
                      </button>
                    </div>
                  </div>
                </div>
              )
            ) : (
              <div className="mx-auto max-w-2xl">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <span className="max-w-[60%] truncate text-[12px] font-medium text-ink-3">
                    {current.node_title}
                  </span>
                  <div className="flex items-center gap-1">
                    {isTtsSupported() && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isSpeakingCard) {
                            stopSpeaking();
                            setIsSpeakingCard(false);
                            return;
                          }
                          const textToRead = revealed
                            ? `${current.front}. Answer: ${current.back}`
                            : current.front;
                          speakWithAppVoice(textToRead, {
                            onStart: () => setIsSpeakingCard(true),
                            onEnd: () => setIsSpeakingCard(false),
                            onError: (msg) => {
                              setIsSpeakingCard(false);
                              onToast(msg);
                            },
                          });
                        }}
                        aria-pressed={isSpeakingCard}
                        aria-label={isSpeakingCard ? "Stop" : "Listen"}
                        className={`inline-flex min-h-11 shell:min-h-8 items-center gap-1.5 rounded-control px-2.5 py-1 text-[12px] font-medium transition ${
                          isSpeakingCard
                            ? "bg-accent-soft text-accent"
                            : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                        }`}
                      >
                        {isSpeakingCard ? (
                          <VolumeX
                            className="h-3.5 w-3.5"
                            strokeWidth={ICON_STROKE_WIDTH}
                            aria-hidden="true"
                          />
                        ) : (
                          <Volume2
                            className="h-3.5 w-3.5"
                            strokeWidth={ICON_STROKE_WIDTH}
                            aria-hidden="true"
                          />
                        )}
                        {isSpeakingCard ? "Stop" : "Listen"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        startEditing(current, true);
                        setActiveView("library");
                      }}
                      className="inline-flex min-h-11 shell:min-h-8 items-center gap-1.5 rounded-control px-2.5 py-1 text-[12px] font-medium text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1"
                    >
                      <Pencil
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                      Edit card
                    </button>
                  </div>
                </div>
                <div
                  role={revealed ? undefined : "button"}
                  tabIndex={revealed ? undefined : 0}
                  aria-label={revealed ? undefined : "Reveal flashcard answer"}
                  onClick={() => {
                    if (revealed) return;
                    if (window.getSelection()?.toString()) return;
                    handleReveal();
                  }}
                  onKeyDown={handleCardSurfaceKeyDown}
                  className={`relative min-h-[280px] overflow-hidden rounded-card border border-hairline bg-raised p-6 shadow-card transition-[border-color,box-shadow] duration-200 sm:min-h-[320px] sm:p-8 ${
                    revealed
                      ? ""
                      : "cursor-pointer hover:border-strong-line hover:shadow-card-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-[color-mix(in_srgb,var(--color-accent)_60%,transparent)]"
                  />
                  {!calmMode && xpCueNonce > 0 && (
                    <span
                      key={xpCueNonce}
                      aria-hidden="true"
                      className="animate-xp-float-up pointer-events-none absolute right-6 top-12 z-10 font-mono text-[13px] font-semibold text-accent"
                    >
                      +2 XP
                    </span>
                  )}
                  <div className="mb-5 flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-ink-3">
                      {revealed ? "Answer" : "Prompt"}
                    </span>
                    {!revealed && (
                      <span className="text-[12px] text-ink-4">
                        Tap card to reveal
                      </span>
                    )}
                  </div>
                  <RichContent className="prose lesson-prose font-serif max-w-none select-text text-[21px] shell:text-[24px] font-normal leading-[1.3] text-ink-1">
                    {current.front}
                  </RichContent>
                  {revealed && (
                    <div
                      className={`animate-card-reveal-in mt-7 border-t border-hairline pt-6 motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-reduce:transition-none ${
                        answerVisible
                          ? "translate-y-0 opacity-100"
                          : "translate-y-1.5 opacity-0"
                      }`}
                    >
                      <RichContent className="prose max-w-none select-text text-[15px] leading-[1.65] text-ink-1">
                        {current.back}
                      </RichContent>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="mx-auto max-w-2xl">
            {isCreating || editingCard ? (
              <form onSubmit={handleSaveCard} className="space-y-4">
                <div className="flex items-center justify-between gap-3 border-b border-hairline pb-3">
                  <h3 className="font-serif text-[20px] font-medium tracking-[-0.02em] text-ink-1">
                    {editingCard ? "Edit flashcard" : "Create card"}
                  </h3>
                  <button
                    type="button"
                    onClick={closeEditor}
                    aria-label="Cancel editing"
                    className="inline-flex min-h-11 min-w-11 shell:min-h-8 shell:min-w-8 items-center justify-center rounded-control text-ink-3 transition hover:bg-[var(--color-hover)] hover:text-ink-1"
                  >
                    <X
                      className="h-4 w-4"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </button>
                </div>
                {editingCard ? (
                  <div className="border-b border-hairline pb-3">
                    <span className="block text-[12px] font-medium text-ink-3">
                      Lesson
                    </span>
                    <span className="mt-0.5 block text-[14px] font-medium text-ink-1">
                      {editingCard.node_title}
                    </span>
                  </div>
                ) : (
                  <label className="block text-[13px] font-medium text-ink-1">
                    Lesson
                    <select
                      value={formNodeId}
                      onChange={(event) => setFormNodeId(event.target.value)}
                      className={settingsDropdownClass}
                    >
                      {availableNodes.map((node) => (
                        <option key={node.id} value={node.id}>
                          {node.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block text-[13px] font-medium text-ink-1">
                  Prompt
                  <textarea
                    autoFocus
                    rows={4}
                    value={frontDraft}
                    onChange={(event) => setFrontDraft(event.target.value)}
                    placeholder="What do you want to remember?"
                    className="mt-1.5 block w-full resize-y rounded-control border border-hairline bg-raised px-3.5 py-2.5 text-[14px] font-normal leading-6 text-ink-1 outline-none placeholder:text-ink-4 focus:border-strong-line"
                  />
                </label>
                <label className="block text-[13px] font-medium text-ink-1">
                  Answer
                  <textarea
                    rows={5}
                    value={backDraft}
                    onChange={(event) => setBackDraft(event.target.value)}
                    placeholder="Write the answer in your own words."
                    className="mt-1.5 block w-full resize-y rounded-control border border-hairline bg-raised px-3.5 py-2.5 text-[14px] font-normal leading-6 text-ink-1 outline-none placeholder:text-ink-4 focus:border-strong-line"
                  />
                </label>
                {formError && (
                  <p
                    role="alert"
                    className="text-[13px] font-medium text-danger"
                  >
                    {formError}
                  </p>
                )}
                <div className="flex justify-end gap-2 border-t border-hairline pt-4">
                  <button
                    type="button"
                    onClick={closeEditor}
                    className="btn-tactile btn-tactile-secondary min-h-11 shell:min-h-9 rounded-control px-4 py-2 text-[13px] font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isSavingCard ||
                      (!editingCard && availableNodes.length === 0)
                    }
                    className="btn-tactile btn-tactile-primary min-h-11 shell:min-h-9 rounded-control px-4 py-2 text-[13px] font-medium disabled:cursor-wait disabled:opacity-60"
                  >
                    {isSavingCard
                      ? "Saving…"
                      : editingCard
                        ? "Save changes"
                        : "Add card"}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-ink-1">
                    Your cards
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={startCreating}
                      disabled={availableNodes.length === 0}
                      className="btn-tactile btn-tactile-secondary inline-flex min-h-11 shell:min-h-9 items-center gap-1.5 rounded-control px-3 py-1.5 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                      Add card
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAiGeneratorOpen((open) => !open);
                        setAiGenerationError(null);
                      }}
                      disabled={availableNodes.length === 0}
                      className="btn-tactile btn-tactile-primary inline-flex min-h-11 shell:min-h-9 items-center gap-1.5 rounded-control px-3 py-1.5 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Sparkles
                        className="h-3.5 w-3.5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                      Generate with AI
                    </button>
                  </div>
                </div>
                {isAiGeneratorOpen && (
                  <form
                    onSubmit={(event) => void handleGenerateAiFlashcards(event)}
                    className="mb-4 rounded-card border border-hairline bg-well p-3.5"
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-[12px] font-medium text-ink-1">
                        Lesson
                        <select
                          value={aiNodeId}
                          onChange={(event) => setAiNodeId(event.target.value)}
                          className={settingsDropdownClass}
                        >
                          {availableNodes.map((node) => (
                            <option key={node.id} value={node.id}>
                              {node.title}
                              {node.is_hydrated === 1 ? "" : " · lesson not generated"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[12px] font-medium text-ink-1">
                        Focus topic{" "}
                        <span className="font-normal text-ink-3">
                          (optional)
                        </span>
                        <input
                          value={aiTopic}
                          onChange={(event) => setAiTopic(event.target.value)}
                          maxLength={160}
                          placeholder="e.g. eigenvalues"
                          className="mt-1 block w-full rounded-control border border-hairline bg-raised px-2.5 py-2 text-[13px] text-ink-1 outline-none focus:border-strong-line"
                        />
                      </label>
                    </div>
                    <p className="mt-2 text-[12px] text-ink-3">
                      Uses this lesson and your notes.
                    </p>
                    {aiGenerationError && (
                      <p
                        role="alert"
                        className="mt-2 text-[12px] font-medium text-danger"
                      >
                        {aiGenerationError}
                      </p>
                    )}
                    <div className="mt-3 flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={isGeneratingAi}
                        onClick={() => setIsAiGeneratorOpen(false)}
                        className="btn-tactile btn-tactile-secondary min-h-11 shell:min-h-8 rounded-control px-3 py-1.5 text-[12px] font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isGeneratingAi || !aiNodeId}
                        className="btn-tactile btn-tactile-primary inline-flex min-h-11 shell:min-h-8 items-center gap-1.5 rounded-control px-3 py-1.5 text-[12px] font-medium disabled:opacity-50"
                      >
                        {isGeneratingAi ? (
                          <span className="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent" />
                        ) : (
                          <Sparkles
                            className="h-3 w-3"
                            strokeWidth={ICON_STROKE_WIDTH}
                            aria-hidden="true"
                          />
                        )}
                        {isGeneratingAi ? "Generating…" : "Generate cards"}
                      </button>
                    </div>
                  </form>
                )}
                <label className="relative mb-4 block">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search cards"
                    aria-label="Search flashcards"
                    className="w-full rounded-control border border-hairline bg-well py-2 pl-9 pr-3 text-[13px] text-ink-1 outline-none placeholder:text-ink-4 focus:border-strong-line focus:bg-raised"
                  />
                </label>
                {libraryError && (
                  <div
                    role="alert"
                    className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-4 py-3 text-[13px] text-danger"
                  >
                    {libraryError}
                    <button
                      type="button"
                      onClick={retryLibraryLoad}
                      className="btn-tactile btn-tactile-secondary rounded-control px-3 py-1.5 text-[12px] font-medium"
                    >
                      Try again
                    </button>
                  </div>
                )}
                {isLoadingLibrary ? (
                  <div className="py-16 text-center text-[13px] text-ink-3">
                    Loading your cards…
                  </div>
                ) : libraryError ? null : filteredCards.length === 0 ? (
                  <div className="rounded-card border border-dashed border-strong-line bg-well px-5 py-12 text-center">
                    <Layers
                      className="mx-auto h-6 w-6 text-ink-3"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                    <h4 className="mt-3 font-serif text-[20px] font-medium tracking-[-0.02em] text-ink-1">
                      {libraryCards.length
                        ? "No cards match that search"
                        : "Your deck starts here"}
                    </h4>
                    <p className="mt-1 text-[13px] text-ink-2">
                      {libraryCards.length
                        ? "Try a different prompt, answer, or lesson title."
                        : "Create a card for an idea you want to remember."}
                    </p>
                    {libraryCards.length === 0 && (
                      <button
                        type="button"
                        onClick={startCreating}
                        disabled={availableNodes.length === 0}
                        className="btn-tactile btn-tactile-primary mt-4 inline-flex min-h-11 shell:min-h-9 items-center gap-1.5 rounded-control px-4 py-2 text-[13px] font-medium disabled:opacity-50"
                      >
                        <Plus
                          className="h-3.5 w-3.5"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                        Create your first card
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-hairline border-y border-hairline">
                    {filteredCards.map((card) => (
                      <article
                        key={card.id}
                        className="py-3.5 transition hover:bg-[var(--color-hover)]"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <span className="block max-w-full truncate text-[12px] font-medium text-ink-3">
                              {card.node_title}
                            </span>
                            <RichContent className="prose lesson-prose font-serif mt-1 max-w-none text-[15px] font-medium leading-6 text-ink-1">
                              {card.front}
                            </RichContent>
                            <RichContent className="prose mt-1 max-h-16 overflow-hidden max-w-none text-[13px] leading-5 text-ink-2">
                              {card.back}
                            </RichContent>
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => startEditing(card, false)}
                              aria-label={`Edit card: ${card.front}`}
                              className="inline-flex min-h-11 min-w-11 shell:min-h-8 shell:min-w-8 items-center justify-center rounded-control text-ink-3 transition hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
                            >
                              <Pencil
                                className="h-3.5 w-3.5"
                                strokeWidth={ICON_STROKE_WIDTH}
                                aria-hidden="true"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmingDeleteId(
                                  confirmingDeleteId === card.id
                                    ? null
                                    : card.id
                                )
                              }
                              aria-label={`Remove card: ${card.front}`}
                              className="inline-flex min-h-11 min-w-11 shell:min-h-8 shell:min-w-8 items-center justify-center rounded-control text-ink-3 transition hover:bg-[var(--color-danger-soft)] hover:text-danger focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-danger)]"
                            >
                              <Trash2
                                className="h-3.5 w-3.5"
                                strokeWidth={ICON_STROKE_WIDTH}
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </div>
                        {confirmingDeleteId === card.id && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-control border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2">
                            <p className="text-[12px] font-medium text-ink-1">
                              Remove this card permanently?
                            </p>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmingDeleteId(null)}
                                className="min-h-11 shell:min-h-8 rounded-control px-2.5 py-1 text-[12px] font-medium text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                              >
                                Keep it
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleRemoveCard(card)}
                                className="btn-tactile min-h-11 shell:min-h-8 rounded-control bg-danger px-3 py-1 text-[12px] font-medium text-[var(--color-danger-foreground)] transition hover:brightness-95"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>

      {activeView === "study" && current && (
        <footer className="shrink-0 border-t border-hairline bg-raised pb-[env(safe-area-inset-bottom)]">
          {!revealed ? (
            <div className="px-5 py-3 sm:px-6">
              <div className="mx-auto max-w-2xl">
                <button
                  type="button"
                  onClick={handleReveal}
                  aria-keyshortcuts="Space"
                  className="btn-tactile btn-tactile-primary flex min-h-11 w-full items-center justify-center gap-2 rounded-control py-2.5 text-[13px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
                >
                  <span>Show answer</span>
                  <kbd className="hidden rounded-xs border border-[color-mix(in_srgb,currentColor_28%,transparent)] bg-[color-mix(in_srgb,currentColor_12%,transparent)] px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none opacity-85 shell:inline">
                    Space
                  </kbd>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 divide-hairline shell:grid-cols-4 shell:divide-x">
              {GRADE_OPTIONS.map((option) => (
                <button
                  key={option.grade}
                  type="button"
                  disabled={isGrading}
                  onClick={() => void handleRate(option.grade)}
                  aria-keyshortcuts={option.keycap}
                  aria-label={`${option.label}, next review in ${intervalPreviews?.[option.grade] ?? ""}`}
                  title={option.description}
                  className="flex min-h-14 flex-col items-center justify-center gap-0.5 border-hairline px-3 py-2.5 text-[13px] font-medium transition hover:bg-[var(--color-hover)] focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-50 [&:nth-child(-n+2)]:border-b [&:nth-child(odd)]:border-r shell:border-b-0 shell:border-r-0"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span className={option.labelClassName}>{option.label}</span>
                    <kbd className="hidden h-4 min-w-4 items-center justify-center rounded-xs border border-hairline bg-well px-1 font-mono text-[10px] font-medium leading-none text-ink-3 shell:inline-flex">
                      {option.keycap}
                    </kbd>
                  </span>
                  {intervalPreviews && (
                    <span className="font-mono text-[12px] font-normal tabular-nums text-ink-3">
                      {intervalPreviews[option.grade]}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </footer>
      )}
    </div>
  );
}

