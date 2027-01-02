import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatedPresence } from "../layout/AnimatedPresence";
import { getTopPopup } from "./popupLayerLogic";
import { PopupTierProvider } from "./PopupRoot";
import { ICON_STROKE_WIDTH } from "./Icon";

export type ModalPresentation = "sheet" | "fullscreen";

const SHELL_MAX_WIDTH_CLASSES: Record<string, string> = {
  "max-w-sm": "shell:max-w-sm",
  "max-w-md": "shell:max-w-md",
  "max-w-lg": "shell:max-w-lg",
  "max-w-xl": "shell:max-w-xl",
  "max-w-2xl": "shell:max-w-2xl",
  "max-w-3xl": "shell:max-w-3xl",
  "max-w-4xl": "shell:max-w-4xl",
  "max-w-5xl": "shell:max-w-5xl",
};

export interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  descriptionId?: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  footer?: ReactNode;
  presentation?: ModalPresentation;
  role?: "dialog" | "alertdialog";
  zIndex?: number;
  preventClose?: boolean;
  hideCloseButton?: boolean;
  closeLabel?: string;
  maxWidthClassName?: string;
  panelClassName?: string;
  bodyClassName?: string;
  overlayClassName?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  "data-testid"?: string;
  children: ReactNode;
}

export function ModalShell({
  open,
  onClose,
  titleId,
  descriptionId,
  title,
  subtitle,
  headerActions,
  footer,
  presentation = "sheet",
  role = "dialog",
  zIndex,
  preventClose = false,
  hideCloseButton = false,
  closeLabel = "Close dialog",
  maxWidthClassName = "max-w-lg",
  panelClassName = "",
  bodyClassName = "",
  overlayClassName = "",
  initialFocusRef,
  "data-testid": dataTestId,
  children,
}: ModalShellProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const preventCloseRef = useRef(preventClose);
  onCloseRef.current = onClose;
  preventCloseRef.current = preventClose;

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const target = initialFocusRef?.current ?? panelRef.current;
    target?.focus?.({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (getTopPopup()) return;
        event.preventDefault();
        event.stopPropagation();
        if (!preventCloseRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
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

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [open, initialFocusRef]);

  const isSheet = presentation === "sheet";
  const resolvedShellMaxWidth =
    SHELL_MAX_WIDTH_CLASSES[maxWidthClassName] ?? maxWidthClassName;

  const resolvedOverlayClass = `motion-modal-overlay fixed inset-0 z-[var(--z-modal)] flex justify-center bg-[var(--color-scrim)] backdrop-blur-[2px] ${
    isSheet
      ? "modal-shell-sheet-overlay items-end shell:items-center shell:p-4"
      : "modal-shell-fullscreen-overlay items-stretch shell:items-center shell:p-4"
  } ${overlayClassName}`;

  const resolvedPanelClass = `modal-shell-panel flex w-full flex-col overflow-hidden bg-[var(--surface-overlay)] text-[var(--ink-1)] shadow-[var(--shadow-overlay)] outline-none ${
    isSheet
      ? `max-h-[92dvh] rounded-t-[var(--radius-sheet)] border border-b-0 border-[var(--border-hairline)] ${footer ? "" : "pb-[env(safe-area-inset-bottom)]"} shell:max-h-[88dvh] ${resolvedShellMaxWidth} shell:rounded-[var(--radius-modal)] shell:border-b shell:pb-0`
      : `h-[100dvh] rounded-none border-0 pt-[env(safe-area-inset-top)] ${footer ? "" : "pb-[env(safe-area-inset-bottom)]"} shell:h-auto shell:max-h-[88dvh] ${resolvedShellMaxWidth} shell:rounded-[var(--radius-modal)] shell:border shell:border-[var(--border-hairline)] shell:pt-0 shell:pb-0`
  } ${panelClassName}`;

  return createPortal(
    <PopupTierProvider tier="modal-popover">
      <AnimatedPresence
        present={open}
        motion="modal"
        exitDuration={180}
        className={resolvedOverlayClass}
        style={zIndex ? { zIndex } : undefined}
        onBackdropClick={() => {
          if (!preventCloseRef.current) onCloseRef.current();
        }}
      >
        <div
          ref={panelRef}
          role={role}
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          tabIndex={-1}
          data-testid={dataTestId}
          data-presentation={presentation}
          className={resolvedPanelClass}
        >
          {isSheet && (
            <div aria-hidden="true" className="mobile-sheet-handle" />
          )}

          {(title || !hideCloseButton || headerActions) && (
            <header className="flex shrink-0 items-start justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3 shell:gap-3 shell:px-6 shell:py-4">
              <div className="min-w-0 flex-1">
                {title && (
                  <h2
                    id={titleId}
                    className="truncate text-[16px] font-semibold tracking-[-0.015em] text-[var(--ink-1)]"
                  >
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p
                    id={descriptionId}
                    className="mt-0.5 text-[13px] leading-5 text-[var(--ink-2)]"
                  >
                    {subtitle}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {headerActions}
                {!hideCloseButton && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label={closeLabel}
                    title={closeLabel}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] text-[var(--ink-2)] transition-colors duration-[120ms] hover:bg-[var(--color-hover)] hover:text-[var(--ink-1)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:h-8 shell:w-8"
                  >
                    <X
                      className="h-4 w-4"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>
            </header>
          )}

          <div
            className={`min-h-0 flex-1 overflow-y-auto px-4 py-4 shell:px-6 ${bodyClassName}`}
          >
            {children}
          </div>

          {footer && (
            <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border-hairline)] bg-[var(--surface-overlay)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shell:px-6 shell:py-3.5">
              {footer}
            </footer>
          )}
        </div>
      </AnimatedPresence>
    </PopupTierProvider>,
    document.body
  );
}
