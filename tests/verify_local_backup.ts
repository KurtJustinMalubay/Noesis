import {
  applyLocalSettingsBackup,
  collectLocalSettingsBackup,
} from "../src/services/localSettingsBackup.ts";

const storage = new Map<string, string>([
  [
    "noesis.preferences.v1",
    JSON.stringify({
      profileName: "Backup profile",
      privacyAcknowledged: true,
      termsAcceptedVersion: "2026-12-10",
    }),
  ],
  [
    "noesis.ai.settings.v1",
    JSON.stringify({
      provider: "openai-compatible",
      apiKey: "backup-gemini-secret",
      openAiApiKeys: { openai: "backup-openai-secret" },
      openCodePassword: "backup-opencode-secret",
      openAiFastModel: "gpt-4o-mini",
    }),
  ],
  ["noesis.plugins.v4", JSON.stringify(["flashcards"])],
  ["noesis.review-count.2026-03-19", "4"],
  ["external.extension.setting", "keep-me"],
]);

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    get length() {
      return storage.size;
    },
    getItem: (key: string) => storage.get(key) ?? null,
    key: (index: number) => [...storage.keys()][index] ?? null,
    removeItem: (key: string) => storage.delete(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  },
});

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

const backup = collectLocalSettingsBackup();
assert(
  !backup.includes("backup-gemini-secret") &&
    !backup.includes("backup-openai-secret") &&
    !backup.includes("backup-opencode-secret") &&
    !backup.includes("privacyAcknowledged") &&
    !backup.includes("termsAcceptedVersion"),
  "portable backups must exclude credentials and device-specific acknowledgement"
);

storage.set(
  "noesis.preferences.v1",
  JSON.stringify({
    profileName: "Current profile",
    privacyAcknowledged: false,
    termsAcceptedVersion: "current-device-version",
  })
);
storage.set(
  "noesis.ai.settings.v1",
  JSON.stringify({
    provider: "gemini",
    apiKey: "current-gemini-secret",
    openAiApiKeys: { openrouter: "current-openrouter-secret" },
    openCodePassword: "current-opencode-secret",
  })
);

applyLocalSettingsBackup(backup);
const restoredPreferences = JSON.parse(
  storage.get("noesis.preferences.v1") ?? "{}"
) as Record<string, unknown>;
const restoredAiSettings = JSON.parse(
  storage.get("noesis.ai.settings.v1") ?? "{}"
) as Record<string, unknown>;
const restoredKeys = restoredAiSettings.openAiApiKeys as Record<
  string,
  string
>;
assert(
  restoredPreferences.profileName === "Backup profile" &&
    restoredPreferences.privacyAcknowledged === false &&
    restoredPreferences.termsAcceptedVersion === "current-device-version",
  "restore should apply user preferences without transferring first-run acknowledgement"
);
assert(
  restoredAiSettings.provider === "openai-compatible" &&
    restoredAiSettings.apiKey === "current-gemini-secret" &&
    restoredAiSettings.openCodePassword === "current-opencode-secret" &&
    restoredKeys.openrouter === "current-openrouter-secret",
  "restore should apply provider settings while preserving this device's credentials"
);
assert(
  storage.get("noesis.review-count.2026-03-19") === "4" &&
    storage.get("external.extension.setting") === "keep-me",
  "restore should preserve included local study counters and unrelated app storage"
);

const backupWithTransferredAcceptance = JSON.parse(backup) as Record<
  string,
  string
>;
const backupPreferences = JSON.parse(
  backupWithTransferredAcceptance["noesis.preferences.v1"]
) as Record<string, unknown>;
backupPreferences.termsAcceptedVersion = "transferred-device-version";
backupWithTransferredAcceptance["noesis.preferences.v1"] =
  JSON.stringify(backupPreferences);
storage.set(
  "noesis.preferences.v1",
  JSON.stringify({ profileName: "Fresh device", privacyAcknowledged: false })
);
applyLocalSettingsBackup(JSON.stringify(backupWithTransferredAcceptance));
const freshDevicePreferences = JSON.parse(
  storage.get("noesis.preferences.v1") ?? "{}"
) as Record<string, unknown>;
assert(
  freshDevicePreferences.termsAcceptedVersion === undefined,
  "restoring another device's backup must not transfer its terms acceptance"
);

console.log("✓ Local backup preference and credential exclusion tests passed!");
