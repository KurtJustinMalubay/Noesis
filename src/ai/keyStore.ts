import {
  getAiCredential,
  hasNativeCredentialStore,
  setAiCredential,
} from "../services/tauri/credentialIpc.ts";
import { toUserErrorMessage } from "../utils/errors.ts";

export type OpenAiCompatiblePresetId =
  | "openai"
  | "openrouter"
  | "groq"
  | "deepseek"
  | "ollama"
  | "lmstudio"
  | "foundry"
  | "custom";

export interface OpenAiCompatiblePreset {
  id: OpenAiCompatiblePresetId;
  label: string;
  kind: "cloud" | "local" | "custom";
  defaultBaseUrl: string;
  requiresApiKey: boolean;
  defaultContextWindowTokens: number;
  defaultMaxOutputTokens: number;
  placeholderFastModel: string;
  placeholderSynthesisModel: string;
  keyUrl?: string;
  hint?: string;
}

export const OPENAI_COMPATIBLE_PRESETS: readonly OpenAiCompatiblePreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    kind: "cloud",
    defaultBaseUrl: "https://api.openai.com/v1",
    requiresApiKey: true,
    defaultContextWindowTokens: 65536,
    defaultMaxOutputTokens: 4096,
    placeholderFastModel: "gpt-4o-mini",
    placeholderSynthesisModel: "gpt-4o",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "cloud",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    requiresApiKey: true,
    defaultContextWindowTokens: 65536,
    defaultMaxOutputTokens: 4096,
    placeholderFastModel: "openai/gpt-4o-mini",
    placeholderSynthesisModel: "anthropic/claude-3.5-sonnet",
    keyUrl: "https://openrouter.ai/keys",
  },
  {
    id: "groq",
    label: "Groq",
    kind: "cloud",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    requiresApiKey: true,
    defaultContextWindowTokens: 32768,
    defaultMaxOutputTokens: 4096,
    placeholderFastModel: "llama-3.1-8b-instant",
    placeholderSynthesisModel: "llama-3.3-70b-versatile",
    keyUrl: "https://console.groq.com/keys",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    kind: "cloud",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    requiresApiKey: true,
    defaultContextWindowTokens: 65536,
    defaultMaxOutputTokens: 4096,
    placeholderFastModel: "deepseek-chat",
    placeholderSynthesisModel: "deepseek-reasoner",
    keyUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "ollama",
    label: "Ollama (local)",
    kind: "local",
    defaultBaseUrl: "http://localhost:11434/v1",
    requiresApiKey: false,
    defaultContextWindowTokens: 4096,
    defaultMaxOutputTokens: 2048,
    placeholderFastModel: "llama3.2",
    placeholderSynthesisModel: "qwen2.5:14b",
  },
  {
    id: "lmstudio",
    label: "LM Studio (local)",
    kind: "local",
    defaultBaseUrl: "http://localhost:1234/v1",
    requiresApiKey: false,
    defaultContextWindowTokens: 4096,
    defaultMaxOutputTokens: 2048,
    placeholderFastModel: "local-model",
    placeholderSynthesisModel: "local-model",
  },
  {
    id: "foundry",
    label: "Foundry Local",
    kind: "local",
    defaultBaseUrl: "http://localhost:5272/v1",
    requiresApiKey: false,
    defaultContextWindowTokens: 4096,
    defaultMaxOutputTokens: 2048,
    placeholderFastModel: "phi-3.5-mini",
    placeholderSynthesisModel: "qwen2.5-7b",
    hint: "Run `foundry service status` to confirm your local service URL.",
  },
  {
    id: "custom",
    label: "Custom endpoint",
    kind: "custom",
    defaultBaseUrl: "",
    requiresApiKey: false,
    defaultContextWindowTokens: 16384,
    defaultMaxOutputTokens: 2048,
    placeholderFastModel: "model-id",
    placeholderSynthesisModel: "model-id",
    hint: "Enter any OpenAI-compatible base URL (e.g. LiteLLM, vLLM, Together, or self-hosted).",
  },
] as const;

export interface AiSettings {
  provider: AiProvider;
  apiKey: string;
  fastModel: string;
  synthesisModel: string;
  creativityPreset: "focused" | "balanced" | "exploratory";
  openAiPreset: OpenAiCompatiblePresetId;
  openAiApiKeys: Partial<Record<OpenAiCompatiblePresetId, string>>;
  openAiFastModel: string;
  openAiSynthesisModel: string;
  openCodeBaseUrl: string;
  openCodeModel: string;
  openCodeUsername: string;
  openCodePassword: string;
  localBaseUrl: string;
  localModel: string;
  localContextWindowTokens: number;
  localMaxOutputTokens: number;
  localTemperature: number;
  localTopP: number;
  lessonDepth: "quick" | "standard" | "detailed";
}

export type AiProvider = "gemini" | "openai-compatible" | "opencode";
export const LOCAL_CONTEXT_WINDOW_MIN = 1024;
export const LOCAL_CONTEXT_WINDOW_MAX = 131072;
export const LOCAL_OUTPUT_TOKENS_MIN = 128;
export const LOCAL_OUTPUT_TOKENS_MAX = 32768;

