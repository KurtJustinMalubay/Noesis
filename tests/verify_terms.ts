import assert from "node:assert/strict";
import {
  CURRENT_TERMS_VERSION,
  hasAcceptedCurrentTerms,
} from "../src/utils/terms.ts";
import { getStartupOnboardingStep } from "../src/utils/onboarding.ts";

assert.equal(CURRENT_TERMS_VERSION, "2026-12-10");
assert.equal(hasAcceptedCurrentTerms(CURRENT_TERMS_VERSION), true);
assert.equal(hasAcceptedCurrentTerms("older-version"), false);
assert.equal(hasAcceptedCurrentTerms(null), false);
assert.equal(
  getStartupOnboardingStep(null, false, false),
  "terms",
  "new users must accept current terms before setup"
);
assert.equal(
  getStartupOnboardingStep("older-version", true, true),
  "terms",
  "outdated terms must be accepted before later onboarding steps"
);
assert.equal(
  getStartupOnboardingStep(CURRENT_TERMS_VERSION, false, true),
  "quick_setup",
  "new users must complete Quick Setup before the guide"
);
assert.equal(
  getStartupOnboardingStep(CURRENT_TERMS_VERSION, true, false),
  "complete",
  "existing users should not be forced through the guide"
);
assert.equal(
  getStartupOnboardingStep(CURRENT_TERMS_VERSION, true, true),
  "guide",
  "the guide should run on startup only when enabled for returning users"
);

console.log("Terms acceptance and startup onboarding order checks passed.");
