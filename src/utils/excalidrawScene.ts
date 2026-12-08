import type { ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";

export interface ExcalidrawSceneElement {
  [key: string]: unknown;
}

const ELEMENT_TYPES = new Set([
  "selection",
  "rectangle",
  "diamond",
  "ellipse",
  "text",
  "line",
  "arrow",
  "freedraw",
  "image",
  "frame",
  "magicframe",
  "iframe",
  "embeddable",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isSceneElement(value: unknown): boolean {
  if (!isRecord(value)) return false;

  const { type, id, x, y, width, height, strokeColor, isDeleted } = value;
  if (
    typeof type !== "string" ||
    !ELEMENT_TYPES.has(type) ||
    typeof id !== "string" ||
    !id.trim() ||
    !isFiniteNumber(x) ||
    !isFiniteNumber(y) ||
    !isFiniteNumber(width) ||
    !isFiniteNumber(height) ||
    typeof strokeColor !== "string" ||
    typeof isDeleted !== "boolean"
  ) {
    return false;
  }

  if (type === "text" && typeof value.text !== "string") return false;
  if (
    (type === "line" || type === "arrow") &&
    (!Array.isArray(value.points) ||
      value.points.some(
        (point) =>
          !Array.isArray(point) ||
          point.length < 2 ||
          !isFiniteNumber(point[0]) ||
          !isFiniteNumber(point[1])
      ))
  ) {
    return false;
  }

  return true;
}

export function parseExcalidrawScene(
  value: string
): { elements: NonNullable<ExcalidrawInitialDataState["elements"]> } | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed)) return null;
    const scene = parsed as ExcalidrawInitialDataState;
    if (
      !Array.isArray(scene.elements) ||
      !scene.elements.every(isSceneElement)
    ) return null;
    return { elements: scene.elements };
  } catch {
    return null;
  }
}
