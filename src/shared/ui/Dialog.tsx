import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { getTopPopup } from "./popupLayerLogic";
import { PopupTierProvider } from "./PopupRoot";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  descriptionId?: string;
  children: ReactNode;
  backdropClassName?: string;
  panelClassName?: string;
  zIndex?: number;
  role?: "dialog" | "alertdialog";
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  preventClose?: boolean;
  mobilePresentation?: "center" | "sheet";
  "data-testid"?: string;
}

export function Dialog({
  open,
  onClose,
  titleId,
  descriptionId,
  children,
  backdropClassName = "",
  panelClassName = "",
  zIndex = 90,
  role = "dialog",
  initialFocusRef,
  preventClose = false,
  mobilePresentation = "center",
  "data-testid": dataTestId,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const preventCloseRef = useRef(preventClose);
  onCloseRef.current = onClose;
  preventCloseRef.current = preventClose;

  useEffect(() => {
    if (!open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (initialFocusRef?.current ?? panelRef.current)?.focus?.({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // If a popup is topmost (e.g. popover inside this modal), let PopupRoot handle it.
        if (getTopPopup()) return;
        event.preventDefault();
        event.stopPropagation();
        if (!preventCloseRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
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

  if (!open) return null;

  return createPortal(
    <PopupTierProvider tier="modal-popover">
      <div
        className={`motion-modal-overlay fixed inset-0 flex ${
          mobilePresentation === "sheet"
            ? "modal-shell-sheet-overlay items-end justify-center p-0 shell:items-center shell:p-4"
            : "items-center justify-center p-[max(0.75rem,env(safe-area-inset-top))_max(0.75rem,env(safe-area-inset-right))_max(0.75rem,env(safe-area-inset-bottom))_max(0.75rem,env(safe-area-inset-left))] shell:p-4"
        } ${backdropClassName}`}
        data-presence="visible"
        style={{ zIndex }}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget && !preventCloseRef.current) {
            onCloseRef.current();
          }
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
          className={`max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1.5rem)] ${panelClassName}`}
        >
          {children}
        </div>
      </div>
    </PopupTierProvider>,
    document.body,
  );
}
