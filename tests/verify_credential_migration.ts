import {
  getAiCredentialStorageError,
  initializeAiSettingsCredentials,
  loadAiSettings,
  saveAiSettings,
} from "../src/ai/keyStore.ts";

const localSettings = new Map<string, string>([
  [
    "noesis.ai.settings.v1",
    JSON.stringify({
      provider: "gemini",
      apiKey: "legacy-gemini-secret",
      fastModel: "gemini-3.5-flash-lite",
    }),
  ],
]);
const secureCredentials = new Map<string, string>();
let secureStoreAvailable = false;

Object.defineProperty(globalThis, "isTauri", {
  configurable: true,
  value: true,
});
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    __TAURI_INTERNALS__: {
      invoke: async (
        command: string,
        args: Record<string, string> = {}
      ): Promise<string | null> => {
        if (!secureStoreAvailable) {
          throw new Error("Credential Manager unavailable");
        }
        if (command === "get_ai_credential") {
          return secureCredentials.get(args.key) ?? null;
        }
        if (command === "set_ai_credential") {
          secureCredentials.set(args.key, args.secret);
          return null;
        }
        throw new Error(`Unexpected native command: ${command}`);
      },
    },
  },
});
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => localSettings.get(key) ?? null,
    setItem: (key: string, value: string) => localSettings.set(key, value),
  },
});

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

let migrationFailed = false;
try {
  await initializeAiSettingsCredentials();
} catch {
  migrationFailed = true;
}

assert(migrationFailed, "unavailable secure storage should report migration failure");
assert(
  getAiCredentialStorageError("legacy-gemini-secret") !== null,
  "legacy credentials must be blocked from provider requests after migration fails"
);
assert(
  getAiCredentialStorageError("") === null,
  "keyless local AI should not be blocked by a credential migration failure"
);

secureStoreAvailable = true;
await saveAiSettings(loadAiSettings());
assert(
  secureCredentials.get("gemini-api-key") === "legacy-gemini-secret",
  "saving settings again should migrate the legacy credential to secure storage"
);
assert(
  !localSettings.get("noesis.ai.settings.v1")?.includes(
    "legacy-gemini-secret"
  ),
  "legacy credential values should be removed only after secure storage succeeds"
);
assert(
  getAiCredentialStorageError("legacy-gemini-secret") === null,
  "successfully migrated credentials should be usable"
);

console.log("✓ Secure AI credential migration and request gating tests passed!");
