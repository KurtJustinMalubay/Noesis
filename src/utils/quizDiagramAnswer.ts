export type QuizDiagramMode = "mermaid" | "canvas" | "drawio";
export type QuizDiagramShape =
  | "state"
  | "process"
  | "decision"
  | "tape-cell"
  | "document"
  | "database"
  | "cloud"
  | "text";

export interface QuizDiagramNodeData {
  [key: string]: unknown;
  label: string;
  shape: QuizDiagramShape;
  isStart: boolean;
  isAccepting: boolean;
}

export interface QuizDiagramNode {
  id: string;
  type: "quizDiagramNode";
  position: { x: number; y: number };
  data: QuizDiagramNodeData;
}

export interface QuizDiagramEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface QuizDiagramAnswer {
  format: "noesis-quiz-diagram";
  version: 1 | 2;
  mode: QuizDiagramMode;
  mermaidSource: string;
  canvasXml: string;
  drawioXml?: string;
  nodes: QuizDiagramNode[];
  edges: QuizDiagramEdge[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isQuizDiagramNode(value: unknown): value is QuizDiagramNode {
  if (!isRecord(value) || !isRecord(value.position) || !isRecord(value.data)) {
    return false;
  }
  const { data, position } = value;
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    value.type === "quizDiagramNode" &&
    isFiniteNumber(position.x) &&
    isFiniteNumber(position.y) &&
    typeof data.label === "string" &&
    (data.shape === "state" ||
      data.shape === "process" ||
      data.shape === "decision" ||
      data.shape === "tape-cell" ||
      data.shape === "document" ||
      data.shape === "database" ||
      data.shape === "cloud" ||
      data.shape === "text") &&
    typeof data.isStart === "boolean" &&
    typeof data.isAccepting === "boolean"
  );
}

function isQuizDiagramEdge(value: unknown): value is QuizDiagramEdge {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.source === "string" &&
    typeof value.target === "string" &&
    (value.label === undefined || typeof value.label === "string")
  );
}

export function validateQuizDiagramGraph(
  nodes: readonly QuizDiagramNode[],
  edges: readonly QuizDiagramEdge[]
): string | null {
  if (nodes.length === 0) return "The visual diagram contains no nodes.";
  if (edges.length === 0) {
    return "Add at least one connection between diagram nodes.";
  }

  const nodeIds = new Set(nodes.map((node) => node.id));
  if (
    edges.some(
      (edge) =>
        !edge.source ||
        !edge.target ||
        !nodeIds.has(edge.source) ||
        !nodeIds.has(edge.target)
    )
  ) {
    return "Connect every diagram edge to a source and target node.";
  }
  return null;
}

export function createEmptyQuizDiagramAnswer(): QuizDiagramAnswer {
  return {
    format: "noesis-quiz-diagram",
    version: 2,
    mode: "mermaid",
    mermaidSource: "",
    canvasXml: "",
    drawioXml: "",
    nodes: [],
    edges: [],
  };
}

export function serializeQuizDiagramAnswer(
  answer: QuizDiagramAnswer
): string {
  return JSON.stringify(answer);
}

export function parseQuizDiagramAnswer(
  value: string
): QuizDiagramAnswer | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      !isRecord(parsed) ||
      parsed.format !== "noesis-quiz-diagram" ||
      (parsed.version !== 1 && parsed.version !== 2) ||
      !(
        (parsed.version === 1 &&
          (parsed.mode === "mermaid" || parsed.mode === "canvas")) ||
        (parsed.version === 2 &&
          (parsed.mode === "mermaid" || parsed.mode === "drawio"))
      ) ||
      typeof parsed.mermaidSource !== "string" ||
      (parsed.canvasXml !== undefined &&
        (typeof parsed.canvasXml !== "string" ||
          parsed.canvasXml.length > 1_000_000)) ||
      (parsed.drawioXml !== undefined &&
        (typeof parsed.drawioXml !== "string" ||
          parsed.drawioXml.length > 1_000_000)) ||
      !Array.isArray(parsed.nodes) ||
      !parsed.nodes.every(isQuizDiagramNode) ||
      !Array.isArray(parsed.edges) ||
      !parsed.edges.every(isQuizDiagramEdge)
    ) {
      return null;
    }

    const nodeIds = new Set(parsed.nodes.map((node) => node.id));
    if (
      nodeIds.size !== parsed.nodes.length ||
      parsed.edges.some(
        (edge) =>
          (edge.source && !nodeIds.has(edge.source)) ||
          (edge.target && !nodeIds.has(edge.target))
      ) ||
      new Set(parsed.edges.map((edge) => edge.id)).size !== parsed.edges.length
    ) {
      return null;
    }

    return {
      format: "noesis-quiz-diagram",
      version: parsed.version,
      mode: parsed.mode,
      mermaidSource: parsed.mermaidSource,
      canvasXml: typeof parsed.canvasXml === "string" ? parsed.canvasXml : "",
      ...(typeof parsed.drawioXml === "string"
        ? { drawioXml: parsed.drawioXml }
        : {}),
      nodes: parsed.nodes.map((node) => ({
        id: node.id,
        type: "quizDiagramNode",
        position: { x: node.position.x, y: node.position.y },
        data: {
          label: node.data.label,
          shape: node.data.shape,
          isStart: node.data.isStart,
          isAccepting: node.data.isAccepting,
        },
      })),
      edges: parsed.edges.map(({ id, source, target, label }) => ({
        id,
        source,
        target,
        ...(label === undefined ? {} : { label }),
      })),
    };
  } catch {
    return null;
  }
}
