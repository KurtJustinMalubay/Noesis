import assert from "node:assert/strict";
import {
  CANVAS_MAX_SCALE,
  CANVAS_MIN_SCALE,
  getCanvasFitScale,
  getCanvasPinchCamera,
  getCanvasWheelScale,
  getCanvasZoomPan,
} from "../src/utils/canvasCamera.ts";

const maxSingleWheelZoom = getCanvasWheelScale(1, -10_000, 0, 800);
const minSingleWheelZoom = getCanvasWheelScale(1, 10_000, 0, 800);
assert.ok(maxSingleWheelZoom < 1.1 && maxSingleWheelZoom > 1);
assert.ok(minSingleWheelZoom > 0.9 && minSingleWheelZoom < 1);
assert.equal(
  getCanvasWheelScale(1, 3, 1, 800),
  getCanvasWheelScale(1, 48, 0, 800),
  "line-based wheel input should normalize to pixels before limiting the zoom step"
);
assert.equal(getCanvasWheelScale(0.01, 10_000, 0, 800), CANVAS_MIN_SCALE);
assert.equal(getCanvasWheelScale(4, -10_000, 0, 800), CANVAS_MAX_SCALE);
assert.ok(
  getCanvasFitScale(360, 500, 2_400, 2_200) < 0.35,
  "large maps should fit on a small phone instead of hitting the old zoom floor"
);
assert.equal(getCanvasFitScale(1_000, 900, 200, 200), 1.35);

const centeredPan = getCanvasZoomPan({ x: 10, y: 20 }, 1, 2, 200, 150);
assert.equal(centeredPan.x + (200 - 10) * 2, 200);
assert.equal(centeredPan.y + (150 - 20) * 2, 150);

const pinchStart = {
  distance: 100,
  midX: 100,
  midY: 120,
  scale: 1,
  pan: { x: 10, y: 20 },
};
const pinchCamera = getCanvasPinchCamera(pinchStart, 200, 150, 170);
assert.equal(pinchCamera.scale, 2);
assert.equal(
  pinchCamera.pan.x +
    ((pinchStart.midX - pinchStart.pan.x) / pinchStart.scale) *
      pinchCamera.scale,
  150,
  "pinch zoom should keep the original world point beneath the moving midpoint"
);
assert.equal(
  pinchCamera.pan.y +
    ((pinchStart.midY - pinchStart.pan.y) / pinchStart.scale) *
      pinchCamera.scale,
  170
);
assert.equal(
  getCanvasPinchCamera(pinchStart, 1, 150, 170).scale,
  CANVAS_MIN_SCALE
);
assert.equal(
  getCanvasPinchCamera(pinchStart, 500, 150, 170).scale,
  CANVAS_MAX_SCALE
);

console.log("Canvas camera checks passed.");
