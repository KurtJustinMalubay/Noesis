import assert from "node:assert/strict";
import { resolveGroundingStrategy } from "../src/ai/sourceMerger.ts";
import {
  getMonthlyGroundingQueries,
  recordGroundingUsage,
} from "../src/ai/usage.ts";
import { LESSON_DESIGN_GUIDANCE } from "../src/ai/learnerProfile.ts";

let storedUsage: string | null = null;
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => (key === "noesis.ai-usage.v1" ? storedUsage : null),
    setItem: (key: string, value: string) => {
      if (key === "noesis.ai-usage.v1") storedUsage = value;
    },
  },
});

// 1. Strong Vault skips web in auto mode
assert.deepEqual(
  resolveGroundingStrategy(
    {
      provider: "gemini",
      webGroundingMode: "auto",
      webSearchProvider: "auto",
      geminiMonthlyGroundingCap: 4500,
    },
    "strong",
    0
  ),
  { shouldFetchWeb: false, track: "none" }
);

// 2. Always mode blends web even when Vault is strong
assert.deepEqual(
  resolveGroundingStrategy(
    {
      provider: "gemini",
      webGroundingMode: "always",
      webSearchProvider: "auto",
      geminiMonthlyGroundingCap: 4500,
    },
    "strong",
    10
  ),
  { shouldFetchWeb: true, track: "gemini-grounding" }
);

// 3. Off mode never fetches web
assert.deepEqual(
  resolveGroundingStrategy(
    {
      provider: "openai-compatible",
      webGroundingMode: "off",
      webSearchProvider: "auto",
      geminiMonthlyGroundingCap: 4500,
    },
    "none",
    0
  ),
  { shouldFetchWeb: false, track: "none" }
);

// 4. Gemini grounding falls back to Rust open APIs once monthly cap is reached
assert.deepEqual(
  resolveGroundingStrategy(
    {
      provider: "gemini",
      webGroundingMode: "auto",
      webSearchProvider: "auto",
      geminiMonthlyGroundingCap: 4500,
    },
    "none",
    4500
  ),
  { shouldFetchWeb: true, track: "rust-open" }
);

// 5. Non-Gemini uses Rust open APIs by default
assert.deepEqual(
  resolveGroundingStrategy(
    {
      provider: "openai-compatible",
      webGroundingMode: "auto",
      webSearchProvider: "auto",
      geminiMonthlyGroundingCap: 4500,
    },
    "partial",
    0
  ),
  { shouldFetchWeb: true, track: "rust-open" }
);

// 6. BYOK falls back to Rust open APIs if key/URL missing, uses rust-byok when present
assert.deepEqual(
  resolveGroundingStrategy(
    {
      provider: "openai-compatible",
      webGroundingMode: "auto",
      webSearchProvider: "tavily",
      webSearchApiKey: "",
    },
    "none",
    0
  ),
  { shouldFetchWeb: true, track: "rust-open" }
);
assert.deepEqual(
  resolveGroundingStrategy(
    {
      provider: "openai-compatible",
      webGroundingMode: "auto",
      webSearchProvider: "tavily",
      webSearchApiKey: "tvly-secret",
    },
    "none",
    0
  ),
  { shouldFetchWeb: true, track: "rust-byok" }
);
assert.deepEqual(
  resolveGroundingStrategy(
    {
      provider: "openai-compatible",
      webGroundingMode: "auto",
      webSearchProvider: "searxng",
      searxngBaseUrl: "http://localhost:8080",
    },
    "none",
    0
  ),
  { shouldFetchWeb: true, track: "rust-byok" }
);

// 7. Monthly grounding query counter tracks current month only
const now = Date.now();
const prevMonth = new Date(
  new Date(now).getFullYear(),
  new Date(now).getMonth() - 1,
  15,
  12
).getTime();
recordGroundingUsage(3, now);
recordGroundingUsage(5, now);
recordGroundingUsage(10, prevMonth);
assert.equal(getMonthlyGroundingQueries(now), 8);

// 8. Anti-slop guidance drops forced boilerplate template wording
assert.ok(LESSON_DESIGN_GUIDANCE.includes("cite them inline"));
assert.ok(!LESSON_DESIGN_GUIDANCE.includes("close with a short self-check"));
assert.ok(!LESSON_DESIGN_GUIDANCE.includes("tight Key Takeaways summary"));

console.log("Lesson grounding checks passed.");