export const GEMINI_MODEL_OPTIONS = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite · ultra-light" },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash · deep synthesis" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen · recommended fast reasoning" },
  { id: "gemini-4-argon", label: "Gemini 4 Argon" },
  { id: "gemini-4-neon", label: "Gemini 4 Neon" },
  { id: "gemini-4-carbon", label: "Gemini 4 Carbon · reasoning" },
] as const;

export const APP_THEME_OPTIONS = [
  { id: "daylight", label: "Windows 11 daylight", mode: "light", swatches: ["#f7f6f2", "#ffffff", "#2b6f66"] },
  { id: "mica-dark", label: "Mica dark", mode: "dark", swatches: ["#1f2126", "#2a2c32", "#74b7ff"] },
  { id: "warm-paper", label: "Warm paper", mode: "light", swatches: ["#f4eee3", "#fffaf2", "#8a5a2d"] },
  { id: "nordic-frost", label: "Nordic frost", mode: "light", swatches: ["#ecf2f6", "#fbfdff", "#2f7298"] },
  { id: "sage-studio", label: "Sage studio", mode: "light", swatches: ["#edf2e8", "#fbfdf8", "#4a7344"] },
  { id: "midnight-dusk", label: "Midnight dusk", mode: "dark", swatches: ["#171522", "#211e30", "#ff7aab"] },
  { id: "tako", label: "Tako", mode: "dark", swatches: ["#201e2f", "#2b2840", "#f5b07f"] },
  { id: "nord-night", label: "Nord night", mode: "dark", swatches: ["#242a35", "#2f3643", "#8fcae0"] },
  { id: "catppuccin-mocha", label: "Catppuccin mocha", mode: "dark", swatches: ["#1e1e2f", "#2c2d42", "#cba6f7"] },
  { id: "tokyo-night", label: "Tokyo night", mode: "dark", swatches: ["#1a1b27", "#24283d", "#7ea6ff"] },
  { id: "amoled-obsidian", label: "AMOLED Obsidian", mode: "dark", swatches: ["#050506", "#141418", "#6cb2ff"] },
  { id: "strawberry-daiquiri", label: "Strawberry daiquiri", mode: "light", swatches: ["#fbf2f3", "#fffafb", "#bf2f57"] },
  { id: "lavender-mist", label: "Lavender mist", mode: "light", swatches: ["#f4f1fa", "#fcfbff", "#6a53b5"] },
  { id: "teal-turquoise", label: "Teal and turquoise", mode: "light", swatches: ["#eef7f6", "#fbfefe", "#0f7a6d"] },
  { id: "catppuccin-latte", label: "Catppuccin latte", mode: "light", swatches: ["#eff1f6", "#fbfcfe", "#4a63d8"] },
] as const;

export type AppTheme = (typeof APP_THEME_OPTIONS)[number]["id"];
export type AppearanceMode = "dark" | "light";
export type FontFamily =
  | "system"
  | "geometric"
  | "editorial"
  | "hyperlegible"
  | "monospace";
export const READING_SCALE_OPTIONS = [
  85, 90, 95, 100, 105, 110, 115, 120,
] as const;
export type ReadingScale = (typeof READING_SCALE_OPTIONS)[number];

const STORAGE_KEY = "noesis.ai.settings.v1";
const EMPTY_AI_CREDENTIALS: AiCredentialValues = {
  apiKey: "",
  openAiApiKeys: {},
  openCodePassword: "",
};

interface AiCredentialValues {
  apiKey: string;
  openAiApiKeys: Partial<Record<OpenAiCompatiblePresetId, string>>;
  openCodePassword: string;
}

let aiCredentials = { ...EMPTY_AI_CREDENTIALS };
let aiCredentialsInitialized = false;
let aiCredentialsSecurelyStored = false;
let aiCredentialsInitialization: Promise<void> | null = null;
let aiCredentialsInitializationError: string | null = null;
const PREFERENCES_STORAGE_KEY = "noesis.preferences.v1";
const REVIEW_COUNT_PREFIX = "noesis.review-count.";

const DEFAULT_SETTINGS: AiSettings = {
  provider: "gemini",
  apiKey: "",
  fastModel: "gemini-3.5-flash-lite",
  synthesisModel: "gemini-3.5-flash-lite",
  creativityPreset: "balanced",
  openAiPreset: "ollama",
  openAiApiKeys: {},
  openAiFastModel: "",
  openAiSynthesisModel: "",
  openCodeBaseUrl: "http://127.0.0.1:4096",
  openCodeModel: "",
  openCodeUsername: "opencode",
  openCodePassword: "",
  localBaseUrl: "http://localhost:11434/v1",
  localModel: "",
  localContextWindowTokens: 4096,
  localMaxOutputTokens: 2048,
  localTemperature: 0.4,
  localTopP: 0.9,
  lessonDepth: "quick",
};

export function getOpenAiPreset(
  presetId: OpenAiCompatiblePresetId | string | undefined
): OpenAiCompatiblePreset {
  return (
    OPENAI_COMPATIBLE_PRESETS.find((preset) => preset.id === presetId) ??
    OPENAI_COMPATIBLE_PRESETS[OPENAI_COMPATIBLE_PRESETS.length - 1]
  );
}

