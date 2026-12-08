import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useNoesisStore } from "../store/useNoesisStore";
import { PrivacyTermsContent } from "./PrivacyTermsContent";

export function PrivacyNoticeModal({
  onClose,
  onToast,
}: {
  onClose: () => void;
  onToast: (message: string) => void;
}) {
  const store = useNoesisStore();
  const content = useRef<HTMLDivElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    content.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key !== "Tab") return;
      event.preventDefault();
      if (event.shiftKey) {
        if (document.activeElement === content.current) {
          continueButton.current?.focus();
        } else {
          content.current?.focus();
        }
      } else if (document.activeElement === continueButton.current) {
        content.current?.focus();
      } else {
        continueButton.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      previousFocus.current?.focus();
    };
  }, []);

  const acknowledge = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await store.setPreferences({
        ...store.preferences,
        privacyAcknowledged: true,
      });
      onToast("Disclosure acknowledged. You can reopen it in Settings.");
      onClose();
    } catch (error) {
      onToast(
        error instanceof Error
          ? error.message
          : "Could not save your acknowledgement."
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-notice-title"
      className="flex max-h-[min(86vh,760px)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-ink)] shadow-[0_24px_70px_rgba(27,39,47,0.22)]"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-[var(--color-border)] px-6 py-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="privacy-notice-title" className="text-base font-bold">
            Terms &amp; Privacy
          </h2>
          <p className="text-xs text-[var(--color-muted)]">
            Please review this draft data-use notice before continuing.
          </p>
        </div>
      </header>
      <div
        ref={content}
        tabIndex={0}
        aria-label="Draft Terms and Privacy notice content"
        className="min-h-0 flex-1 overflow-y-auto px-6 py-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
      >
        <PrivacyTermsContent />
      </div>
      <footer className="flex shrink-0 justify-end border-t border-[var(--color-border)] px-6 py-4">
        <button
          ref={continueButton}
          type="button"
          disabled={isSaving}
          onClick={() => void acknowledge()}
          className="rounded-lg bg-[var(--color-accent-button)] px-4 py-2.5 text-sm font-semibold text-[var(--color-accent-foreground)] transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-60"
        >
          {isSaving ? "Saving…" : "I understand, continue"}
        </button>
      </footer>
    </section>
  );
}
