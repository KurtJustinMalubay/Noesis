export function getKeyboardViewportOverlap(
  viewportOffsetTop: number,
  viewportHeight: number,
  layoutViewportHeight: number
): number {
  return Math.max(
    0,
    layoutViewportHeight - (viewportOffsetTop + viewportHeight)
  );
}

export function getComposerKeyboardInset(
  composerBottom: number,
  currentInset: number,
  viewportOffsetTop: number,
  viewportHeight: number,
  layoutViewportHeight: number
): number {
  const viewportBottom = viewportOffsetTop + viewportHeight;
  const composerOverlap = composerBottom + currentInset - viewportBottom;
  const keyboardOverlap = getKeyboardViewportOverlap(
    viewportOffsetTop,
    viewportHeight,
    layoutViewportHeight
  );

  return Math.round(
    Math.max(0, Math.min(composerOverlap, keyboardOverlap))
  );
}
