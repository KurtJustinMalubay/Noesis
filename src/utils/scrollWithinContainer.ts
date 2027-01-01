export type ScrollBlock = "start" | "center" | "nearest";

function findNearestScrollableParent(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = window.getComputedStyle(parent);
    const overflowY = style.overflowY;
    const isScrollable =
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      parent.scrollHeight > parent.clientHeight;
    if (isScrollable) return parent;
    parent = parent.parentElement;
  }
  return null;
}

/**
 * Scrolls an element into view strictly inside its nearest real scrollable
 * ancestor (`overflow-y: auto | scroll`). Unlike native `scrollIntoView()`,
 * this never scrolls `overflow: hidden` shell containers or the root viewport,
 * preventing fixed headers and panes from shifting off-screen.
 */
export function scrollWithinContainer(
  element: HTMLElement | null | undefined,
  options: { block?: ScrollBlock; behavior?: ScrollBehavior } = {}
): void {
  if (!element || typeof window === "undefined") return;
  const container = findNearestScrollableParent(element);
  if (!container) return;

  const { block = "nearest", behavior = "auto" } = options;
  const elementRect = element.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  const relativeTop = elementRect.top - containerRect.top + container.scrollTop;

  let targetTop = container.scrollTop;
  if (block === "start") {
    targetTop = relativeTop;
  } else if (block === "center") {
    targetTop = relativeTop - (container.clientHeight - elementRect.height) / 2;
  } else {
    const elementTop = elementRect.top;
    const elementBottom = elementRect.bottom;
    if (elementTop < containerRect.top) {
      targetTop = relativeTop;
    } else if (elementBottom > containerRect.bottom) {
      targetTop = relativeTop - (container.clientHeight - elementRect.height);
    } else {
      return;
    }
  }

  const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
  const clampedTop = Math.max(0, Math.min(targetTop, maxScrollTop));
  if (Math.abs(clampedTop - container.scrollTop) < 1) return;

  container.scrollTo({ top: clampedTop, behavior });
}
