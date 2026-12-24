import {
  DEFAULT_DASHBOARD_SECTIONS,
  DEFAULT_PREFERENCES,
  getOpenAiApiKey,
  hasConfiguredApiKey,
  loadAiSettings,
  loadUserPreferences,
  saveAiSettings,
} from "../src/ai/keyStore.ts";
import {
  formatLearnerLevelContext,
  getLearnerLevelPreference,
} from "../src/ai/learnerProfile.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

let storedPreferences: string | null = null;
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: () => storedPreferences,
    setItem: () => {},
  },
});

storedPreferences = null;
assert(
  loadUserPreferences().showAppTutorial === false,
  "new users should not be forced into the startup guide"
);
assert(
  loadUserPreferences().privacyAcknowledged === false,
  "new users should see the privacy notice on the first launch"
);
assert(
  loadUserPreferences().quickSetupCompleted === false,
  "new users should remain eligible to run optional quick setup"
);
assert(
  loadUserPreferences().termsAcceptedVersion === null,
  "new users must accept the current terms version"
);
assert(
  loadUserPreferences().reduceMotion === DEFAULT_PREFERENCES.reduceMotion,
  "new users should use the default motion preference"
);
assert(
  Object.values(loadUserPreferences().dashboardSections).every(Boolean),
  "new users should see every dashboard section"
);
storedPreferences = JSON.stringify({
  dashboardSections: { recent_quizzes: false, ai_usage: "not-a-boolean" },
});
const customizedDashboard = loadUserPreferences().dashboardSections;
assert(
  customizedDashboard.recent_quizzes === false &&
    customizedDashboard.ai_usage === DEFAULT_DASHBOARD_SECTIONS.ai_usage &&
    customizedDashboard.stats === DEFAULT_DASHBOARD_SECTIONS.stats,
  "saved dashboard visibility should merge over defaults and reject invalid values"
);
storedPreferences = JSON.stringify({ reduceMotion: true });
assert(
  loadUserPreferences().reduceMotion,
  "an explicit reduced-motion preference should be preserved"
);
storedPreferences = JSON.stringify({ showAppTutorial: true });
assert(
  loadUserPreferences().showAppTutorial === true,
  "an explicit startup guide preference should be preserved"
);
storedPreferences = JSON.stringify({
  profileName: "Existing learner",
  profilePromptSeen: true,
});
assert(
  loadUserPreferences().quickSetupCompleted,
  "existing users who completed the old profile setup should not be forced into the new wizard"
);
storedPreferences = JSON.stringify({
  profileName: "Setup in progress",
  profilePromptSeen: false,
  quickSetupCompleted: false,
});
assert(
  !loadUserPreferences().quickSetupCompleted,
  "an explicitly incomplete setup should resume even if the profile was saved"
);

storedPreferences = JSON.stringify({
  theme: "strawberry-daiquiri",
  appearanceMode: "dark",
  lastDarkThemeId: "tokyo-night",
  lastLightThemeId: "catppuccin-latte",
  fontFamily: "editorial",
  readingScale: "comfortable",
});
const darkPreferences = loadUserPreferences();
assert(
  darkPreferences.theme === "tokyo-night" &&
    darkPreferences.appearanceMode === "dark",
  "a persisted dark appearance must select a dark theme"
);
assert(
  darkPreferences.fontFamily === "editorial" &&
    darkPreferences.readingScale === 110,
  "legacy comfortable reading scale should migrate to 110 percent"
);

storedPreferences = JSON.stringify({
  theme: "midnight-dusk",
  appearanceMode: "light",
  lastLightThemeId: "lavender-mist",
});
const lightPreferences = loadUserPreferences();
assert(
  lightPreferences.theme === "lavender-mist" &&
    lightPreferences.appearanceMode === "light",
  "a persisted light appearance must select a light theme"
);

storedPreferences = JSON.stringify({
  theme: "nord-night",
  fontFamily: "unknown",
  readingScale: "large",
});
const migratedPreferences = loadUserPreferences();
assert(
  migratedPreferences.theme === "nord-night" &&
    migratedPreferences.appearanceMode === "dark" &&
    migratedPreferences.fontFamily === DEFAULT_PREFERENCES.fontFamily &&
    migratedPreferences.readingScale === DEFAULT_PREFERENCES.readingScale &&
    migratedPreferences.highContrastText ===
      DEFAULT_PREFERENCES.highContrastText,
  "legacy theme polarity should be inferred and invalid typography settings should fall back safely"
);
assert(
  migratedPreferences.showAppTutorial === false,
  "saved preferences without a guide setting should use the non-forcing default"
);
storedPreferences = JSON.stringify({ highContrastText: true });
assert(
  loadUserPreferences().highContrastText,
  "high-contrast text preference should load when enabled"
);
storedPreferences = JSON.stringify({ termsAcceptedVersion: "2026-12-10" });
assert(
  loadUserPreferences().termsAcceptedVersion === "2026-12-10",
  "the accepted terms version should persist for this device"
);
storedPreferences = JSON.stringify({ termsAcceptedVersion: 42 });
assert(
  loadUserPreferences().termsAcceptedVersion === null,
  "invalid accepted terms versions should require agreement again"
);

