import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT_DIR, "src");

interface CheckResult {
  id: string;
  tier: "Tier 1" | "Tier 2" | "Tier 3" | "Tier 4";
  feature: string;
  passed: boolean;
  detail?: string;
}

const results: CheckResult[] = [];

function check(
  id: string,
  tier: CheckResult["tier"],
  feature: string,
  fn: () => void
): void {
  try {
    fn();
    results.push({ id, tier, feature, passed: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    results.push({ id, tier, feature, passed: false, detail });
  }
}

async function checkAsync(
  id: string,
  tier: CheckResult["tier"],
  feature: string,
  fn: () => Promise<void>
): Promise<void> {
  try {
    await fn();
    results.push({ id, tier, feature, passed: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    results.push({ id, tier, feature, passed: false, detail });
  }
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), "utf8");
}

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function stripJsComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function assertMatches(source: string, pattern: RegExp, message: string): void {
  assert.ok(pattern.test(source), message);
}

/**
 * Extract the body of a named function declaration (`function Foo(...) { ... }`)
 * by balancing parameter parentheses and then body braces.
 */
function extractJsFunctionBody(source: string, fnName: string): string {
  const sigMatch = new RegExp(`\\bfunction\\s+${fnName}\\b`).exec(source);
  if (!sigMatch) {
    throw new Error(`Function ${fnName} not found`);
  }
  const openParen = source.indexOf("(", sigMatch.index);
  if (openParen === -1) {
    throw new Error(`Parameter list not found for ${fnName}`);
  }
  let parenDepth = 0;
  let i = openParen;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "(") parenDepth += 1;
    else if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth === 0) {
        i += 1;
        break;
      }
    }
    i += 1;
  }
  const openBrace = source.indexOf("{", i);
  if (openBrace === -1) {
    throw new Error(`Function body brace not found for ${fnName}`);
  }
  let braceDepth = 0;
  let j = openBrace;
  while (j < source.length) {
    const ch = source[j];
    if (ch === "{") braceDepth += 1;
    else if (ch === "}") {
      braceDepth -= 1;
      if (braceDepth === 0) {
        return source.slice(openBrace, j + 1);
      }
    }
    j += 1;
  }
  return source.slice(openBrace);
}

function extractCssBlocksBySelector(
  rawCss: string,
  selectorExactOrRegex: RegExp
): string[] {
  const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, "");
  const matches: string[] = [];
  let i = 0;
  while (i < css.length) {
    const openIdx = css.indexOf("{", i);
    if (openIdx === -1) break;
    const headerStart = Math.max(
      css.lastIndexOf("}", openIdx - 1),
      css.lastIndexOf(";", openIdx - 1)
    );
    const header = css.slice(headerStart + 1, openIdx).trim();
    let depth = 1;
    let j = openIdx + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth += 1;
      else if (css[j] === "}") depth -= 1;
      j += 1;
    }
    const body = css.slice(openIdx + 1, j - 1);
    if (selectorExactOrRegex.test(header)) {
      matches.push(body);
    }
    if (header.startsWith("@")) {
      matches.push(...extractCssBlocksBySelector(body, selectorExactOrRegex));
    }
    i = j;
  }
  return matches;
}

