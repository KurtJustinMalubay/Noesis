import {
  getAiCredentialStorageError,
  initializeAiSettingsCredentials,
  loadAiSettings,
  saveAiSettings,
} from "../src/ai/keyStore.ts";

const localSettings = new Map<string, string>();
let credentialWrites = 0;

Object.defineProperty(globalThis, "isTauri", {
  configurable: true,
  value: true,
});
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    __TAURI_INTERNALS__: {
      invoke: async (command: string): Promise<null> => {
        if (command === "get_ai_credential") {
          throw new Error("Android Keystore is temporarily unavailable");
        }
        if (command === "set_ai_credential") {
          credentialWrites += 1;
          throw new Error("Android Keystore is temporarily unavailable");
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

localSettings.set(
  "noesis.ai.settings.v1",
  JSON.stringify({ provider: "gemini", apiKey: "legacy-gemini-secret" })
);

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

let initializationFailed = false;
try {
  await initializeAiSettingsCredentials();
} catch {
  initializationFailed = true;
}

assert(initializationFailed, "unavailable Android credential storage is reported");
await saveAiSettings({
  ...loadAiSettings(),
  provider: "openai-compatible",
});

const persisted = localSettings.get("noesis.ai.settings.v1");
assert(
  persisted !== undefined &&
    JSON.parse(persisted).provider === "openai-compatible",
  "a provider can be saved without configuring credentials first"
);
assert(
  persisted !== undefined &&
    JSON.parse(persisted).apiKey === "legacy-gemini-secret",
  "an unverified legacy credential is preserved until secure migration succeeds"
);
assert(
  credentialWrites === 1,
  "a failed migration attempt for an unchanged credential does not block provider saving"
);
assert(
  getAiCredentialStorageError(loadAiSettings().apiKey) !== null,
  "unverified legacy credentials remain marked as unprotected"
);

console.log("✓ AI provider selection survives unavailable secure storage!");
