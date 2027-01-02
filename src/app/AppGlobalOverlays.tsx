import { AnimatedPresence } from "../shared/layout/AnimatedPresence";
import { BootSplash } from "../shared/layout/BootSplash";
import { ExitConfirmationModal } from "../shared/layout/ExitConfirmationModal";
import { NotificationConsentModal } from "../shared/layout/NotificationConsentModal";
import { FloatingFocusTimer } from "../features/gamification/components/FloatingFocusTimer";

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
      <FloatingFocusTimer />
      <AnimatedPresence
        present={Boolean(toastMessage)}
        motion="toast"
        className="app-toast pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[var(--z-toast)] flex justify-center px-3 shell:bottom-6 shell:px-4"
        exitDuration={170}
      >
        {toastMessage ? (
          <div
            role="status"
            aria-live="polite"
            className="max-w-md break-words [overflow-wrap:anywhere] rounded-card border border-hairline bg-overlay px-4 py-2.5 text-[13px] font-medium text-ink-1 shadow-overlay"
          >
            {toastMessage}
          </div>
        ) : null}
      </AnimatedPresence>
    </>
  );
}