function getCssVarDeclarations(blockBody: string, varName: string): string[] {
  const escaped = varName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escaped}\\s*:\\s*([^;]+);`, "g");
  const values: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(blockBody)) !== null) {
    values.push(m[1].trim());
  }
  return values;
}

// Strict h-1 token matcher: avoids matching h-1.5, h-10, h-11, etc.
const H1_TOKEN_RE = /(?:^|[\s"'`])h-1(?![.\w-])/;
const TEN_PX_DOTS_RE = /(?:h-2\.5[^"'`]*w-2\.5|w-2\.5[^"'`]*h-2\.5|size-2\.5)/;
const SIX_PX_DOTS_RE = /(?:h-1\.5[^"'`]*w-1\.5|w-1\.5[^"'`]*h-1\.5|size-1\.5)/;
const TWENTY_TWO_PX_RE = /(?:h-\[22px\][^"'`]*w-\[22px\]|w-\[22px\][^"'`]*h-\[22px\]|size-\[22px\])/;

// ============================================================================
// Setup Node Shims for localStorage, window, CustomEvent, and AudioContext spy
// BEFORE importing calmMode.ts and sound.ts
// ============================================================================
const storageMap = new Map<string, string>();
const dispatchedEvents: string[] = [];
let oscillatorCount = 0;

interface MockAudioNode {
  connect: () => void;
}

class MockAudioContext {
  state: "running" | "suspended" = "running";
  currentTime = 0;
  destination: Record<string, never> = {};

  async resume(): Promise<void> {
    this.state = "running";
  }

  createOscillator(): MockAudioNode & {
    type: OscillatorType;
    frequency: { setValueAtTime: () => void };
    start: () => void;
    stop: () => void;
  } {
    oscillatorCount += 1;
    return {
      type: "sine",
      frequency: { setValueAtTime: () => {} },
      connect: () => {},
      start: () => {},
      stop: () => {},
    };
  }

  createGain(): MockAudioNode & {
    gain: {
      setValueAtTime: () => void;
      exponentialRampToValueAtTime: () => void;
    };
  } {
    return {
      gain: {
        setValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
      },
      connect: () => {},
    };
  }
}

const mockLocalStorage = {
  getItem: (key: string): string | null => storageMap.get(key) ?? null,
  setItem: (key: string, value: string): void => {
    storageMap.set(key, String(value));
  },
  removeItem: (key: string): void => {
    storageMap.delete(key);
  },
  clear: (): void => {
    storageMap.clear();
  },
};

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: mockLocalStorage,
});

const listeners = new Map<string, Set<(e: Event) => void>>();

Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    localStorage: mockLocalStorage,
    AudioContext: MockAudioContext,
    addEventListener: (type: string, cb: (e: Event) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    removeEventListener: (type: string, cb: (e: Event) => void) => {
      listeners.get(type)?.delete(cb);
    },
    dispatchEvent: (event: Event): boolean => {
      dispatchedEvents.push(event.type);
      listeners.get(event.type)?.forEach((cb) => cb(event));
      return true;
    },
  },
});

const gamification = (await import("../src/lib/gamification.ts")) as Record<
  string,
  unknown
>;
const calmModeMod = (await import("../src/lib/calmMode.ts")) as Record<
  string,
  unknown
>;
let soundMod: Record<string, unknown> | null = null;
let soundImportError: string | null = null;
try {
  soundMod = (await import("../src/lib/sound.ts")) as Record<string, unknown>;
} catch (err) {
  soundImportError = err instanceof Error ? err.message : String(err);
}

type ApplyStreakFn = (opts: {
  progress: {
    streakCount: number;
    streakFreezes: number;
    lastActiveDate: string | null;
    dailyXp: number;
    dailyGoal: number;
  };
  today: string;
  xpAdded: number;
}) => {
  streakCount: number;
  streakFreezes: number;
  lastActiveDate: string;
  dailyXp: number;
  streakFreezeUsed: boolean;
  streakFreezeEarned: boolean;
  streakIncremented: boolean;
  streakReset: boolean;
};

const applyStreak = gamification.applyStreakForDailyGoal as ApplyStreakFn;
const computeLevel = gamification.computeLevel as (xp: number) => number;
const XP_AMOUNTS = gamification.XP_AMOUNTS as Record<string, number>;
const buildDailyQuestsForDate = gamification.buildDailyQuestsForDate as (
  date: string
) => Array<{
  id: string;
  date: string;
  type: string;
  title: string;
  progress: number;
  target: number;
  rewardXp: number;
  completed: boolean;
}>;
const applyQuestProgress = gamification.applyQuestProgress as (
  quest: {
    id: string;
    date: string;
    type: string;
    title: string;
    progress: number;
    target: number;
    rewardXp: number;
    completed: boolean;
  },
  amount: number
) => {
  progress: number;
  target: number;
  completed: boolean;
};

// ============================================================================
// PART A: Feature 1 — Foundation Tokens & Motion
// ============================================================================

check("F1-T1-tailwind-shadow-card", "Tier 1", "Foundation Tokens & Motion", () => {
  const tw = readRepoFile("tailwind.config.js");
  assert.match(tw, /card:\s*["']var\(--shadow-card\)["']/);
  assert.match(tw, /["']card-hover["']:\s*["']var\(--shadow-card-hover\)["']/);
});

check("F1-T1-tailwind-streak-colors", "Tier 1", "Foundation Tokens & Motion", () => {
  const tw = readRepoFile("tailwind.config.js");
  assert.match(tw, /streak:\s*["']var\(--color-streak\)["']/);
  assert.match(tw, /["']streak-soft["']:\s*["']var\(--color-streak-soft\)["']/);
});

check("F1-T1-root-radius-card-10px", "Tier 1", "Foundation Tokens & Motion", () => {
  const css = readRepoFile("src/index.css");
  const rootCss = extractCssBlocksBySelector(css, /^:root$/).join("\n");
  assert.match(rootCss, /--radius-card:\s*10px/);
});

check("F1-T1-root-streak-and-hover-tokens", "Tier 1", "Foundation Tokens & Motion", () => {
  const css = readRepoFile("src/index.css");
  const rootCss = extractCssBlocksBySelector(css, /^:root$/).join("\n");
  assert.match(rootCss, /--color-streak:\s*/);
  assert.match(rootCss, /--color-streak-soft:\s*/);
  assert.match(rootCss, /--shadow-card-hover:\s*/);
});

for (const animName of [
  "quest-check-pop",
  "streak-ignite",
  "answer-shake",
  "card-reveal-in",
  "progress-goal-sheen",
  "xp-float-up",
]) {
  check(`F1-T1-keyframe-${animName}`, "Tier 1", "Foundation Tokens & Motion", () => {
    const css = readRepoFile("src/index.css");
    assert.match(css, new RegExp(`@keyframes\\s+${animName}\\b`));
    assert.match(css, new RegExp(`\\.animate-${animName}\\b`));
  });

  check(`F1-T2-reduced-motion-${animName}`, "Tier 2", "Foundation Tokens & Motion", () => {
    const css = readRepoFile("src/index.css");
    const rmBlocks = extractCssBlocksBySelector(
      css,
      /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)|data-reduced-motion="true"/
    ).join("\n");
    assert.match(rmBlocks, new RegExp(`\\.animate-${animName}`));
  });
}

for (const [label, selectorRe] of [
  ["root", /^:root$/],
  ["daylight", /\[data-theme="daylight"\]/],
  ["mica-dark", /\[data-theme="mica-dark"\]/],
  ["amoled-obsidian", /\[data-theme="amoled-obsidian"\]/],
] as const) {
  check(`F1-T2-shadow-card-non-none-${label}`, "Tier 2", "Foundation Tokens & Motion", () => {
    const css = readRepoFile("src/index.css");
    const blocks = extractCssBlocksBySelector(css, selectorRe);
    const decls = blocks.flatMap((b) => getCssVarDeclarations(b, "--shadow-card"));
    assert.ok(decls.length > 0, `${label} must define --shadow-card`);
    assert.notEqual(decls[decls.length - 1], "none", `${label} --shadow-card must not be none`);
  });
}

for (const [label, selectorRe, expected] of [
  ["root", /^:root$/, "#5f5f59"],
  ["daylight", /^\[data-theme="daylight"\]$/, "#5f5f59"],
  ["mica-dark", /^\[data-theme="mica-dark"\]$/, "#8a8f9b"],
  ["amoled-obsidian", /^\[data-theme="amoled-obsidian"\]$/, "#8a8e9a"],
] as const) {
  check(`F1-T2-ink3-contrast-${label}`, "Tier 2", "Foundation Tokens & Motion", () => {
    const css = readRepoFile("src/index.css");
    const blocks = extractCssBlocksBySelector(css, selectorRe);
    const decls = blocks.flatMap((b) => getCssVarDeclarations(b, "--ink-3"));
    assert.ok(decls.length > 0, `${label} must define --ink-3`);
    assert.equal(decls[decls.length - 1].toLowerCase(), expected);
  });
}

check("R1-T2-index-css-no-bottom-nav-padding", "Tier 2", "Foundation Tokens & Motion", () => {
  const css = readRepoFile("src/index.css");
  const dashBlocks = extractCssBlocksBySelector(css, /^\.dashboard-content$/);
  const calBlocks = extractCssBlocksBySelector(css, /^\.study-calendar-view$/);
  const toastBlocks = extractCssBlocksBySelector(css, /^\.app-toast$/);
  assert.ok(dashBlocks.length > 0 && calBlocks.length > 0 && toastBlocks.length > 0);
  for (const b of dashBlocks) {
    assert.equal(/6rem\s*\+\s*env\(safe-area-inset-bottom\)/.test(b), false);
  }
  for (const b of calBlocks) {
    assert.equal(/6rem\s*\+\s*env\(safe-area-inset-bottom\)/.test(b), false);
  }
  for (const b of toastBlocks) {
    assert.equal(/5\.5rem\s*\+\s*env\(safe-area-inset-bottom\)/.test(b), false);
  }
});

// ============================================================================
// PART B: Feature 2 — Gamification, Freeze Fix, Scholar Rank & Sound
// ============================================================================

check("F2-T1-xp-amounts", "Tier 1", "Gamification", () => {
  assert.equal(XP_AMOUNTS.lesson_slide, 2);
  assert.equal(XP_AMOUNTS.quiz_correct, 5);
  assert.equal(XP_AMOUNTS.combo_bonus, 5);
  assert.equal(XP_AMOUNTS.node_complete, 20);
  assert.equal(XP_AMOUNTS.node_repair, 15);
  assert.equal(XP_AMOUNTS.boss_complete, 50);
});

check("F2-T1-compute-level-thresholds", "Tier 1", "Gamification", () => {
  assert.equal(computeLevel(-10), 1);
  assert.equal(computeLevel(0), 1);
  assert.equal(computeLevel(99), 1);
  assert.equal(computeLevel(100), 2);
  assert.equal(computeLevel(400), 3);
  assert.equal(computeLevel(900), 4);
});

for (const [lvl, expectedRank] of [
  [0, "Initiate"],
  [1, "Initiate"],
  [2, "Initiate"],
  [3, "Apprentice"],
  [5, "Apprentice"],
  [6, "Scholar"],
  [9, "Scholar"],
  [10, "Fellow"],
  [14, "Fellow"],
  [15, "Polymath"],
  [30, "Polymath"],
] as const) {
  check(`F2-T2-scholar-rank-lv-${lvl}`, "Tier 2", "Gamification", () => {
    const getScholarRank = gamification.getScholarRank as ((l: number) => string) | undefined;
    if (typeof getScholarRank !== "function") {
      throw new Error("getScholarRank must be exported");
    }
    assert.equal(getScholarRank(lvl), expectedRank);
  });
}

check("F2-T1-daily-quests-generation-and-clamp", "Tier 1", "Gamification", () => {
  const quests = buildDailyQuestsForDate("2027-01-01");
  assert.equal(quests.length, 3);
  assert.deepEqual(
    quests.map((q) => q.type),
    ["complete_session", "combo_streak", "repair_or_cards"]
  );
  const done = applyQuestProgress(quests[2], 999);
  assert.equal(done.progress, quests[2].target);
  assert.equal(done.completed, true);
});

check("F2-T2-streak-same-day-crosses-goal", "Tier 2", "Gamification", () => {
  const res = applyStreak({
    progress: { streakCount: 4, streakFreezes: 1, lastActiveDate: "2027-01-01", dailyXp: 30, dailyGoal: 50 },
    today: "2027-01-01",
    xpAdded: 20,
  });
  assert.equal(res.dailyXp, 50);
  assert.equal(res.streakCount, 5);
  assert.equal(res.streakIncremented, true);
});

check("F2-T2-streak-same-day-below-goal", "Tier 2", "Gamification", () => {
  const res = applyStreak({
    progress: { streakCount: 4, streakFreezes: 1, lastActiveDate: "2027-01-01", dailyXp: 10, dailyGoal: 50 },
    today: "2027-01-01",
    xpAdded: 20,
  });
  assert.equal(res.dailyXp, 30);
  assert.equal(res.streakCount, 4);
  assert.equal(res.streakIncremented, false);
});

check("F2-T2-streak-yesterday-earns-7d-freeze", "Tier 2", "Gamification", () => {
  const res = applyStreak({
    progress: { streakCount: 6, streakFreezes: 0, lastActiveDate: "2027-01-01", dailyXp: 40, dailyGoal: 50 },
    today: "2027-01-02",
    xpAdded: 50,
  });
  assert.equal(res.streakCount, 7);
  assert.equal(res.streakFreezeEarned, true);
  assert.equal(res.streakFreezes, 1);
});

check("F2-T2-streak-gap-2-with-1-freeze", "Tier 2", "Gamification", () => {
  const res = applyStreak({
    progress: { streakCount: 5, streakFreezes: 1, lastActiveDate: "2027-01-01", dailyXp: 50, dailyGoal: 50 },
    today: "2027-01-03",
    xpAdded: 10,
  });
  assert.equal(res.streakCount, 5);
  assert.equal(res.streakFreezes, 0);
  assert.equal(res.streakFreezeUsed, true);
});

check("F2-T2-streak-gap-3-with-1-freeze-resets", "Tier 2", "Gamification", () => {
  const res = applyStreak({
    progress: { streakCount: 5, streakFreezes: 1, lastActiveDate: "2027-01-01", dailyXp: 50, dailyGoal: 50 },
    today: "2027-01-04",
    xpAdded: 10,
  });
  assert.equal(res.streakCount, 0);
  assert.equal(res.streakReset, true);
  assert.equal(res.streakFreezeUsed, false);
});

check("F2-T2-streak-gap-3-with-2-freezes-protects", "Tier 2", "Gamification", () => {
  const res = applyStreak({
    progress: { streakCount: 8, streakFreezes: 2, lastActiveDate: "2027-01-01", dailyXp: 50, dailyGoal: 50 },
    today: "2027-01-04",
    xpAdded: 20,
  });
  assert.equal(res.streakCount, 8);
  assert.equal(res.streakFreezes, 0);
  assert.equal(res.streakFreezeUsed, true);
});

check("F2-T2-streak-gap-5-with-3-freezes-resets", "Tier 2", "Gamification", () => {
  const res = applyStreak({
    progress: { streakCount: 10, streakFreezes: 3, lastActiveDate: "2027-01-01", dailyXp: 50, dailyGoal: 50 },
    today: "2027-01-06",
    xpAdded: 10,
  });
  assert.equal(res.streakCount, 0);
  assert.equal(res.streakReset, true);
});

check("F2-T2-streak-zero-streak-preserves-freezes", "Tier 2", "Gamification", () => {
  const res = applyStreak({
    progress: { streakCount: 0, streakFreezes: 2, lastActiveDate: "2027-01-01", dailyXp: 0, dailyGoal: 50 },
    today: "2027-01-04",
    xpAdded: 20,
  });
  assert.equal(res.streakFreezes, 2);
  assert.equal(res.streakFreezeUsed, false);
});

check("F2-T2-streak-7d-cap-at-MAX_STREAK_FREEZES", "Tier 2", "Gamification", () => {
  const res = applyStreak({
    progress: {
      streakCount: 13,
      streakFreezes: gamification.MAX_STREAK_FREEZES,
      lastActiveDate: "2027-01-01",
      dailyXp: 0,
      dailyGoal: 50,
    },
    today: "2027-01-02",
    xpAdded: 50,
  });
  assert.equal(res.streakCount, 14);
  assert.equal(res.streakFreezes, gamification.MAX_STREAK_FREEZES);
  assert.equal(res.streakFreezeEarned, false);
});

check("F2-T1-useGamification-subscriber-cache", "Tier 1", "Gamification", () => {
  const src = readRepoFile("src/hooks/useGamification.ts");
  assert.match(src, /new Set</);
  assert.match(src, /emitGamificationUpdate/);
  assert.match(src, /inFlight/);
});

check("F2-T1-sound-imports-calmMode-ts", "Tier 1", "Gamification & Sound", () => {
  assert.equal(soundImportError, null, `sound.ts import failed: ${soundImportError}`);
  const src = readRepoFile("src/lib/sound.ts");
  assert.match(src, /from\s+["']\.\/calmMode\.ts["']/);
});

const SIX_CUES = [
  "playCorrectCue",
  "playMissCue",
  "playCompleteCue",
  "playTapCue",
  "playComboCue",
  "playQuestCompleteCue",
] as const;

for (const cue of SIX_CUES) {
  check(`F2-T3-sound-on-calm-off-${cue}`, "Tier 3", "Gamification & Sound", () => {
    if (!soundMod) throw new Error(`sound.ts import failed: ${soundImportError}`);
    (soundMod.setSoundEnabled as (v: boolean) => void)(true);
    (calmModeMod.setCalmModeEnabled as (v: boolean) => void)(false);
    const fn = soundMod[cue] as (() => void) | undefined;
    if (typeof fn !== "function") throw new Error(`Missing ${cue}`);
    const before = oscillatorCount;
    fn();
    assert.ok(oscillatorCount > before, `${cue} must emit oscillator when sound=true, calm=false`);
  });

  check(`F2-T3-sound-on-calm-on-${cue}`, "Tier 3", "Gamification & Sound", () => {
    if (!soundMod) throw new Error(`sound.ts import failed: ${soundImportError}`);
    (soundMod.setSoundEnabled as (v: boolean) => void)(true);
    (calmModeMod.setCalmModeEnabled as (v: boolean) => void)(true);
    assert.ok(dispatchedEvents.includes("noesis:calm-mode-changed"));
    const fn = soundMod[cue] as (() => void) | undefined;
    if (typeof fn !== "function") throw new Error(`Missing ${cue}`);
    const before = oscillatorCount;
    fn();
    assert.equal(oscillatorCount, before, `${cue} must emit 0 oscillators when calm=true`);
  });

  check(`F2-T3-sound-off-calm-off-${cue}`, "Tier 3", "Gamification & Sound", () => {
    if (!soundMod) throw new Error(`sound.ts import failed: ${soundImportError}`);
    (soundMod.setSoundEnabled as (v: boolean) => void)(false);
    (calmModeMod.setCalmModeEnabled as (v: boolean) => void)(false);
    const fn = soundMod[cue] as (() => void) | undefined;
    if (typeof fn !== "function") throw new Error(`Missing ${cue}`);
    const before = oscillatorCount;
    fn();
    assert.equal(oscillatorCount, before, `${cue} must emit 0 oscillators when sound=false`);
  });
}

// ============================================================================
// PART C: Feature 3 — Shared UI Primitives (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F3-T1-ui-index-reexports-ProgressBar-and-Ring", "Tier 1", "Shared UI Primitives", () => {
  const idx = readRepoFile("src/shared/ui/index.ts");
  assertMatches(idx, /ProgressBar/, "src/shared/ui/index.ts must export ProgressBar");
  assertMatches(idx, /ProgressRing/, "src/shared/ui/index.ts must export ProgressRing");
});

check("F3-T1-ProgressBar-file-and-sizes", "Tier 1", "Shared UI Primitives", () => {
  const src = readRepoFile("src/shared/ui/ProgressBar.tsx");
  assertMatches(src, /role="progressbar"/, "ProgressBar missing role='progressbar'");
  assertMatches(src, H1_TOKEN_RE, "ProgressBar missing sm h-1");
  assertMatches(src, /h-1\.5/, "ProgressBar missing md h-1.5");
  assertMatches(src, /(?:^|[\s"'`])h-2(?![.\w-])/, "ProgressBar missing lg h-2");
});

check("F3-T1-ProgressRing-file-and-svg", "Tier 1", "Shared UI Primitives", () => {
  const src = readRepoFile("src/shared/ui/ProgressRing.tsx");
  assertMatches(src, /strokeLinecap="round"/, "ProgressRing missing strokeLinecap='round'");
  assertMatches(src, /strokeDashoffset/, "ProgressRing missing strokeDashoffset");
});

check("F3-T1-Button-variants-and-touch-sizes", "Tier 1", "Shared UI Primitives", () => {
  const src = readRepoFile("src/shared/ui/Button.tsx");
  assertMatches(src, /btn-tactile/, "Button must support tactile primary/secondary states");
  assertMatches(src, /min-h-11/, "Button sizes must enforce >=44px mobile min-h-11");
});

check("F3-T1-ToggleSwitch-and-GenerationStatus-contracts", "Tier 1", "Shared UI Primitives", () => {
  const ts = readRepoFile("src/shared/ui/ToggleSwitch.tsx");
  const gs = readRepoFile("src/shared/ui/GenerationStatus.tsx");
  assertMatches(ts, /role="switch"/, "ToggleSwitch must expose role='switch'");
  assertMatches(ts, /aria-checked/, "ToggleSwitch must expose aria-checked");
  assertMatches(gs, /role="status"|aria-live="polite"/, "GenerationStatus must expose polite live status");
});

check("F3-T2-ProgressBar-tones-and-sheen", "Tier 2", "Shared UI Primitives", () => {
  const src = readRepoFile("src/shared/ui/ProgressBar.tsx");
  assertMatches(src, /bg-streak/, "ProgressBar missing streak tone");
  assertMatches(src, /bg-success/, "ProgressBar missing success tone");
  assertMatches(src, /progress-goal-sheen/, "ProgressBar missing progress-goal-sheen");
});

check("F3-T2-ProgressRing-streak-and-zero-guard", "Tier 2", "Shared UI Primitives", () => {
  const src = readRepoFile("src/shared/ui/ProgressRing.tsx");
  assertMatches(src, /--color-streak/, "ProgressRing missing --color-streak tone");
  assertMatches(src, /Math\.max\(1,\s*max\)|max\s*<=\s*0/, "ProgressRing missing max<=0 guard");
});

check("F3-T2-Button-lg-mobile-height", "Tier 2", "Shared UI Primitives", () => {
  const src = readRepoFile("src/shared/ui/Button.tsx");
  assert.equal(/min-h-11\s+h-10\b/.test(src), false, "Button lg must not contradict min-h-11 with h-10");
  assertMatches(src, /min-h-11\s+shell:min-h-10|min-h-11.*shell:h-10/, "Button lg must use shell: desktop height");
});

check("F3-T2-ToggleSwitch-16px-thumb", "Tier 2", "Shared UI Primitives", () => {
  const src = readRepoFile("src/shared/ui/ToggleSwitch.tsx");
  assertMatches(src, /(?:h-4\s+w-4|w-4\s+h-4|size-4)/, "ToggleSwitch thumb must be 16px (h-4 w-4)");
  assert.equal(/h-3\.5\s+w-3\.5/.test(src), false, "ToggleSwitch thumb must not remain h-3.5 w-3.5");
});

check("F3-T2-GenerationStatus-semantic-tokens", "Tier 2", "Shared UI Primitives", () => {
  const src = readRepoFile("src/shared/ui/GenerationStatus.tsx");
  assert.equal(/var\(--color-muted\)|var\(--color-border\)|var\(--color-ink\)/.test(src), false, "GenerationStatus must retire legacy CSS vars");
  assert.equal(/text-\[10px\]/.test(src), false, "GenerationStatus must not use 10px detail text");
  assertMatches(src, /ICON_STROKE_WIDTH/, "GenerationStatus must use ICON_STROKE_WIDTH");
  assertMatches(src, /rounded-card/, "GenerationStatus must use rounded-card");
});

// ============================================================================
// PART D: Feature 4 — App Shell & Mobile Nav + R1 (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("R1-T1-no-MobileBottomNav-file", "Tier 1", "App Shell & Mobile Nav", () => {
  assert.equal(fs.existsSync(path.join(SRC_DIR, "shared/layout/MobileBottomNav.tsx")), false, "MobileBottomNav.tsx must not exist per R1");
});

check("R1-T1-zero-MobileBottomNav-refs-in-src", "Tier 1", "App Shell & Mobile Nav", () => {
  const hits: string[] = [];
  for (const f of walkSourceFiles(SRC_DIR)) {
    const clean = stripJsComments(fs.readFileSync(f, "utf8"));
    if (/\bMobileBottomNav\b/.test(clean)) hits.push(path.relative(ROOT_DIR, f));
  }
  assert.deepEqual(hits, []);
});

check("F4-T1-MobileAppHeader-stroke-and-trigger", "Tier 1", "App Shell & Mobile Nav", () => {
  const src = readRepoFile("src/shared/layout/MobileAppHeader.tsx");
  assertMatches(src, /ICON_STROKE_WIDTH/, "MobileAppHeader must use ICON_STROKE_WIDTH");
  assertMatches(src, /data-mobile-nav-trigger="true"/, "MobileAppHeader missing mobile nav trigger");
});

check("F4-T1-MomentumStrip-rings-22-and-28", "Tier 1", "App Shell & Mobile Nav", () => {
  const src = readRepoFile("src/shared/layout/MomentumStrip.tsx");
  assertMatches(src, /ProgressRing/, "MomentumStrip must use ProgressRing");
  assertMatches(src, /size=\{22\}|size:\s*22/, "MomentumStrip missing 22px MobileMomentumChip ring");
  assertMatches(src, /size=\{28\}|size:\s*28/, "MomentumStrip missing 28px SidebarMomentumCard ring");
});

check("F4-T1-MomentumStrip-rank-bar-and-streak", "Tier 1", "App Shell & Mobile Nav", () => {
  const src = readRepoFile("src/shared/layout/MomentumStrip.tsx");
  assertMatches(src, /ProgressBar/, "MomentumStrip must use ProgressBar");
  assertMatches(src, /getScholarRank/, "MomentumStrip must display Scholar Rank");
  assertMatches(src, /text-streak/, "MomentumStrip must use text-streak");
});

check("F4-T2-WorkspaceSidebar-ICON_STROKE_WIDTH", "Tier 2", "App Shell & Mobile Nav", () => {
  const ws = readRepoFile("src/features/workspace/components/WorkspaceSidebar.tsx");
  assert.equal(/strokeWidth=\{1\.75\}/.test(ws), false, "WorkspaceSidebar must replace strokeWidth={1.75} with ICON_STROKE_WIDTH");
});

check("F4-T2-SidebarRecentRow-h1-and-stroke", "Tier 2", "App Shell & Mobile Nav", () => {
  const row = readRepoFile("src/features/workspace/components/SidebarRecentRow.tsx");
  assertMatches(row, /ICON_STROKE_WIDTH/, "SidebarRecentRow must use ICON_STROKE_WIDTH");
  assertMatches(row, H1_TOKEN_RE, "SidebarRecentRow mastery track must be h-1");
});

check("F4-T2-LessonTutorPanels-shadow-and-stroke", "Tier 2", "App Shell & Mobile Nav", () => {
  const ltp = readRepoFile("src/app/LessonTutorPanels.tsx");
  assertMatches(ltp, /shadow-card/, "LessonTutorPanels desktop Tutor trigger must use shadow-card");
  assertMatches(ltp, /ICON_STROKE_WIDTH/, "LessonTutorPanels must use ICON_STROKE_WIDTH");
});

check("R1-T2-AppGlobalOverlays-toast-tokens-and-offset", "Tier 2", "App Shell & Mobile Nav", () => {
  const ago = readRepoFile("src/app/AppGlobalOverlays.tsx");
  assert.equal(/5\.5rem/.test(ago), false, "AppGlobalOverlays toast must remove 5.5rem bottom offset");
  assertMatches(ago, /bg-overlay/, "AppGlobalOverlays toast must use bg-overlay");
  assertMatches(ago, /border-hairline/, "AppGlobalOverlays toast must use border-hairline");
  assertMatches(ago, /shadow-overlay/, "AppGlobalOverlays toast must use shadow-overlay");
  assertMatches(ago, /text-ink-1/, "AppGlobalOverlays toast must use text-ink-1");
});

check("F4-T2-MobileAppHeader-44px-css-and-stroke", "Tier 2", "App Shell & Mobile Nav", () => {
  const mah = readRepoFile("src/shared/layout/MobileAppHeader.tsx");
  const css = readRepoFile("src/styles/mobile-header.css");
  assert.equal(/strokeWidth=\{1\.75\}/.test(mah), false, "MobileAppHeader must replace strokeWidth={1.75} with ICON_STROKE_WIDTH");
  assertMatches(css, /width:\s*44px[\s\S]*height:\s*44px/, "mobile-header.css must maintain 44x44px touch targets");
});

// ============================================================================
// PART E: Feature 5 — Home / Dashboard (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F5-T1-DashboardView-44px-ProgressRing", "Tier 1", "Home / Dashboard", () => {
  const src = readRepoFile("src/features/workspace/components/DashboardView.tsx");
  assertMatches(src, /ProgressRing/, "DashboardView must use ProgressRing");
  assertMatches(src, /size=\{44\}/, "DashboardView Momentum Ribbon must use size={44}");
  assertMatches(src, /text-streak/, "DashboardView must use text-streak");
});

check("F5-T1-DashboardView-focal-card-shadow-and-xp", "Tier 1", "Home / Dashboard", () => {
  const src = readRepoFile("src/features/workspace/components/DashboardView.tsx");
  assertMatches(src, /shadow-card/, "DashboardView focal Continue card must use shadow-card");
  assertMatches(src, /\+20 XP/, "DashboardView focal Continue card must surface +20 XP");
});

check("F5-T1-DashboardView-recovery-warmup-cta", "Tier 1", "Home / Dashboard", () => {
  const src = readRepoFile("src/features/workspace/components/DashboardView.tsx");
  assertMatches(src, /5-min Warm-Up/, "DashboardView recovery mode must offer 5-min Warm-Up");
  assertMatches(src, /\+15 XP/, "DashboardView recovery/review CTA must surface +15 XP");
});

check("F5-T1-DashboardView-overview-progressbars", "Tier 1", "Home / Dashboard", () => {
  const overviewFn = extractJsFunctionBody(
    readRepoFile("src/features/workspace/components/DashboardView.tsx"),
    "OverviewStat"
  );
  assertMatches(overviewFn, /<ProgressBar\b/, "OverviewStat must upgrade raw bars to <ProgressBar>");
});

check("F5-T1-DashboardView-calm-mode-gate", "Tier 1", "Home / Dashboard", () => {
  const src = readRepoFile("src/features/workspace/components/DashboardView.tsx");
  assertMatches(src, /useCalmMode/, "DashboardView must gate Momentum Ribbon & quests with useCalmMode");
  assertMatches(src, /!calmMode/, "DashboardView must hide gamification sections when calmMode is true");
});

check("F5-T2-DashboardView-max-1-urgent-strip", "Tier 2", "Home / Dashboard", () => {
  const src = readRepoFile("src/features/workspace/components/DashboardView.tsx");
  assertMatches(src, /Strengthen:/, "DashboardView must offer Strengthen weakest topic strip");
  assertMatches(src, /<\s*75\b/, "DashboardView weakest quiz strip must trigger < 75%");
  assertMatches(src, /due for review/i, "DashboardView must show due for review strip");
  const reviewIdx = src.search(/due for review/i);
  const strengthenIdx = src.indexOf("Strengthen:");
  const lo = Math.max(0, Math.min(reviewIdx, strengthenIdx) - 700);
  const hi = Math.max(reviewIdx, strengthenIdx) + 400;
  const urgentSlice = src.slice(lo, hi);
  assertMatches(
    urgentSlice,
    /!\s*showReviewStrip|displayedDueCount\s*===\s*0|due\w*Count\s*===\s*0|\?\s*\([\s\S]*due for review[\s\S]*:\s*[\s\S]*Strengthen:|else\s+if|urgentStrip/i,
    "DashboardView must enforce max-1 urgent strip (mutual exclusion between due review and Strengthen)"
  );
});

check("F5-T2-DashboardView-quest-bars-and-pop", "Tier 2", "Home / Dashboard", () => {
  const src = readRepoFile("src/features/workspace/components/DashboardView.tsx");
  assertMatches(src, /ProgressBar/, "DashboardView must use ProgressBar");
  assertMatches(src, /animate-quest-check-pop/, "DashboardView quest ticks must use animate-quest-check-pop");
  assertMatches(src, /All daily goals complete/, "DashboardView must render All daily goals complete line");
});

check("F5-T2-DashboardView-10px-consistency-dots", "Tier 2", "Home / Dashboard", () => {
  const stripFn = extractJsFunctionBody(
    readRepoFile("src/features/workspace/components/DashboardView.tsx"),
    "WeeklyConsistencyStrip"
  );
  assertMatches(stripFn, TEN_PX_DOTS_RE, "WeeklyConsistencyStrip dots must be 10px (h-2.5 w-2.5 or size-2.5)");
  assert.equal(SIX_PX_DOTS_RE.test(stripFn), false, "WeeklyConsistencyStrip dots must not remain 6px (h-1.5 w-1.5)");
});

check("F5-T2-DashboardView-streak-freeze-and-ignite", "Tier 2", "Home / Dashboard", () => {
  const src = readRepoFile("src/features/workspace/components/DashboardView.tsx");
  assertMatches(src, /animate-streak-ignite|streak-ignite/, "DashboardView streak badge must support animate-streak-ignite");
  assertMatches(src, /streakFreezes/, "DashboardView must surface streakFreezes indicator");
});

check("F5-T2-DashboardView-no-bottom-nav-padding", "Tier 2", "Home / Dashboard", () => {
  const src = readRepoFile("src/features/workspace/components/DashboardView.tsx");
  assert.equal(/pb-\[calc\(4\.5rem/.test(src), false, "DashboardView must not add MobileBottomNav padding offset");
  assertMatches(src, /ICON_STROKE_WIDTH/, "DashboardView must use ICON_STROKE_WIDTH");
});

// ============================================================================
// PART F: Feature 6 — Study & Learn Views + DAG (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F6-T1-StudyPathView-focal-card-and-22px-glyph", "Tier 1", "Study & Learn Views", () => {
  const src = readRepoFile("src/features/canvas/components/StudyPathView.tsx");
  assertMatches(src, /shadow-card/, "StudyPathView active row must use shadow-card");
  assertMatches(src, TWENTY_TWO_PX_RE, "StudyPathView StatusGlyph must be 22px");
  assertMatches(src, /ProgressBar/, "StudyPathView must use ProgressBar");
});

check("F6-T1-StudyPathView-repair-cta", "Tier 1", "Study & Learn Views", () => {
  const src = readRepoFile("src/features/canvas/components/StudyPathView.tsx");
  assertMatches(
    src,
    /(?:>\s*Repair\b|Repair\s*\(\+|["']Repair["'])/,
    "StudyPathView needs_review row/panel must render visible 'Repair' CTA label"
  );
  assertMatches(src, /RefreshCw/, "StudyPathView needs_review glyph must use RefreshCw");
});

check("F6-T1-DagCanvas-dueNodeIds-shadow-and-labels", "Tier 1", "Study & Learn Views", () => {
  const src = readRepoFile("src/features/canvas/components/DagCanvas.tsx");
  assertMatches(src, /dueNodeIds\?:/, "DagCanvas must accept optional dueNodeIds");
  assertMatches(src, /shadow-card/, "DagCanvas nodes must use shadow-card");
  assertMatches(src, /Auto layout/, "DagCanvas toolbar must use 'Auto layout'");
  assertMatches(src, /Freeform/, "DagCanvas toolbar must use 'Freeform'");
});

check("F6-T1-CurriculumTreeDagView-starter-chips", "Tier 1", "Study & Learn Views", () => {
  const ctd = readRepoFile("src/features/canvas/components/CurriculumTreeDagView.tsx");
  assertMatches(ctd, /CS Year 2|Organic Chemistry|Maritime Law/, "CurriculumTreeDagView creation form must include quick-start chips");
});

check("F6-T1-FloatingProgressHeader-contract", "Tier 1", "Study & Learn Views", () => {
  const fph = readRepoFile("src/shared/layout/FloatingProgressHeader.tsx");
  assertMatches(fph, /ProgressBar/, "FloatingProgressHeader must use ProgressBar");
  assertMatches(fph, /shadow-card/, "FloatingProgressHeader must use shadow-card");
});

check("F6-T2-StudyPathView-1tap-launch-and-info", "Tier 2", "Study & Learn Views", () => {
  const src = readRepoFile("src/features/canvas/components/StudyPathView.tsx");
  const syllabusRow = extractJsFunctionBody(src, "SyllabusRow");
  assert.equal(
    /onClick=\{onOpenDetail\}/.test(syllabusRow),
    false,
    "SyllabusRow primary body tap must not unconditionally invoke onOpenDetail (must 1-tap launch onStart)"
  );
  assertMatches(syllabusRow, /onStart\s*\(/, "SyllabusRow must invoke onStart directly");
  assertMatches(syllabusRow, /<Info\b/, "SyllabusRow must render <Info /> icon button for concept detail sheet");
  assertMatches(syllabusRow, /onOpenDetail/, "SyllabusRow info button must trigger onOpenDetail");
  assertMatches(
    src,
    /(?:>\s*Complete\s*<|Section complete|["']Complete["'])/,
    "StudyPathView 100% section header must render 'Complete' / 'Section complete' badge"
  );
});

check("R1-T2-DagCanvas-toolbar-safe-area-preserved", "Tier 2", "Study & Learn Views", () => {
  const dag = readRepoFile("src/features/canvas/components/DagCanvas.tsx");
  assertMatches(dag, /bottom-\[max\(1rem,env\(safe-area-inset-bottom\)\)\]/, "DagCanvas must preserve toolbar safe-area offset");
  assert.equal(/4\.5rem/.test(dag), false, "DagCanvas must not add 4.5rem bottom-nav offset");
});

check("R1-T2-MainWorkspaceContent-no-4.5rem-and-passes-dueNodeIds", "Tier 2", "Study & Learn Views", () => {
  const mwc = readRepoFile("src/app/MainWorkspaceContent.tsx");
  assert.equal(/pb-\[calc\(4\.5rem\+env\(safe-area-inset-bottom\)\)\]/.test(mwc), false, "MainWorkspaceContent must remove 4.5rem bottom-nav offset");
  assertMatches(mwc, /dueNodeIds/, "MainWorkspaceContent must pass dueNodeIds to DagCanvas");
});

check("R1-T2-CurriculumTreeDagView-no-4.5rem-or-pt16", "Tier 2", "Study & Learn Views", () => {
  const ctd = readRepoFile("src/features/canvas/components/CurriculumTreeDagView.tsx");
  assert.equal(/pb-\[calc\(4\.5rem\+env\(safe-area-inset-bottom\)\)\]/.test(ctd), false, "CurriculumTreeDagView must remove 4.5rem bottom-nav offset");
  assert.equal(/shell:pt-16/.test(ctd), false, "CurriculumTreeDagView must remove shell:pt-16 overlap workaround");
});

check("F6-T2-FloatingProgressHeader-and-PathMapToggle", "Tier 2", "Study & Learn Views", () => {
  const fph = readRepoFile("src/shared/layout/FloatingProgressHeader.tsx");
  const pmt = readRepoFile("src/features/canvas/components/PathMapToggle.tsx");
  assertMatches(fph, /shadow-card/, "FloatingProgressHeader must use shadow-card");
  assertMatches(
    fph,
    /hidden\b[^"'`]*shell:(?:inline-flex|flex)|shell:(?:inline-flex|flex)[^"'`]*\bhidden\b/,
    "FloatingProgressHeader minimize chevron must be hidden on mobile and visible at shell:"
  );
  assertMatches(pmt, /shadow-card/, "PathMapToggle active thumb must use shadow-card");
});

// ============================================================================
// PART G: Feature 7 — Lesson Reader & Completion (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F7-T1-LessonReader-scroll-trace-and-shadows", "Tier 1", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/LessonReader.tsx");
  assertMatches(src, H1_TOKEN_RE, "LessonReader must upgrade scroll trace / segments to h-1");
  assertMatches(src, /shadow-card/, "LessonReader diagrams/examples/Up next must use shadow-card");
});

check("F7-T1-LessonReader-study-tools-and-xp-float", "Tier 1", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/LessonReader.tsx");
  assertMatches(src, /Study tools/, "LessonReader must label optional tools under 'Study tools'");
  assertMatches(src, /animate-xp-float-up|xp-float-up/, "LessonReader +2 XP toast must use xp-float-up");
});

check("F7-T1-LessonReader-accessible-mobile-footer", "Tier 1", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/LessonReader.tsx");
  assertMatches(src, /min-h-11/, "LessonReader mobile footer actions must enforce min-h-11");
  assertMatches(src, /aria-label="Lesson pages"/, "LessonReader pagination group must remain accessible");
  assert.equal(
    /setIsReaderFooterVisible\(false\)/.test(src),
    false,
    "LessonReader must not auto-hide the mobile footer (Quiz button must remain reachable)"
  );
});

check("F7-T1-CompletionPromptModal-ModalShell", "Tier 1", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/CompletionPromptModal.tsx");
  assertMatches(src, /ModalShell/, "CompletionPromptModal must migrate onto ModalShell");
  assertMatches(src, /SessionPayoffPanel/, "CompletionPromptModal must render SessionPayoffPanel");
});

check("F7-T1-CompletionPromptModal-sheet-and-next-concept", "Tier 1", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/CompletionPromptModal.tsx");
  assertMatches(src, /presentation=["']sheet["']/, "CompletionPromptModal must use ModalShell presentation='sheet'");
  assertMatches(src, /onNextConcept/, "CompletionPromptModal must support onNextConcept");
});

check("F7-T2-LessonReader-page-segments-no-2px-track", "Tier 2", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/LessonReader.tsx");
  const segIdx = src.indexOf("Go to page");
  const segSlice = segIdx !== -1 ? src.slice(segIdx, segIdx + 1200) : src;
  assert.equal(/h-\[2px\]/.test(segSlice), false, "LessonReader page segments must upgrade from h-[2px] to h-1");
  assertMatches(segSlice, H1_TOKEN_RE, "LessonReader page segments must use h-1");
});

check("F7-T2-CompletionPromptModal-node-repair-and-cycle-safe-ref", "Tier 2", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/CompletionPromptModal.tsx");
  assertMatches(src, /wasMasteredOrDue\?:\s*boolean/, "CompletionPromptModal must accept wasMasteredOrDue?: boolean");
  assertMatches(src, /node_repair/, "CompletionPromptModal must award node_repair when wasMasteredOrDue");
  assertMatches(src, /node_complete/, "CompletionPromptModal must award node_complete on first completion");
  assertMatches(
    src,
    /referenceId\s*:[^,\n]*(?:\$\{|getLocalDateKey|toLocalIsoDate|dateKey|today)/,
    "CompletionPromptModal must use cycle-safe date-keyed referenceId for node_repair"
  );
});

check("F7-T2-CompletionPromptModal-no-stale-todo", "Tier 2", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/CompletionPromptModal.tsx");
  assert.equal(/TODO\(gamification\)/.test(src), false, "CompletionPromptModal must resolve TODO(gamification)");
});

check("F7-T2-CompletionPromptModal-cue-and-sync", "Tier 2", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/CompletionPromptModal.tsx");
  assertMatches(src, /playCompleteCue/, "CompletionPromptModal must play completion sound cue");
  assertMatches(src, /emitGamificationUpdate/, "CompletionPromptModal must sync gamification store");
});

check("F7-T2-CompletionPromptModal-previousDailyXp-passed", "Tier 2", "Lesson Reader & Completion", () => {
  const src = readRepoFile("src/features/lesson/components/CompletionPromptModal.tsx");
  assertMatches(src, /previousDailyXp|scholarRank|getScholarRank/, "CompletionPromptModal payoff must wire previousDailyXp / scholarRank");
});

// ============================================================================
// PART H: Feature 8 — Socratic Tutor Drawer (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F8-T1-TutorDrawer-lesson-context-card-chips", "Tier 1", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  assertMatches(src, /shadow-card/, "TutorDrawer context/plan cards must use shadow-card");
  assertMatches(src, /Explain with an analogy/, "TutorDrawer missing 'Explain with an analogy' chip");
  assertMatches(src, /Quiz me on 1 tricky point/, "TutorDrawer missing 'Quiz me on 1 tricky point' chip");
  assertMatches(src, /Walk through a worked example/, "TutorDrawer missing 'Walk through a worked example' chip");
});

check("F8-T1-TutorDrawer-user-bubble-contrast", "Tier 1", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  const idx = src.indexOf("isUser ?");
  if (idx === -1) throw new Error("isUser ternary branch not found in TutorDrawer.tsx");
  const userBranch = src.slice(idx, idx + 420);
  assertMatches(userBranch, /border-hairline/, "TutorDrawer user bubble must include border-hairline");
  assertMatches(userBranch, /bg-well/, "TutorDrawer user bubble must include bg-well");
  assertMatches(userBranch, /rounded-card/, "TutorDrawer user bubble must use rounded-card");
});

check("F8-T1-TutorDrawer-tutor-accent-dot", "Tier 1", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  const tutorIdx = src.indexOf(`isUser ? "You" : "Tutor"`);
  const slice = tutorIdx !== -1 ? src.slice(Math.max(0, tutorIdx - 250), tutorIdx + 250) : src;
  assertMatches(slice, /bg-accent/, "TutorDrawer 'Tutor' author label must display subtle accent dot");
});

check("F8-T1-TutorDrawer-calendar-preview-card", "Tier 1", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  assertMatches(src, /readStudyPlanPreview/, "TutorDrawer must render calendar study-plan preview");
  assertMatches(src, /rounded-card[\s\S]{0,180}shadow-card|shadow-card[\s\S]{0,180}rounded-card/, "TutorDrawer calendar preview card must use shadow-card");
});

check("F8-T1-TutorDrawer-open-ended-templates", "Tier 1", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  assertMatches(src, /setDraft\(/, "TutorDrawer open-ended prompt templates must populate composer draft without auto-sending");
});

check("F8-T2-TutorDrawer-stroke-and-mobile-targets", "Tier 2", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  assertMatches(src, /ICON_STROKE_WIDTH/, "TutorDrawer must use ICON_STROKE_WIDTH");
  assertMatches(src, /min-h-11/, "TutorDrawer must maintain >=44px mobile controls");
});

check("F8-T2-TutorDrawer-plan-mobile-inputs", "Tier 2", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  const planIdx = src.indexOf("readStudyPlanPreview");
  const afterPlan = planIdx !== -1 ? src.slice(planIdx) : src;
  assertMatches(afterPlan, /min-h-11/, "TutorDrawer study-plan preview inputs must enforce min-h-11 on mobile");
});

check("F8-T2-TutorDrawer-android-viewport-inset", "Tier 2", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  assertMatches(src, /visualViewport/, "TutorDrawer must preserve Android visualViewport keyboard inset handling");
});

check("F8-T2-TutorDrawer-attached-lesson-context", "Tier 2", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  assertMatches(src, /attached_lesson_title|attachedLesson/, "TutorDrawer must support attached lesson context");
});

