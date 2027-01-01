import { getDueFlashcards, getWorkspaceFlashcards, getNodeFlashcards, insertFlashcard, deleteFlashcard as deleteFlashcardRecord, updateFlashcardContent, updateFlashcardSchedule, updateFlashcardSchedules, type DueFlashcard } from "../../db/repositories/flashcardRepo";
import { searchVaultFts } from "../../db/repositories/documentRepo";
import { updateNodesStatusBatch } from "../../db/repositories/graphRepo";
import { generateLessonFlashcards } from "../../ai/curriculumService";
import { serializeLessonGeneration } from "../../ai/lessonGenerationQueue";
import { computeMasteryCascade } from "../../engine/masteryCascade";
import { scheduleNextReview, type ReviewGrade } from "../../engine/sm2Scheduler";
import { getReviewsCompletedToday, recordCompletedReview } from "../../ai/keyStore";
import { playUnlockCue } from "../../lib/sound";
import { areFlashcardsEnabled } from "../storeHelpers";
import {
  awardXp,
  recordRepairOrReview,
} from "../../db/repositories/gamificationRepo";
import { isBrowserDevPreview } from "../../db/client";
import { emitGamificationUpdate } from "../../hooks/useGamification";
import { getLocalDateKey } from "../../lib/gamification";
import type { GetState, NoesisState, SetState } from "../storeTypes";

type FlashcardSlice = Pick<
  NoesisState,
  | "dueCards"
  | "flashcardCounts"
  | "generatingFlashcardNodeIds"
  | "generateNodeFlashcards"
  | "generateFlashcardsForTopic"
  | "markNodeMastered"
  | "gradeDueCard"
  | "loadWorkspaceFlashcards"
  | "createFlashcard"
  | "editFlashcard"
  | "removeFlashcard"
>;

