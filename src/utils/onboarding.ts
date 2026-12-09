import {
  CURRENT_TERMS_VERSION,
  hasAcceptedCurrentTerms,
} from "./terms.ts";

export type StartupOnboardingStep =
  | "terms"
  | "quick_setup"
  | "guide"
  | "complete";

export function getStartupOnboardingStep(
  acceptedTermsVersion: string | null,
  quickSetupCompleted: boolean,
  showAppTutorial: boolean,
  currentTermsVersion = CURRENT_TERMS_VERSION
): StartupOnboardingStep {
  if (!hasAcceptedCurrentTerms(acceptedTermsVersion, currentTermsVersion)) {
    return "terms";
  }
  if (!quickSetupCompleted) return "quick_setup";
  return showAppTutorial ? "guide" : "complete";
}