check("F8-T2-TutorDrawer-no-legacy-1.75-stroke", "Tier 2", "Socratic Tutor Drawer", () => {
  const src = readRepoFile("src/features/tutor/components/TutorDrawer.tsx");
  assert.equal(/strokeWidth=\{1\.75\}/.test(src), false, "TutorDrawer must replace strokeWidth={1.75} with ICON_STROKE_WIDTH");
});

// ============================================================================
// PART I: Feature 9 — Quiz Arena & Session Payoff (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F9-T1-QuizArena-inline-quick-counts", "Tier 1", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/QuizArena.tsx");
  assertMatches(src, /Quick 3/, "QuizArena setup must expose 'Quick 3'");
  assertMatches(src, /Standard 5/, "QuizArena setup must expose 'Standard 5'");
  assertMatches(src, /Deep 8/, "QuizArena setup must expose 'Deep 8'");
});

check("F9-T1-QuizArena-mobile-combo-and-xp-visible", "Tier 1", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/QuizArena.tsx");
  assert.equal(/hidden\s+shrink-0\s+items-center\s+gap-3\s+sm:flex/.test(src), false, "QuizArena must not hide combo/XP on mobile with hidden sm:flex");
});

check("F9-T1-QuizArena-bottom-tray-and-shake", "Tier 1", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/QuizArena.tsx");
  assertMatches(src, /ProgressBar/, "QuizArena must use ProgressBar");
  assertMatches(src, /animate-answer-shake|answer-shake/, "QuizArena must use answer-shake on miss");
});

