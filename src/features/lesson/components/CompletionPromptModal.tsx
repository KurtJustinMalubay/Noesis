import { useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { toUserErrorMessage } from "../../../components/../utils/errors";
import { awardXp, getGamificationSnapshot } from "../../../db/repositories/gamificationRepo";
import { emitGamificationUpdate } from "../../../hooks/useGamification";
import { getLocalDateKey } from "../../../lib/gamification";
import { hapticSuccess } from "../../../lib/haptics";
import { playCompleteCue } from "../../../lib/sound";
import { Button } from "../../../shared/ui/Button";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ModalShell } from "../../../shared/ui/ModalShell";
import { SessionPayoffPanel } from "../../quiz/components/SessionPayoffPanel";

export interface CompletionPromptModalProps {
  nodeId: string | null;
  onStartDiagnostic: (nodeId: string) => Promise<void>;
  onCompleteNode: (nodeId: string) => Promise<void>;
  onNextConcept?: () => void;
  /** True when the node was already mastered or is due for repair before this completion. */
  wasMasteredOrDue?: boolean;
  /** XP total before this session, forwarded to the payoff ring when available. */
  previousDailyXp?: number;
  /** Scholar rank label, forwarded to the payoff panel when available. */
  scholarRank?: string;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export function CompletionPromptModal({
  nodeId,
  onStartDiagnostic,
  onCompleteNode,
  onNextConcept,
  wasMasteredOrDue = false,
  previousDailyXp,
  scholarRank,
  onToast,
  onClose,
}: CompletionPromptModalProps) {
  const [isCompleting, setIsCompleting] = useState(false);
  const [payoff, setPayoff] = useState<{
    xpGained: number;
    dailyXp: number;
    dailyGoal: number;
    completedQuestTitles: string[];
  } | null>(null);

  // Forwarded to the redesigned SessionPayoffPanel. Spread (rather than direct
  // JSX attributes) keeps this compatible with both the current panel props and
  // the lane that adds previousDailyXp / scholarRank to it.
  const payoffForwardProps: {
    previousDailyXp?: number;
    scholarRank?: string;
  } = {
    ...(previousDailyXp !== undefined ? { previousDailyXp } : {}),
    ...(scholarRank !== undefined ? { scholarRank } : {}),
  };

  const handleCompleteNow = async () => {
    if (!nodeId) return;
    setIsCompleting(true);
    try {
      await onCompleteNode(nodeId);
      playCompleteCue();
      hapticSuccess();
      let xpGained = 0;
      try {
        // Repair rewards are date-keyed so re-completing the same due node on a
        // later day is a fresh, cycle-safe XP event instead of a duplicate no-op.
        const dateKey = getLocalDateKey();
        const result = wasMasteredOrDue
          ? await awardXp({
              eventType: "node_repair",
              referenceId: `node-repair:${nodeId}:${dateKey}`,
            })
          : await awardXp({
              eventType: "node_complete",
              referenceId: nodeId,
            });
        xpGained = result.awarded;
        const snapshot = await getGamificationSnapshot();
        setPayoff({
          xpGained,
          dailyXp: snapshot.progress.dailyXp,
          dailyGoal: snapshot.progress.dailyGoal,
          completedQuestTitles: snapshot.quests
            .filter((quest) => quest.completed)
            .map((quest) => quest.title),
        });
        emitGamificationUpdate();
      } catch {
        // Completion succeeded; payoff is best-effort.
        onClose();
        return;
      }
    } catch (error) {
      onToast(toUserErrorMessage(error, "Couldn't complete lesson."));
    } finally {
      setIsCompleting(false);
    }
  };

  return (
    <ModalShell
      open
      onClose={onClose}
      titleId="completion-prompt-title"
      descriptionId="completion-prompt-description"
      title={payoff ? "Lesson complete" : "Finish this lesson?"}
      subtitle={
        payoff
          ? "The next concept on your path is unlocked."
          : "Take a quick quiz to check your recall, or mark this lesson complete to unlock what follows."
      }
      presentation="sheet"
      maxWidthClassName="max-w-md"
      closeLabel={payoff ? "Close" : "Keep studying"}
      preventClose={isCompleting}
    >
      <div className="grid gap-2">
        {payoff ? (
          <>
            <SessionPayoffPanel
              {...payoffForwardProps}
              summary={{
                xpGained: payoff.xpGained,
                accuracyPercent: 0,
                dailyXp: payoff.dailyXp,
                dailyGoal: payoff.dailyGoal,
                completedQuestTitles: payoff.completedQuestTitles,
              }}
              title="Lesson complete"
              compact
              hideAccuracy
              onNextAction={onNextConcept}
            />
            {!onNextConcept && (
              <Button
                variant="primary"
                size="lg"
                className="w-full"
                onClick={onClose}
              >
                Done
              </Button>
            )}
          </>
        ) : (
          <>
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              disabled={!nodeId}
              onClick={() => {
                if (nodeId) void onStartDiagnostic(nodeId);
              }}
            >
              <ClipboardCheck
                className="h-4 w-4"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              Take quiz
            </Button>
            <Button
              variant="secondary"
              size="lg"
              className="w-full"
              disabled={!nodeId || isCompleting}
              onClick={() => void handleCompleteNow()}
            >
              {isCompleting ? "Completing…" : "Complete now"}
            </Button>
            <Button
              variant="ghost"
              size="lg"
              className="w-full"
              onClick={onClose}
            >
              Keep studying
            </Button>
          </>
        )}
      </div>
    </ModalShell>
  );
}
