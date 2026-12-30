import { useEffect, useState } from "react";
import { CheckCircle2, GraduationCap, X } from "lucide-react";
import { toUserErrorMessage } from "../../../components/../utils/errors";
import { awardXp, getGamificationSnapshot } from "../../../db/repositories/gamificationRepo";
import { emitGamificationUpdate } from "../../../hooks/useGamification";
import { SessionPayoffPanel } from "../../quiz/components/SessionPayoffPanel";

export interface CompletionPromptModalProps {
  nodeId: string | null;
  onStartDiagnostic: (nodeId: string) => Promise<void>;
  onCompleteNode: (nodeId: string) => Promise<void>;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export function CompletionPromptModal({
  nodeId,
  onStartDiagnostic,
  onCompleteNode,
  onToast,
  onClose,
}: CompletionPromptModalProps) {
  const [isCompleting, setIsCompleting] = useState(false);
  const [payoff, setPayoff] = useState<{
    xpGained: number;
    dailyXp: number;
    dailyGoal: number;
    completedQuestTitles: string[];
  } | null>(null);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isCompleting) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [isCompleting, onClose]);

  const handleCompleteNow = async () => {
    if (!nodeId) return;
    setIsCompleting(true);
    try {
      await onCompleteNode(nodeId);
      let xpGained = 0;
      try {
        // TODO(gamification): if node was already mastered before, node_repair would be more accurate.
        const result = await awardXp({
          eventType: "node_complete",
          referenceId: nodeId,
        });
        xpGained = result.awarded;
        const snapshot = await getGamificationSnapshot();
        setPayoff({
          xpGained,
          dailyXp: snapshot.progress.dailyXp,
          dailyGoal: snapshot.progress.dailyGoal,
          completedQuestTitles: snapshot.quests
            .filter((quest) => quest.completed)
            .map((quest) => quest.title),
        });
        emitGamificationUpdate();
      } catch {
        // Completion succeeded; payoff is best-effort.
        onClose();
        return;
      }
    } catch (error) {
      onToast(toUserErrorMessage(error, "Couldn't complete lesson."));
    } finally {
      setIsCompleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="completion-prompt-title"
      className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel)] p-6 text-[var(--color-ink)] shadow-[0_24px_70px_rgba(27,39,47,0.2)]"
    >
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-[var(--color-panel-subtle)] p-2 text-[var(--color-accent)]">
          <GraduationCap className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 id="completion-prompt-title" className="text-base font-bold">
            Finish this lesson?
          </h3>
          <p className="mt-1.5 text-xs leading-5 text-[var(--color-muted)]">
            Take a quiz to check your understanding, or mark this lesson
            complete to unlock the next available lesson.
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Keep studying"
          className="rounded-lg p-1 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-5 grid gap-2">
        {payoff ? (
          <>
            <SessionPayoffPanel
              summary={{
                xpGained: payoff.xpGained,
                accuracyPercent: 100,
                dailyXp: payoff.dailyXp,
                dailyGoal: payoff.dailyGoal,
                completedQuestTitles: payoff.completedQuestTitles,
              }}
              title="Lesson complete"
              compact
            />
            <button
              onClick={onClose}
              className="btn-tactile rounded-lg bg-[var(--color-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--color-panel)] transition hover:brightness-95"
            >
              Continue
            </button>
          </>
        ) : (
          <>
            <button
              disabled={!nodeId}
              onClick={() => {
                if (nodeId) void onStartDiagnostic(nodeId);
              }}
              className="btn-tactile flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--color-panel)] transition hover:brightness-95 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              Take quiz
            </button>
            <button
              disabled={!nodeId || isCompleting}
              onClick={() => void handleCompleteNow()}
              className="btn-tactile rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4 py-2.5 text-xs font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)] disabled:opacity-50"
            >
              {isCompleting ? "Completing…" : "Complete now"}
            </button>
            <button
              onClick={onClose}
              className="rounded-lg px-4 py-2 text-xs font-medium text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
            >
              Keep studying
            </button>
          </>
        )}
      </div>
    </div>
  );
}