check("F9-T1-QuizArena-mobile-more-menu", "Tier 1", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/QuizArena.tsx");
  assertMatches(src, /MoreHorizontal|aria-label=["']Quiz actions["']|aria-label=["']More["']/, "QuizArena must collapse secondary header actions into <lg More menu");
});

check("F9-T1-SessionPayoffPanel-68px-ring-and-props", "Tier 1", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/SessionPayoffPanel.tsx");
  assertMatches(src, /ProgressRing/, "SessionPayoffPanel must use ProgressRing");
  assertMatches(src, /size=\{68\}/, "SessionPayoffPanel must render 68px ProgressRing");
  assertMatches(src, /previousDailyXp\?:\s*number/, "SessionPayoffPanel must accept optional previousDailyXp");
  assertMatches(src, /scholarRank\?:\s*string/, "SessionPayoffPanel must accept optional scholarRank");
});

check("F9-T2-QuizArena-node-repair-and-no-todo", "Tier 2", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/QuizArena.tsx");
  assertMatches(src, /wasMasteredOrDue\?:\s*boolean/, "QuizArena must accept wasMasteredOrDue?: boolean");
  assertMatches(src, /node_repair/, "QuizArena must award node_repair when wasMasteredOrDue");
  assertMatches(
    src,
    /referenceId\s*:[^,\n]*(?:\$\{|getLocalDateKey|toLocalIsoDate|dateKey|today)/,
    "QuizArena must use cycle-safe date-keyed referenceId for node_repair"
  );
  assert.equal(/TODO\(gamification\)/.test(src), false, "QuizArena must resolve TODO(gamification)");
});

