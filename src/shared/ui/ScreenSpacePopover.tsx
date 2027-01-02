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
  const [style, setStyle] = useState<{
    top: number;
    left: number;
    maxWidth: number;
    maxHeight: number;
    placement: "above" | "below";
  }>({
    top: 0,
    left: 0,
    maxWidth: Math.min(width, 344),
    maxHeight: 320,
    placement: "below",
  });

  useLayoutEffect(() => {
    if (!open || !anchorRect) return;
    const update = () => {
      const visualViewport = window.visualViewport;
      const vpTop = visualViewport?.offsetTop ?? 0;
      const vpLeft = visualViewport?.offsetLeft ?? 0;
      const vpWidth = visualViewport?.width ?? window.innerWidth;
      const vpHeight = visualViewport?.height ?? window.innerHeight;
      const viewportPadding = 8;
      const mobileHeader = document.querySelector<HTMLElement>(".mobile-app-header");
      const mobileHeaderBottom = mobileHeader ? mobileHeader.getBoundingClientRect().bottom : 0;
      const minTop = Math.max(vpTop + viewportPadding, mobileHeaderBottom > 0 ? mobileHeaderBottom + 4 : 0);
      const maxBottom = vpTop + vpHeight - viewportPadding;
      const effectiveWidth = Math.min(width, Math.max(160, vpWidth - viewportPadding * 2));
      const popoverHeight = popoverRef.current?.offsetHeight ?? 220;
      const spaceBelow = maxBottom - anchorRect.bottom;
      const spaceAbove = anchorRect.top - minTop;
      const placeAbove = spaceBelow < Math.min(popoverHeight, 220) && spaceAbove > spaceBelow;
      const maxHeight = Math.max(120, (placeAbove ? spaceAbove : spaceBelow) - offset);
      const left = Math.min(
        Math.max(vpLeft + viewportPadding, anchorRect.left),
        Math.max(vpLeft + viewportPadding, vpLeft + vpWidth - effectiveWidth - viewportPadding),
      );
      const rawTop = placeAbove
        ? anchorRect.top - Math.min(popoverHeight, maxHeight) - offset
        : anchorRect.bottom + offset;
      const top = Math.max(
        minTop,
        Math.min(maxBottom - Math.min(popoverHeight, maxHeight), rawTop),
      );
      setStyle({
        top,
        left,
        maxWidth: effectiveWidth,
        maxHeight,
        placement: placeAbove ? "above" : "below",
      });
    };
    update();
    const visualViewport = window.visualViewport;
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    visualViewport?.addEventListener("resize", update);
    visualViewport?.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      visualViewport?.removeEventListener("resize", update);
      visualViewport?.removeEventListener("scroll", update);
    };
  }, [open, anchorRect, width, offset]);

  useEffect(() => {
    if (!open || !closeOnOutsidePointerDown) return;
    const handlePointerDown = (event: PointerEvent | MouseEvent) => {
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
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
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
        width: style.maxWidth,
        maxWidth: "calc(100vw - 16px)",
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