export const createFlashcardSlice = (set: SetState, get: GetState): FlashcardSlice => ({
  dueCards: [],
  flashcardCounts: new Map(),
  generatingFlashcardNodeIds: new Set(),

  generateNodeFlashcards: async (nodeId) => {
    if (!areFlashcardsEnabled()) return;
    if (get().generatingFlashcardNodeIds.has(nodeId)) return;
    const node = get().nodes.find((item) => item.id === nodeId);
    const lessonMarkdown = node?.lesson_markdown;
    if (!node || node.is_hydrated !== 1 || !lessonMarkdown?.trim()) {
    get().showToast(
      "Generate the lesson before creating its flashcards."
    );
    return;
    }

    const generatingFlashcardNodeIds = new Set(
    get().generatingFlashcardNodeIds
    );
    generatingFlashcardNodeIds.add(nodeId);
    set({ generatingFlashcardNodeIds });
    try {
    const existingCards = await getNodeFlashcards(nodeId);
    if (existingCards.length > 0) {
      const flashcardCounts = new Map(get().flashcardCounts);
      flashcardCounts.set(nodeId, existingCards.length);
      set({ flashcardCounts });
      get().showToast("Flashcards already exist for this lesson.");
      return;
    }

    const cards = await serializeLessonGeneration(() =>
      generateLessonFlashcards(node, lessonMarkdown)
    );
    if (!areFlashcardsEnabled()) return;
    await updateFlashcardSchedules(cards);
      const flashcardCounts = new Map(get().flashcardCounts);
    flashcardCounts.set(nodeId, cards.length);
    set({ flashcardCounts });

    try {
      const dueCards = await getDueFlashcards(node.workspace_id);
      set({ dueCards });
    } catch (error) {
      get().showToast(
        `Flashcards were saved, but the review queue could not be refreshed: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      return;
    }

    get().showToast(`Generated ${cards.length} flashcards.`);
    } catch (error) {
      get().showToast(
      `Flashcard generation failed: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    } finally {
    const remaining = new Set(get().generatingFlashcardNodeIds);
    remaining.delete(nodeId);
    set({ generatingFlashcardNodeIds: remaining });
    }
  },

  generateFlashcardsForTopic: async (nodeId, topic) => {
    if (!areFlashcardsEnabled()) {
      throw new Error("Enable the Flashcards plugin to generate cards.");
    }
    if (get().generatingFlashcardNodeIds.has(nodeId)) {
      throw new Error("Flashcards are already being generated for this lesson.");
    }
    const node = get().nodes.find(
      (item) =>
        item.id === nodeId && item.workspace_id === get().activeWorkspaceId
    );
    if (!node || node.is_hydrated !== 1 || !node.lesson_markdown?.trim()) {
      throw new Error("Generate this lesson before creating its flashcards.");
    }
    const generating = new Set(get().generatingFlashcardNodeIds);
    generating.add(nodeId);
    set({ generatingFlashcardNodeIds: generating });
    try {
      const query = [topic.trim(), node.title, node.summary_hint]
        .filter(Boolean)
        .join(" ");
      const retrieved = await searchVaultFts(query, 6, node.workspace_id);
      const vaultContext = retrieved
        .map(
          (chunk, index) =>
            `[Source ${index + 1}: ${chunk.file_name}${chunk.heading ? ` > ${chunk.heading}` : ""}]\n${chunk.content.slice(0, 900)}`
        )
        .join("\n\n---\n\n");
      const cards = await serializeLessonGeneration(() =>
        generateLessonFlashcards(
          node,
          node.lesson_markdown ?? "",
          topic,
          vaultContext
        )
      );
      if (!areFlashcardsEnabled()) {
        throw new Error("Flashcards were disabled before generation finished.");
      }
      await updateFlashcardSchedules(cards);
      const flashcardCounts = new Map(get().flashcardCounts);
      const previousCount =
        flashcardCounts.get(nodeId) ?? (await getNodeFlashcards(nodeId)).length;
      flashcardCounts.set(nodeId, previousCount + cards.length);
      set({ flashcardCounts });
      const dueCards = await getDueFlashcards(node.workspace_id);
      const dailyLimit = get().preferences.dailyReviewLimit;
      const remainingReviews =
        dailyLimit === 0
          ? dueCards.length
          : Math.max(0, dailyLimit - getReviewsCompletedToday());
      set({ dueCards: dueCards.slice(0, remainingReviews) });
      return cards.map((card) => ({ ...card, node_title: node.title }));
    } finally {
      const remaining = new Set(get().generatingFlashcardNodeIds);
      remaining.delete(nodeId);
      set({ generatingFlashcardNodeIds: remaining });
    }
  },

  markNodeMastered: async (nodeId: string, score = 1.0) => {
    const { nodes, nodeIndex, edges } = get();
    const { updatedNodes, patches, newlyUnlockedIds } = computeMasteryCascade(
      nodes,
      edges,
      nodeId,
      score,
      nodeIndex
    );

    if (patches.length > 0) {
      await updateNodesStatusBatch(patches);
      set({ nodes: updatedNodes });
      const workspaceId = get().activeWorkspaceId;
      if (workspaceId) {
        const workspaceProgress = { ...get().workspaceProgress };
        workspaceProgress[workspaceId] = {
          nodeCount: updatedNodes.length,
          masteredCount: updatedNodes.filter(
            (node) => node.status === "mastered"
          ).length,
        };
        set({ workspaceProgress });
      }
    }

    if (newlyUnlockedIds.length > 0) {
      playUnlockCue();
      get().showToast(
        `Mastered! Unlocked ${newlyUnlockedIds.length} downstream concept${
          newlyUnlockedIds.length > 1 ? "s" : ""
        }.`
      );
    } else {
      get().showToast("Concept marked as mastered!");
    }
  },

  gradeDueCard: async (card: DueFlashcard, grade: ReviewGrade) => {
    if (!areFlashcardsEnabled()) {
      throw new Error("Enable the Flashcards plugin to review cards.");
    }
    const updated = scheduleNextReview(card, grade);
    await updateFlashcardSchedule(updated);

    const completedToday = recordCompletedReview();
    if (!isBrowserDevPreview()) {
      try {
        await awardXp({
          eventType: "node_repair",
          amount: 2,
          referenceId: `flashcard:${card.id}:${getLocalDateKey()}`,
        });
      } catch (error) {
        console.warn("Gamification XP update (flashcard review) failed:", error);
      }
      try {
        await recordRepairOrReview(1);
      } catch (error) {
        console.warn("Gamification quest update (flashcard review) failed:", error);
      }
      emitGamificationUpdate();
    }
    const wsId = get().activeWorkspaceId;
    if (!wsId) {
      set({ dueCards: get().dueCards.filter((c) => c.id !== card.id) });
      return;
    }

    try {
      const dueCards = await getDueFlashcards(wsId);
      const { preferences } = get();
      const remaining =
        preferences.dailyReviewLimit === 0
          ? dueCards.length
          : Math.max(0, preferences.dailyReviewLimit - completedToday);
      set({ dueCards: dueCards.slice(0, remaining) });
    } catch (error) {
      set({ dueCards: get().dueCards.filter((item) => item.id !== card.id) });
      get().showToast(
        `Review saved, but the queue could not be refreshed: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  },

  loadWorkspaceFlashcards: async (workspaceId) => {
    if (!areFlashcardsEnabled()) {
      throw new Error("Enable the Flashcards plugin to manage cards.");
    }
    return getWorkspaceFlashcards(workspaceId);
  },

  createFlashcard: async (nodeId, front, back) => {
    if (!areFlashcardsEnabled()) {
      throw new Error("Enable the Flashcards plugin to add cards.");
    }
    const node = get().nodes.find((item) => item.id === nodeId);
    if (!node || node.workspace_id !== get().activeWorkspaceId) {
      throw new Error("Choose a lesson in the active study space.");
    }

    const card = {
      id: crypto.randomUUID(),
      node_id: nodeId,
      front: front.trim(),
      back: back.trim(),
      ease_factor: 2.5,
      interval_days: 0,
      repetitions: 0,
      next_review_at: Date.now(),
    };
    await insertFlashcard(card);
    const workspaceCard = { ...card, node_title: node.title };
    const flashcardCounts = new Map(get().flashcardCounts);
    const nodeFlashcardCount = flashcardCounts.get(nodeId);
    if (nodeFlashcardCount !== undefined) {
      flashcardCounts.set(nodeId, nodeFlashcardCount + 1);
    }
    const dueCards = [...get().dueCards, workspaceCard].sort(
      (a, b) => a.next_review_at - b.next_review_at
    );
    const remainingReviews =
      get().preferences.dailyReviewLimit === 0
        ? dueCards.length
        : Math.max(
            0,
            get().preferences.dailyReviewLimit - getReviewsCompletedToday()
          );
    set({
      flashcardCounts,
      dueCards: dueCards.slice(0, remainingReviews),
    });
    return workspaceCard;
  },

  editFlashcard: async (card, front, back) => {
    if (!areFlashcardsEnabled()) {
      throw new Error("Enable the Flashcards plugin to edit cards.");
    }
    const node = get().nodes.find(
      (item) =>
        item.id === card.node_id &&
        item.workspace_id === get().activeWorkspaceId
    );
    if (!node) {
      throw new Error("This flashcard is no longer in the active study space.");
    }

    const updatedCard = { ...card, front: front.trim(), back: back.trim() };
    await updateFlashcardContent(
      card.id,
      card.node_id,
      updatedCard.front,
      updatedCard.back
    );
    if (get().dueCards.some((item) => item.id === card.id)) {
      set({
        dueCards: get().dueCards.map((card) =>
          card.id === updatedCard.id
            ? { ...card, front: updatedCard.front, back: updatedCard.back }
            : card
        ),
      });
    }
    return updatedCard;
  },

  removeFlashcard: async (card) => {
    if (!areFlashcardsEnabled()) {
      throw new Error("Enable the Flashcards plugin to remove cards.");
    }
    await deleteFlashcardRecord(card.id);
    set({ dueCards: get().dueCards.filter((item) => item.id !== card.id) });
    const flashcardCounts = new Map(get().flashcardCounts);
    const nodeFlashcardCount = flashcardCounts.get(card.node_id);
    if (nodeFlashcardCount !== undefined) {
      flashcardCounts.set(
        card.node_id,
        Math.max(0, nodeFlashcardCount - 1)
      );
    }
    set({ flashcardCounts });
  },
});