check("F9-T2-QuizArena-progressbar-and-next-concept", "Tier 2", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/QuizArena.tsx");
  assertMatches(src, /onNextConcept/, "QuizArena must accept optional onNextConcept");
  assertMatches(src, /<ProgressBar\b/, "QuizArena top bar must render <ProgressBar>");
});

check("F9-T2-QuizArena-anchored-feedback-tray", "Tier 2", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/QuizArena.tsx");
  assertMatches(src, /safe-area-inset-bottom/, "QuizArena bottom feedback tray must include safe-area-inset-bottom");
  assertMatches(src, /playComboCue|playCorrectCue/, "QuizArena must invoke Web Audio feedback cues");
});

check("F9-T2-SessionPayoffPanel-calm-mode-and-streak", "Tier 2", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/SessionPayoffPanel.tsx");
  assertMatches(src, /text-streak/, "SessionPayoffPanel must use text-streak");
  assertMatches(src, /Progress saved/, "SessionPayoffPanel Calm Mode view must preserve 'Progress saved'");
});

check("F9-T2-SessionPayoffPanel-staggered-quest-ticks", "Tier 2", "Quiz Arena & Payoff", () => {
  const src = readRepoFile("src/features/quiz/components/SessionPayoffPanel.tsx");
  assertMatches(src, /animate-quest-check-pop|quest-check-pop/, "SessionPayoffPanel must animate completed quest ticks");
  assertMatches(src, /animationDelay/, "SessionPayoffPanel must stagger quest tick animations");
});

// ============================================================================
// PART J: Feature 10 — Flashcards & Memory Review (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F10-T1-ReviewQueueModal-pacing-cap", "Tier 1", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assertMatches(src, /Quick 5/, "ReviewQueueModal must offer Quick 5 pacing cap");
  assertMatches(src, /Focus 15/, "ReviewQueueModal must offer Focus 15 pacing cap");
});

check("F10-T1-ReviewQueueModal-index-card-and-reveal", "Tier 1", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assertMatches(src, /shadow-card/, "ReviewQueueModal physical index card must use shadow-card");
  assertMatches(src, /animate-card-reveal-in|card-reveal-in/, "ReviewQueueModal must use card-reveal-in");
  assertMatches(src, /ProgressBar/, "ReviewQueueModal must use ProgressBar");
});

check("F10-T1-ReviewQueueModal-no-border-l4-interior-rule", "Tier 1", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assert.equal(/\bborder-l-4\b/.test(stripJsComments(src)), false, "ReviewQueueModal must not use border-l-4");
});

check("F10-T1-ReviewQueueModal-calm-guarded-xp-cue", "Tier 1", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assertMatches(src, /useCalmMode|calmMode/, "ReviewQueueModal must gate XP cues with Calm Mode");
  assertMatches(src, /\+2 XP/, "ReviewQueueModal must surface +2 XP per card cue when not in Calm Mode");
});

check("F10-T1-ReviewQueueModal-single-done-cta", "Tier 1", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assertMatches(src, />\s*Done\s*</, "ReviewQueueModal completion state must expose primary Done CTA");
});

check("F10-T2-ReviewQueueModal-dropdown-and-tap-cue", "Tier 2", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assertMatches(src, /settingsDropdownClass/, "ReviewQueueModal selects must use settingsDropdownClass");
  assertMatches(src, /playTapCue/, "ReviewQueueModal reveal must call playTapCue");
});

