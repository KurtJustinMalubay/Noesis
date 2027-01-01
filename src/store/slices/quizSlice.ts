import type {
  QuizDraft,
  QuizGenerationConfig,
  QuizGradingResult,
} from "../../types/domain";
import { getDueFlashcards, getNodeFlashcards, updateFlashcardSchedules } from "../../db/repositories/flashcardRepo";
import {
  appendNodeQuizQuestions,
  getNodeQuiz,
  hasNodeQuiz,
  resetNodeQuizAttempt,
  saveNodeQuiz,
  saveNodeQuizDraft,
  saveNodeQuizScore,
} from "../../db/repositories/quizRepo";
import { gradeObjectiveQuizAnswer } from "../../ai/diagnosticQuiz";
import {
  generateNodeQuiz,
  gradeSubjectiveBatch,
  type SubjectiveQuizItem,
} from "../../ai/quizService";
import { getReviewsCompletedToday } from "../../ai/keyStore";
import { scheduleNextReview } from "../../engine/sm2Scheduler";
import { playReadyCue } from "../../lib/sound";
import { areFlashcardsEnabled, discardStaleQuizDraftResults } from "../storeHelpers";
import type { GetState, NoesisState, SetState } from "../storeTypes";

type QuizSlice = Pick<
  NoesisState,
  | "diagnosticQuestions"
  | "diagnosticConfig"
  | "diagnosticDraft"
  | "diagnosticScore"
  | "isLoadingDiagnostic"
  | "diagnosticProgress"
  | "diagnosticAbortController"
  | "isSubmittingDiagnostic"
  | "isConfiguringDiagnostic"
  | "diagnosticError"
  | "quizNodeIds"
  | "checkedQuizNodeIds"
  | "openDiagnosticForNode"
  | "configureDiagnosticForNode"
  | "cancelDiagnosticConfiguration"
  | "generateConfiguredDiagnostic"
  | "cancelDiagnosticGeneration"
  | "saveDiagnosticDraft"
  | "resetDiagnosticAttempt"
  | "submitDiagnostic"
  | "refreshNodeQuizAvailability"
  | "clearQuizAvailability"
>;

