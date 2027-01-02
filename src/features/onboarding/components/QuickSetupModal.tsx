import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Moon,
  Sun,
  UserRound,
} from "lucide-react";
import {
  APP_THEME_OPTIONS,
  OPENAI_COMPATIBLE_PRESETS,
  getOpenAiApiKey,
  getOpenAiPreset,
  loadAiSettings,
  saveAiSettings,
  type AiSettings,
  type AppTheme,
  type OpenAiCompatiblePresetId,
  type UserPreferences,
} from "../../../ai/keyStore";
import { isBrowserDevPreview } from "../../../db/client";
import {
  getUserProgress,
  setDailyGoal,
} from "../../../db/repositories/gamificationRepo";
import { emitGamificationUpdate } from "../../../hooks/useGamification";
import { Button } from "../../../shared/ui/Button";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { useNoesisStore } from "../../../store/useNoesisStore";
import { settingsDropdownClass } from "../../settings/components/settings/SettingsPrimitives";
import { toUserErrorMessage } from "../../../utils/errors";
import { processProfileAvatarFile } from "../../../utils/profileAvatar";

type SetupStep = 0 | 1;
type QuickAiChoice = "gemini" | "openai-compatible" | "ollama" | "opencode";

const DAILY_GOAL_OPTIONS = [
  { value: 20, label: "Casual", xp: "20 XP" },
  { value: 50, label: "Regular", xp: "50 XP" },
  { value: 100, label: "Intense", xp: "100 XP" },
] as const;

const AI_PROVIDER_CHOICES: ReadonlyArray<{
  id: QuickAiChoice;
  label: string;
  hint: string;
}> = [
  { id: "gemini", label: "Gemini", hint: "Google AI" },
  { id: "openai-compatible", label: "OpenAI-compatible", hint: "Cloud or custom" },
  { id: "ollama", label: "Local Ollama", hint: "On device" },
  { id: "opencode", label: "OpenCode", hint: "Local server" },
];

const NON_OLLAMA_PRESETS = OPENAI_COMPATIBLE_PRESETS.filter(
  (preset) => preset.id !== "ollama"
);

const fieldClass =
  "mt-1.5 min-h-11 w-full rounded-control border border-hairline bg-well px-3 py-2.5 text-[14px] text-ink-1 outline-none placeholder:text-ink-3 focus:border-[var(--color-accent)]";

function getQuickAiChoice(settings: AiSettings): QuickAiChoice {
  if (settings.provider === "gemini") return "gemini";
  if (settings.provider === "opencode") return "opencode";
  if (settings.openAiPreset === "ollama") return "ollama";
  return "openai-compatible";
}

function getCredentialForSettings(settings: AiSettings): string {
  if (settings.provider === "gemini") return settings.apiKey;
  if (settings.provider === "openai-compatible") {
    return getOpenAiApiKey(settings);
  }
  return settings.openCodePassword;
}

function setCredentialForSettings(
  settings: AiSettings,
  credential: string
): AiSettings {
  if (settings.provider === "gemini") return { ...settings, apiKey: credential };
  if (settings.provider === "openai-compatible") {
    return {
      ...settings,
      openAiApiKeys: {
        ...settings.openAiApiKeys,
        [settings.openAiPreset]: credential,
      },
    };
  }
  return { ...settings, openCodePassword: credential };
}

function getCredentialLabel(settings: AiSettings): string {
  if (settings.provider === "gemini") return "Gemini API key";
  if (settings.provider === "opencode") return "OpenCode server password";
  return `${getOpenAiPreset(settings.openAiPreset).label} API key`;
}

export interface QuickSetupModalProps {
  isRequired: boolean;
  onClose: () => void;
  onComplete: () => void;
  onToast: (message: string) => void;
}

