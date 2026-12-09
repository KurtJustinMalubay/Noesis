import assert from "node:assert/strict";
import { splitNativeSpeechText } from "../src/utils/speechText.ts";

const text = [
  "A student-friendly explanation. ".repeat(180),
  "語".repeat(2_000),
  "🙂".repeat(1_000),
].join("");
const chunks = splitNativeSpeechText(text);

assert.ok(chunks.length > 1, "long speech should be split into native-safe chunks");
assert.equal(chunks.join(""), text, "chunking should preserve all text and spacing");
assert.ok(
  chunks.every((chunk) => new TextEncoder().encode(chunk).length <= 3_500),
  "each chunk should stay below the Android TTS byte limit"
);

console.log("Speech text chunking checks passed.");
