import { useEffect, useState } from "react";
import { CheckCircle2, GraduationCap, X } from "lucide-react";
import { toUserErrorMessage } from "../../utils/errors";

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
      onClose();
    } catch (error) {
      onToast(toUserErrorMessage(error, "Could not complete module."));
    } finally {
      setIsCompleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="completion-prompt-title"
      className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-6 text-[var(--color-ink)] shadow-[0_24px_70px_rgba(27,39,47,0.2)]"
    >
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-[var(--color-panel-subtle)] p-2 text-[var(--color-accent)]">
          <GraduationCap className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 id="completion-prompt-title" className="text-base font-bold">
            Ready to complete this module?
          </h3>
          <p className="mt-1.5 text-xs leading-5 text-[var(--color-muted)]">
            Take the mastery quiz to check your understanding, or finish now to
            mark this module complete and unlock the next available lesson.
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
        <button
          disabled={!nodeId}
          onClick={() => {
            if (nodeId) void onStartDiagnostic(nodeId);
          }}
          className="flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--color-panel)] transition hover:brightness-95 disabled:opacity-50"
        >
          <CheckCircle2 className="h-4 w-4" />
          Take mastery quiz
        </button>
        <button
          disabled={!nodeId || isCompleting}
          onClick={() => void handleCompleteNow()}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4 py-2.5 text-xs font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)] disabled:opacity-50"
        >
          {isCompleting ? "Completing..." : "Complete now"}
        </button>
        <button
          onClick={onClose}
          className="rounded-lg px-4 py-2 text-xs font-medium text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
        >
          Keep studying
        </button>
      </div>
    </div>
  );
}
