import { useEffect, useRef, useState, type FormEvent } from "react";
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
import { isTtsSupported, speakWithAppVoice, stopSpeaking } from "../../../components/../utils/speech";
import type {
  DueFlashcard,
  WorkspaceFlashcard,
} from "../../../components/../db/repositories/flashcardRepo";
import type { ReviewGrade } from "../../../components/../engine/sm2Scheduler";
import type { GraphNode } from "../../../components/../types/domain";
import { RichContent } from "../../../shared/ui/RichContent";
export function ReviewQueueModal({
  workspaceId,
  selectedNodeId,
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
}: {
  workspaceId: string | null;
  selectedNodeId: string | null;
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
}) {
  const [activeView, setActiveView] = useState<"study" | "library">("study");
  const [revealed, setRevealed] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [isGrading, setIsGrading] = useState(false);
  const [libraryCards, setLibraryCards] = useState<WorkspaceFlashcard[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [editingCard, setEditingCard] = useState<WorkspaceFlashcard | null>(
    null
  );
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
  const current = dueCards[0];

  useEffect(() => {
    stopSpeaking();
    setIsSpeakingCard(false);
  }, [current?.id, revealed]);

  useEffect(() => {
    return () => stopSpeaking();
  }, []);
  const totalCards = reviewedCount + dueCards.length;
  const progressPercent = totalCards
    ? Math.round((reviewedCount / totalCards) * 100)
    : 0;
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

  const handleRate = async (grade: ReviewGrade) => {
    if (!current || isGradingRef.current) return;
    isGradingRef.current = true;
    setIsGrading(true);
    try {
      await onGrade(current, grade);
      setReviewedCount((count) => count + 1);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    } finally {
      setRevealed(false);
      isGradingRef.current = false;
      setIsGrading(false);
    }
  };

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
        if (!revealed) setRevealed(true);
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
  }, [activeView, current, handleRate, revealed]);

  const startCreating = () => {
    setEditingCard(null);
    setIsCreating(true);
    setFormNodeId(availableNodes[0]?.id ?? "");
    setFrontDraft("");
    setBackDraft("");
    setFormError(null);
    setConfirmingDeleteId(null);
  };

  const startEditing = (card: WorkspaceFlashcard) => {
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

  const closeEditor = () => {
    setIsCreating(false);
    setEditingCard(null);
    setFormError(null);
  };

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
  }, [editingCard, isCreating, onClose]);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="flashcards-title"
      tabIndex={-1}
      className="flex max-h-[92vh] min-h-[min(680px,88vh)] w-full max-w-3xl flex-col overflow-hidden rounded-[24px] border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-ink)] shadow-[0_24px_70px_rgba(27,39,47,0.2)] outline-none"
    >
      <header className="border-b border-[var(--color-border)] px-5 py-4 sm:px-7">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="min-w-0">
              <h2
                id="flashcards-title"
                className="text-lg font-bold tracking-tight text-[var(--color-ink)]"
              >
                Flashcards
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close flashcards"
            className="rounded-xl p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-3">
          <div
            role="group"
            aria-label="Flashcard activity"
            className="flex rounded-xl bg-[var(--color-panel-subtle)] p-1"
          >
            <button
              type="button"
              aria-pressed={activeView === "study"}
              onClick={() => {
                closeEditor();
                setActiveView("study");
              }}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                activeView === "study"
                  ? "bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm"
                  : "text-[var(--color-muted)] hover:text-[var(--color-ink)]"
              }`}
            >
              Study
            </button>
            <button
              type="button"
              aria-pressed={activeView === "library"}
              onClick={() => setActiveView("library")}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                activeView === "library"
                  ? "bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm"
                  : "text-[var(--color-muted)] hover:text-[var(--color-ink)]"
              }`}
            >
              Browse
            </button>
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-7 sm:py-5">
        {activeView === "study" ? (
          <>
            <div className="mb-5">
              <div className="mb-2 flex items-center justify-between text-xs font-medium text-[var(--color-muted)]">
                <span>
                  {current
                    ? `Card ${reviewedCount + 1} of ${totalCards}`
                    : reviewedCount
                      ? "Session progress"
                      : "Ready when you are"}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Flashcard session progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent}
                className="h-2 overflow-hidden rounded-full bg-[var(--color-border)]"
              >
                <div
                  className="h-full rounded-full bg-[var(--color-accent)] transition-[width] duration-300 motion-reduce:transition-none"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {!current ? (
              <div className="flex min-h-[280px] flex-col items-center justify-center rounded-3xl border border-dashed border-[var(--color-border-strong)] bg-[var(--color-panel-subtle)] px-6 py-8 text-center">
                <div className="rounded-[var(--radius-card)] bg-[var(--color-success)]/10 p-3 text-[var(--color-success)]">
                  <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
                </div>
                <h3 className="mt-3 text-lg font-bold text-[var(--color-ink)]">
                  {reviewedCount > 0
                    ? "Nice work. Session complete."
                    : "You're all caught up"}
                </h3>
                <p className="mt-1 max-w-md text-sm leading-5 text-[var(--color-muted)]">
                  {reviewedCount > 0
                    ? `You studied ${reviewedCount} card${reviewedCount === 1 ? "" : "s"}.`
                    : "No cards are due right now."}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveView("library")}
                    className="rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] px-4 py-2.5 text-sm font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]"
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
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--color-accent-foreground)] transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add card
                  </button>
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-2xl">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <span className="max-w-[60%] truncate rounded-full border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--color-muted)]">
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
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                          isSpeakingCard
                            ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                            : "text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                        }`}
                      >
                        {isSpeakingCard ? (
                          <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {isSpeakingCard ? "Stop" : "Listen"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        startEditing(current);
                        setActiveView("library");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit card
                    </button>
                  </div>
                </div>
                <div className="relative min-h-[260px] overflow-hidden rounded-3xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-6 sm:p-8">
                  <div className="absolute left-0 top-0 h-1 w-full bg-[var(--color-accent)]/70" />
                  <div className="mb-4">
                    <span className="text-[11px] font-bold text-[var(--color-accent)]">
                      {revealed ? "Answer" : "Prompt"}
                    </span>
                  </div>
                  <RichContent className="prose prose-base max-w-none select-text font-semibold leading-8 text-[var(--color-ink)]">
                    {current.front}
                  </RichContent>
                  {revealed && (
                    <RichContent className="prose prose-base mt-7 max-w-none select-text border-t border-[var(--color-border)] pt-6 leading-7 text-[var(--color-ink)]">
                      {current.back}
                    </RichContent>
                  )}
                </div>

                {!revealed ? (
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    aria-keyshortcuts="Space"
                    className="mt-4 w-full rounded-[var(--radius-card)] bg-[var(--color-accent)] py-3.5 text-sm font-bold text-[var(--color-accent-foreground)] transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
                  >
                    Show answer
                    <span className="ml-2 text-xs font-medium opacity-80">
                      Space
                    </span>
                  </button>
                ) : (
                  <>
                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <button
                        type="button"
                        disabled={isGrading}
                        onClick={() => void handleRate(0)}
                        aria-keyshortcuts="1"
                        aria-label="Again"
                        title="Show again soon"
                        className="flex items-center justify-center rounded-[var(--radius-card)] border border-[var(--color-warning)]/70 bg-[var(--color-warning)]/20 px-2 py-4 text-sm font-semibold text-[var(--color-ink)] transition hover:brightness-95 disabled:opacity-60"
                      >
                        Again
                      </button>
                      <button
                        type="button"
                        disabled={isGrading}
                        onClick={() => void handleRate(1)}
                        aria-keyshortcuts="2"
                        aria-label="Hard"
                        title="Remembered with effort"
                        className="flex items-center justify-center rounded-[var(--radius-card)] border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 px-2 py-4 text-sm font-semibold text-[var(--color-ink)] transition hover:brightness-95 disabled:opacity-60"
                      >
                        Hard
                      </button>
                      <button
                        type="button"
                        disabled={isGrading}
                        onClick={() => void handleRate(2)}
                        aria-keyshortcuts="3"
                        aria-label="Good"
                        title="Remembered"
                        className="flex items-center justify-center rounded-[var(--radius-card)] border border-[var(--color-accent)]/70 bg-[var(--color-accent-soft)] px-2 py-4 text-sm font-semibold text-[var(--color-ink)] transition hover:brightness-95 disabled:opacity-60"
                      >
                        Good
                      </button>
                      <button
                        type="button"
                        disabled={isGrading}
                        onClick={() => void handleRate(3)}
                        aria-keyshortcuts="4"
                        aria-label="Easy"
                        title="Very easy"
                        className="flex items-center justify-center rounded-[var(--radius-card)] border border-[var(--color-success)]/70 bg-[var(--color-success)]/20 px-2 py-4 text-sm font-semibold text-[var(--color-ink)] transition hover:brightness-95 disabled:opacity-60"
                      >
                        Easy
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="mx-auto max-w-2xl">
            {isCreating || editingCard ? (
              <form onSubmit={handleSaveCard} className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-[var(--color-ink)]">
                      {editingCard ? "Edit flashcard" : "Create card"}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeEditor}
                    aria-label="Cancel editing"
                    className="rounded-lg p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                {editingCard ? (
                  <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4 py-3">
                    <span className="block text-[11px] font-bold text-[var(--color-muted)]">
                      Lesson
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-[var(--color-ink)]">
                      {editingCard.node_title}
                    </span>
                  </div>
                ) : (
                  <label className="block text-sm font-semibold text-[var(--color-ink)]">
                    Lesson
                    <select
                      value={formNodeId}
                      onChange={(event) => setFormNodeId(event.target.value)}
                      className="mt-2 block w-full rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-panel)] px-3 py-2.5 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent)]/20"
                    >
                      {availableNodes.map((node) => (
                        <option key={node.id} value={node.id}>
                          {node.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block text-sm font-semibold text-[var(--color-ink)]">
                  Prompt
                  <textarea
                    autoFocus
                    rows={4}
                    value={frontDraft}
                    onChange={(event) => setFrontDraft(event.target.value)}
                    placeholder="What do you want to remember?"
                    className="mt-2 block w-full resize-y rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-panel)] px-4 py-3 text-sm font-normal leading-6 text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent)]/20"
                  />
                </label>
                <label className="block text-sm font-semibold text-[var(--color-ink)]">
                  Answer
                  <textarea
                    rows={5}
                    value={backDraft}
                    onChange={(event) => setBackDraft(event.target.value)}
                    placeholder="Write the answer in your own words."
                    className="mt-2 block w-full resize-y rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-panel)] px-4 py-3 text-sm font-normal leading-6 text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent)]/20"
                  />
                </label>
                {formError && (
                  <p role="alert" className="text-sm font-medium text-rose-700">
                    {formError}
                  </p>
                )}
                <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-4">
                  <button
                    type="button"
                    onClick={closeEditor}
                    className="rounded-xl px-4 py-2.5 text-sm font-semibold text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isSavingCard ||
                      (!editingCard && availableNodes.length === 0)
                    }
                    className="rounded-xl bg-[var(--color-accent)] px-5 py-2.5 text-sm font-bold text-[var(--color-accent-foreground)] transition hover:brightness-95 disabled:cursor-wait disabled:opacity-60"
                  >
                    {isSavingCard
                      ? "SavingÂ·"
                      : editingCard
                        ? "Save changes"
                        : "Add card"}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-[var(--color-ink)]">
                      Your cards
                    </h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={startCreating}
                      disabled={availableNodes.length === 0}
                      className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] px-3 py-2.5 text-xs font-bold transition hover:bg-[var(--color-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add card
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAiGeneratorOpen((open) => !open);
                        setAiGenerationError(null);
                      }}
                      disabled={availableNodes.length === 0}
                      className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-accent)] px-3 py-2.5 text-xs font-bold text-[var(--color-accent-foreground)] transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      Generate with AI
                    </button>
                  </div>
                </div>
                {isAiGeneratorOpen && (
                  <form
                    onSubmit={(event) => void handleGenerateAiFlashcards(event)}
                    className="mb-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3"
                  >
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="text-[11px] font-semibold">
                        Lesson
                        <select
                          value={aiNodeId}
                          onChange={(event) => setAiNodeId(event.target.value)}
                          className="mt-1 block w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-2 text-xs"
                        >
                          {availableNodes.map((node) => (
                            <option key={node.id} value={node.id}>
                              {node.title}
                              {node.is_hydrated === 1 ? "" : " Â· lesson not generated"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[11px] font-semibold">
                        Focus topic <span className="font-normal text-[var(--color-muted)]">(optional)</span>
                        <input
                          value={aiTopic}
                          onChange={(event) => setAiTopic(event.target.value)}
                          maxLength={160}
                          placeholder="e.g. eigenvalues"
                          className="mt-1 block w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-2 text-xs"
                        />
                      </label>
                    </div>
                    <p className="mt-2 text-[10px] leading-4 text-[var(--color-muted)]">
                      Uses this lesson and your notes.
                    </p>
                    {aiGenerationError && (
                      <p role="alert" className="mt-2 text-[11px] text-rose-700">
                        {aiGenerationError}
                      </p>
                    )}
                    <div className="mt-3 flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={isGeneratingAi}
                        onClick={() => setIsAiGeneratorOpen(false)}
                        className="rounded-lg px-3 py-2 text-[11px] font-semibold text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isGeneratingAi || !aiNodeId}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-3 py-2 text-[11px] font-bold text-[var(--color-accent-foreground)] disabled:opacity-50"
                      >
                        {isGeneratingAi ? (
                          <span className="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        {isGeneratingAi ? "GeneratingÂ·" : "Generate cards"}
                      </button>
                    </div>
                  </form>
                )}
                <label className="relative mb-4 block">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search cards"
                    aria-label="Search flashcards"
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] py-2.5 pl-10 pr-3 text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent)]/20"
                  />
                </label>
                {libraryError && (
                  <div
                    role="alert"
                    className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                  >
                    {libraryError}
                    <button
                      type="button"
                      onClick={retryLibraryLoad}
                      className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-bold transition hover:bg-rose-100"
                    >
                      Try again
                    </button>
                  </div>
                )}
                {isLoadingLibrary ? (
                  <div className="py-16 text-center text-sm text-[var(--color-muted)]">
                    Loading your cardsÂ·
                  </div>
                ) : libraryError ? null : filteredCards.length === 0 ? (
                  <div className="rounded-[var(--radius-card)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-panel-subtle)] px-5 py-12 text-center">
                    <Layers
                      className="mx-auto h-8 w-8 text-[var(--color-muted)]"
                      aria-hidden="true"
                    />
                    <h4 className="mt-3 font-bold text-[var(--color-ink)]">
                      {libraryCards.length
                        ? "No cards match that search"
                        : "Your deck starts here"}
                    </h4>
                    <p className="mt-1 text-sm text-[var(--color-muted)]">
                      {libraryCards.length
                        ? "Try a different prompt, answer, or lesson title."
                        : "Create a card for an idea you want to remember."}
                    </p>
                    {libraryCards.length === 0 && (
                      <button
                        type="button"
                        onClick={startCreating}
                        disabled={availableNodes.length === 0}
                        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[var(--color-accent)] px-4 py-2.5 text-sm font-bold text-[var(--color-accent-foreground)] transition hover:brightness-95 disabled:opacity-50"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Create your first card
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredCards.map((card) => (
                      <article
                        key={card.id}
                        className="rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] p-3 transition hover:border-[var(--color-border-strong)]"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <span className="inline-flex max-w-full truncate rounded-full bg-[var(--color-panel-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-muted)]">
                              {card.node_title}
                            </span>
                            <RichContent className="prose prose-sm mt-2 max-w-none font-semibold leading-6 text-[var(--color-ink)]">
                              {card.front}
                            </RichContent>
                            <RichContent className="prose prose-sm mt-1 max-h-16 overflow-hidden max-w-none leading-5 text-[var(--color-muted)]">
                              {card.back}
                            </RichContent>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startEditing(card)}
                              aria-label={`Edit card: ${card.front}`}
                              className="rounded-lg p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
                            >
                              <Pencil
                                className="h-4 w-4"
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
                              className="rounded-lg p-2 text-[var(--color-muted)] transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-600"
                            >
                              <Trash2
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </div>
                        {confirmingDeleteId === card.id && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2.5">
                            <p className="text-xs font-medium text-[var(--color-ink)]">
                              Remove this card permanently?
                            </p>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmingDeleteId(null)}
                                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
                              >
                                Keep it
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleRemoveCard(card)}
                                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700"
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
    </div>
  );
}

