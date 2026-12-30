import { AnimatedPresence } from "../shared/layout/AnimatedPresence";
import { BootSplash } from "../shared/layout/BootSplash";
import { ExitConfirmationModal } from "../shared/layout/ExitConfirmationModal";
import { NotificationConsentModal } from "../shared/layout/NotificationConsentModal";

export interface AppGlobalOverlaysProps {
  isExitConfirmationOpen: boolean;
  onExitCancel: () => void;
  onExitConfirm: () => Promise<void>;
  onExitError: (error: unknown) => void;
  bootReady: boolean;
  bootStatus?: string;
  isNotificationConsentOpen: boolean;
  notificationConsentError: string | null;
  onEnableNativeNotifications: () => void;
  onDismissNotificationConsent: () => void;
  toastMessage: string | null | undefined;
}

export function AppGlobalOverlays({
  isExitConfirmationOpen,
  onExitCancel,
  onExitConfirm,
  onExitError,
  bootReady,
  bootStatus,
  isNotificationConsentOpen,
  notificationConsentError,
  onEnableNativeNotifications,
  onDismissNotificationConsent,
  toastMessage,
}: AppGlobalOverlaysProps) {
  return (
    <>
      {isExitConfirmationOpen && (
        <ExitConfirmationModal
          onCancel={onExitCancel}
          onConfirm={onExitConfirm}
          onError={onExitError}
        />
      )}
      <BootSplash ready={bootReady} status={bootStatus} />

      <NotificationConsentModal
        isOpen={isNotificationConsentOpen}
        error={notificationConsentError}
        onEnable={onEnableNativeNotifications}
        onDismiss={onDismissNotificationConsent}
      />
      <AnimatedPresence
        present={Boolean(toastMessage)}
        motion="toast"
        className="app-toast pointer-events-none fixed bottom-[5.25rem] right-5 z-[var(--z-toast)] shell:bottom-16"
        exitDuration={170}
      >
        {toastMessage ? (
          <div
            role="status"
            aria-live="polite"
            className="max-w-md rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] px-4 py-2.5 text-xs font-medium text-[var(--color-ink)] shadow-[0_12px_36px_rgba(31,43,51,0.18)]"
          >
            {toastMessage}
          </div>
        ) : null}
      </AnimatedPresence>
    </>
  );
}
