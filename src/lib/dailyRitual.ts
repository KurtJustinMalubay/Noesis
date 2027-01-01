import type { DailyRitualBeat } from "../types/gamification";

export interface RitualFlashcardInput {
  id: string;
  node_id: string;
  node_title?: string;
  workspace_id?: string | null;
  workspace_title?: string;
  front: string;
  back: string;
}

export interface RitualQuizQuestionInput {
  id: string;
  node_id: string;
  node_title: string;
  workspace_id: string;
  workspace_title: string;
  prompt: string;
  options: string[];
  correct_option_index: number;
  explanation?: string;
  score: number | null;
}

export interface RitualConceptInput {
  id: string;
  workspace_id: string;
  workspace_title: string;
  title: string;
  summary_hint: string;
}

export interface BuildDailyRitualInput {
  date: string;
  dueFlashcards: RitualFlashcardInput[];
  weakQuizQuestions: RitualQuizQuestionInput[];
  activeConcepts: RitualConceptInput[];
  maxBeats?: number;
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pickRotated<T>(items: T[], count: number, seed: number): T[] {
  if (items.length === 0 || count <= 0) return [];
  const start = seed % items.length;
  const result: T[] = [];
  for (let i = 0; i < Math.min(count, items.length); i += 1) {
    result.push(items[(start + i) % items.length]);
  }
  return result;
}

/**
 * Deterministic, zero-AI-cost Daily Warm-Up generator.
 * Blends due flashcards, weak quiz questions, and active concept recall.
 */
export function buildDailyRitualBeats(input: BuildDailyRitualInput): DailyRitualBeat[] {
  const maxBeats = Math.max(1, Math.min(5, input.maxBeats ?? 5));
  const seed = hashSeed(input.date);
  const beats: DailyRitualBeat[] = [];
  const seenPrompts = new Set<string>();

  const pushUnique = (beat: DailyRitualBeat) => {
    const key = `${beat.kind}:${beat.prompt.trim().toLowerCase()}`;
    if (seenPrompts.has(key) || beats.length >= maxBeats) return;
    seenPrompts.add(key);
    beats.push(beat);
  };

  // 1. Up to 2 weak/missed quiz questions (highest habit leverage).
  const sortedQuiz = [...input.weakQuizQuestions].sort((a, b) => {
    const scoreA = a.score ?? 0.5;
    const scoreB = b.score ?? 0.5;
    if (scoreA !== scoreB) return scoreA - scoreB;
    return a.id.localeCompare(b.id);
  });
  for (const q of pickRotated(sortedQuiz, 2, seed)) {
    if (!q.options.length || q.correct_option_index < 0 || q.correct_option_index >= q.options.length) {
      continue;
    }
    pushUnique({
      id: `ritual:${input.date}:q:${q.id}`,
      kind: "quiz",
      workspaceId: q.workspace_id,
      workspaceTitle: q.workspace_title,
      nodeId: q.node_id,
      nodeTitle: q.node_title,
      prompt: q.prompt,
      answer: q.options[q.correct_option_index] ?? "",
      options: q.options,
      correctOptionIndex: q.correct_option_index,
      explanation: q.explanation,
    });
  }

  // 2. Up to 2 due flashcards.
  for (const card of pickRotated(input.dueFlashcards, 2, seed + 7)) {
    pushUnique({
      id: `ritual:${input.date}:fc:${card.id}`,
      kind: "flashcard",
      workspaceId: card.workspace_id ?? null,
      workspaceTitle: card.workspace_title ?? "Flashcard review",
      nodeId: card.node_id,
      nodeTitle: card.node_title ?? "Concept recall",
      prompt: card.front,
      answer: card.back,
    });
  }

  // 3. Fill remaining slots with quick concept recall prompts.
  for (const concept of pickRotated(input.activeConcepts, maxBeats, seed + 19)) {
    if (beats.length >= maxBeats) break;
    if (!concept.summary_hint.trim()) continue;
    pushUnique({
      id: `ritual:${input.date}:c:${concept.id}`,
      kind: "recall",
      workspaceId: concept.workspace_id,
      workspaceTitle: concept.workspace_title,
      nodeId: concept.id,
      nodeTitle: concept.title,
      prompt: `Summarize the core idea of "${concept.title}" in your own words before revealing.`,
      answer: concept.summary_hint.trim(),
    });
  }

  // 4. Fallback fill from extra flashcards if still under target.
  if (beats.length < maxBeats) {
    for (const card of input.dueFlashcards) {
      if (beats.length >= maxBeats) break;
      pushUnique({
        id: `ritual:${input.date}:fc:${card.id}`,
        kind: "flashcard",
        workspaceId: card.workspace_id ?? null,
        workspaceTitle: card.workspace_title ?? "Flashcard review",
        nodeId: card.node_id,
        nodeTitle: card.node_title ?? "Concept recall",
        prompt: card.front,
        answer: card.back,
      });
    }
  }

  return beats;
}
