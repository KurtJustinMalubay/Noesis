import { useEffect, useRef, useState } from "react";
import { getDb } from "../db/client";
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
