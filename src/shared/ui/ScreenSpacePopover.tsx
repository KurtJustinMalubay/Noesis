import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { getPopupRoot } from "./PopupRoot";

interface ScreenSpacePopoverProps {
  open: boolean;
  anchorRect: DOMRect | { top: number; left: number; right: number; bottom: number; width: number; height: number } | null;
  onClose: () => void;
  zIndex: number;
  children: ReactNode;
  width?: number;
  offset?: number;
  className?: string;
  role?: string;
  labelledBy?: string;
  /** Optional element to focus when opened. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Clicks inside these elements do not count as outside clicks. */
  excludeRefs?: Array<RefObject<HTMLElement | null>>;
  /** Clicks on elements matching this selector do not count as outside clicks. */
  excludeSelector?: string;
  /** Extra data attributes for tests/debugging. */
  dataAttributes?: Record<string, string>;
  /** Whether a pointer down outside closes the popover. Defaults to true. */
  closeOnOutsidePointerDown?: boolean;
}

export function ScreenSpacePopover({
  open,
  anchorRect,
  onClose,
  zIndex,
  children,
  width = 240,
  offset = 8,
  className = "",
  role = "menu",
  labelledBy,
  initialFocusRef,
  excludeRefs,
  excludeSelector,
  dataAttributes,
  closeOnOutsidePointerDown = true,
}: ScreenSpacePopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<{ top: number; left: number; maxHeight: number; placement: "above" | "below" }>({
    top: 0,
    left: 0,
    maxHeight: 320,
    placement: "below",
  });

  useLayoutEffect(() => {
    if (!open || !anchorRect) return;
    const update = () => {
      const viewportPadding = 8;
      const popoverHeight = popoverRef.current?.offsetHeight ?? 220;
      const spaceBelow = window.innerHeight - anchorRect.bottom - viewportPadding;
      const spaceAbove = anchorRect.top - viewportPadding;
      const placeAbove = spaceBelow < Math.min(popoverHeight, 220) && spaceAbove > spaceBelow;
      const maxHeight = Math.max(120, (placeAbove ? spaceAbove : spaceBelow) - offset);
      const left = Math.min(
        Math.max(viewportPadding, anchorRect.left),
        Math.max(viewportPadding, window.innerWidth - width - viewportPadding),
      );
      const top = placeAbove
        ? Math.max(viewportPadding, anchorRect.top - popoverHeight - offset)
        : Math.min(window.innerHeight - viewportPadding - popoverHeight, anchorRect.bottom + offset);
      setStyle({ top, left, maxHeight, placement: placeAbove ? "above" : "below" });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, anchorRect, width, offset]);

  useEffect(() => {
    if (!open || !closeOnOutsidePointerDown) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (excludeRefs?.some((ref) => ref.current?.contains(target))) return;
      if (
        excludeSelector &&
        target instanceof Element &&
        target.closest(excludeSelector)
      ) {
        return;
      }
      onClose();
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open, onClose, excludeRefs, excludeSelector, closeOnOutsidePointerDown]);

  useEffect(() => {
    if (open) initialFocusRef?.current?.focus();
  }, [open, initialFocusRef]);

  if (!open || !anchorRect) return null;

  return createPortal(
    <div
      ref={popoverRef}
      role={role}
      aria-labelledby={labelledBy}
      className={`fixed overflow-y-auto overscroll-contain ${className}`}
      style={{
        top: style.top,
        left: style.left,
        width,
        maxHeight: style.maxHeight,
        zIndex,
        pointerEvents: "auto",
      }}
      {...dataAttributes}
    >
      {children}
    </div>,
    getPopupRoot(),
  );
}