check("F10-T2-ReviewQueueModal-due-gt-10-threshold", "Tier 2", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assertMatches(src, />\s*10\b|length\s*>\s*10/, "ReviewQueueModal pacing cap selector must gate on due > 10");
});

check("F10-T2-ReviewQueueModal-all-option", "Tier 2", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assertMatches(src, /All\s*\(/, "ReviewQueueModal pacing cap selector must offer 'All (N)' option");
});

check("F10-T2-ReviewQueueModal-session-payoff", "Tier 2", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assertMatches(src, /<SessionPayoffPanel/, "ReviewQueueModal must render SessionPayoffPanel on completion");
});

check("F10-T2-ReviewQueueModal-icon-stroke", "Tier 2", "Flashcards & Memory Review", () => {
  const src = readRepoFile("src/features/flashcards/components/ReviewQueueModal.tsx");
  assertMatches(src, /ICON_STROKE_WIDTH/, "ReviewQueueModal must use ICON_STROKE_WIDTH");
});

// ============================================================================
// PART K: Feature 11 — Study Calendar & Mini Agenda (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F11-T1-StudyCalendarView-renders-event-notes", "Tier 1", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/StudyCalendarView.tsx");
  assertMatches(src, /event\.notes/, "StudyCalendarView Agenda row must render event.notes");
  assertMatches(src, /line-clamp-2/, "StudyCalendarView event.notes must use line-clamp-2");
});

check("F11-T1-StudyCalendarView-mobile-agenda-reorder", "Tier 1", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/StudyCalendarView.tsx");
  assertMatches(src, /order-first|order-1|lg:order-none|lg:col-start-2/, "StudyCalendarView must reorder mobile Agenda above secondary sections");
});

check("F11-T1-StudyCalendarView-shadow-and-streak-countdown", "Tier 1", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/StudyCalendarView.tsx");
  assertMatches(src, /shadow-card/, "StudyCalendarView must use shadow-card");
  assertMatches(src, /text-streak/, "StudyCalendarView <=7d exam countdown must use text-streak");
});

check("F11-T1-MiniAgendaView-labels-stroke-and-undo", "Tier 1", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/MiniAgendaView.tsx");
  assertMatches(src, /ICON_STROKE_WIDTH/, "MiniAgendaView must use ICON_STROKE_WIDTH");
  assertMatches(src, /EVENT_LABELS/, "MiniAgendaView must use EVENT_LABELS");
  assertMatches(src, /Undo/, "MiniAgendaView must provide Undo banner on complete");
});

check("F11-T1-MiniAgendaView-12h-time-formatting", "Tier 1", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/MiniAgendaView.tsx");
  assertMatches(src, /toLocaleTimeString|formatEventTime|formatTime|\bAM\b|\bPM\b/, "MiniAgendaView must format dueTime as readable 12h time");
});

check("F11-T2-StudyCalendarView-inline-edit-tap-targets", "Tier 2", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/StudyCalendarView.tsx");
  const idx = src.indexOf("isEditing ?");
  if (idx === -1) throw new Error("isEditing branch not found in StudyCalendarView.tsx");
  const editBlock = src.slice(idx, idx + 3200);
  assertMatches(editBlock, /min-h-11/, "StudyCalendarView inline edit form inputs must use min-h-11 on mobile");
  assert.equal(/\bh-9\s+w-full/.test(editBlock), false, "StudyCalendarView inline edit title input must not remain h-9 on mobile");
});

check("F11-T2-StudyCalendarView-viewport-safe-popovers", "Tier 2", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/StudyCalendarView.tsx");
  assertMatches(
    src,
    /max-w-\[calc\(100vw|w-\[min\([^)]*100vw/,
    "StudyCalendarView quick-add popovers must clamp width to calc(100vw - ...) on 320-390px"
  );
});

check("F11-T2-StudyCalendarView-r1-no-6rem-padding", "Tier 2", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/StudyCalendarView.tsx");
  assert.equal(/pb-\[calc\(4\.5rem|pb-\[calc\(6rem/.test(src), false, "StudyCalendarView must not include bottom-nav padding offsets");
});

check("F11-T2-MiniAgendaView-hides-empty-overdue-tomorrow", "Tier 2", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/MiniAgendaView.tsx");
  assert.equal(/Nothing overdue\./.test(src), false, "MiniAgendaView must hide empty Overdue section");
  assert.equal(/Nothing planned for tomorrow\./.test(src), false, "MiniAgendaView must hide empty Tomorrow section");
});

check("F11-T2-MiniAgendaView-4s-undo-timer", "Tier 2", "Calendar & Mini Agenda", () => {
  const src = readRepoFile("src/features/calendar/components/MiniAgendaView.tsx");
  assertMatches(src, /4000|4_000/, "MiniAgendaView Undo banner must use 4s (4000ms) timeout");
  assert.equal(/<Check className="h-3 w-3" \/>/.test(src), false, "MiniAgendaView Check icon must pass ICON_STROKE_WIDTH");
});

// ============================================================================
// PART L: Feature 12 — Excalidraw Visual Boards (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F12-T1-ExcalidrawWorkspace-boardsLoaded-gate", "Tier 1", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  const idx = src.indexOf("Your boards");
  if (idx === -1) throw new Error("'Your boards' empty state not found");
  const gateSlice = src.slice(Math.max(0, idx - 700), idx + 80);
  assertMatches(gateSlice, /boardsLoaded/, "ExcalidrawWorkspace must gate 'Your boards' empty state behind boardsLoaded");
});

check("F12-T1-ExcalidrawWorkspace-general-board-option", "Tier 1", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  assertMatches(src, /General board \(no concept\)/, "ExcalidrawWorkspace must offer 'General board (no concept)' option");
});

check("F12-T1-ExcalidrawWorkspace-concept-breadcrumb", "Tier 1", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  assertMatches(
    src,
    /node_title|linkedConcept|onSelectNode\(|onOpenConcept\(/,
    "ExcalidrawWorkspace toolbar must render clickable linked concept breadcrumb"
  );
  assert.equal(/_onSelectNode/.test(src), false, "ExcalidrawWorkspace must wire onSelectNode (not leave _onSelectNode unused)");
});

check("F12-T1-ExcalidrawWorkspace-shadow-card", "Tier 1", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  assertMatches(src, /shadow-card/, "ExcalidrawWorkspace empty-state/cards must use shadow-card");
});

check("F12-T1-ExcalidrawWorkspace-toolbar-and-stroke", "Tier 1", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  assertMatches(src, /ICON_STROKE_WIDTH/, "ExcalidrawWorkspace must use ICON_STROKE_WIDTH");
  assertMatches(src, /min-h-11/, "ExcalidrawWorkspace must keep mobile 44px touch targets");
});

check("F12-T2-ExcalidrawWorkspace-corrupt-scene-recovery", "Tier 2", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  const idx = src.search(/activeBoard\s*&&\s*sceneError|Couldn't open this board/);
  if (idx === -1) throw new Error("sceneError recovery block not found in ExcalidrawWorkspace.tsx");
  const errBlock = src.slice(idx, idx + 1400);
  assertMatches(errBlock, /Reset board/, "ExcalidrawWorkspace sceneError block must offer 'Reset board'");
  assertMatches(errBlock, /Delete board/, "ExcalidrawWorkspace sceneError block must offer 'Delete board'");
});

check("F12-T2-ExcalidrawWorkspace-loading-state-before-boardsLoaded", "Tier 2", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  const idx = src.indexOf("Your boards");
  const preSlice = idx !== -1 ? src.slice(Math.max(0, idx - 900), idx) : src;
  assertMatches(preSlice, /!boardsLoaded|boardsLoaded\s*\?/, "ExcalidrawWorkspace must render loading branch when !boardsLoaded");
});

check("F12-T2-ExcalidrawWorkspace-null-concept-creation", "Tier 2", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  assertMatches(src, /setNewBoardNodeId\(null\)|newBoardNodeId\s*\?\?\s*null|value=\{""\}/, "ExcalidrawWorkspace must allow creating a general board with null conceptId");
});

check("F12-T2-ExcalidrawWorkspace-reset-invokes-scene-reset", "Tier 2", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  assertMatches(src, /EMPTY_SCENE[\s\S]{0,300}Reset board|Reset board[\s\S]{0,400}EMPTY_SCENE|handleReset/, "ExcalidrawWorkspace Reset board must reset scene to EMPTY_SCENE");
});

check("F12-T2-ExcalidrawWorkspace-breadcrumb-navigates-to-concept", "Tier 2", "Excalidraw Visual Boards", () => {
  const src = readRepoFile("src/features/excalidraw/components/ExcalidrawWorkspace.tsx");
  const toolbarIdx = src.indexOf("excalidraw-workspace");
  const toolbarSlice = toolbarIdx !== -1 ? src.slice(toolbarIdx, toolbarIdx + 3500) : src;
  assertMatches(toolbarSlice, /onSelectNode|onOpenConcept/, "ExcalidrawWorkspace toolbar breadcrumb must navigate to linked concept");
});

// ============================================================================
// PART M: Feature 13 — Settings Suite & Update Indicator (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F13-T1-SettingsModal-Calm-Mode-Profile-fix", "Tier 1", "Settings Suite", () => {
  const src = readRepoFile("src/features/settings/components/SettingsModal.tsx");
  assertMatches(src, /Calm mode is active/, "SettingsModal Profile tab must hide progress stats and show Calm mode notice when ON");
});

check("F13-T1-SettingsModal-Scholar-Rank-bars-and-theme-shadows", "Tier 1", "Settings Suite", () => {
  const src = readRepoFile("src/features/settings/components/SettingsModal.tsx");
  assertMatches(src, /getScholarRank/, "SettingsModal Profile must show Scholar Rank");
  assertMatches(src, /ProgressBar/, "SettingsModal must use ProgressBar");
  assertMatches(src, /shadow-card/, "SettingsModal Signature Theme cards must use shadow-card");
});

check("F13-T1-SettingsModal-button-and-shell-breakpoint", "Tier 1", "Settings Suite", () => {
  const src = readRepoFile("src/features/settings/components/SettingsModal.tsx");
  assertMatches(src, /from\s+["'][^"']*shared\/ui\/Button["']|<Button\b/, "SettingsModal must adopt shared <Button> primitive");
  assertMatches(src, /shell:/, "SettingsModal must use shell: breakpoint consistently");
});

check("F13-T1-KokoroVoiceSettings-contract", "Tier 1", "Settings Suite", () => {
  const kokoro = readRepoFile("src/features/settings/components/KokoroVoiceSettings.tsx");
  assertMatches(kokoro, /ProgressBar/, "KokoroVoiceSettings must use ProgressBar");
  assertMatches(kokoro, /ICON_STROKE_WIDTH/, "KokoroVoiceSettings must use ICON_STROKE_WIDTH");
});

check("F13-T1-UpdateIndicator-contract", "Tier 1", "Settings Suite", () => {
  const upd = readRepoFile("src/shared/layout/UpdateIndicator.tsx");
  assertMatches(upd, /text-\[12px\]/, "UpdateIndicator must use text-[12px] header/error text");
  assertMatches(upd, /ICON_STROKE_WIDTH/, "UpdateIndicator must use ICON_STROKE_WIDTH");
});

check("F13-T2-SettingsModal-unified-Study-Motivation-autosave", "Tier 2", "Settings Suite", () => {
  const src = readRepoFile("src/features/settings/components/SettingsModal.tsx");
  assert.equal(/Save preferences to keep changes below\./.test(src), false, "Study & Motivation must auto-save all controls");
});

