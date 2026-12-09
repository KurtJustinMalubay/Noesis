const BACKUP_STORAGE_KEYS = [
  "noesis.preferences.v1",
  "noesis.ai.settings.v1",
  "noesis.plugins.v4",
  "noesis.tutor-chat-settings.v1",
  "noesis.quiz-preferences.v1",
  "noesis.ai-usage.v1",
  "noesis.native-notification-consent.v1",
] as const;
const REVIEW_COUNT_PREFIX = "noesis.review-count.";
const SECRET_FIELDS = ["apiKey", "openAiApiKeys", "openCodePassword"] as const;

type SettingsSnapshot = Record<string, string>;

function isBackupStorageKey(key: string): boolean {
  return (
    BACKUP_STORAGE_KEYS.includes(
      key as (typeof BACKUP_STORAGE_KEYS)[number]
    ) || key.startsWith(REVIEW_COUNT_PREFIX)
  );
}

function readCurrentEntries(): SettingsSnapshot {
  const entries: SettingsSnapshot = {};
  for (const key of BACKUP_STORAGE_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) entries[key] = value;
  }
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(REVIEW_COUNT_PREFIX)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) entries[key] = value;
  }
  return entries;
}

function sanitizeEntries(
  raw: unknown,
  preserveCurrentSecrets: boolean
): SettingsSnapshot {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("The backup preferences must be a JSON object.");
  }
  const source = raw as Record<string, unknown>;
  const entries: SettingsSnapshot = {};
  for (const [key, value] of Object.entries(source)) {
    if (isBackupStorageKey(key) && typeof value === "string") {
      entries[key] = value;
    }
  }

  const currentEntries = preserveCurrentSecrets ? readCurrentEntries() : {};
  const rawAiSettings = entries["noesis.ai.settings.v1"];
  if (!rawAiSettings && preserveCurrentSecrets) {
    const currentAiSettings = currentEntries["noesis.ai.settings.v1"];
    if (currentAiSettings) {
      entries["noesis.ai.settings.v1"] = currentAiSettings;
    }
  } else if (rawAiSettings) {
    let restoredAiSettings: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawAiSettings);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("AI settings must be a JSON object.");
      }
      restoredAiSettings = { ...(parsed as Record<string, unknown>) };
    } catch (error) {
      throw new Error(
        `The backup AI settings are invalid: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    if (preserveCurrentSecrets) {
      const currentRaw = currentEntries["noesis.ai.settings.v1"];
      if (currentRaw) {
        try {
          const current: unknown = JSON.parse(currentRaw);
          if (current && typeof current === "object" && !Array.isArray(current)) {
            const currentRecord = current as Record<string, unknown>;
            for (const field of SECRET_FIELDS) {
              if (currentRecord[field] !== undefined) {
                restoredAiSettings[field] = currentRecord[field];
              }
            }
          }
        } catch {
          throw new Error(
            "The existing AI settings could not be preserved during restore."
          );
        }
      }
    } else {
      for (const field of SECRET_FIELDS) delete restoredAiSettings[field];
    }
    entries["noesis.ai.settings.v1"] = JSON.stringify(restoredAiSettings);
  }

  const preferencesJson = entries["noesis.preferences.v1"];
  if (!preferencesJson && preserveCurrentSecrets) {
    const currentRaw = currentEntries["noesis.preferences.v1"];
    if (currentRaw) {
      try {
        const current: unknown = JSON.parse(currentRaw);
        const acknowledged =
          current && typeof current === "object" && !Array.isArray(current)
            ? (current as Record<string, unknown>).privacyAcknowledged
            : undefined;
        const acceptedTermsVersion =
          current && typeof current === "object" && !Array.isArray(current)
            ? (current as Record<string, unknown>).termsAcceptedVersion
            : undefined;
        const devicePreferences: Record<string, unknown> = {};
        if (typeof acknowledged === "boolean") {
          devicePreferences.privacyAcknowledged = acknowledged;
        }
        if (typeof acceptedTermsVersion === "string") {
          devicePreferences.termsAcceptedVersion = acceptedTermsVersion;
        }
        if (Object.keys(devicePreferences).length > 0) {
          entries["noesis.preferences.v1"] =
            JSON.stringify(devicePreferences);
        }
      } catch {
        throw new Error(
          "Existing device-specific acknowledgements could not be preserved during restore."
        );
      }
    }
  }
  const resolvedPreferencesJson = entries["noesis.preferences.v1"];
  if (resolvedPreferencesJson) {
    let preferences: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(resolvedPreferencesJson);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Preferences must be a JSON object.");
      }
      preferences = { ...(parsed as Record<string, unknown>) };
    } catch (error) {
      throw new Error(
        `The backup preferences are invalid: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    delete preferences.privacyAcknowledged;
    delete preferences.termsAcceptedVersion;
    if (preserveCurrentSecrets) {
      const currentRaw = currentEntries["noesis.preferences.v1"];
      if (currentRaw) {
        const current: unknown = JSON.parse(currentRaw);
        if (current && typeof current === "object" && !Array.isArray(current)) {
          const acknowledged = (current as Record<string, unknown>)
            .privacyAcknowledged;
          if (typeof acknowledged === "boolean") {
            preferences.privacyAcknowledged = acknowledged;
          }
          const acceptedTermsVersion = (current as Record<string, unknown>)
            .termsAcceptedVersion;
          if (typeof acceptedTermsVersion === "string") {
            preferences.termsAcceptedVersion = acceptedTermsVersion;
          } else {
            delete preferences.termsAcceptedVersion;
          }
        }
      }
    }
    entries["noesis.preferences.v1"] = JSON.stringify(preferences);
  }

  return entries;
}

function persistEntries(entries: SettingsSnapshot): void {
  const existingKeys = readCurrentEntries();
  for (const key of Object.keys(existingKeys)) {
    if (isBackupStorageKey(key)) localStorage.removeItem(key);
  }
  for (const [key, value] of Object.entries(entries)) {
    localStorage.setItem(key, value);
  }
}

export function collectLocalSettingsBackup(): string {
  const entries = sanitizeEntries(readCurrentEntries(), false);
  return JSON.stringify(entries);
}

export function applyLocalSettingsBackup(raw: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `The backup preferences are invalid JSON: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  const previous = readCurrentEntries();
  const restored = sanitizeEntries(parsed, true);
  try {
    persistEntries(restored);
  } catch (error) {
    try {
      persistEntries(previous);
    } catch (rollbackError) {
      throw new Error(
        `Could not restore backup preferences, and the previous preferences could not be recovered: ${
          rollbackError instanceof Error
            ? rollbackError.message
            : String(rollbackError)
        }`
      );
    }
    throw error;
  }
}
