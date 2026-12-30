import { useEffect, useRef, useState } from "react";
import { getDb, isBrowserDevPreview } from "../db/client";
import {
  PREVIEW_DUE_CARDS,
  PREVIEW_EDGES,
  PREVIEW_LESSON_PAGES,
  PREVIEW_NODES,
  PREVIEW_WORKSPACE_ID,
  PREVIEW_WORKSPACES,
} from "../db/previewData";
import { useNoesisStore } from "../store/useNoesisStore";
import { initializeAiSettingsCredentials } from "../ai/keyStore";
import { getStartupOnboardingStep } from "../utils/onboarding";
import { toUserErrorMessage } from "../utils/errors";
import type { ActiveModal } from "../store/storeTypes";
import type { UserPreferences } from "../ai/keyStore";

export type UseAppBootstrapControllerArgs = {
  initAppData: () => Promise<void>;
  showToast: (msg: string | null) => void;
  activeModal: ActiveModal;
  setActiveModal: (modal: ActiveModal) => void;
  preferences: Pick<
    UserPreferences,
    "termsAcceptedVersion" | "quickSetupCompleted" | "showAppTutorial"
  >;
  setIsGuideOpen: (open: boolean) => void;
};

export type UseAppBootstrapControllerResult = {
  dbReady: boolean;
  bootError: string | null;
  retryBoot: () => void;
};

export function useAppBootstrapController({
  initAppData,
  showToast,
  activeModal,
  setActiveModal,
  preferences,
  setIsGuideOpen,
}: UseAppBootstrapControllerArgs): UseAppBootstrapControllerResult {
  const [dbReady, setDbReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const startupOnboardingEvaluated = useRef(false);

  useEffect(() => {
    let active = true;
    let credentialMigrationError: string | null = null;
    setBootError(null);
    if (isBrowserDevPreview()) {
      console.info("[Noesis] Browser dev preview mode active — loading sample study data.");
      useNoesisStore.setState({
        workspaces: PREVIEW_WORKSPACES,
        activeWorkspaceId: PREVIEW_WORKSPACE_ID,
        nodes: PREVIEW_NODES,
        edges: PREVIEW_EDGES,
        lessonPages: PREVIEW_LESSON_PAGES,
        dueCards: PREVIEW_DUE_CARDS,
        workspaceProgress: {
          [PREVIEW_WORKSPACE_ID]: { nodeCount: 6, masteredCount: 2 },
          "preview-ws-quant": { nodeCount: 4, masteredCount: 1 },
        },
      });
      setDbReady(true);
      return () => {
        active = false;
      };
    }
    initializeAiSettingsCredentials()
      .catch((error) => {
        credentialMigrationError = toUserErrorMessage(
          error,
          "Couldn't load secure AI settings."
        );
      })
      .then(() => getDb())
      .then(async () => {
        if (!active) return;
        await initAppData();
        if (active) {
          setDbReady(true);
          if (credentialMigrationError) {
            showToast(
              `Couldn't move AI credentials to secure storage: ${credentialMigrationError}`
            );
          }
        }
      })
      .catch((error) => {
        console.error("Noesis startup failed:", error);
        if (active) {
          setBootError(
            toUserErrorMessage(error, "Couldn't open the local database.")
          );
        }
      });
    return () => {
      active = false;
    };
  }, [bootAttempt]);

  useEffect(() => {
    if (
      !dbReady ||
      isBrowserDevPreview() ||
      startupOnboardingEvaluated.current ||
      activeModal !== "none"
    ) {
      return;
    }
    const onboardingStep = getStartupOnboardingStep(
      preferences.termsAcceptedVersion,
      preferences.quickSetupCompleted,
      preferences.showAppTutorial
    );
    if (onboardingStep === "terms") {
      setActiveModal("privacy");
      return;
    }
    startupOnboardingEvaluated.current = true;
    if (onboardingStep === "quick_setup") {
      setActiveModal("quick_setup");
    } else if (onboardingStep === "guide") {
      setIsGuideOpen(true);
    }
  }, [
    dbReady,
    activeModal,
    preferences.quickSetupCompleted,
    preferences.showAppTutorial,
    preferences.termsAcceptedVersion,
  ]);

  const retryBoot = () => setBootAttempt((attempt) => attempt + 1);

  return { dbReady, bootError, retryBoot };
}