check("F13-T2-SettingsModal-profile-progressbars", "Tier 2", "Settings Suite", () => {
  const src = readRepoFile("src/features/settings/components/SettingsModal.tsx");
  const idx = src.indexOf(`section === "profile"`);
  const profileSlice = idx !== -1 ? src.slice(idx, idx + 4500) : src;
  assertMatches(profileSlice, /<ProgressBar\b/, "SettingsModal Profile must use <ProgressBar> for XP & daily goal");
});

check("F13-T2-KokoroVoiceSettings-no-legacy-stroke", "Tier 2", "Settings Suite", () => {
  const kokoro = readRepoFile("src/features/settings/components/KokoroVoiceSettings.tsx");
  assert.equal(/strokeWidth=\{1\.75\}|strokeWidth=\{2\}/.test(kokoro), false, "KokoroVoiceSettings must replace hardcoded strokeWidth with ICON_STROKE_WIDTH");
});

check("F13-T2-SettingsPrimitives-active-segment-shadow", "Tier 2", "Settings Suite", () => {
  const prims = readRepoFile("src/features/settings/components/settings/SettingsPrimitives.tsx");
  assertMatches(prims, /shadow-card/, "SettingsPrimitives active segment must use shadow-card");
});

check("F13-T2-UpdateIndicator-12px-tokens-and-inline-error", "Tier 2", "Settings Suite", () => {
  const upd = readRepoFile("src/shared/layout/UpdateIndicator.tsx");
  assert.equal(/text-\[9px\]/.test(upd), false, "UpdateIndicator must upgrade text-[9px] to 12px");
  assertMatches(upd, /ICON_STROKE_WIDTH/, "UpdateIndicator must use ICON_STROKE_WIDTH");
  // Strip title={...} tooltip so only inline JSX rendering of checkError counts
  const returnIdx = upd.lastIndexOf("return (");
  const jsxBody = returnIdx !== -1 ? upd.slice(returnIdx) : upd;
  const withoutTitleAttr = jsxBody.replace(/title=\{[\s\S]*?\n\s*\}/g, "");
  assertMatches(
    withoutTitleAttr,
    /checkError/,
    "UpdateIndicator must render checkError inline in JSX body (not solely in button title tooltip)"
  );
  assert.equal(/var\(--color-border\)|var\(--color-muted\)/.test(upd), false, "UpdateIndicator must retire legacy CSS variables");
});

// ============================================================================
// PART N: Feature 14 — Vault, Onboarding, Guide & System Overlays (5 Tier 1 + 7 Tier 2)
// ============================================================================

