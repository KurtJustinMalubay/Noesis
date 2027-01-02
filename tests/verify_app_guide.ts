import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const srcRoot = path.join(repoRoot, "src");

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

const appGuideSource = fs.readFileSync(
  path.join(srcRoot, "features/guide/components/AppGuide.tsx"),
  "utf8"
);

// 1. Verify observer-based tracking (no polling) and Topics jump mode
assert.match(appGuideSource, /ResizeObserver|MutationObserver/);
assert.equal(/\bsetInterval\s*\(/.test(appGuideSource), false);
assert.match(appGuideSource, /useIsMobileShell/);
assert.match(appGuideSource, /Jump to a topic/);

// 2. Collect all declared data-guide / data-guide-action values across src/
const allSrcText = collectSourceFiles(srcRoot)
  .filter((file) => !file.endsWith("AppGuide.tsx"))
  .map((file) => fs.readFileSync(file, "utf8"))
  .join("\n");

const requiredAnchors = [
  "dashboard-tab",
  "new-dag",
  "path-map-toggle",
  "lesson-open",
  "tutor",
  "review-tab",
  "vault",
  "curriculum-tab",
  "calendar-tab",
  "excalidraw-tab",
  "folio-trigger",
  "settings",
];

for (const anchor of requiredAnchors) {
  assert.equal(
    allSrcText.includes(`"${anchor}"`),
    true,
    `Missing guide anchor "${anchor}" in src/`
  );
  assert.equal(
    appGuideSource.includes(`"${anchor}"`),
    true,
    `AppGuide must cover "${anchor}"`
  );
}

console.log("✓ AppGuide anchor integrity and UX checks passed!");
