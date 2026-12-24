export type CanvasPointerType = "mouse" | "touch" | "pen";
export type CanvasGestureTarget = "background" | "node" | "edge" | "control";
export type CanvasGestureLayout = "auto" | "free";

export const CANVAS_LONG_PRESS_MS = 300;
export const CANVAS_GESTURE_MOVE_THRESHOLD = 10;

export type CanvasGestureIntent =
  | "pinch"
  | "pan"
  | "node-drag"
  | "tap"
  | "pending"
  | "none";

export interface CanvasGestureStartInput {
  pointerType: CanvasPointerType;
  target: CanvasGestureTarget;
  layoutMode: CanvasGestureLayout;
  button: number;
  activeTouchCount: number;
}

/**
 * Immediate intent for a pointerdown.
 *
 * Touch is intentionally lazy: it never starts a pan or a node drag from the
 * down event alone. It waits for movement (pan) or a long press (node drag in
 * Free Place), so a plain tap can still select.
 */
export function getCanvasGestureIntent(
  input: CanvasGestureStartInput
): CanvasGestureIntent {
  if (input.pointerType === "touch" && input.activeTouchCount >= 2) {
    return "pinch";
  }
  if (input.target === "control") return "none";
  if (input.pointerType === "mouse") {
    if (input.button === 1) return "pan";
    if (input.button !== 0) return "none";
    if (input.target === "background") return "pan";
    // Nodes/edges: allow drag-to-pan on movement; node drag is long-press only in free mode.
    return "pending";
  }
  // Touch / pen: pan from anywhere after movement; a node can be dragged only
  // after a long press in Free Place.
  return input.target === "background" ? "pan" : "pending";
}

export interface CanvasHoldInput {
  pointerType: CanvasPointerType;
  target: CanvasGestureTarget;
  layoutMode: CanvasGestureLayout;
  movedDistance: number;
  holdElapsedMs: number;
  isPinching: boolean;
}

export type CanvasHoldDecision = "pan" | "node-drag" | "tap";

/**
 * What a held touch should become once it moves or the hold timer fires.
 */
export function getCanvasHoldDecision(
  input: CanvasHoldInput
): CanvasHoldDecision {
  if (input.isPinching) return "pan";
  if (input.movedDistance > CANVAS_GESTURE_MOVE_THRESHOLD) return "pan";
  if (
    input.target === "node" &&
    input.layoutMode === "free" &&
    input.holdElapsedMs >= CANVAS_LONG_PRESS_MS
  ) {
    return "node-drag";
  }
  // Mouse click without movement should remain a click (selection) unless long-press drag was triggered.
  if (input.pointerType === "mouse") return "tap";
  return "tap";
}
