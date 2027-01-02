export const CANVAS_MIN_SCALE = 0.06;
export const CANVAS_MAX_SCALE = 3;

const MAX_WHEEL_DELTA = 48;
const WHEEL_ZOOM_SENSITIVITY = 0.0015;

export interface PinchCameraStart {
  distance: number;
  midX: number;
  midY: number;
  scale: number;
  pan: { x: number; y: number };
}

export function getCanvasFitScale(
  viewportWidth: number,
  viewportHeight: number,
  graphWidth: number,
  graphHeight: number
): number {
  const horizontalPad = viewportWidth < 760 ? 32 : 100;
  const verticalPad = viewportWidth < 760 ? 96 : 140;
  const fitScale = Math.min(
    1.35,
    (viewportWidth - horizontalPad) / graphWidth,
    (viewportHeight - verticalPad) / graphHeight
  );
  return Math.max(CANVAS_MIN_SCALE, fitScale);
}

export function getCanvasZoomPan(
  pan: { x: number; y: number },
  currentScale: number,
  nextScale: number,
  anchorX: number,
  anchorY: number
): { x: number; y: number } {
  const scaleRatio = nextScale / currentScale;
  return {
    x: anchorX - (anchorX - pan.x) * scaleRatio,
    y: anchorY - (anchorY - pan.y) * scaleRatio,
  };
}

export function getCanvasWheelScale(
  currentScale: number,
  deltaY: number,
  deltaMode: number,
  viewportHeight: number
): number {
  const deltaMultiplier =
    deltaMode === 1 ? 16 : deltaMode === 2 ? viewportHeight : 1;
  const wheelDelta = Math.max(
    -MAX_WHEEL_DELTA,
    Math.min(MAX_WHEEL_DELTA, deltaY * deltaMultiplier)
  );
  const nextScale =
    currentScale * Math.exp(-wheelDelta * WHEEL_ZOOM_SENSITIVITY);
  return Math.max(CANVAS_MIN_SCALE, Math.min(CANVAS_MAX_SCALE, nextScale));
}

export function getCanvasPinchCamera(
  start: PinchCameraStart,
  currentDistance: number,
  currentMidX: number,
  currentMidY: number
): { pan: { x: number; y: number }; scale: number } {
  const distanceRatio =
    Math.max(1, currentDistance) / Math.max(1, start.distance);
  const scale = Math.max(
    CANVAS_MIN_SCALE,
    Math.min(CANVAS_MAX_SCALE, start.scale * distanceRatio)
  );
  const scaleRatio = scale / start.scale;

  return {
    scale,
    pan: {
      x: currentMidX - (start.midX - start.pan.x) * scaleRatio,
      y: currentMidY - (start.midY - start.pan.y) * scaleRatio,
    },
  };
}
