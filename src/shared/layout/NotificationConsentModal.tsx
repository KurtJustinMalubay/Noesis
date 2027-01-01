import { Bell } from "lucide-react";
import { isAndroidApp } from "../../utils/platform";
import { Dialog } from "../ui/Dialog";

interface NotificationConsentModalProps {
  isOpen: boolean;
  error?: string | null;
  onEnable: () => void;
  onDismiss: () => void;
}

export function NotificationConsentModal({
  isOpen,
  error,
  onEnable,
  onDismiss,
}: NotificationConsentModalProps) {
  const isAndroid = isAndroidApp();
  return (
    <Dialog
      open={isOpen}
      onClose={onDismiss}
      titleId="notification-consent-title"
      zIndex={100}
      backdropClassName="bg-[var(--color-scrim)]"
      panelClassName="w-full max-w-md rounded-modal border border-hairline bg-overlay p-5 text-ink-1 shadow-overlay"
    >
      <div className="flex items-center gap-2">
        <Bell className="h-4 w-4 text-[var(--color-accent)]" />
        <h2
          id="notification-consent-title"
          className="font-serif text-lg font-semibold"
        >
          Enable native notifications?
        </h2>
      </div>
      <p className="mt-3 text-sm leading-6 text-ink-2">
        Noesis can show native notifications for upcoming calendar events,
        important errors, and updates. Calendar event titles and study space names
        may appear in notification banners.
      </p>
      <p className="mt-2 text-xs leading-5 text-ink-2">
        {isAndroid
          ? "Android may ask for notification permission. You can change this later in the app's notification settings."
          : "After you opt in, your operating system controls whether notifications can appear. If they are blocked, enable Noesis in your system notification settings."}
      </p>
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-hairline bg-well px-3 py-2 text-xs leading-5 text-ink-1"
        >
          {error}
        </p>
      )}
      <footer className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-lg border border-hairline px-3 py-2 text-xs font-semibold text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1"
        >
          Not now
        </button>
        <button
          type="button"
          onClick={onEnable}
          className="rounded-lg bg-[var(--color-accent)] px-3 py-2 text-xs font-semibold text-[var(--color-accent-foreground)] transition hover:brightness-95"
        >
          Enable notifications
        </button>
      </footer>
    </Dialog>
  );
}


