import type { CanvasLayoutMode, GraphEdge, GraphNode, QuizAnswer, QuizDraft } from "../types/domain";
import { usePluginStore } from "../plugins/pluginStore";
import { FLASHCARDS_PLUGIN_ID } from "../plugins/registry";
import type { GraphSnapshot } from "./storeTypes";

export function createGraphSnapshot(
  workspaceId: string,
  nodes: GraphNode[],
  edges: GraphEdge[],
  layoutMode: CanvasLayoutMode
): GraphSnapshot {
  return {
    workspaceId,
    layoutMode,
    nodes: nodes.map((node) => ({ ...node })),
    edges: edges.map((edge) => ({ ...edge })),
  };
}

export function appendGraphSnapshot(
  history: GraphSnapshot[],
  snapshot: GraphSnapshot
): GraphSnapshot[] {
  return [...history, snapshot].slice(-10);
}

export function areFlashcardsEnabled(): boolean {
  return usePluginStore
    .getState()
    .enabledPluginIds.includes(FLASHCARDS_PLUGIN_ID);
}

export function areQuizAnswersEqual(
  left: QuizAnswer | undefined,
  right: QuizAnswer | undefined
): boolean {
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => value === right[index])
    );
  }
  return left === right;
}

export function discardStaleQuizDraftResults(draft: QuizDraft): QuizDraft {
  if (!draft.results || !draft.gradingAnswers) return draft;
  const results = draft.results.filter((result) => {
    const answer = draft.answers[result.id];
    const gradedAnswer = draft.gradingAnswers?.[result.id];
    if (gradedAnswer === undefined && draft.score !== undefined) {
      return true;
    }
    return (
      answer !== undefined &&
      gradedAnswer !== undefined &&
      areQuizAnswersEqual(answer, gradedAnswer)
    );
  });
  return results.length === draft.results.length ? draft : { ...draft, results };
}
