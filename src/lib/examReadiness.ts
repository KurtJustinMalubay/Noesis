export interface ExamReadinessInput {
  eventTitle: string;
  dueDate: string;
  daysAway: number;
  workspaceId: string;
  workspaceTitle: string;
  nodeCount: number;
  masteredCount: number;
  dueFlashcardCount: number;
  averageQuizScore: number | null; // 0-100 or null
}

export interface ExamReadinessResult {
  eventTitle: string;
  daysAway: number;
  workspaceId: string;
  workspaceTitle: string;
  readinessPercent: number;
  conceptsRemaining: number;
  dailyPaceConcepts: number;
  statusLabel: string;
}

/**
 * Computes calm 0-100% Exam Readiness for deadlines 1-14 days out.
 * Formula: mastery (50%) + quiz avg (30%) + fresh retention ratio (20%).
 */
export function computeExamReadiness(
  input: ExamReadinessInput
): ExamReadinessResult | null {
  if (input.daysAway < 0 || input.daysAway > 14) return null;
  if (input.nodeCount <= 0) return null;

  const masteryRatio = Math.min(1, Math.max(0, input.masteredCount / input.nodeCount));
  const quizRatio =
    input.averageQuizScore !== null && Number.isFinite(input.averageQuizScore)
      ? Math.min(1, Math.max(0, input.averageQuizScore / 100))
      : masteryRatio;
  const freshRatio =
    input.nodeCount > 0
      ? Math.min(
          1,
          Math.max(0, (input.nodeCount - input.dueFlashcardCount) / input.nodeCount)
        )
      : 1;

  const readinessPercent = Math.round(
    (masteryRatio * 0.5 + quizRatio * 0.3 + freshRatio * 0.2) * 100
  );
  const conceptsRemaining = Math.max(0, input.nodeCount - input.masteredCount);
  const safeDays = Math.max(1, input.daysAway);
  const dailyPaceConcepts =
    conceptsRemaining > 0 ? Math.max(1, Math.ceil(conceptsRemaining / safeDays)) : 0;

  const statusLabel =
    readinessPercent >= 85
      ? "Exam ready"
      : readinessPercent >= 60
        ? "On pace"
        : "Needs focus";

  return {
    eventTitle: input.eventTitle,
    daysAway: input.daysAway,
    workspaceId: input.workspaceId,
    workspaceTitle: input.workspaceTitle,
    readinessPercent,
    conceptsRemaining,
    dailyPaceConcepts,
    statusLabel,
  };
}