export function QuickSetupModal({
  isRequired,
  onClose,
  onComplete,
  onToast,
}: QuickSetupModalProps) {
  const store = useNoesisStore();
  const dialogRef = useRef<HTMLFormElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isRequiredRef = useRef(isRequired);
  isRequiredRef.current = isRequired;
  const initialTheme = useRef({
    theme: store.preferences.theme,
  });
  const didComplete = useRef(false);
  const [step, setStep] = useState<SetupStep>(0);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(isSaving);
  isSavingRef.current = isSaving;
  const [name, setName] = useState(store.preferences.profileName);
  const [focus, setFocus] = useState(store.preferences.profileFocus);
  const [learningLevel, setLearningLevel] = useState(
    store.preferences.profileLearningLevel
  );
  const [avatar, setAvatar] = useState(store.preferences.profileAvatar);
  const [dailyGoal, setDailyGoalState] = useState<number>(50);
  const [aiSettings, setAiSettings] = useState<AiSettings>(loadAiSettings);
  const lastNonOllamaPreset = useRef<OpenAiCompatiblePresetId>(
    aiSettings.openAiPreset === "ollama" ? "openai" : aiSettings.openAiPreset
  );
  const [credential, setCredential] = useState(() =>
    getCredentialForSettings(loadAiSettings())
  );
  const [isCredentialVisible, setIsCredentialVisible] = useState(false);
  const [appearanceMode, setAppearanceMode] = useState(
    store.preferences.appearanceMode
  );
  const [theme, setTheme] = useState<AppTheme>(store.preferences.theme);

  const aiChoice = getQuickAiChoice(aiSettings);
  const currentPreset =
    aiSettings.provider === "openai-compatible"
      ? getOpenAiPreset(aiSettings.openAiPreset)
      : null;
  const credentialRequired =
    aiSettings.provider === "gemini" ||
    aiSettings.provider === "opencode" ||
    currentPreset?.requiresApiKey === true;
  const showCredentialField =
    aiSettings.provider === "gemini" ||
    aiSettings.provider === "opencode" ||
    (aiSettings.provider === "openai-compatible" &&
      currentPreset?.id !== "ollama" &&
      currentPreset?.requiresApiKey !== false);
  const showBaseUrlField =
    aiChoice === "ollama" ||
    aiChoice === "opencode" ||
    (aiChoice === "openai-compatible" && currentPreset?.kind !== "cloud");
  const credentialLabel = getCredentialLabel(aiSettings);
  const themeOptions = APP_THEME_OPTIONS.filter(
    (option) => option.mode === appearanceMode
  );

  useEffect(() => {
    if (isBrowserDevPreview()) return;
    let cancelled = false;
    void getUserProgress()
      .then((progress) => {
        if (!cancelled && progress.dailyGoal) {
          setDailyGoalState(progress.dailyGoal);
        }
      })
      .catch(() => {
        // Keep default 50 XP goal if progress cannot be loaded yet
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    const appShell = document.querySelector(".app-shell");
    appShell?.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(
    () => () => {
      if (didComplete.current) return;
      document.documentElement.setAttribute(
        "data-theme",
        initialTheme.current.theme
      );
      const appShell = document.querySelector(".app-shell");
      appShell?.setAttribute("data-theme", initialTheme.current.theme);
    },
    []
  );

  const buildUpdatedPreferences = (
    current: UserPreferences,
    markComplete: boolean
  ): UserPreferences => ({
    ...current,
    profileName: name.trim(),
    profileFocus: focus.trim(),
    profileLearningLevel: learningLevel.trim().slice(0, 80),
    profileAvatar: avatar,
    appearanceMode,
    theme,
    lastDarkThemeId:
      appearanceMode === "dark" ? theme : current.lastDarkThemeId,
    lastLightThemeId:
      appearanceMode === "light" ? theme : current.lastLightThemeId,
    ...(markComplete
      ? {
          profilePromptSeen: true,
          quickSetupCompleted: true,
        }
      : {}),
  });

  const handleSelectAiChoice = (choice: QuickAiChoice) => {
    setIsCredentialVisible(false);
    const committed = setCredentialForSettings(aiSettings, credential);
    let next: AiSettings;
    if (choice === "gemini") {
      next = { ...committed, provider: "gemini" };
    } else if (choice === "opencode") {
      next = { ...committed, provider: "opencode" };
    } else if (choice === "ollama") {
      const ollamaPreset = getOpenAiPreset("ollama");
      next = {
        ...committed,
        provider: "openai-compatible",
        openAiPreset: "ollama",
        localBaseUrl:
          committed.openAiPreset === "ollama" && committed.localBaseUrl.trim()
            ? committed.localBaseUrl
            : ollamaPreset.defaultBaseUrl,
        localContextWindowTokens: ollamaPreset.defaultContextWindowTokens,
        localMaxOutputTokens: ollamaPreset.defaultMaxOutputTokens,
      };
    } else {
      const presetId = lastNonOllamaPreset.current;
      const preset = getOpenAiPreset(presetId);
      next = {
        ...committed,
        provider: "openai-compatible",
        openAiPreset: presetId,
        localBaseUrl: preset.defaultBaseUrl || committed.localBaseUrl,
        localContextWindowTokens: preset.defaultContextWindowTokens,
        localMaxOutputTokens: preset.defaultMaxOutputTokens,
      };
    }
    setAiSettings(next);
    setCredential(getCredentialForSettings(next));
  };

  const handleSelectOpenAiPreset = (presetId: OpenAiCompatiblePresetId) => {
    lastNonOllamaPreset.current = presetId;
    setIsCredentialVisible(false);
    const committed = setCredentialForSettings(aiSettings, credential);
    const preset = getOpenAiPreset(presetId);
    const next: AiSettings = {
      ...committed,
      provider: "openai-compatible",
      openAiPreset: presetId,
      localBaseUrl: preset.defaultBaseUrl,
      localContextWindowTokens: preset.defaultContextWindowTokens,
      localMaxOutputTokens: preset.defaultMaxOutputTokens,
    };
    setAiSettings(next);
    setCredential(getCredentialForSettings(next));
  };

  const persistDailyGoalIfSupported = async () => {
    if (isBrowserDevPreview()) return;
    await setDailyGoal(dailyGoal);
    emitGamificationUpdate();
  };

  const continueFromPersonalize = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const current = useNoesisStore.getState().preferences;
      await store.setPreferences(buildUpdatedPreferences(current, false));
      await persistDailyGoalIfSupported();
      setStep(1);
    } catch (error) {
      onToast(toUserErrorMessage(error, "Couldn't save your setup details."));
    } finally {
      setIsSaving(false);
    }
  };

  const completeSetup = async (saveAi: boolean, toastMessage: string) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      if (saveAi) {
        const nextSettings = setCredentialForSettings(aiSettings, credential);
        await saveAiSettings(nextSettings);
        setAiSettings(nextSettings);
      }
      const current = useNoesisStore.getState().preferences;
      await store.setPreferences(buildUpdatedPreferences(current, true));
      await persistDailyGoalIfSupported().catch(() => {
        // Non-fatal if daily goal cannot be saved when skipping
      });
      didComplete.current = true;
      onToast(toastMessage);
      onClose();
      onComplete();
    } catch (error) {
      onToast(
        toUserErrorMessage(
          error,
          saveAi ? "Couldn't save AI settings." : "Couldn't finish quick setup."
        )
      );
    } finally {
      setIsSaving(false);
    }
  };

  const skipEntireSetup = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const current = useNoesisStore.getState().preferences;
      await store.setPreferences({
        ...current,
        appearanceMode,
        theme,
        lastDarkThemeId:
          appearanceMode === "dark" ? theme : current.lastDarkThemeId,
        lastLightThemeId:
          appearanceMode === "light" ? theme : current.lastLightThemeId,
        profilePromptSeen: true,
        quickSetupCompleted: true,
      });
      didComplete.current = true;
      onToast("Setup skipped. You can personalize anytime in Settings.");
      onClose();
      onComplete();
    } catch (error) {
      onToast(toUserErrorMessage(error, "Couldn't skip setup."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (step === 0) {
      void continueFromPersonalize();
    } else {
      void completeSetup(true, "Quick setup complete.");
    }
  };

  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    titleRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (dialogRef.current?.closest("[inert]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (isRequiredRef.current || isSavingRef.current) {
          event.stopPropagation();
          return;
        }
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusTargets = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter(
        (target) =>
          target.getClientRects().length > 0 &&
          window.getComputedStyle(target).visibility !== "hidden"
      );
      if (focusTargets.length === 0) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const activeIndex = focusTargets.findIndex(
        (target) => target === document.activeElement
      );
      if (
        (event.shiftKey && activeIndex <= 0) ||
        (!event.shiftKey && activeIndex === focusTargets.length - 1)
      ) {
        event.preventDefault();
        focusTargets[event.shiftKey ? focusTargets.length - 1 : 0]?.focus();
      } else if (activeIndex < 0) {
        event.preventDefault();
        focusTargets[event.shiftKey ? focusTargets.length - 1 : 0]?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      if (
        !didComplete.current &&
        previousFocus.current?.isConnected &&
        !previousFocus.current.closest("[inert]")
      ) {
        previousFocus.current.focus();
      }
    };
  }, []);

  useEffect(() => {
    titleRef.current?.focus();
  }, [step]);

  const stepTitles = ["Personalize", "Optional AI"];

  return (
    <form
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-setup-title"
      tabIndex={-1}
      onSubmit={handleSubmit}
      className="settings-form settings-shell flex max-h-[90dvh] w-full max-w-[680px] flex-col overflow-hidden rounded-t-sheet border border-hairline bg-overlay text-ink-1 shadow-overlay shell:rounded-modal"
    >
      <header className="quick-setup-header flex shrink-0 flex-wrap items-start justify-between gap-2 border-b border-hairline px-5 py-4 sm:items-center sm:px-7">
        <div className="min-w-0 flex-1">
          <h2
            ref={titleRef}
            id="quick-setup-title"
            tabIndex={-1}
            className="font-serif text-[24px] font-medium leading-tight tracking-[-0.02em] text-ink-1 outline-none"
          >
            {step === 0 ? "Set up Noesis" : "AI provider"}
          </h2>
          <p className="mt-0.5 text-[12px] text-ink-3">
            {step === 0
              ? "All fields are optional. Change them anytime in Settings."
              : "Noesis works offline for manual study spaces, notes, and flashcards."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            disabled={isSaving}
            onClick={() => void skipEntireSetup()}
          >
            Skip setup
          </Button>
          <span className="whitespace-nowrap font-mono text-[12px] tabular-nums text-ink-3">
            {step + 1} / 2
          </span>
        </div>
      </header>

      <nav
        aria-label="Quick setup progress"
        className="grid shrink-0 grid-cols-2 gap-3 px-5 pt-3.5 sm:px-7"
      >
        {stepTitles.map((title, index) => (
          <div key={title} aria-current={index === step ? "step" : undefined}>
            <div
              className={`h-[2px] rounded-xs ${
                index <= step ? "bg-accent" : "bg-hairline"
              }`}
            />
            <p
              className={`mt-1.5 text-[12px] font-medium ${
                index === step ? "text-ink-1" : "text-ink-3"
              }`}
            >
              {title}
            </p>
          </div>
        ))}
      </nav>

      <main className="settings-content mobile-native-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-7 sm:py-5">
        {step === 0 && (
          <section
            aria-labelledby="quick-personalize-heading"
            className="divide-y divide-hairline"
          >
            <h3 id="quick-personalize-heading" className="sr-only">
              Profile, goal, and theme
            </h3>

            <div className="pb-5">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hairline bg-well text-base font-medium text-ink-2">
                  {avatar ? (
                    <img
                      src={avatar}
                      alt="Profile picture"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    name.trim().charAt(0).toUpperCase() || (
                      <UserRound
                        className="h-5 w-5"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    )
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-ink-1">
                    Profile picture{" "}
                    <span className="font-normal text-ink-3">(optional)</span>
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <label className="inline-flex min-h-9 cursor-pointer items-center rounded-control border border-strong-line bg-raised px-3 text-[12px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)]">
                      {avatar ? "Change photo" : "Upload photo"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = "";
                          if (!file) return;
                          void processProfileAvatarFile(file)
                            .then(setAvatar)
                            .catch((error: unknown) =>
                              onToast(
                                toUserErrorMessage(
                                  error,
                                  "Couldn't load profile picture."
                                )
                              )
                            );
                        }}
                      />
                    </label>
                    {avatar && (
                      <button
                        type="button"
                        onClick={() => setAvatar("")}
                        className="min-h-9 rounded-control px-2 text-[12px] font-medium text-ink-3 transition-colors hover:bg-[var(--color-danger-soft)] hover:text-danger"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <label className="mt-4 block">
                <span className="text-[13px] font-medium text-ink-1">
                  Your name
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Alex"
                  className={fieldClass}
                />
              </label>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[13px] font-medium text-ink-1">
                    What are you studying?{" "}
                    <span className="font-normal text-ink-3">(optional)</span>
                  </span>
                  <input
                    type="text"
                    maxLength={120}
                    value={focus}
                    onChange={(event) => setFocus(event.target.value)}
                    placeholder="e.g. Biology, Spanish"
                    className={fieldClass}
                  />
                </label>

                <label className="block">
                  <span className="text-[13px] font-medium text-ink-1">
                    Learning level{" "}
                    <span className="font-normal text-ink-3">(optional)</span>
                  </span>
                  <input
                    type="text"
                    maxLength={80}
                    value={learningLevel}
                    onChange={(event) => setLearningLevel(event.target.value)}
                    placeholder="e.g. introductory, university"
                    className={fieldClass}
                  />
                </label>
              </div>
              <p className="mt-1.5 text-[12px] leading-4 text-ink-3">
                Noesis won’t guess your age or grade.
              </p>
            </div>

            <div className="py-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-medium text-ink-1">
                  Daily XP goal
                </p>
                <div
                  className="grid w-full grid-cols-3 gap-0.5 rounded-control border border-hairline bg-well p-0.5 sm:w-auto sm:min-w-[270px]"
                  role="group"
                  aria-label="Daily XP goal"
                >
                  {DAILY_GOAL_OPTIONS.map((option) => {
                    const selected = dailyGoal === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setDailyGoalState(option.value)}
                        className={`min-h-10 rounded-control px-3 py-1.5 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-8 ${
                          selected
                            ? "border border-hairline bg-raised text-ink-1"
                            : "border border-transparent text-ink-3 hover:text-ink-1"
                        }`}
                      >
                        <span className="block text-[12px] font-medium">
                          {option.label}
                        </span>
                        <span className="block font-mono text-[11px] tabular-nums text-ink-3">
                          {option.xp}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[13px] font-medium text-ink-1">
                  Appearance
                </span>
                <div className="flex gap-0.5 rounded-control border border-hairline bg-well p-0.5">
                  {(["light", "dark"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={appearanceMode === mode}
                      onClick={() => {
                        setAppearanceMode(mode);
                        const nextTheme =
                          mode === "dark"
                            ? store.preferences.lastDarkThemeId
                            : store.preferences.lastLightThemeId;
                        setTheme(nextTheme);
                      }}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-control px-3 text-[12px] font-medium transition-colors shell:min-h-7 ${
                        appearanceMode === mode
                          ? "border border-hairline bg-raised text-ink-1"
                          : "border border-transparent text-ink-3 hover:text-ink-1"
                      }`}
                    >
                      {mode === "light" ? (
                        <Sun
                          className="h-3.5 w-3.5"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      ) : (
                        <Moon
                          className="h-3.5 w-3.5"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      )}
                      {mode === "light" ? "Light" : "Dark"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {themeOptions.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-label={`${option.label}${
                      theme === option.id ? ", selected" : ""
                    }`}
                    aria-pressed={theme === option.id}
                    onClick={() => setTheme(option.id)}
                    className={`rounded-card border p-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] ${
                      theme === option.id
                        ? "border-[var(--color-accent)] bg-accent-soft"
                        : "border-hairline bg-transparent hover:border-strong-line hover:bg-[var(--color-hover)]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="mb-1.5 flex h-8 overflow-hidden rounded-xs border border-hairline"
                      style={{ backgroundColor: option.preview.canvas }}
                    >
                      <span
                        className="flex w-1/4 shrink-0 flex-col gap-1 p-1"
                        style={{ backgroundColor: option.preview.rail }}
                      >
                        <span
                          className="h-1 w-3/4 rounded-xs"
                          style={{ backgroundColor: option.preview.accent }}
                        />
                        <span
                          className="h-1 w-full rounded-xs opacity-35"
                          style={{ backgroundColor: option.preview.ink }}
                        />
                      </span>
                      <span className="min-w-0 flex-1 p-1">
                        <span
                          className="flex h-full items-end rounded-xs p-1"
                          style={{ backgroundColor: option.preview.raised }}
                        >
                          <span
                            className="h-1 w-1/2 rounded-xs"
                            style={{ backgroundColor: option.preview.accent }}
                          />
                        </span>
                      </span>
                    </span>
                    <span className="flex min-w-0 items-center justify-between gap-1">
                      <span className="truncate text-[12px] font-medium text-ink-1">
                        {option.label}
                      </span>
                      {theme === option.id && (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-accent"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {step === 1 && (
          <section aria-labelledby="quick-ai-heading" className="space-y-4">
            <h3 id="quick-ai-heading" className="sr-only">
              Choose an AI provider
            </h3>

            <div
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
              role="group"
              aria-label="AI provider"
            >
              {AI_PROVIDER_CHOICES.map((choice) => {
                const selected = aiChoice === choice.id;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectAiChoice(choice.id)}
                    className={`min-h-11 rounded-control border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] ${
                      selected
                        ? "border-[var(--color-accent)] bg-accent-soft text-ink-1"
                        : "border-hairline bg-transparent text-ink-2 hover:border-strong-line hover:bg-[var(--color-hover)] hover:text-ink-1"
                    }`}
                  >
                    <span className="block text-[13px] font-medium leading-tight">
                      {choice.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-ink-3">
                      {choice.hint}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-hairline pt-4">
              {aiChoice === "openai-compatible" && (
                <label className="mb-3 block">
                  <span className="text-[13px] font-medium text-ink-1">
                    Provider preset
                  </span>
                  <select
                    value={aiSettings.openAiPreset}
                    onChange={(event) =>
                      handleSelectOpenAiPreset(
                        event.target.value as OpenAiCompatiblePresetId
                      )
                    }
                    className={settingsDropdownClass}
                  >
                    {NON_OLLAMA_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {showBaseUrlField && (
                <label className="block">
                  <span className="text-[13px] font-medium text-ink-1">
                    {aiChoice === "opencode"
                      ? "OpenCode server URL"
                      : aiChoice === "ollama"
                        ? "Ollama base URL"
                        : "Endpoint base URL"}
                  </span>
                  <input
                    type="url"
                    autoComplete="off"
                    value={
                      aiChoice === "opencode"
                        ? aiSettings.openCodeBaseUrl
                        : aiSettings.localBaseUrl
                    }
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      setAiSettings((prev) =>
                        aiChoice === "opencode"
                          ? { ...prev, openCodeBaseUrl: nextValue }
                          : { ...prev, localBaseUrl: nextValue }
                      );
                    }}
                    placeholder={
                      aiChoice === "opencode"
                        ? "http://127.0.0.1:4096"
                        : "http://localhost:11434/v1"
                    }
                    className={fieldClass}
                  />
                </label>
              )}

              {(aiChoice === "ollama" ||
                (aiChoice === "openai-compatible" &&
                  currentPreset?.kind === "local")) && (
                <p className="mt-2 text-[12px] leading-5 text-ink-2">
                  Runs locally — no API key required. Pick your model and test the connection later in Settings → AI.
                </p>
              )}

              {showCredentialField && (
                <label className={showBaseUrlField ? "mt-4 block" : "block"}>
                  <span className="text-[13px] font-medium text-ink-1">
                    {credentialLabel}
                  </span>
                  <span className="mt-0.5 block text-[12px] leading-4 text-ink-3">
                    Saved securely on this device when supported and sent only to your selected provider.
                  </span>
                  <span className="mt-2 flex gap-2">
                    <input
                      type={isCredentialVisible ? "text" : "password"}
                      autoComplete="off"
                      value={credential}
                      onChange={(event) => setCredential(event.target.value)}
                      placeholder={`Paste ${credentialLabel.toLowerCase()}`}
                      className={`${fieldClass.replace("mt-1.5", "mt-0")} min-w-0 flex-1`}
                    />
                    <Button
                      variant="secondary"
                      size="icon"
                      className="h-11 w-11 shell:h-11 shell:w-11"
                      onClick={() =>
                        setIsCredentialVisible((visible) => !visible)
                      }
                      aria-label={
                        isCredentialVisible
                          ? "Hide credential"
                          : "Show credential"
                      }
                    >
                      {isCredentialVisible ? (
                        <EyeOff
                          className="h-4 w-4"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      ) : (
                        <Eye
                          className="h-4 w-4"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      )}
                    </Button>
                  </span>
                </label>
              )}

              {aiSettings.provider === "gemini" && (
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex min-h-9 items-center text-[13px] font-medium text-accent hover:underline"
                >
                  Get a Gemini API key
                  <ArrowRight
                    className="ml-1 h-3.5 w-3.5"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                </a>
              )}

              {aiSettings.provider === "openai-compatible" &&
                currentPreset?.keyUrl && (
                  <a
                    href={currentPreset.keyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex min-h-9 items-center text-[13px] font-medium text-accent hover:underline"
                  >
                    Get a {currentPreset.label} API key
                    <ArrowRight
                      className="ml-1 h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </a>
                )}

              {!credentialRequired && aiChoice !== "ollama" && (
                <p className="mt-2 text-[12px] leading-4 text-ink-3">
                  You can skip this step or configure credentials later in Settings → AI.
                </p>
              )}
            </div>
          </section>
        )}
      </main>

      <footer className="quick-setup-footer flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-hairline bg-overlay px-5 py-3.5 sm:px-7">
        <Button
          variant="ghost"
          disabled={step === 0 || isSaving}
          onClick={() => setStep(0)}
          className={step === 0 ? "invisible" : undefined}
        >
          <ArrowLeft
            className="h-4 w-4"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
          Back
        </Button>

        {step === 0 ? (
          <Button type="submit" variant="primary" disabled={isSaving}>
            {isSaving ? "Saving…" : "Continue"}
            <ArrowRight
              className="h-4 w-4"
              strokeWidth={ICON_STROKE_WIDTH}
              aria-hidden="true"
            />
          </Button>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="ghost"
              disabled={isSaving}
              onClick={() =>
                void completeSetup(
                  false,
                  "Setup complete. You can add AI anytime in Settings → AI."
                )
              }
            >
              Skip for now — start offline
            </Button>
            <Button type="submit" variant="primary" disabled={isSaving}>
              {isSaving ? "Saving…" : "Save and finish"}
              <Check
                className="h-4 w-4"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
            </Button>
          </div>
        )}
      </footer>
    </form>
  );
}
