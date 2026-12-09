export function getComposerKeyboardInset(
  composerBottom: number,
  currentInset: number,
  viewportOffsetTop: number,
  viewportHeight: number
): number {
  return Math.round(
    Math.max(
      0,
      composerBottom +
        currentInset -
        (viewportOffsetTop + viewportHeight)
    )
  );
}