export function inferOpenAiPresetFromUrl(
  baseUrl: string
): OpenAiCompatiblePresetId {
  const normalized = baseUrl.trim().toLowerCase();
  if (!normalized) return "ollama";
  if (normalized.includes("api.openai.com")) return "openai";
  if (normalized.includes("openrouter.ai")) return "openrouter";
  if (normalized.includes("api.groq.com")) return "groq";
  if (normalized.includes("api.deepseek.com")) return "deepseek";
  if (normalized.includes(":11434")) return "ollama";
  if (normalized.includes(":1234")) return "lmstudio";
  if (normalized.includes(":5272")) return "foundry";
  return "custom";
}

export function getOpenAiApiKey(
  settings: Pick<AiSettings, "openAiPreset" | "openAiApiKeys">,
  presetId: OpenAiCompatiblePresetId = settings.openAiPreset
): string {
  return (settings.openAiApiKeys?.[presetId] ?? "").trim();
}

export const KOKORO_VOICE_OPTIONS = [
  { id: "af_heart", label: "Heart (US · warm female)" },
  { id: "af_bella", label: "Bella (US · clear female)" },
  { id: "af_nicole", label: "Nicole (US · soft female)" },
  { id: "af_sarah", label: "Sarah (US · natural female)" },
  { id: "af_sky", label: "Sky (US · bright female)" },
  { id: "am_adam", label: "Adam (US · deep male)" },
  { id: "am_michael", label: "Michael (US · balanced male)" },
  { id: "bf_emma", label: "Emma (UK · clear female)" },
  { id: "bf_isabella", label: "Isabella (UK · warm female)" },
  { id: "bm_george", label: "George (UK · classic male)" },
  { id: "bm_lewis", label: "Lewis (UK · crisp male)" },
] as const;

export type KokoroVoiceId = (typeof KOKORO_VOICE_OPTIONS)[number]["id"];

export const DASHBOARD_SECTION_IDS = [
  "stats",
  "continue_studying",
  "curriculum_maps",
  "study_spaces",
  "recent_quizzes",
  "ai_usage",
] as const;
export type DashboardSectionId = (typeof DASHBOARD_SECTION_IDS)[number];
export type DashboardSectionVisibility = Record<DashboardSectionId, boolean>;

export const DEFAULT_DASHBOARD_SECTIONS: DashboardSectionVisibility = {
  stats: true,
  continue_studying: true,
  curriculum_maps: true,
  study_spaces: true,
  recent_quizzes: true,
  ai_usage: true,
};

export function parseDashboardSections(
  value: unknown
): DashboardSectionVisibility {
  const record =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return Object.fromEntries(
    DASHBOARD_SECTION_IDS.map((id) => [
      id,
      typeof record[id] === "boolean"
        ? record[id]
        : DEFAULT_DASHBOARD_SECTIONS[id],
    ])
  ) as DashboardSectionVisibility;
}

export interface UserPreferences {
  theme: AppTheme;
  appearanceMode: AppearanceMode;
  lastDarkThemeId: AppTheme;
  lastLightThemeId: AppTheme;
  fontFamily: FontFamily;
  readingScale: ReadingScale;
  highContrastText: boolean;
  showCanvasDots: boolean;
  edgeRouting: "curved" | "orthogonal";
  nodeDensity: "comfortable" | "compact";
  masteryPassThreshold: 70 | 80 | 90;
  dailyReviewLimit: 10 | 20 | 40 | 0;
  showAppTutorial: boolean;
  guideStepIndex: number;
  guideCompleted: boolean;
  launchInFullscreen: boolean;
  reduceMotion: boolean;
  profileName: string;
  profileFocus: string;
  profileLearningLevel: string;
  profileAvatar: string;
  profilePromptSeen: boolean;
  quickSetupCompleted: boolean;
  privacyAcknowledged: boolean;
  termsAcceptedVersion: string | null;
  kokoroVoice: KokoroVoiceId;
  kokoroSpeed: number;
  webSpeechRate: number;
  webSpeechPitch: number;
  dashboardSections: DashboardSectionVisibility;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "daylight",
  appearanceMode: "light",
  lastDarkThemeId: "mica-dark",
  lastLightThemeId: "daylight",
  fontFamily: "system",
  readingScale: 100,
  highContrastText: false,
  showCanvasDots: true,
  edgeRouting: "curved",
  nodeDensity: "comfortable",
  masteryPassThreshold: 80,
  dailyReviewLimit: 20,
  showAppTutorial: false,
  guideStepIndex: 0,
  guideCompleted: false,
  launchInFullscreen: true,
  reduceMotion: false,
  profileName: "",
  profileFocus: "",
  profileLearningLevel: "",
  profileAvatar: "",
  profilePromptSeen: false,
  quickSetupCompleted: false,
  privacyAcknowledged: false,
  termsAcceptedVersion: null,
  kokoroVoice: "af_heart",
  kokoroSpeed: 1,
  webSpeechRate: 1,
  webSpeechPitch: 1,
  dashboardSections: DEFAULT_DASHBOARD_SECTIONS,
};