const pluginStorage = new Map<string, string>([
  ["noesis.plugins.v1", JSON.stringify([])],
]);
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => pluginStorage.get(key) ?? null,
    setItem: (key: string, value: string) => pluginStorage.set(key, value),
  },
});
const { usePluginStore } = await import("../src/plugins/pluginStore.ts?migration-test");
const migratedPluginIds = usePluginStore.getState().enabledPluginIds;
assert(
  !migratedPluginIds.includes("excalidraw") &&
    migratedPluginIds.includes("flashcards"),
  "plugin migration should preserve existing choices and enable the new flashcards plugin by default"
);
usePluginStore.getState().setPluginEnabled("flashcards", false);
const reloadedPluginStore = await import("../src/plugins/pluginStore.ts?reload-test");
assert(
  !reloadedPluginStore.usePluginStore
    .getState()
    .enabledPluginIds.includes("flashcards"),
  "an explicitly disabled plugin should stay disabled after reload"
);

const aiStorage = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => aiStorage.get(key) ?? null,
    setItem: (key: string, value: string) => aiStorage.set(key, value),
  },
});

assert(
  loadAiSettings().provider === "gemini",
  "Gemini must remain the default AI provider"
);
assert(
  loadAiSettings().lessonDepth === "quick",
  "new users should get the lightweight lesson generation mode"
);
aiStorage.set(
  "noesis.ai.settings.v1",
  JSON.stringify({ lessonDepth: "concise" })
);
assert(
  loadAiSettings().lessonDepth === "quick",
  "legacy concise lesson settings should map to quick mode"
);
aiStorage.set(
  "noesis.ai.settings.v1",
  JSON.stringify({ lessonDepth: "comprehensive" })
);
assert(
  loadAiSettings().lessonDepth === "detailed",
  "legacy comprehensive lesson settings should map to detailed mode"
);
aiStorage.set(
  "noesis.ai.settings.v1",
  JSON.stringify({ lessonDepth: "standard" })
);
assert(
  loadAiSettings().lessonDepth === "standard",
  "existing standard lesson settings should remain unchanged"
);

aiStorage.set(
  "noesis.preferences.v1",
  JSON.stringify({ profileLearningLevel: "  Grade 11\n  " })
);
assert(
  getLearnerLevelPreference() === "Grade 11" &&
    formatLearnerLevelContext().includes('"Grade 11"'),
  "learner level should be normalized and available as concise generation context"
);
aiStorage.set(
  "noesis.preferences.v1",
  JSON.stringify({ profileLearningLevel: "x".repeat(200) })
);
assert(
  getLearnerLevelPreference().length === 80,
  "learner level should be capped to prevent oversized profile context"
);
aiStorage.set("noesis.preferences.v1", JSON.stringify({}));

aiStorage.set(
  "noesis.ai.settings.v1",
  JSON.stringify({
    provider: "openai-compatible",
    localBaseUrl: "http://localhost:11434/v1",
    localModel: "llama3.2",
  })
);
const migratedAi = loadAiSettings();
assert(
  migratedAi.openAiPreset === "ollama" &&
    migratedAi.openAiFastModel === "llama3.2" &&
    migratedAi.openAiSynthesisModel === "llama3.2" &&
    hasConfiguredApiKey(),
  "legacy local AI settings should migrate to the Ollama preset with fast/synthesis models"
);

await saveAiSettings({
  ...migratedAi,
  openAiPreset: "openai",
  localBaseUrl: "https://api.openai.com/v1",
  openAiFastModel: "gpt-4o-mini",
  openAiSynthesisModel: "gpt-4o",
  openAiApiKeys: {
    openai: "sk-openai-test",
    openrouter: "sk-or-test",
  },
});
const cloudAi = loadAiSettings();
const savedCloudSettings = aiStorage.get("noesis.ai.settings.v1") ?? "";
assert(
  !savedCloudSettings.includes("sk-openai-test") &&
    !savedCloudSettings.includes("openAiApiKeys"),
  "provider credentials must not be written to local app settings"
);
assert(
  cloudAi.openAiPreset === "openai" &&
    cloudAi.openAiFastModel === "gpt-4o-mini" &&
    cloudAi.openAiSynthesisModel === "gpt-4o" &&
    getOpenAiApiKey(cloudAi) === "sk-openai-test" &&
    getOpenAiApiKey(cloudAi, "openrouter") === "sk-or-test" &&
    hasConfiguredApiKey(),
  "cloud OpenAI-compatible presets should store separate API keys and fast/synthesis models"
);

await saveAiSettings({
  ...cloudAi,
  openAiPreset: "groq",
  localBaseUrl: "https://api.groq.com/openai/v1",
});
assert(
  !hasConfiguredApiKey(),
  "cloud presets requiring an API key must not report configured when that preset has no key"
);

await saveAiSettings({
  ...loadAiSettings(),
  provider: "opencode",
  openCodeBaseUrl: "http://127.0.0.1:4096",
  openCodeModel: "google/gemini-2.0-flash",
  openCodeUsername: "student",
  openCodePassword: "server-password",
});
const openCodeSettings = loadAiSettings();
assert(
  openCodeSettings.provider === "opencode" &&
    openCodeSettings.openCodeBaseUrl === "http://127.0.0.1:4096" &&
  openCodeSettings.openCodeModel === "google/gemini-2.0-flash" &&
    openCodeSettings.openCodeUsername === "student" &&
    openCodeSettings.openCodePassword === "server-password" &&
    hasConfiguredApiKey(),
  "OpenCode server settings and optional Basic Auth credentials should persist locally"
);

console.log("✓ Persisted theme, typography, and AI provider preference tests passed!");
