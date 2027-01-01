import {
  normalizeLessonQuizBlueprint,
  parseLessonQuizBlueprint,
} from "../src/ai/lessonResponse.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

const fallback = parseLessonQuizBlueprint(null);
assert(
  fallback.recommendedFormats.join(",") === "mcq,matching,open_ended" &&
    fallback.diagramFocus === "",
  "missing quiz blueprint should fall back to default formats"
);

const recommended = normalizeLessonQuizBlueprint({
  recommendedFormats: ["diagram", "mcq", "invalid", "diagram"],
  diagramFocus: "Construct a DFA",
});
assert(
  recommended.recommendedFormats.join(",") === "diagram,mcq" &&
    recommended.diagramFocus === "Construct a DFA",
  "lesson quiz recommendations should retain only unique supported formats"
);

const parsed = parseLessonQuizBlueprint(
  JSON.stringify({
    recommendedFormats: ["coding", "open_ended"],
    diagramFocus: "",
  })
);
assert(
  parsed.recommendedFormats.join(",") === "coding,open_ended",
  "stored quiz blueprints should parse valid JSON recommendations"
);

let missingBlueprintRejected = false;
try {
  normalizeLessonQuizBlueprint(null, true);
} catch {
  missingBlueprintRejected = true;
}
assert(
  missingBlueprintRejected,
  "strict quiz blueprint validation should reject missing blueprints"
);

console.log("✓ Lesson quiz blueprint tests passed!");