const DARK_THEMES = APP_THEME_OPTIONS.filter(({ mode }) => mode === "dark").map(
  ({ id }) => id
);
const LIGHT_THEMES = APP_THEME_OPTIONS.filter(({ mode }) => mode === "light").map(
  ({ id }) => id
);

function loadModelPreference(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const model = value.trim();
  return model.startsWith("gemini-2.5-") ? fallback : model;
}

function boundedInteger(
  value: unknown,
  minimum: number,
  maximum: number,
  fallback: number
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.floor(value)));
}

function boundedNumber(
  value: unknown,
  minimum: number,
  maximum: number,
  fallback: number
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, value));
}

function getLocalDateKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

function sanitizeOpenAiApiKeys(
  raw: unknown
): Partial<Record<OpenAiCompatiblePresetId, string>> {
  if (!raw || typeof raw !== "object") return {};
  const result: Partial<Record<OpenAiCompatiblePresetId, string>> = {};
  const record = raw as Record<string, unknown>;
  for (const preset of OPENAI_COMPATIBLE_PRESETS) {
    const value = record[preset.id];
    if (typeof value === "string" && value.trim()) {
      result[preset.id] = value.trim();
    }
  }
  return result;
}

export function loadAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_SETTINGS,
        ...(aiCredentialsInitialized ? aiCredentials : EMPTY_AI_CREDENTIALS),
      };
    }
    const parsed = JSON.parse(raw) as Omit<Partial<AiSettings>, "lessonDepth"> & {
      lessonDepth?: string;
    };
    const localBaseUrl =
      typeof parsed.localBaseUrl === "string" && parsed.localBaseUrl.trim()
        ? parsed.localBaseUrl.trim()
        : DEFAULT_SETTINGS.localBaseUrl;
    const legacyLocalModel =
      typeof parsed.localModel === "string" ? parsed.localModel.trim() : "";
    const openAiFastModel =
      typeof parsed.openAiFastModel === "string" && parsed.openAiFastModel.trim()
        ? parsed.openAiFastModel.trim()
        : legacyLocalModel;
    const openAiSynthesisModel =
      typeof parsed.openAiSynthesisModel === "string" &&
      parsed.openAiSynthesisModel.trim()
        ? parsed.openAiSynthesisModel.trim()
        : openAiFastModel || legacyLocalModel;
    const openCodeBaseUrl =
      typeof parsed.openCodeBaseUrl === "string" &&
      parsed.openCodeBaseUrl.trim()
        ? parsed.openCodeBaseUrl.trim()
        : DEFAULT_SETTINGS.openCodeBaseUrl;
    const openCodeModel =
      typeof parsed.openCodeModel === "string"
        ? parsed.openCodeModel.trim().slice(0, 240)
        : DEFAULT_SETTINGS.openCodeModel;
    const openCodeUsername =
      typeof parsed.openCodeUsername === "string" &&
      parsed.openCodeUsername.trim()
        ? parsed.openCodeUsername.trim()
        : DEFAULT_SETTINGS.openCodeUsername;
    const storedCredentials = aiCredentialsInitialized
      ? aiCredentials
      : {
          apiKey:
            typeof parsed.apiKey === "string" ? parsed.apiKey : "",
          openAiApiKeys: sanitizeOpenAiApiKeys(parsed.openAiApiKeys),
          openCodePassword:
            typeof parsed.openCodePassword === "string"
              ? parsed.openCodePassword
              : "",
        };
    const hasValidPreset = OPENAI_COMPATIBLE_PRESETS.some(
      (preset) => preset.id === parsed.openAiPreset
    );
    const openAiPreset: OpenAiCompatiblePresetId = hasValidPreset
      ? (parsed.openAiPreset as OpenAiCompatiblePresetId)
      : inferOpenAiPresetFromUrl(localBaseUrl);
    return {
      provider:
        parsed.provider === "openai-compatible" || parsed.provider === "opencode"
          ? parsed.provider
          : "gemini",
      apiKey: storedCredentials.apiKey,
      fastModel: loadModelPreference(
        parsed.fastModel,
        DEFAULT_SETTINGS.fastModel
      ),
      synthesisModel: loadModelPreference(
        parsed.synthesisModel,
        DEFAULT_SETTINGS.synthesisModel
      ),
      creativityPreset:
        parsed.creativityPreset === "focused" ||
        parsed.creativityPreset === "exploratory"
          ? parsed.creativityPreset
          : "balanced",
      openAiPreset,
      openAiApiKeys: storedCredentials.openAiApiKeys,
      openAiFastModel,
      openAiSynthesisModel,
      openCodeBaseUrl,
      openCodeModel,
      openCodeUsername,
      openCodePassword: storedCredentials.openCodePassword,
      localBaseUrl,
      localModel: openAiFastModel || legacyLocalModel,
      localContextWindowTokens: boundedInteger(
        parsed.localContextWindowTokens,
        LOCAL_CONTEXT_WINDOW_MIN,
        LOCAL_CONTEXT_WINDOW_MAX,
        DEFAULT_SETTINGS.localContextWindowTokens
      ),
      localMaxOutputTokens: boundedInteger(
        parsed.localMaxOutputTokens,
        LOCAL_OUTPUT_TOKENS_MIN,
        LOCAL_OUTPUT_TOKENS_MAX,
        DEFAULT_SETTINGS.localMaxOutputTokens
      ),
      localTemperature: boundedNumber(
        parsed.localTemperature,
        0,
        2,
        DEFAULT_SETTINGS.localTemperature
      ),
      localTopP: boundedNumber(
        parsed.localTopP,
        0,
        1,
        DEFAULT_SETTINGS.localTopP
      ),
      lessonDepth:
        parsed.lessonDepth === "concise" ||
        parsed.lessonDepth === "quick"
          ? "quick"
          : parsed.lessonDepth === "comprehensive" ||
              parsed.lessonDepth === "detailed"
            ? "detailed"
            : "standard",
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function getCredentialPairs(
  credentials: AiCredentialValues
): Array<[string, string]> {
  return [
    ["gemini-api-key", credentials.apiKey],
    ...OPENAI_COMPATIBLE_PRESETS.map(
      (preset): [string, string] => [
        `openai-api-key-${preset.id}`,
        credentials.openAiApiKeys[preset.id] ?? "",
      ]
    ),
    ["opencode-password", credentials.openCodePassword],
  ];
}

function getCredentialValues(
  settings: Pick<AiSettings, "apiKey" | "openAiApiKeys" | "openCodePassword">
): AiCredentialValues {
  return {
    apiKey: settings.apiKey.trim(),
    openAiApiKeys: sanitizeOpenAiApiKeys(settings.openAiApiKeys),
    openCodePassword: settings.openCodePassword,
  };
}

export function getAiCredentialStorageError(
  credential?: string
): string | null {
  if (!credential || !hasNativeCredentialStore() || aiCredentialsSecurelyStored) {
    return null;
  }
  const isKnownLegacyCredential =
    aiCredentials.apiKey === credential ||
    aiCredentials.openCodePassword === credential ||
    Object.values(aiCredentials.openAiApiKeys).some(
      (savedCredential) => savedCredential === credential
    );
  if (
    !aiCredentialsInitialized ||
    aiCredentialsInitializationError ||
    isKnownLegacyCredential
  ) {
    const detail = aiCredentialsInitializationError
      ? ` Secure storage reported: ${aiCredentialsInitializationError}`
      : "";
    return `Saved AI credentials are not yet protected.${detail} Save AI settings again before using them.`;
  }
  return null;
}

function removeLegacyCredentialsFromStorage(): void {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  delete parsed.apiKey;
  delete parsed.openAiApiKeys;
  delete parsed.openCodePassword;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
}

export function initializeAiSettingsCredentials(): Promise<void> {
  if (aiCredentialsInitialization) return aiCredentialsInitialization;
  aiCredentialsInitialization = initializeAiSettingsCredentialsOnce().catch(
    (error: unknown) => {
      aiCredentialsInitializationError = toUserErrorMessage(
        error,
        "Secure AI credential storage could not be initialized."
      );
      aiCredentialsInitialization = null;
      throw error;
    }
  );
  return aiCredentialsInitialization;
}

async function initializeAiSettingsCredentialsOnce(): Promise<void> {
  const raw = localStorage.getItem(STORAGE_KEY);
  let legacy: AiCredentialValues = { ...EMPTY_AI_CREDENTIALS };
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      legacy = {
        apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey.trim() : "",
        openAiApiKeys: sanitizeOpenAiApiKeys(parsed.openAiApiKeys),
        openCodePassword:
          typeof parsed.openCodePassword === "string"
            ? parsed.openCodePassword
            : "",
      };
    } catch {
      aiCredentialsInitialized = true;
      aiCredentials = { ...EMPTY_AI_CREDENTIALS };
      return;
    }
  }

  if (!hasNativeCredentialStore()) {
    aiCredentials = legacy;
    aiCredentialsInitialized = true;
    return;
  }

  const pairs = getCredentialPairs(legacy);
  const loaded = new Map<string, string>();
  try {
    for (const [key] of pairs) {
      const saved = await getAiCredential(key);
      if (saved !== null) loaded.set(key, saved);
    }

    for (const [key, oldValue] of pairs) {
      if (loaded.has(key) || !oldValue) continue;
      await setAiCredential(key, oldValue);
    }

    const verified: Array<[string, string]> = [];
    for (const [key, oldValue] of pairs) {
      const expected = loaded.get(key) ?? oldValue;
      const saved = await getAiCredential(key);
      if (saved !== expected && (saved || expected)) {
        throw new Error(
          "A saved AI credential could not be verified after migration."
        );
      }
      verified.push([key, saved ?? ""]);
    }

    const verifiedMap = new Map(verified);
    aiCredentials = {
      apiKey: verifiedMap.get("gemini-api-key") ?? "",
      openAiApiKeys: Object.fromEntries(
        OPENAI_COMPATIBLE_PRESETS.flatMap((preset) => {
          const value =
            verifiedMap.get(`openai-api-key-${preset.id}`) ?? "";
          return value ? [[preset.id, value]] : [];
        })
      ),
      openCodePassword: verifiedMap.get("opencode-password") ?? "",
    };
    aiCredentialsInitialized = true;
    aiCredentialsSecurelyStored = true;
    aiCredentialsInitializationError = null;
    removeLegacyCredentialsFromStorage();
  } catch (error) {
    const loadedMap = new Map(loaded);
    aiCredentials = {
      apiKey: loadedMap.get("gemini-api-key") ?? legacy.apiKey,
      openAiApiKeys: Object.fromEntries(
        OPENAI_COMPATIBLE_PRESETS.flatMap((preset) => {
          const value =
            loadedMap.get(`openai-api-key-${preset.id}`) ??
            legacy.openAiApiKeys[preset.id] ??
            "";
          return value ? [[preset.id, value]] : [];
        })
      ),
      openCodePassword:
        loadedMap.get("opencode-password") ?? legacy.openCodePassword,
    };
    aiCredentialsInitialized = true;
    aiCredentialsSecurelyStored = false;
    throw error;
  }
}

