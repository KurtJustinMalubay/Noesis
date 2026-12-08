import {
  formatLessonMarkdown,
  normalizeGeneratedLessonPayload,
  normalizePlainLessonResponse,
} from "../src/ai/lessonResponse.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

const normalized = normalizeGeneratedLessonPayload({
  lessonMarkdown: String.raw`# Lesson\n\nTeach the concept clearly.`,
});
assert(
  normalized.lessonMarkdown === "# Lesson\n\nTeach the concept clearly." &&
    normalized.mermaidDiagram === "" &&
    normalized.imageQuery === "" &&
    normalized.quizBlueprint.recommendedFormats.join(",") ===
      "mcq,matching,open_ended",
  "valid lesson markdown should be retained while absent optional fields default to empty strings"
);
const formattedLesson = normalizeGeneratedLessonPayload({
  lessonMarkdown:
    String.raw`# Fractions\n\nInline \(\frac{A \over B}{C}\)` +
    "\n\n```ts\nconst value = 1",
});
assert(
  formattedLesson.lessonMarkdown.includes("# Fractions\n\n") &&
    formattedLesson.lessonMarkdown.includes(
      String.raw`$\frac{\frac{A}{B}}{C}$`
    ) &&
    formattedLesson.lessonMarkdown.endsWith("```"),
  "generated lesson markdown should normalize escaped structure, malformed fractions, and unclosed code fences"
);
assert(
  formatLessonMarkdown("A lesson without a heading.", "Topic title") ===
    "# Topic title\n\nA lesson without a heading.",
  "lesson formatting should add a title heading when the model omits one"
);
const plainLesson = normalizePlainLessonResponse(
  "# Photosynthesis\n\nPhotosynthesis converts light energy into chemical energy in plants. Chlorophyll absorbs light, which powers reactions that make sugars from water and carbon dioxide.\n\n## Key steps\n\n1. Light energy is captured by chlorophyll.\n2. The plant uses that energy to produce glucose and release oxygen.\n\n## Check\n\nExplain why light is necessary for this process.",
  "Photosynthesis"
);
assert(
  plainLesson?.lessonMarkdown.startsWith("# Photosynthesis") &&
    plainLesson.quizBlueprint.recommendedFormats.length > 0,
  "structured lesson Markdown should remain usable when the model omits its JSON wrapper"
);
assert(
  normalizePlainLessonResponse(
    "I cannot help with that request. Please try asking something else with more context and information.",
    "Photosynthesis"
  ) === null &&
    normalizePlainLessonResponse(
      "A short unstructured response that does not contain enough teaching content.",
      "Photosynthesis"
    ) === null,
  "refusals and unstructured text should not be silently saved as lessons"
);
const recommended = normalizeGeneratedLessonPayload({
  lessonMarkdown: "# Automata",
  quizBlueprint: {
    recommendedFormats: ["diagram", "mcq", "invalid", "diagram"],
    diagramFocus: "Construct a DFA",
  },
});
assert(
  recommended.quizBlueprint.recommendedFormats.join(",") === "diagram,mcq" &&
    recommended.quizBlueprint.diagramFocus === "Construct a DFA",
  "lesson quiz recommendations should retain only unique supported formats"
);
assert(
  normalizeGeneratedLessonPayload({
    lessonMarkdown: "# Lesson",
    mermaidDiagram: "x".repeat(8_001),
  }).mermaidDiagram === "",
  "oversized optional diagrams should be dropped rather than sent to the renderer"
);
let oversizedLessonRejected = false;
try {
  normalizeGeneratedLessonPayload({
    lessonMarkdown: `# Lesson\n\n${"x".repeat(60_000)}`,
  });
} catch {
  oversizedLessonRejected = true;
}
assert(
  oversizedLessonRejected,
  "oversized lesson content should be rejected before persistence and rendering"
);
let missingBlueprintRejected = false;
try {
  normalizeGeneratedLessonPayload(
    { lessonMarkdown: "# Lesson" },
    { requireQuizBlueprint: true }
  );
} catch {
  missingBlueprintRejected = true;
}
assert(
  missingBlueprintRejected,
  "strict lesson validation should reject responses without a usable quiz blueprint"
);

for (const invalid of [
  "# Raw Markdown is not a JSON response",
  null,
  [],
  { lessonMarkdown: " \n " },
  { lessonMarkdown: 42 },
]) {
  let rejected = false;
  try {
    normalizeGeneratedLessonPayload(invalid);
  } catch {
    rejected = true;
  }
  assert(rejected, "malformed or empty lesson responses should be rejected");
}

console.log("✓ Structured lesson response tests passed!");
