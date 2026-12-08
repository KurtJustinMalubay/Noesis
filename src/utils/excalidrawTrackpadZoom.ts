import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { WheelEvent as ReactWheelEvent } from "react";

interface ExcalidrawViewportState {
  offsetLeft: number;
  offsetTop: number;
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
}

export interface ExcalidrawTrackpadZoom {
  nextZoom: number;
  scrollX: number;
  scrollY: number;
}

export function calculateExcalidrawTrackpadZoom(
  state: ExcalidrawViewportState,
  deltaY: number,
  clientX: number,
  clientY: number
): ExcalidrawTrackpadZoom | null {
  const currentZoom = state.zoom.value;
  const sign = Math.sign(deltaY);
  const absDelta = Math.abs(deltaY);
  if (!sign || !Number.isFinite(currentZoom) || currentZoom <= 0) return null;

  const delta = Math.min(absDelta, 10) * sign;
  let nextZoom = currentZoom - delta / 100;
  nextZoom +=
    Math.log10(Math.max(1, currentZoom)) *
    -sign *
    Math.min(1, absDelta / 20);
  nextZoom = Math.min(30, Math.max(0.1, nextZoom));
  if (nextZoom === currentZoom) return null;

  const appLayerX = clientX - state.offsetLeft;
  const appLayerY = clientY - state.offsetTop;
  return {
    nextZoom,
    scrollX:
      state.scrollX +
      (appLayerX - appLayerX / currentZoom) -
      (appLayerX - appLayerX / nextZoom),
    scrollY:
      state.scrollY +
      (appLayerY - appLayerY / currentZoom) -
      (appLayerY - appLayerY / nextZoom),
  };
}

export function handleExcalidrawTrackpadZoom(
  event: ReactWheelEvent<HTMLElement>,
  api: ExcalidrawImperativeAPI | null
): void {
  if (!api || !(event.ctrlKey || event.metaKey)) return;
  if (
    !(event.target instanceof Element) ||
    !event.target.closest(".excalidraw__canvas")
  ) {
    return;
  }

  const state = api.getAppState();

  const zoom = calculateExcalidrawTrackpadZoom(
    state,
    event.deltaY,
    event.clientX,
    event.clientY
  );
  if (!zoom) return;

  event.preventDefault();
  event.stopPropagation();
  api.updateScene({
    appState: {
      zoom: { value: zoom.nextZoom as typeof state.zoom.value },
      scrollX: zoom.scrollX,
      scrollY: zoom.scrollY,
    },
  });
}