check("F14-T1-Modals-scrim-and-props-wiring", "Tier 1", "Vault, Onboarding & Overlays", () => {
  const src = readRepoFile("src/features/modals/components/Modals.tsx");
  assert.equal(/bg-\[#253641\]\/45/.test(src), false, "Modals.tsx must retire bg-[#253641]/45");
  assertMatches(src, /--color-scrim/, "Modals.tsx must use var(--color-scrim)");
  assertMatches(src, /onOpenAiSettings/, "Modals.tsx must wire onOpenAiSettings");
  assertMatches(src, /wasMasteredOrDue/, "Modals.tsx must wire wasMasteredOrDue");
  assertMatches(src, /onNextConcept/, "Modals.tsx must wire onNextConcept");
});

check("F14-T1-DocumentVaultModal-ModalShell-and-hint", "Tier 1", "Vault, Onboarding & Overlays", () => {
  const vault = readRepoFile("src/features/documents/components/DocumentVaultModal.tsx");
  assertMatches(vault, /ModalShell/, "DocumentVaultModal must migrate onto ModalShell");
  assertMatches(vault, /PDF, Markdown, or TXT/, "DocumentVaultModal empty state must show supported format hint");
});

check("F14-T1-QuickProfileModal-ModalShell-and-CalmMode", "Tier 1", "Vault, Onboarding & Overlays", () => {
  const qp = readRepoFile("src/features/onboarding/components/QuickProfileModal.tsx");
  assertMatches(qp, /ModalShell/, "QuickProfileModal must migrate onto ModalShell");
  assertMatches(qp, /useCalmMode/, "QuickProfileModal must gate gamification summary with useCalmMode");
  assertMatches(qp, /Cancel/, "QuickProfileModal must offer 'Cancel' CTA");
});

check("F14-T1-Onboarding-NewWorkspace-and-QuickSetup", "Tier 1", "Vault, Onboarding & Overlays", () => {
  const nw = readRepoFile("src/features/workspace/components/NewWorkspaceModal.tsx");
  const qs = readRepoFile("src/features/onboarding/components/QuickSetupModal.tsx");
  assertMatches(nw, /Configure AI in Settings/, "NewWorkspaceModal must expose AI setup link when key missing");
  assertMatches(qs, /settingsDropdownClass/, "QuickSetupModal must use settingsDropdownClass");
});

check("F14-T1-System-Overlays-contract", "Tier 1", "Vault, Onboarding & Overlays", () => {
  const ua = readRepoFile("src/shared/layout/UnifiedArchiveModal.tsx");
  const bs = readRepoFile("src/shared/layout/BootSplash.tsx");
  const pn = readRepoFile("src/shared/layout/PrivacyNoticeModal.tsx");
  assertMatches(ua, /safe-area-inset-top/, "UnifiedArchiveModal must support safe-area-inset-top");
  assertMatches(bs, /text-ink-3/, "BootSplash must use text-ink-3");
  assertMatches(pn, /ICON_STROKE_WIDTH/, "PrivacyNoticeModal must use ICON_STROKE_WIDTH");
});

check("F14-T2-Modals-exempts-ModalShell-from-outer-overlay", "Tier 2", "Vault, Onboarding & Overlays", () => {
  const src = readRepoFile("src/features/modals/components/Modals.tsx");
  const apIdx = src.indexOf("<AnimatedPresence");
  if (apIdx === -1) throw new Error("<AnimatedPresence> not found in Modals.tsx");
  const presSlice = src.slice(apIdx, apIdx + 400);
  const presentMatch = presSlice.match(/present=\{([^}]+)\}/);
  if (!presentMatch) throw new Error("Modals.tsx outer <AnimatedPresence> present={...} prop not found");
  const gateExpr = presentMatch[1];
  // Support either inline comparisons or helper variable / Set defined earlier in Modals.tsx
  const contextForGate = src.slice(Math.max(0, apIdx - 1200), apIdx) + "\n" + gateExpr;
  for (const modalId of ["completion", "vault", "profile", "diagnostic"]) {
    assertMatches(
      contextForGate,
      new RegExp(`["']${modalId}["']`),
      `Modals.tsx outer overlay exemption must include "${modalId}" (inline or via helper)`
    );
  }
  assert.equal(
    gateExpr.trim() === 'activeModal !== "none" && activeModal !== "diagnostic"',
    false,
    "Modals.tsx outer overlay must also exempt ModalShell-migrated completion, vault, and profile"
  );
});

check("F14-T2-NewWorkspaceModal-AI-key-guard", "Tier 2", "Vault, Onboarding & Overlays", () => {
  const nw = readRepoFile("src/features/workspace/components/NewWorkspaceModal.tsx");
  assertMatches(nw, /Configure AI in Settings/, "NewWorkspaceModal must provide 'Configure AI in Settings' action");
  assertMatches(nw, /onOpenAiSettings/, "NewWorkspaceModal must accept optional onOpenAiSettings");
});

check("F14-T2-QuickSetupModal-styled-dropdown", "Tier 2", "Vault, Onboarding & Overlays", () => {
  const qs = readRepoFile("src/features/onboarding/components/QuickSetupModal.tsx");
  assertMatches(qs, /settingsDropdownClass/, "QuickSetupModal select must use settingsDropdownClass");
});

check("F14-T2-UnifiedArchiveModal-safe-area-and-ArchivedConcepts", "Tier 2", "Vault, Onboarding & Overlays", () => {
  const ua = readRepoFile("src/shared/layout/UnifiedArchiveModal.tsx");
  const ac = readRepoFile("src/shared/layout/ArchivedConceptsDialog.tsx");
  assertMatches(ua, /safe-area-inset-top/, "UnifiedArchiveModal mobile view must include safe-area-inset-top");
  assertMatches(ac, /Restore/, "ArchivedConceptsDialog must include visible 'Restore' label");
  assertMatches(ac, /min-h-11/, "ArchivedConceptsDialog buttons must use min-h-11 on mobile");
});

check("F14-T2-AppGuide-observer-based-tracking", "Tier 2", "Vault, Onboarding & Overlays", () => {
  const ag = stripJsComments(readRepoFile("src/features/guide/components/AppGuide.tsx"));
  assertMatches(ag, /ResizeObserver|MutationObserver/, "AppGuide must use ResizeObserver or MutationObserver for target tracking");
  assert.equal(/\bsetInterval\s*\(/.test(ag), false, "AppGuide must remove setInterval polling");
});

check("F14-T2-ConfirmDeleteModal-scroll-and-stroke", "Tier 2", "Vault, Onboarding & Overlays", () => {
  const cd = readRepoFile("src/shared/layout/ConfirmDeleteModal.tsx");
  assertMatches(cd, /ICON_STROKE_WIDTH/, "ConfirmDeleteModal must pass ICON_STROKE_WIDTH");
  assertMatches(cd, /90dvh/, "ConfirmDeleteModal must bound max-h-[90dvh] with overflow scrolling");
});

check("F14-T2-Exit-Notification-Privacy-semantic-tokens", "Tier 2", "Vault, Onboarding & Overlays", () => {
  const ex = readRepoFile("src/shared/layout/ExitConfirmationModal.tsx");
  const nc = readRepoFile("src/shared/layout/NotificationConsentModal.tsx");
  const pn = readRepoFile("src/shared/layout/PrivacyNoticeModal.tsx");
  assert.equal(/bg-slate-950\/50/.test(ex), false, "ExitConfirmationModal must retire bg-slate-950/50");
  assert.equal(/bg-black\/35/.test(nc), false, "NotificationConsentModal must retire bg-black/35");
  assert.equal(/var\(--color-panel\)/.test(ex + nc + pn), false, "Legacy modals must migrate var(--color-panel) to bg-overlay");
  assertMatches(pn, /querySelectorAll/, "PrivacyNoticeModal Tab trap must query focusables dynamically");
  assertMatches(pn, /ICON_STROKE_WIDTH/, "PrivacyNoticeModal must use ICON_STROKE_WIDTH");
});

check("F14-T2-BootSplash-250ms-and-ink3", "Tier 2", "Vault, Onboarding & Overlays", () => {
  const bs = readRepoFile("src/shared/layout/BootSplash.tsx");
  assertMatches(bs, /MINIMUM_DISPLAY_MS\s*=\s*250/, "BootSplash MINIMUM_DISPLAY_MS must be 250");
  assertMatches(bs, /text-ink-3/, "BootSplash must replace var(--text-muted) with text-ink-3");
});

// ============================================================================
// PART O: Feature 15 & R3 — Root Integration & Anti-AI-Slop (5 Tier 1 + 5 Tier 2)
// ============================================================================

check("F15-T1-App-tsx-final-integration-props", "Tier 1", "Root Integration & QA", () => {
  const app = readRepoFile("src/App.tsx");
  assertMatches(app, /wasMasteredOrDue/, "src/App.tsx must pass wasMasteredOrDue");
  assertMatches(app, /onNextConcept/, "src/App.tsx must wire onNextConcept");
  assertMatches(app, /onOpenAiSettings/, "src/App.tsx must wire onOpenAiSettings");
});

check("R3-T1-zero-border-l-4-across-src", "Tier 1", "Anti-AI-Slop & Themes", () => {
  const hits: string[] = [];
  for (const f of walkSourceFiles(SRC_DIR)) {
    const clean = stripJsComments(fs.readFileSync(f, "utf8"));
    if (/\bborder-l-4\b/.test(clean)) {
      hits.push(path.relative(ROOT_DIR, f));
    }
  }
  assert.deepEqual(hits, [], `border-l-4 found in: ${hits.join(", ")}`);
});

check("R3-T1-zero-legacy-scrim-hexes-across-src", "Tier 1", "Anti-AI-Slop & Themes", () => {
  const hits: string[] = [];
  for (const f of walkSourceFiles(SRC_DIR)) {
    const clean = stripJsComments(fs.readFileSync(f, "utf8"));
    if (/bg-\[#253641\]\/45|bg-slate-950\/50|bg-black\/35/.test(clean)) {
      hits.push(path.relative(ROOT_DIR, f));
    }
  }
  assert.deepEqual(hits, [], `Legacy scrim classes found in: ${hits.join(", ")}`);
});

check("R3-T1-zero-undefined-var-text-muted-in-src", "Tier 1", "Anti-AI-Slop & Themes", () => {
  const hits: string[] = [];
  for (const f of walkSourceFiles(SRC_DIR)) {
    const rel = path.relative(ROOT_DIR, f).replace(/\\/g, "/");
    if (rel === "src/index.css") continue;
    const clean = stripJsComments(fs.readFileSync(f, "utf8"));
    if (/var\(--text-muted\)/.test(clean)) hits.push(rel);
  }
  assert.deepEqual(hits, [], `Legacy var(--text-muted) found in: ${hits.join(", ")}`);
});

check("R3-T1-offline-fonts-no-external-cdn", "Tier 1", "Anti-AI-Slop & Themes", () => {
  const fontsCss = readRepoFile("src/styles/fonts.css");
  const mainTsx = readRepoFile("src/main.tsx");
  assertMatches(fontsCss, /font-family:\s*["']Inter Variable["']/, "fonts.css missing Inter Variable");
  assertMatches(fontsCss, /font-family:\s*["']Newsreader Variable["']/, "fonts.css missing Newsreader Variable");
  assertMatches(mainTsx, /@fontsource\/atkinson-hyperlegible/, "main.tsx missing Atkinson Hyperlegible");
  assertMatches(mainTsx, /@fontsource\/jetbrains-mono/, "main.tsx missing JetBrains Mono");
  assert.equal(/https?:\/\/fonts\.(googleapis|gstatic)/i.test(fontsCss + mainTsx), false);
});

check("R1-T2-AppSidebar-no-bottom-nav-props", "Tier 2", "Root Integration & QA", () => {
  const appSidebar = stripJsComments(readRepoFile("src/app/AppSidebar.tsx"));
  const appTsx = stripJsComments(readRepoFile("src/App.tsx"));
  assert.equal(/\bMobileBottomNav\b/.test(appSidebar + appTsx), false, "AppSidebar/App must not reference MobileBottomNav");
});

check("R3-T2-zero-robot-fab-across-src", "Tier 2", "Anti-AI-Slop & Themes", () => {
  const hits: string[] = [];
  for (const f of walkSourceFiles(SRC_DIR)) {
    const clean = stripJsComments(fs.readFileSync(f, "utf8"));
    if (/robot-fab|data-robot-fab/.test(clean)) {
      hits.push(path.relative(ROOT_DIR, f));
    }
  }
  assert.deepEqual(hits, [], `Floating robot FAB found in: ${hits.join(", ")}`);
});

check("F15-T2-QuickProfileModal-R2-hides-daily-xp-goal-in-calm", "Tier 2", "Root Integration & QA", () => {
  const qp = readRepoFile("src/features/onboarding/components/QuickProfileModal.tsx");
  const idx = qp.indexOf("Daily XP goal");
  if (idx === -1) throw new Error("Daily XP goal block not found in QuickProfileModal.tsx");
  const aroundGoal = qp.slice(Math.max(0, idx - 350), idx + 50);
  assertMatches(aroundGoal, /!calmMode|calmMode\s*\?|!\s*isCalmMode/, "QuickProfileModal must hide Daily XP goal selector when Calm Mode is ON (R2)");
});

check("F15-T2-GuideDagPreview-and-Modals-sheet-docking", "Tier 2", "Root Integration & QA", () => {
  const mods = readRepoFile("src/features/modals/components/Modals.tsx");
  const guideDag = readRepoFile("src/features/guide/components/GuideDagPreview.tsx");
  assertMatches(mods, /items-end\s+p-0|items-end/, "Modals.tsx must dock mobile sheets cleanly with items-end");
  assertMatches(guideDag, /shadow-card|border-hairline/, "GuideDagPreview must preserve hairline/flat token discipline");
});

check("F15-T2-App-tsx-clean-root-padding", "Tier 2", "Root Integration & QA", () => {
  const app = readRepoFile("src/App.tsx");
  assertMatches(app, /data-mobile-menu-open/, "App.tsx must preserve data-mobile-menu-open drawer contract");
});

// ============================================================================
// PART P: Tier 4 Scenario Verification (Multi-Step Behavioral & E2E Contracts)
// ============================================================================

await checkAsync("S3-T4-multi-day-freeze-and-rank-progression", "Tier 4", "Scenario 3", async () => {
  const getScholarRank = gamification.getScholarRank as ((l: number) => string) | undefined;
  if (typeof getScholarRank !== "function") throw new Error("getScholarRank missing");
  // New day Jan 7 starts dailyXp at 0, adds 50 -> crosses goal -> streak 7, earns 2nd freeze
  const day7 = applyStreak({
    progress: { streakCount: 6, streakFreezes: 1, lastActiveDate: "2027-01-06", dailyXp: 30, dailyGoal: 50 },
    today: "2027-01-07",
    xpAdded: 50,
  });
  assert.equal(day7.streakCount, 7);
  assert.equal(day7.streakFreezes, 2);
  assert.equal(day7.streakFreezeEarned, true);

  // Skip Jan 8 & Jan 9 (missedGapDays = 3, missedDays = 2), return Jan 10 -> consumes 2 freezes, meets goal -> streak 8
  const day10 = applyStreak({
    progress: { streakCount: day7.streakCount, streakFreezes: day7.streakFreezes, lastActiveDate: day7.lastActiveDate, dailyXp: day7.dailyXp, dailyGoal: 50 },
    today: "2027-01-10",
    xpAdded: 50,
  });
  assert.equal(day10.streakFreezes, 0);
  assert.equal(day10.streakFreezeUsed, true);
  assert.equal(day10.streakCount, 8);
  assert.equal(getScholarRank(computeLevel(540)), "Apprentice");
});

check("S4-T4-quiz-mobile-combo-tray-and-node-repair-wiring", "Tier 4", "Scenario 4", () => {
  const app = readRepoFile("src/App.tsx");
  const mods = readRepoFile("src/features/modals/components/Modals.tsx");
  const comp = readRepoFile("src/features/lesson/components/CompletionPromptModal.tsx");
  const quiz = readRepoFile("src/features/quiz/components/QuizArena.tsx");
  const payoff = readRepoFile("src/features/quiz/components/SessionPayoffPanel.tsx");
  assertMatches(app, /wasMasteredOrDue/, "App.tsx must wire wasMasteredOrDue");
  assertMatches(mods, /wasMasteredOrDue/, "Modals.tsx must wire wasMasteredOrDue");
  assertMatches(comp, /node_repair/, "CompletionPromptModal must support node_repair");
  assertMatches(quiz, /node_repair/, "QuizArena must support node_repair");
  assertMatches(quiz, /animate-answer-shake|answer-shake/, "QuizArena must animate answer-shake on miss");
  assert.equal(/hidden\s+shrink-0\s+items-center\s+gap-3\s+sm:flex/.test(quiz), false, "QuizArena must keep mobile combo/XP visible");
  assertMatches(payoff, /size=\{68\}/, "SessionPayoffPanel must render 68px ProgressRing");
});

check("S7-T4-three-flagship-themes-fonts-and-anti-slop", "Tier 4", "Scenario 7", () => {
  const css = readRepoFile("src/index.css");
  for (const theme of ["daylight", "mica-dark", "amoled-obsidian"]) {
    const blocks = extractCssBlocksBySelector(css, new RegExp(`\\[data-theme="${theme}"\\]`));
    assert.ok(blocks.length > 0, `Missing theme block ${theme}`);
    const shadows = blocks.flatMap((b) => getCssVarDeclarations(b, "--shadow-card"));
    assert.ok(shadows.length > 0 && shadows[shadows.length - 1] !== "none");
  }
  const fontsCss = readRepoFile("src/styles/fonts.css");
  const mainTsx = readRepoFile("src/main.tsx");
  assertMatches(fontsCss, /Inter Variable/, "fonts.css missing Inter Variable");
  assertMatches(fontsCss, /Newsreader Variable/, "fonts.css missing Newsreader Variable");
  assertMatches(mainTsx, /atkinson-hyperlegible/, "main.tsx missing Atkinson Hyperlegible");
  assertMatches(mainTsx, /jetbrains-mono/, "main.tsx missing JetBrains Mono");
});

check("S8-T4-system-overlays-exemption-scrim-and-focus-trap", "Tier 4", "Scenario 8", () => {
  const mods = readRepoFile("src/features/modals/components/Modals.tsx");
  const vault = readRepoFile("src/features/documents/components/DocumentVaultModal.tsx");
  const qp = readRepoFile("src/features/onboarding/components/QuickProfileModal.tsx");
  const pn = readRepoFile("src/shared/layout/PrivacyNoticeModal.tsx");
  const bs = readRepoFile("src/shared/layout/BootSplash.tsx");
  assertMatches(mods, /--color-scrim/, "Modals.tsx must use --color-scrim");
  assertMatches(vault, /ModalShell/, "DocumentVaultModal must use ModalShell");
  assertMatches(qp, /ModalShell/, "QuickProfileModal must use ModalShell");
  assertMatches(pn, /querySelectorAll/, "PrivacyNoticeModal Tab trap must query focusables dynamically");
  assertMatches(bs, /MINIMUM_DISPLAY_MS\s*=\s*250/, "BootSplash MINIMUM_DISPLAY_MS must be 250");
});

// ============================================================================
// Summary & Exit Code
// ============================================================================
const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed);

for (const r of results) {
  const tag = r.passed ? "[PASS]" : "[FAIL]";
  console.log(`${tag} ${r.tier} | ${r.feature} | ${r.id}${r.detail ? ` — ${r.detail}` : ""}`);
}

const byTier = {
  "Tier 1": results.filter((r) => r.tier === "Tier 1").length,
  "Tier 2": results.filter((r) => r.tier === "Tier 2").length,
  "Tier 3": results.filter((r) => r.tier === "Tier 3").length,
  "Tier 4": results.filter((r) => r.tier === "Tier 4").length,
};

console.log(
  `\nverify_redesign_logic.ts tier counts: Tier 1=${byTier["Tier 1"]}, Tier 2=${byTier["Tier 2"]}, Tier 3=${byTier["Tier 3"]}, Tier 4=${byTier["Tier 4"]}`
);
console.log(
  `verify_redesign_logic.ts summary: ${passed}/${results.length} passed, ${failed.length} failed.`
);

if (failed.length > 0) {
  process.exit(1);
}
