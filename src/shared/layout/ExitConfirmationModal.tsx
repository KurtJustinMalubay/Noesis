import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DoorOpen, LoaderCircle, X } from "lucide-react";

interface ExitConfirmationModalProps {
  onCancel: () => void;
  onConfirm: () => Promise<void>;
  onError: (error: unknown) => void;
}

export function ExitConfirmationModal({
  onCancel,
  onConfirm,
  onError,
}: ExitConfirmationModalProps) {
  const [isExiting, setIsExiting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const isExitingRef = useRef(false);
  const onCancelRef = useRef(onCancel);
  const onErrorRef = useRef(onError);
  onCancelRef.current = onCancel;
  onErrorRef.current = onError;

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!isExitingRef.current) onCancelRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  const confirmExit = async () => {
    if (isExitingRef.current) return;
    isExitingRef.current = true;
    setIsExiting(true);
    try {
      await onConfirm();
      onCancelRef.current();
    } catch (error) {
      isExitingRef.current = false;
      setIsExiting(false);
      onErrorRef.current(error);
    }
  };

  return createPortal(
    <div
      className="exit-confirmation-backdrop fixed inset-0 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-md"
      style={{ zIndex: "calc(var(--z-confirm) + 1)" }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !isExitingRef.current) {
          onCancelRef.current();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        data-exit-confirmation
        aria-modal="true"
        aria-labelledby="exit-confirmation-title"
        aria-describedby="exit-confirmation-description"
        className="exit-confirmation-panel relative w-full max-w-[360px] rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel)] p-5 text-[var(--color-ink)] shadow-[0_24px_64px_-12px_rgba(15,23,42,0.3)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
              <DoorOpen className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 pt-0.5">
              <h2
                id="exit-confirmation-title"
                className="text-sm font-semibold tracking-tight text-[var(--color-ink)]"
              >
                Are you sure you want to leave?
              </h2>
              <p
                id="exit-confirmation-description"
                className="mt-1 text-xs leading-5 text-[var(--color-muted)]"
              >
                Unsaved changes or active generation will stop.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!isExitingRef.current) onCancelRef.current();
            }}
            disabled={isExiting}
            aria-label="Close exit dialog"
            className="rounded-lg p-1 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={() => {
              if (!isExitingRef.current) onCancelRef.current();
            }}
            disabled={isExiting}
            className="min-h-9 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4 text-xs font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirmExit()}
            disabled={isExiting}
            className="inline-flex min-h-9 min-w-[92px] items-center justify-center gap-1.5 rounded-xl bg-[var(--color-accent)] px-4 text-xs font-semibold text-white transition hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] disabled:cursor-wait disabled:opacity-70"
          >
            {isExiting && (
              <LoaderCircle
                className="h-3.5 w-3.5 animate-spin"
                aria-hidden="true"
              />
            )}
            <span>{isExiting ? "Exitingâ€¦" : "Exit"}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}


