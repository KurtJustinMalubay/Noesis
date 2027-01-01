import assert from "node:assert/strict";
import {
  CANVAS_GESTURE_MOVE_THRESHOLD,
  CANVAS_LONG_PRESS_MS,
  getCanvasGestureIntent,
  getCanvasHoldDecision,
} from "../src/utils/canvasGesture.ts";

// Touch waits instead of dragging immediately.
assert.equal(
  getCanvasGestureIntent({
    pointerType: "touch",
    target: "node",
    layoutMode: "free",
    button: 0,
    activeTouchCount: 1,
  }),
  "pending",
  "a single touch on a node should wait for movement or a long press"
);
assert.equal(
  getCanvasGestureIntent({
    pointerType: "touch",
    target: "background",
    layoutMode: "auto",
    button: 0,
    activeTouchCount: 1,
  }),
  "pan",
  "touch on empty canvas should be ready to pan"
);
assert.equal(
  getCanvasGestureIntent({
    pointerType: "touch",
    target: "node",
    layoutMode: "free",
    button: 0,
    activeTouchCount: 2,
  }),
  "pinch",
  "two touches always mean pinch"
);
assert.equal(
  getCanvasGestureIntent({
    pointerType: "touch",
    target: "control",
    layoutMode: "free",
    button: 0,
    activeTouchCount: 1,
  }),
  "none",
  "explicit controls never start a canvas gesture"
);

// Mouse allows drag-to-pan on movement; Free Place node drag triggers on long press.
assert.equal(
  getCanvasGestureIntent({
    pointerType: "mouse",
    target: "node",
    layoutMode: "free",
    button: 0,
    activeTouchCount: 0,
  }),
  "pending",
  "left mouse on a node waits for movement (pan) or long press (node-drag in Free Place)"
);
assert.equal(
  getCanvasGestureIntent({
    pointerType: "mouse",
    target: "node",
    layoutMode: "auto",
    button: 0,
    activeTouchCount: 0,
  }),
  "pending",
  "left mouse on a node in Auto layout waits for movement (pan) or release (tap)"
);
assert.equal(
  getCanvasGestureIntent({
    pointerType: "mouse",
    target: "edge",
    layoutMode: "auto",
    button: 1,
    activeTouchCount: 0,
  }),
  "pan",
  "middle mouse pans from anywhere"
);
assert.equal(
  getCanvasGestureIntent({
    pointerType: "mouse",
    target: "background",
    layoutMode: "auto",
    button: 0,
    activeTouchCount: 0,
  }),
  "pan",
  "left mouse on the background pans"
);

// Held touch decisions.
const hold = (
  overrides: Partial<Parameters<typeof getCanvasHoldDecision>[0]>
) =>
  getCanvasHoldDecision({
    pointerType: "touch",
    target: "node",
    layoutMode: "free",
    movedDistance: 0,
    holdElapsedMs: 0,
    isPinching: false,
    ...overrides,
  });

assert.equal(
  hold({ movedDistance: CANVAS_GESTURE_MOVE_THRESHOLD + 1 }),
  "pan",
  "moving before the long press pans instead"
);
assert.equal(
  hold({ holdElapsedMs: CANVAS_LONG_PRESS_MS - 1 }),
  "tap",
  "a short hold is still a tap"
);
assert.equal(
  hold({ holdElapsedMs: CANVAS_LONG_PRESS_MS }),
  "node-drag",
  "holding a node in Free Place starts a drag"
);
assert.equal(
  hold({ holdElapsedMs: CANVAS_LONG_PRESS_MS, layoutMode: "auto" }),
  "tap",
  "nodes cannot be dragged in Auto layout"
);
assert.equal(
  hold({
    holdElapsedMs: CANVAS_LONG_PRESS_MS,
    movedDistance: 0,
    isPinching: true,
  }),
  "pan",
  "pinch wins over a pending long press"
);
assert.equal(
  hold({
    pointerType: "touch",
    target: "edge",
    holdElapsedMs: CANVAS_LONG_PRESS_MS,
  }),
  "tap",
  "edges never block panning but a tap still selects"
);

console.log("Canvas gesture checks passed.");
