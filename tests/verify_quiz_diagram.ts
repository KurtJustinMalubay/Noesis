import {
  createEmptyQuizDiagramAnswer,
  parseQuizDiagramAnswer,
  serializeQuizDiagramAnswer,
  validateQuizDiagramGraph,
} from "../src/utils/quizDiagramAnswer.ts";
import {
  applyMermaidEditorKey,
  hasMermaidTransition,
} from "../src/utils/mermaid.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

const emptyAnswer = createEmptyQuizDiagramAnswer();
assert(
  parseQuizDiagramAnswer(serializeQuizDiagramAnswer(emptyAnswer))?.mode ===
    "mermaid",
  "round-trips an empty Mermaid answer"
);

const visualAnswer = {
  ...emptyAnswer,
  mode: "drawio" as const,
  drawioXml: "<mxGraphModel />",
  nodes: [
    {
      id: "q0",
      type: "quizDiagramNode" as const,
      position: { x: 10, y: 20 },
      data: {
        label: "q0",
        shape: "state" as const,
        isStart: true,
        isAccepting: false,
      },
    },
    {
      id: "q1",
      type: "quizDiagramNode" as const,
      position: { x: 120, y: 20 },
      data: {
        label: "q1",
        shape: "state" as const,
        isStart: false,
        isAccepting: true,
      },
    },
  ],
  edges: [{ id: "edge-1", source: "q0", target: "q1", label: "a" }],
};

assert(
  parseQuizDiagramAnswer(serializeQuizDiagramAnswer(visualAnswer))?.edges[0]
    ?.label === "a",
  "round-trips labeled visual transitions"
);
assert(
  parseQuizDiagramAnswer(
    serializeQuizDiagramAnswer({
      ...visualAnswer,
      version: 1,
      mode: "canvas",
      drawioXml: undefined,
      canvasXml: "<GraphDataModel />",
    })
  )?.canvasXml === "<GraphDataModel />",
  "round-trips the saved maxGraph model"
);
assert(
  parseQuizDiagramAnswer(serializeQuizDiagramAnswer(visualAnswer))?.drawioXml ===
    "<mxGraphModel />",
  "round-trips Draw.io XML"
);
assert(
  parseQuizDiagramAnswer(
    serializeQuizDiagramAnswer({
      ...visualAnswer,
      drawioXml: "x".repeat(1_000_001),
    })
  ) === null,
  "rejects oversized saved diagram models"
);
assert(
  parseQuizDiagramAnswer(
    serializeQuizDiagramAnswer({
      ...visualAnswer,
      edges: [{ id: "edge-1", source: "", target: "" }],
    })
  ) !== null,
  "retains incomplete connections so the editor can recover them"
);
assert(
  parseQuizDiagramAnswer(
    serializeQuizDiagramAnswer({
      ...visualAnswer,
      nodes: [
        {
          ...visualAnswer.nodes[0],
          data: {
            ...visualAnswer.nodes[0].data,
            shape: "database",
          },
        },
      ],
      edges: [],
    })
  )?.nodes[0]?.data.shape === "database",
  "round-trips extended visual shape types"
);
assert(
  parseQuizDiagramAnswer(
    serializeQuizDiagramAnswer({
      ...visualAnswer,
      edges: [{ id: "edge-1", source: "missing", target: "q1" }],
    })
  ) === null,
  "rejects transitions connected to missing nodes"
);
assert(
  parseQuizDiagramAnswer(
    serializeQuizDiagramAnswer({
      ...visualAnswer,
      nodes: [visualAnswer.nodes[0], visualAnswer.nodes[0]],
    })
  ) === null,
  "rejects duplicate node IDs"
);
assert(
  parseQuizDiagramAnswer(
    serializeQuizDiagramAnswer({
      ...visualAnswer,
      nodes: [
        {
          ...visualAnswer.nodes[0],
          position: { x: Number.NaN, y: 0 },
        },
      ],
      edges: [],
    })
  ) === null,
  "rejects invalid node coordinates"
);

assert(
  hasMermaidTransition("stateDiagram-v2\n  q0 --> q1: a"),
  "recognizes a Mermaid transition"
);
assert(
  !hasMermaidTransition("stateDiagram-v2\n  %% q0 --> q1\n  state q0"),
  "does not count a commented Mermaid transition"
);

const tabEdit = applyMermaidEditorKey("q0 --> q1", 0, 0, "Tab");
assert(
  tabEdit?.source === "  q0 --> q1" && tabEdit.selectionStart === 2,
  "Tab inserts indentation without moving focus"
);
const enterEdit = applyMermaidEditorKey("  q0 --> q1", 11, 11, "Enter");
assert(
  enterEdit?.source === "  q0 --> q1\n  " &&
    enterEdit.selectionStart === enterEdit.selectionEnd,
  "Enter carries indentation onto the next line"
);
const outdentEdit = applyMermaidEditorKey("  q0\n  q1", 0, 9, "Tab", true);
assert(
  outdentEdit?.source === "q0\nq1",
  "Shift+Tab outdents selected lines"
);

assert(
  validateQuizDiagramGraph(visualAnswer.nodes, visualAnswer.edges) === null,
  "accepts a visual graph with a complete connection"
);
assert(
  validateQuizDiagramGraph(visualAnswer.nodes, [])?.includes("connection") ===
    true,
  "requires at least one visual graph connection"
);
assert(
  validateQuizDiagramGraph(visualAnswer.nodes, [
    { id: "edge-1", source: "q0", target: "" },
  ])?.includes("source and target") === true,
  "rejects a visual graph edge without both endpoints"
);

console.log("Quiz diagram answer checks passed.");