export async function saveAiSettings(settings: AiSettings): Promise<void> {
  const nextCredentials = getCredentialValues(settings);
  const previousCredentials = aiCredentialsInitialized
    ? aiCredentials
    : getCredentialValues(loadAiSettings());
  const updates = getCredentialPairs(nextCredentials);
  const changed: Array<[string, string]> = [];
  const securelyStoredCredentials = new Set<string>();
  const credentialsWereSecurelyStored = aiCredentialsSecurelyStored;

  if (hasNativeCredentialStore()) {
    try {
      const previousPairs = new Map(getCredentialPairs(previousCredentials));
      for (const [key, secret] of updates) {
        const previousSecret = previousPairs.get(key) ?? "";
        if (previousSecret === secret) {
          if (!secret || credentialsWereSecurelyStored) continue;
          try {
            await setAiCredential(key, secret);
            changed.push([key, previousSecret]);
            securelyStoredCredentials.add(key);
          } catch (error) {
            aiCredentialsInitializationError = toUserErrorMessage(
              error,
              "Secure AI credential storage could not be initialized."
            );
            continue;
          }
          continue;
        }
        if (!secret && !previousSecret) continue;
        await setAiCredential(key, secret);
        changed.push([key, previousSecret]);
        if (secret) securelyStoredCredentials.add(key);
      }
    } catch (error) {
      const rollbackErrors: string[] = [];
      for (const [key, previousSecret] of changed.reverse()) {
        try {
          await setAiCredential(key, previousSecret);
        } catch (rollbackError) {
          rollbackErrors.push(
            rollbackError instanceof Error
              ? rollbackError.message
              : String(rollbackError)
          );
        }
      }
      if (rollbackErrors.length > 0) {
        throw new Error(
          `Could not save AI credentials, and restoring the previous credentials also failed: ${rollbackErrors.join("; ")}`
        );
      }
      throw error;
    }
  }

  const nextCredentialsAreSecurelyStored =
    hasNativeCredentialStore() &&
    updates.every(
      ([key, secret]) =>
        !secret ||
        credentialsWereSecurelyStored ||
        securelyStoredCredentials.has(key)
    );

  const openAiFastModel =
    settings.openAiFastModel.trim() || settings.localModel.trim();
  const openAiSynthesisModel =
    settings.openAiSynthesisModel.trim() || openAiFastModel;
  const persistedSettings = JSON.stringify({
      provider: settings.provider,
      fastModel: settings.fastModel.trim() || DEFAULT_SETTINGS.fastModel,
      synthesisModel:
        settings.synthesisModel.trim() || DEFAULT_SETTINGS.synthesisModel,
      creativityPreset: settings.creativityPreset,
      openAiPreset: settings.openAiPreset,
      openAiFastModel,
      openAiSynthesisModel,
      openCodeBaseUrl:
        settings.openCodeBaseUrl.trim() || DEFAULT_SETTINGS.openCodeBaseUrl,
      openCodeModel: settings.openCodeModel.trim().slice(0, 240),
      openCodeUsername:
        settings.openCodeUsername.trim() || DEFAULT_SETTINGS.openCodeUsername,
      localBaseUrl:
        settings.localBaseUrl.trim() || DEFAULT_SETTINGS.localBaseUrl,
      localModel: openAiFastModel,
      localContextWindowTokens: boundedInteger(
        settings.localContextWindowTokens,
        LOCAL_CONTEXT_WINDOW_MIN,
        LOCAL_CONTEXT_WINDOW_MAX,
        DEFAULT_SETTINGS.localContextWindowTokens
      ),
      localMaxOutputTokens: boundedInteger(
        settings.localMaxOutputTokens,
        LOCAL_OUTPUT_TOKENS_MIN,
        LOCAL_OUTPUT_TOKENS_MAX,
        DEFAULT_SETTINGS.localMaxOutputTokens
      ),
      localTemperature: boundedNumber(
        settings.localTemperature,
        0,
        2,
        DEFAULT_SETTINGS.localTemperature
      ),
      localTopP: boundedNumber(
        settings.localTopP,
        0,
        1,
        DEFAULT_SETTINGS.localTopP
      ),
      lessonDepth: settings.lessonDepth,
      ...(hasNativeCredentialStore() && !nextCredentialsAreSecurelyStored
        ? {
            apiKey: nextCredentials.apiKey,
            openAiApiKeys: nextCredentials.openAiApiKeys,
            openCodePassword: nextCredentials.openCodePassword,
          }
        : {}),
    });
  try {
    localStorage.setItem(STORAGE_KEY, persistedSettings);
  } catch (error) {
    if (hasNativeCredentialStore()) {
      const rollbackErrors: string[] = [];
      for (const [key, previousSecret] of changed.reverse()) {
        try {
          await setAiCredential(key, previousSecret);
        } catch (rollbackError) {
          rollbackErrors.push(
            rollbackError instanceof Error
              ? rollbackError.message
              : String(rollbackError)
          );
        }
      }
      if (rollbackErrors.length > 0) {
        throw new Error(
          `Settings could not be saved, and restoring the previous credentials also failed: ${rollbackErrors.join("; ")}`
        );
      }
    }
    throw error;
  }
  aiCredentials = nextCredentials;
  aiCredentialsInitialized = true;
  aiCredentialsSecurelyStored = nextCredentialsAreSecurelyStored;
  if (aiCredentialsSecurelyStored) {
    aiCredentialsInitializationError = null;
  }
}