export const createQuizSlice = (set: SetState, get: GetState): QuizSlice => ({
  diagnosticQuestions: [],
  diagnosticConfig: null,
  diagnosticDraft: { answers: {}, currentQuestionIndex: 0 },
  diagnosticScore: null,
  isLoadingDiagnostic: false,
  diagnosticProgress: null,
  diagnosticAbortController: null,
  isSubmittingDiagnostic: false,
  isConfiguringDiagnostic: false,
  diagnosticError: null,
  quizNodeIds: new Set(),
  checkedQuizNodeIds: new Set(),

  openDiagnosticForNode: async (nodeId: string) => {
    set({
      activeModal: "diagnostic",
      isLoadingDiagnostic: true,
      diagnosticProgress: null,
      diagnosticError: null,
      isConfiguringDiagnostic: false,
    });

    try {
      const record = await getNodeQuiz(nodeId);
      const checkedQuizNodeIds = new Set(get().checkedQuizNodeIds);
      checkedQuizNodeIds.add(nodeId);
      const quizNodeIds = new Set(get().quizNodeIds);
      if (record) quizNodeIds.add(nodeId);
      else quizNodeIds.delete(nodeId);
      set({
        diagnosticQuestions: record?.questions ?? [],
        diagnosticConfig: record?.config ?? null,
        diagnosticDraft:
          record?.draft ?? { answers: {}, currentQuestionIndex: 0 },
        diagnosticScore: record?.score ?? null,
        quizNodeIds,
        checkedQuizNodeIds,
        isConfiguringDiagnostic: !record,
      });
    } catch (err) {
      set({
        diagnosticError:
          err instanceof Error ? err.message : String(err),
        diagnosticQuestions: [],
        isConfiguringDiagnostic: true,
      });
    } finally {
      set({ isLoadingDiagnostic: false });
    }
  },

  configureDiagnosticForNode: () =>
    set({ isConfiguringDiagnostic: true, diagnosticError: null }),

  cancelDiagnosticConfiguration: () =>
    set({ isConfiguringDiagnostic: false, diagnosticError: null }),

  generateConfiguredDiagnostic: async (
    nodeId: string,
    config: QuizGenerationConfig,
    append = false
  ) => {
    const node = get().nodes.find((n) => n.id === nodeId);
    if (!node || get().isLoadingDiagnostic) return;
    const previousQuestions = append ? get().diagnosticQuestions : [];
    const previousDraft = append ? get().diagnosticDraft : null;
    const controller = new AbortController();
    const startedAt = Date.now();
    set({
      isLoadingDiagnostic: true,
      diagnosticProgress: null,
      isConfiguringDiagnostic: false,
      diagnosticError: null,
      diagnosticAbortController: controller,
    });
    try {
      const additions = await generateNodeQuiz(
        node,
        config,
        (progress) => set({ diagnosticProgress: progress }),
        controller.signal,
        previousQuestions
      );
      const questions = [...previousQuestions, ...additions];
      const draft: QuizDraft = append && previousDraft
        ? {
            ...previousDraft,
            currentQuestionIndex: previousQuestions.length,
            results: undefined,
            gradingAnswers: undefined,
            score: undefined,
          }
        : { answers: {}, currentQuestionIndex: 0 };
      if (append && previousDraft) {
        await appendNodeQuizQuestions(nodeId, questions, config, draft);
      } else {
        await saveNodeQuiz(nodeId, questions, config);
      }
      const quizNodeIds = new Set(get().quizNodeIds);
      quizNodeIds.add(nodeId);
      const checkedQuizNodeIds = new Set(get().checkedQuizNodeIds);
      checkedQuizNodeIds.add(nodeId);
      set({
        diagnosticQuestions: questions,
        diagnosticConfig: config,
        diagnosticDraft: draft,
        diagnosticScore: null,
        quizNodeIds,
        checkedQuizNodeIds,
        isConfiguringDiagnostic: false,
      });
      if (Date.now() - startedAt >= 3000) {
        playReadyCue();
      }
    } catch (err) {
      if (controller.signal.aborted) {
        set({
          diagnosticError: null,
          isConfiguringDiagnostic: true,
        });
        get().showToast("Quiz generation stopped.");
      } else {
        set({
          diagnosticError:
            err instanceof Error ? err.message : String(err),
          isConfiguringDiagnostic: true,
        });
      }
    } finally {
      set({
        isLoadingDiagnostic: false,
        diagnosticProgress: null,
        diagnosticAbortController: null,
      });
    }
  },

  cancelDiagnosticGeneration: () =>
    get().diagnosticAbortController?.abort(),

  saveDiagnosticDraft: async (nodeId, draft) => {
    const safeDraft = discardStaleQuizDraftResults(draft);
    await saveNodeQuizDraft(nodeId, safeDraft);
    set({ diagnosticDraft: safeDraft });
  },

  resetDiagnosticAttempt: async (nodeId) => {
    await resetNodeQuizAttempt(nodeId);
    set({
      diagnosticDraft: { answers: {}, currentQuestionIndex: 0 },
      diagnosticScore: null,
    });
  },

  submitDiagnostic: async (nodeId, answers, languages) => {
    const { diagnosticQuestions: questions, preferences } = get();
    if (questions.length === 0) {
      throw new Error("This assessment has no questions to submit.");
    }

    set({ isSubmittingDiagnostic: true, diagnosticError: null });
    try {
      const subjectiveItems: SubjectiveQuizItem[] = [];
      const objectiveResults: QuizGradingResult[] = [];
      for (const question of questions) {
        const answer = answers[question.id];
        const objectiveScore = gradeObjectiveQuizAnswer(question, answer);
        if (objectiveScore !== null) {
          objectiveResults.push({
            id: question.id,
            score: objectiveScore,
            passed: objectiveScore >= 0.7,
            feedback:
              objectiveScore === 1
                ? "Correct."
                : "Review the correct response and explanation.",
            optimalSolution: "",
          });
          continue;
        }
        if (typeof answer !== "string" || !answer.trim()) {
          throw new Error("Answer every question before submitting.");
        }
        if (
          question.type !== "fill_blank" &&
          question.type !== "open_ended" &&
          question.type !== "diagram" &&
          question.type !== "coding"
        ) {
          throw new Error(`Unsupported question type: ${question.type}`);
        }
        subjectiveItems.push({
          id: question.id,
          type: question.type,
          prompt: question.prompt,
          answer,
          rubric: question.rubric ?? "",
          referenceAnswer: question.referenceAnswer ?? "",
          language: languages?.[question.id] ?? question.language,
          testCases: question.testCases,
        });
      }

      const savedDraft = get().diagnosticDraft;
      const savedResultById = new Map(
        (savedDraft.results ?? []).map((result) => [result.id, result])
      );
      const previouslyGraded = subjectiveItems.flatMap((item) => {
        const result = savedResultById.get(item.id);
        return result && savedDraft.gradingAnswers?.[item.id] === item.answer
          ? [result]
          : [];
      });
      const combineResults = (subjectiveResults: QuizGradingResult[]) => {
        const resultById = new Map(
          [...objectiveResults, ...subjectiveResults].map((result) => [
            result.id,
            result,
          ])
        );
        return questions.flatMap((question) => {
          const result = resultById.get(question.id);
          return result ? [result] : [];
        });
      };
      const persistProgress = async (
        subjectiveResults: QuizGradingResult[]
      ) => {
        const draft = discardStaleQuizDraftResults({
          ...get().diagnosticDraft,
          answers: { ...answers },
          results: combineResults(subjectiveResults),
          gradingAnswers: { ...answers },
        });
        await saveNodeQuizDraft(nodeId, draft);
        set({ diagnosticDraft: draft });
      };

      await persistProgress(previouslyGraded);
      const results = await gradeSubjectiveBatch(
        subjectiveItems,
        previouslyGraded,
        persistProgress
      );
      const allResults = combineResults(results);
      const resultById = new Map(
        allResults.map((result) => [result.id, result])
      );
      let totalScore = 0;
      for (const question of questions) {
        const result = resultById.get(question.id);
        if (!result) {
          throw new Error(`Grading response omitted question ${question.id}.`);
        }
        totalScore += result.score;
      }
      const score = totalScore / questions.length;
      const passed = score >= preferences.masteryPassThreshold / 100;
      const draft: QuizDraft = {
        ...get().diagnosticDraft,
        answers: { ...answers },
        results: allResults,
        gradingAnswers: { ...answers },
        score,
      };
      await saveNodeQuizScore(nodeId, score, draft);
      set({ diagnosticDraft: draft, diagnosticScore: score });

      if (passed) {
        if (areFlashcardsEnabled()) {
          const cards = await getNodeFlashcards(nodeId);
          const scheduledCards = cards.map((card) =>
            scheduleNextReview(card, 2)
          );
          await updateFlashcardSchedules(scheduledCards);
          const workspaceId = get().activeWorkspaceId;
          if (workspaceId) {
            const dueCards = await getDueFlashcards(workspaceId);
            const { preferences } = get();
            const remaining =
              preferences.dailyReviewLimit === 0
                ? dueCards.length
                : Math.max(
                    0,
                    preferences.dailyReviewLimit - getReviewsCompletedToday()
                  );
            set({ dueCards: dueCards.slice(0, remaining) });
          }
        }
        await get().markNodeMastered(nodeId, score);
      }

      return { score, passed, results };
    } catch (error) {
      set({
        diagnosticError:
          error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      set({ isSubmittingDiagnostic: false });
    }
  },

  refreshNodeQuizAvailability: async (nodeId: string) => {
    try {
      const exists = await hasNodeQuiz(nodeId);
      if (exists) {
        const quizNodeIds = new Set(get().quizNodeIds);
        quizNodeIds.add(nodeId);
        set({ quizNodeIds });
      }
    } catch (err) {
      get().showToast(
        err instanceof Error ? err.message : "Failed to check saved quiz."
      );
    } finally {
      const checkedQuizNodeIds = new Set(get().checkedQuizNodeIds);
      checkedQuizNodeIds.add(nodeId);
      set({ checkedQuizNodeIds });
    }
  },

  clearQuizAvailability: () => set({ quizNodeIds: new Set() }),
});
