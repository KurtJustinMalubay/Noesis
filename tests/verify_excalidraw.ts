import { parseExcalidrawScene } from "../src/utils/excalidrawScene.ts";
import { calculateExcalidrawTrackpadZoom } from "../src/utils/excalidrawTrackpadZoom.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

const rectangle = {
  id: "rectangle-1",
  type: "rectangle",
  x: 10,
  y: 20,
  width: 80,
  height: 40,
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "hachure",
  strokeWidth: 1,
  strokeStyle: "solid",
  roundness: null,
  roughness: 1,
  opacity: 100,
  seed: 1,
  version: 1,
  versionNonce: 1,
  index: "a0",
  isDeleted: false,
  groupIds: [],
  frameId: null,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
};

assert(
  parseExcalidrawScene(JSON.stringify({ elements: [rectangle] }))?.elements
    .length === 1,
  "recognizes a serialized Excalidraw element"
);
assert(
  parseExcalidrawScene('{"elements":[{}]}') === null,
  "rejects arbitrary objects as diagram elements"
);
assert(
  parseExcalidrawScene(
    JSON.stringify({ elements: [{ ...rectangle, type: "mermaid" }] })
  ) === null,
  "rejects unsupported element types"
);

const viewport = {
  offsetLeft: 20,
  offsetTop: 10,
  scrollX: -100,
  scrollY: -40,
  zoom: { value: 1.5 },
};
const clientX = 300;
const clientY = 200;
const zoom = calculateExcalidrawTrackpadZoom(viewport, 8, clientX, clientY);
assert(zoom !== null && zoom.nextZoom < viewport.zoom.value, "trackpad pinch zooms out");

if (zoom) {
  const beforeX = (clientX - viewport.offsetLeft) / viewport.zoom.value - viewport.scrollX;
  const afterX = (clientX - viewport.offsetLeft) / zoom.nextZoom - zoom.scrollX;
  const beforeY = (clientY - viewport.offsetTop) / viewport.zoom.value - viewport.scrollY;
  const afterY = (clientY - viewport.offsetTop) / zoom.nextZoom - zoom.scrollY;
  assert(
    Math.abs(beforeX - afterX) < 0.000001 &&
      Math.abs(beforeY - afterY) < 0.000001,
    "keeps the scene point under the pointer anchored while zooming"
  );
}

assert(
  calculateExcalidrawTrackpadZoom(
    { ...viewport, zoom: { value: 0.1 } },
    8,
    clientX,
    clientY
  ) === null,
  "does not zoom beyond Excalidraw's minimum zoom"
);

console.log("Excalidraw validation and trackpad zoom checks passed.");
