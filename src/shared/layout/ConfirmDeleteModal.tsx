import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Archive, LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "../ui/Button";
import { ICON_STROKE_WIDTH } from "../ui/Icon";

export interface DeleteImpactItem {
  label: string;
  value: ReactNode;
}

interface ConfirmDeleteModalProps {
  title: string;
  itemName: string;
  description: ReactNode;
  impactItems?: DeleteImpactItem[];
  mode?: "archive" | "delete";
  deleteLabel?: string;
  confirmationPhrase?: string;
  children?: ReactNode;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
  onError: (error: unknown) => void;
}

export function ConfirmDeleteModal({
  title,
  itemName,
  description,
  impactItems = [],
  mode = "delete",
  deleteLabel = "Delete permanently",
  confirmationPhrase,
  children,
  onCancel,
  onConfirm,
  onError,
}: ConfirmDeleteModalProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [enteredPhrase, setEnteredPhrase] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const isDeletingRef = useRef(false);
  const onCancelRef = useRef(onCancel);
  const onErrorRef = useRef(onError);
  onCancelRef.current = onCancel;
  onErrorRef.current = onError;

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    cancelButtonRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!isDeletingRef.current) onCancelRef.current();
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

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  const handleConfirm = async () => {
    if (
      isDeletingRef.current ||
      (confirmationPhrase !== undefined && enteredPhrase !== confirmationPhrase)
    ) {
      return;
    }
    isDeletingRef.current = true;
    setIsDeleting(true);
    try {
      await onConfirm();
      onCancelRef.current();
    } catch (error) {
      isDeletingRef.current = false;
      setIsDeleting(false);
      onErrorRef.current(error);
    }
  };

  return createPortal(
    <div
      className="confirm-delete-backdrop fixed inset-0 flex items-center justify-center bg-[var(--color-scrim)] p-4 backdrop-blur-[2px]"
      style={{ zIndex: "var(--z-confirm)" }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !isDeletingRef.current) {
          onCancelRef.current();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        data-confirm-delete
        aria-modal="true"
        aria-labelledby="confirm-delete-title"
        aria-describedby="confirm-delete-description"
        className="confirm-delete-panel max-h-[90dvh] w-full max-w-[420px] overflow-y-auto rounded-modal border border-hairline bg-overlay p-5 text-ink-1 shadow-overlay sm:p-6"
      >
        <div className="flex items-start gap-2.5">
          {mode === "archive" ? (
            <Archive
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-danger"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          )}
          <div className="min-w-0">
            <h2
              id="confirm-delete-title"
              className="font-serif text-[19px] font-medium leading-snug tracking-[-0.015em] text-ink-1"
            >
              {title}
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-ink-2">
              <strong className="break-words font-medium text-ink-1">
                “{itemName}”
              </strong>
            </p>
          </div>
        </div>

        <p
          id="confirm-delete-description"
          className="mt-3 text-[13px] leading-5 text-ink-2"
        >
          {description}
        </p>

        {impactItems.length > 0 && (
          <dl className="mt-4 divide-y divide-hairline border-y border-hairline">
            {impactItems.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-4 py-2 text-[13px]"
              >
                <dt className="text-ink-2">{item.label}</dt>
                <dd className="text-right font-mono font-medium tabular-nums text-ink-1">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {children}

        {confirmationPhrase !== undefined && (
          <label className="mt-4 block text-[13px] text-ink-2">
            Type <strong className="font-medium text-ink-1">{confirmationPhrase}</strong> to confirm.
            <input
              autoComplete="off"
              value={enteredPhrase}
              onChange={(event) => setEnteredPhrase(event.target.value)}
              aria-label={`Type ${confirmationPhrase} to confirm`}
              className="mt-2 min-h-11 w-full rounded-control border border-hairline bg-well px-3 py-2 text-[13px] text-ink-1 outline-none transition-colors focus:border-[var(--color-accent)] shell:min-h-9"
            />
          </label>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button
            ref={cancelButtonRef}
            variant="secondary"
            onClick={() => {
              if (!isDeletingRef.current) onCancelRef.current();
            }}
            disabled={isDeleting}
          >
            Cancel
          </Button>
          {mode === "archive" ? (
            <Button
              variant="primary"
              onClick={() => void handleConfirm()}
              disabled={
                isDeleting ||
                (confirmationPhrase !== undefined &&
                  enteredPhrase !== confirmationPhrase)
              }
            >
              {isDeleting ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Archive className="h-3.5 w-3.5" aria-hidden />
              )}
              {isDeleting ? "Archiving…" : deleteLabel}
            </Button>
          ) : (
            <button
              type="button"
              onClick={() => void handleConfirm()}
              disabled={
                isDeleting ||
                (confirmationPhrase !== undefined &&
                  enteredPhrase !== confirmationPhrase)
              }
              className="inline-flex min-h-11 min-w-[92px] items-center justify-center gap-1.5 rounded-control bg-danger px-3.5 py-2 text-[13px] font-medium text-[var(--color-danger-foreground)] transition-[filter,transform,opacity] duration-[120ms] hover:brightness-105 active:scale-[0.985] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-danger-border)] disabled:cursor-wait disabled:opacity-60 shell:h-9 shell:min-h-9"
            >
              {isDeleting ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              )}
              {isDeleting ? "Deleting…" : deleteLabel}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}


