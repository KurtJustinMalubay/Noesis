import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useNoesisStore } from "../../store/useNoesisStore";
import { ICON_STROKE_WIDTH } from "../ui/Icon";
import { CURRENT_TERMS_VERSION } from "../../utils/terms";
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
  const acceptCheckbox = useRef<HTMLInputElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    content.current?.focus({ preventScroll: true });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (content.current?.closest("[inert]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key !== "Tab") return;
      const focusTargets: (HTMLElement | null)[] = [
        content.current,
        acceptCheckbox.current,
        continueButton.current,
      ];
      const activeIndex = focusTargets.findIndex(
        (target) => target === document.activeElement
      );
      event.preventDefault();
      const nextIndex =
        activeIndex < 0
          ? 0
          : (activeIndex +
              (event.shiftKey ? focusTargets.length - 1 : 1)) %
            focusTargets.length;
      focusTargets[nextIndex]?.focus();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      const activeDialog =
        document.activeElement instanceof HTMLElement
          ? document.activeElement.closest('[aria-modal="true"]')
          : null;
      if (activeDialog && !activeDialog.closest("[inert]")) return;
      if (
        previousFocus.current?.isConnected &&
        !previousFocus.current.closest("[inert]")
      ) {
        previousFocus.current.focus();
      }
    };
  }, []);

  const acknowledge = async () => {
    if (isSaving || !accepted) return;
    setIsSaving(true);
    try {
      await store.setPreferences({
        ...store.preferences,
        privacyAcknowledged: true,
        termsAcceptedVersion: CURRENT_TERMS_VERSION,
      });
      onToast("Terms accepted. You can review them again in Settings.");
      onClose();
    } catch (error) {
      onToast(
        error instanceof Error
          ? error.message
          : "Couldn't save your acceptance."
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
      className="flex max-h-[min(86vh,760px)] w-full max-w-2xl flex-col overflow-hidden rounded-modal border border-hairline bg-overlay text-ink-1 shadow-overlay"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-hairline px-6 py-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <ShieldCheck className="h-5 w-5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
        </span>
        <div>
          <h2 id="privacy-notice-title" className="text-base font-bold text-ink-1">
            Terms of Service &amp; Privacy Notice
          </h2>
          <p className="text-xs text-ink-2">
            Review the agreement and privacy details before continuing.
          </p>
        </div>
      </header>
      <div
        ref={content}
        tabIndex={0}
        aria-label="Terms of Service and Privacy Notice"
        className="min-h-0 flex-1 overflow-y-auto px-6 py-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
      >
        <PrivacyTermsContent />
      </div>
      <footer className="flex shrink-0 flex-col gap-3 border-t border-hairline px-6 py-4">
        <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-ink-1">
          <input
            ref={acceptCheckbox}
            type="checkbox"
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
          />
          <span>
            I have read and agree to the Terms of Service and acknowledge the
            Privacy Notice.
          </span>
        </label>
        <button
          ref={continueButton}
          type="button"
          aria-disabled={isSaving || !accepted}
          onClick={() => void acknowledge()}
          className={`min-h-11 self-end rounded-lg bg-[var(--color-accent-button)] px-4 py-2.5 text-sm font-semibold text-[var(--color-accent-foreground)] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] ${
            isSaving || !accepted
              ? "cursor-not-allowed opacity-60"
              : "hover:brightness-95"
          }`}
        >
          {isSaving ? "Saving…" : "Accept and continue"}
        </button>
      </footer>
    </section>
  );
}