export function loadUserPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Omit<
      Partial<UserPreferences>,
      "readingScale"
    > & { readingScale?: unknown };
    const savedTheme = APP_THEME_OPTIONS.find(
      (option) => option.id === parsed.theme
    );
    const appearanceMode: AppearanceMode =
      parsed.appearanceMode === "dark" || parsed.appearanceMode === "light"
        ? parsed.appearanceMode
        : savedTheme?.mode === "dark"
          ? "dark"
          : "light";
    const lastDarkThemeId =
      DARK_THEMES.find((item) => item === parsed.lastDarkThemeId) ??
      (savedTheme?.mode === "dark"
        ? savedTheme.id
        : DEFAULT_PREFERENCES.lastDarkThemeId);
    const lastLightThemeId =
      LIGHT_THEMES.find((item) => item === parsed.lastLightThemeId) ??
      (savedTheme?.mode === "light"
        ? savedTheme.id
        : DEFAULT_PREFERENCES.lastLightThemeId);
    const theme =
      savedTheme?.mode === appearanceMode
        ? savedTheme.id
        : appearanceMode === "dark"
          ? lastDarkThemeId
          : lastLightThemeId;
    const readingScale =
      READING_SCALE_OPTIONS.find((scale) => scale === parsed.readingScale) ??
      (parsed.readingScale === "compact"
        ? 95
        : parsed.readingScale === "comfortable"
          ? 110
          : 100);
    return {
      theme,
      appearanceMode,
      lastDarkThemeId,
      lastLightThemeId,
      fontFamily:
        parsed.fontFamily === "geometric" ||
        parsed.fontFamily === "editorial" ||
        parsed.fontFamily === "hyperlegible" ||
        parsed.fontFamily === "monospace"
          ? parsed.fontFamily
          : "system",
      readingScale,
      highContrastText:
        typeof parsed.highContrastText === "boolean"
          ? parsed.highContrastText
          : DEFAULT_PREFERENCES.highContrastText,
      showCanvasDots:
        typeof parsed.showCanvasDots === "boolean"
          ? parsed.showCanvasDots
          : DEFAULT_PREFERENCES.showCanvasDots,
      edgeRouting:
        parsed.edgeRouting === "orthogonal" ? "orthogonal" : "curved",
      nodeDensity: parsed.nodeDensity === "compact" ? "compact" : "comfortable",
      masteryPassThreshold:
        parsed.masteryPassThreshold === 70 ||
        parsed.masteryPassThreshold === 90
          ? parsed.masteryPassThreshold
          : 80,
      dailyReviewLimit:
        parsed.dailyReviewLimit === 10 ||
        parsed.dailyReviewLimit === 40 ||
        parsed.dailyReviewLimit === 0
          ? parsed.dailyReviewLimit
          : 20,
      showAppTutorial:
        typeof parsed.showAppTutorial === "boolean"
          ? parsed.showAppTutorial
          : DEFAULT_PREFERENCES.showAppTutorial,
      guideStepIndex: boundedInteger(
        parsed.guideStepIndex,
        0,
        99,
        DEFAULT_PREFERENCES.guideStepIndex
      ),
      guideCompleted:
        typeof parsed.guideCompleted === "boolean"
          ? parsed.guideCompleted
          : DEFAULT_PREFERENCES.guideCompleted,
      launchInFullscreen:
        typeof parsed.launchInFullscreen === "boolean"
          ? parsed.launchInFullscreen
          : DEFAULT_PREFERENCES.launchInFullscreen,
      reduceMotion:
        typeof parsed.reduceMotion === "boolean"
          ? parsed.reduceMotion
          : DEFAULT_PREFERENCES.reduceMotion,
      profileName:
        typeof parsed.profileName === "string"
          ? parsed.profileName.slice(0, 80)
          : DEFAULT_PREFERENCES.profileName,
      profileFocus:
        typeof parsed.profileFocus === "string"
          ? parsed.profileFocus.slice(0, 120)
          : DEFAULT_PREFERENCES.profileFocus,
      profileLearningLevel:
        typeof parsed.profileLearningLevel === "string"
          ? parsed.profileLearningLevel.slice(0, 80)
          : DEFAULT_PREFERENCES.profileLearningLevel,
      profileAvatar:
        typeof parsed.profileAvatar === "string" &&
        parsed.profileAvatar.startsWith("data:image/") &&
        parsed.profileAvatar.length <= 200_000
          ? parsed.profileAvatar
          : DEFAULT_PREFERENCES.profileAvatar,
      profilePromptSeen:
        typeof parsed.profilePromptSeen === "boolean"
          ? parsed.profilePromptSeen
          : DEFAULT_PREFERENCES.profilePromptSeen,
      quickSetupCompleted:
        typeof parsed.quickSetupCompleted === "boolean"
          ? parsed.quickSetupCompleted
          : Boolean(
              parsed.profilePromptSeen ||
                (typeof parsed.profileName === "string" &&
                  parsed.profileName.trim())
            ),
      privacyAcknowledged:
        typeof parsed.privacyAcknowledged === "boolean"
          ? parsed.privacyAcknowledged
          : DEFAULT_PREFERENCES.privacyAcknowledged,
      termsAcceptedVersion:
        typeof parsed.termsAcceptedVersion === "string"
          ? parsed.termsAcceptedVersion.slice(0, 40)
          : DEFAULT_PREFERENCES.termsAcceptedVersion,
      kokoroVoice: KOKORO_VOICE_OPTIONS.some(
        (voice) => voice.id === parsed.kokoroVoice
      )
        ? (parsed.kokoroVoice as KokoroVoiceId)
        : DEFAULT_PREFERENCES.kokoroVoice,
      kokoroSpeed: boundedNumber(
        parsed.kokoroSpeed,
        0.6,
        1.6,
        DEFAULT_PREFERENCES.kokoroSpeed
      ),
      webSpeechRate: boundedNumber(
        parsed.webSpeechRate,
        0.6,
        1.6,
        DEFAULT_PREFERENCES.webSpeechRate
      ),
      webSpeechPitch: boundedNumber(
        parsed.webSpeechPitch,
        0.6,
        1.5,
        DEFAULT_PREFERENCES.webSpeechPitch
      ),
      dashboardSections: parseDashboardSections(parsed.dashboardSections),
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function saveUserPreferences(preferences: UserPreferences): void {
  localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
}

export interface WeeklyConsistencyDay {
  label: string;
  dateKey: string;
  count: number;
  status: "completed" | "missed" | "today_pending" | "future";
}

const WEEKDAY_SHORT_LABELS = ["M", "T", "W", "T", "F", "S", "S"] as const;

export function getWeeklyReviewConsistency(
  now: Date = new Date()
): WeeklyConsistencyDay[] {
  const mondayOffset = (now.getDay() + 6) % 7;
  return WEEKDAY_SHORT_LABELS.map((label, index) => {
    const targetDate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - mondayOffset + index
    );
    const dateKey = getLocalDateKey(targetDate);
    const rawCount = Number(
      localStorage.getItem(`${REVIEW_COUNT_PREFIX}${dateKey}`) ?? 0
    );
    const count =
      Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
    const status: WeeklyConsistencyDay["status"] =
      index > mondayOffset
        ? "future"
        : count > 0
          ? "completed"
          : index === mondayOffset
            ? "today_pending"
            : "missed";
    return { label, dateKey, count, status };
  });
}

export function getReviewsCompletedToday(): number {
  const date = getLocalDateKey();
  const count = Number(
    localStorage.getItem(`${REVIEW_COUNT_PREFIX}${date}`) ?? 0
  );
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

export function recordCompletedReview(): number {
  const date = getLocalDateKey();
  const key = `${REVIEW_COUNT_PREFIX}${date}`;
  const count = getReviewsCompletedToday() + 1;
  localStorage.setItem(key, String(count));
  return count;
}

export function hasConfiguredApiKey(): boolean {
  const settings = loadAiSettings();
  if (settings.provider === "opencode") {
    return Boolean(settings.openCodeBaseUrl.trim());
  }
  if (settings.provider === "openai-compatible") {
    const hasModel = Boolean(
      settings.openAiFastModel.trim() ||
        settings.openAiSynthesisModel.trim() ||
        settings.localModel.trim()
    );
    const hasBaseUrl = Boolean(settings.localBaseUrl.trim());
    if (!hasModel || !hasBaseUrl) return false;
    const preset = getOpenAiPreset(settings.openAiPreset);
    return preset.requiresApiKey
      ? getOpenAiApiKey(settings).length > 0
      : true;
  }
  return settings.apiKey.trim().length > 10;
}