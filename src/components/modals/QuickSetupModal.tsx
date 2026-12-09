import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Moon,
  Sun,
  User,
} from "lucide-react";
import {
  APP_THEME_OPTIONS,
  getOpenAiApiKey,
  getOpenAiPreset,
  loadAiSettings,
  saveAiSettings,
  type AiSettings,
  type AppTheme,
  type UserPreferences,
} from "../../ai/keyStore";
import { useNoesisStore } from "../../store/useNoesisStore";
import { toUserErrorMessage } from "../../utils/errors";
import { processProfileAvatarFile } from "../../utils/profileAvatar";

type SetupStep = 0 | 1 | 2;

const fieldClass =
  "mt-1.5 min-h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2.5 text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent-soft)]";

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
  const [aiSettings, setAiSettings] = useState(loadAiSettings);
  const [credential, setCredential] = useState(() =>
    getCredentialForSettings(loadAiSettings())
  );
  const [isCredentialVisible, setIsCredentialVisible] = useState(false);
  const [appearanceMode, setAppearanceMode] = useState(
    store.preferences.appearanceMode
  );
  const [theme, setTheme] = useState<AppTheme>(store.preferences.theme);

  const currentPreset =
    aiSettings.provider === "openai-compatible"
      ? getOpenAiPreset(aiSettings.openAiPreset)
      : null;
  const credentialRequired =
    aiSettings.provider === "gemini" ||
    aiSettings.provider === "opencode" ||
    currentPreset?.requiresApiKey === true;
  const credentialLabel = getCredentialLabel(aiSettings);
  const themeOptions = APP_THEME_OPTIONS.filter(
    (option) => option.mode === appearanceMode
  );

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

  const saveProfile = async () => {
    const current = useNoesisStore.getState().preferences;
    await store.setPreferences({
      ...current,
      profileName: name.trim(),
      profileFocus: focus.trim(),
      profileLearningLevel: learningLevel.trim().slice(0, 80),
      profileAvatar: avatar,
    });
  };

  const continueFromProfile = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await saveProfile();
      setStep(1);
    } catch (error) {
      onToast(toUserErrorMessage(error, "Could not save your profile."));
    } finally {
      setIsSaving(false);
    }
  };

  const continueFromAi = async (saveCredential: boolean) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      if (saveCredential) {
        const nextSettings = setCredentialForSettings(aiSettings, credential);
        await saveAiSettings(nextSettings);
        setAiSettings(nextSettings);
      }
      setStep(2);
    } catch (error) {
      onToast(toUserErrorMessage(error, "Could not save AI credentials."));
    } finally {
      setIsSaving(false);
    }
  };

  const finishSetup = async (event: FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      const current: UserPreferences =
        useNoesisStore.getState().preferences;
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
      onToast("Quick setup complete.");
      onClose();
      onComplete();
    } catch (error) {
      onToast(toUserErrorMessage(error, "Could not finish quick setup."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleProfileSubmit = (event: FormEvent) => {
    event.preventDefault();
    void continueFromProfile();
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
        if (isRequired || isSavingRef.current) {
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

  const stepTitles = ["Profile", "AI key", "Theme"];

  return (
    <form
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-setup-title"
      tabIndex={-1}
      onSubmit={(event) => {
        if (step === 0) handleProfileSubmit(event);
        else if (step === 2) void finishSetup(event);
        else {
          event.preventDefault();
          void continueFromAi(true);
        }
      }}
      className="settings-form settings-shell flex w-full max-w-[760px] flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-ink)] shadow-[0_16px_48px_rgba(27,39,47,0.16)]"
    >
      <header className="quick-setup-header flex shrink-0 items-center justify-between gap-4 border-b border-[var(--color-border)] px-5 py-4 sm:px-7">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--color-accent)]">
            Noesis · First-time setup
          </p>
          <h2
            ref={titleRef}
            id="quick-setup-title"
            tabIndex={-1}
            className="mt-1 text-lg font-bold text-[var(--color-ink)]"
          >
            {step === 0
              ? "Set up your profile"
              : step === 1
                ? "Connect your AI"
                : "Choose your theme"}
          </h2>
        </div>
        <span className="shrink-0 rounded-full bg-[var(--color-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-accent)]">
          {step + 1} of 3
        </span>
      </header>

      <nav
        aria-label="Quick setup progress"
        className="grid shrink-0 grid-cols-3 gap-2 px-5 pt-4 sm:px-7"
      >
        {stepTitles.map((title, index) => (
          <div key={title} aria-current={index === step ? "step" : undefined}>
            <div
              className={`h-1 rounded-full ${
                index <= step
                  ? "bg-[var(--color-accent)]"
                  : "bg-[var(--color-border)]"
              }`}
            />
            <p
              className={`mt-1.5 text-[10px] font-semibold ${
                index === step
                  ? "text-[var(--color-accent)]"
                  : "text-[var(--color-muted)]"
              }`}
            >
              {title}
            </p>
          </div>
        ))}
      </nav>

      <main className="settings-content mobile-native-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7">
        {step === 0 && (
          <section aria-labelledby="quick-profile-heading" className="space-y-4">
            <div>
              <h3
                id="quick-profile-heading"
                className="text-sm font-semibold text-[var(--color-ink)]"
              >
                Your study profile
              </h3>
              <p className="mt-1 text-xs leading-5 text-[var(--color-muted)]">
                Personalizes your dashboard, lessons, quizzes, and AI tutor.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--color-border)] bg-[var(--color-accent-soft)] text-base font-bold text-[var(--color-accent)]">
                  {avatar ? (
                    <img
                      src={avatar}
                      alt="Profile picture"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    name.trim().charAt(0).toUpperCase() || (
                      <User className="h-5 w-5" aria-hidden="true" />
                    )
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--color-ink)]">
                    Profile picture{" "}
                    <span className="font-normal text-[var(--color-muted)]">
                      (optional)
                    </span>
                  </p>
                  <label className="mt-2 inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 text-xs font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]">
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
                                "Could not load profile picture."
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
                      className="ml-2 min-h-11 px-2 text-xs font-semibold text-[var(--color-muted)] hover:text-[var(--color-ink)]"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
              <label className="mt-4 block">
                <span className="text-xs font-semibold text-[var(--color-ink)]">
                  What should Noesis call you?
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
              <label className="mt-3 block">
                <span className="text-xs font-semibold text-[var(--color-ink)]">
                  What are you studying?{" "}
                  <span className="font-normal text-[var(--color-muted)]">
                    (optional)
                  </span>
                </span>
                <input
                  type="text"
                  maxLength={120}
                  value={focus}
                  onChange={(event) => setFocus(event.target.value)}
                  placeholder="e.g. Computer Science, Biology, Spanish"
                  className={fieldClass}
                />
              </label>
              <label className="mt-3 block">
                <span className="text-xs font-semibold text-[var(--color-ink)]">
                  Learning level{" "}
                  <span className="font-normal text-[var(--color-muted)]">
                    (optional)
                  </span>
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={learningLevel}
                  onChange={(event) => setLearningLevel(event.target.value)}
                  placeholder="e.g. introductory, high school, university"
                  className={fieldClass}
                />
                <span className="mt-1 block text-[10px] leading-4 text-[var(--color-muted)]">
                  Use any description that fits; Noesis won’t guess your age or
                  grade.
                </span>
              </label>
            </div>
          </section>
        )}

        {step === 1 && (
          <section aria-labelledby="quick-ai-heading" className="space-y-4">
            <div>
              <h3
                id="quick-ai-heading"
                className="text-sm font-semibold text-[var(--color-ink)]"
              >
                AI provider
              </h3>
              <p className="mt-1 text-xs leading-5 text-[var(--color-muted)]">
                This key is for your provider already selected in Settings.
                Provider and model options can be changed there later.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4">
              <p className="text-xs font-semibold text-[var(--color-ink)]">
                {aiSettings.provider === "gemini"
                  ? "Google Gemini"
                  : aiSettings.provider === "opencode"
                    ? "OpenCode Server"
                    : currentPreset?.label}
              </p>
              {aiSettings.provider === "opencode" && (
                <p className="mt-1 text-[11px] leading-4 text-[var(--color-muted)]">
                  Server: {aiSettings.openCodeBaseUrl}
                </p>
              )}
              {aiSettings.provider === "openai-compatible" &&
                currentPreset?.kind !== "cloud" && (
                  <p className="mt-2 text-xs leading-5 text-[var(--color-muted)]">
                    This local provider does not require an API key. You can
                    continue to theme setup.
                  </p>
                )}
              {(aiSettings.provider !== "openai-compatible" ||
                currentPreset?.requiresApiKey) && (
                <label className="mt-4 block">
                  <span className="text-xs font-semibold text-[var(--color-ink)]">
                    {credentialLabel}
                  </span>
                  <span className="mt-1 block text-[11px] leading-4 text-[var(--color-muted)]">
                    Stored securely on this device when supported; sent only to
                    your selected provider.
                  </span>
                  <span className="mt-2 flex gap-2">
                    <input
                      type={isCredentialVisible ? "text" : "password"}
                      autoComplete="off"
                      value={credential}
                      onChange={(event) => setCredential(event.target.value)}
                      placeholder={`Paste ${credentialLabel.toLowerCase()}`}
                      className={`${fieldClass} mt-0 min-w-0 flex-1`}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setIsCredentialVisible((visible) => !visible)
                      }
                      className="min-h-11 min-w-11 rounded-lg border border-[var(--color-border)] text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
                      aria-label={
                        isCredentialVisible ? "Hide credential" : "Show credential"
                      }
                    >
                      {isCredentialVisible ? (
                        <EyeOff className="mx-auto h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="mx-auto h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </span>
                </label>
              )}
              {aiSettings.provider === "gemini" && (
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex min-h-10 items-center text-xs font-semibold text-[var(--color-accent)] hover:underline"
                >
                  Get a Gemini API key
                  <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
              {aiSettings.provider === "openai-compatible" &&
                currentPreset?.keyUrl && (
                  <a
                    href={currentPreset.keyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex min-h-10 items-center text-xs font-semibold text-[var(--color-accent)] hover:underline"
                  >
                    Get a {currentPreset.label} API key
                    <ArrowRight
                      className="ml-1 h-3.5 w-3.5"
                      aria-hidden="true"
                    />
                  </a>
                )}
              {!credentialRequired && (
                <p className="mt-2 text-[10px] leading-4 text-[var(--color-muted)]">
                  You can skip this step or configure a credential later in
                  Settings → AI.
                </p>
              )}
            </div>
          </section>
        )}

        {step === 2 && (
          <section aria-labelledby="quick-theme-heading" className="space-y-4">
            <div>
              <h3
                id="quick-theme-heading"
                className="text-sm font-semibold text-[var(--color-ink)]"
              >
                Appearance
              </h3>
              <p className="mt-1 text-xs leading-5 text-[var(--color-muted)]">
                Preview palettes instantly. You can change this any time in
                Settings.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[var(--color-ink)]">
                  Appearance mode
                </span>
                <div className="flex rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-1">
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
                      className={`inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition ${
                        appearanceMode === mode
                          ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                          : "text-[var(--color-muted)] hover:text-[var(--color-ink)]"
                      }`}
                    >
                      {mode === "light" ? (
                        <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {mode === "light" ? "Light" : "Dark"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {themeOptions.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-label={`${option.label}${
                      theme === option.id ? ", selected" : ""
                    }`}
                    aria-pressed={theme === option.id}
                    onClick={() => setTheme(option.id)}
                    className={`rounded-xl border p-2.5 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] ${
                      theme === option.id
                        ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] shadow-sm"
                        : "border-[var(--color-border)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-panel)]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="mb-2 flex h-14 overflow-hidden rounded-lg border border-black/10"
                      style={{ backgroundColor: option.swatches[0] }}
                    >
                      <span
                        className="flex w-1/4 shrink-0 flex-col gap-1 p-1.5"
                        style={{ backgroundColor: option.swatches[1] }}
                      >
                        <span
                          className="h-1 w-3/4 rounded-full"
                          style={{ backgroundColor: option.swatches[2] }}
                        />
                        <span
                          className="h-1 w-full rounded-full opacity-40"
                          style={{ backgroundColor: option.swatches[0] }}
                        />
                        <span
                          className="h-1 w-2/3 rounded-full opacity-40"
                          style={{ backgroundColor: option.swatches[0] }}
                        />
                      </span>
                      <span className="min-w-0 flex-1 p-1.5">
                        <span
                          className="flex h-full flex-col justify-between rounded-md p-1.5"
                          style={{ backgroundColor: option.swatches[1] }}
                        >
                          <span
                            className="h-1 w-2/3 rounded-full opacity-40"
                            style={{ backgroundColor: option.swatches[0] }}
                          />
                          <span
                            className="h-1 w-2/5 rounded-full"
                            style={{ backgroundColor: option.swatches[2] }}
                          />
                        </span>
                      </span>
                    </span>
                    <span className="flex min-w-0 items-center justify-between gap-1.5">
                      <span className="truncate text-[10px] font-semibold text-[var(--color-ink)]">
                        {option.label}
                      </span>
                      {theme === option.id && (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]"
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
      </main>

      <footer className="quick-setup-footer flex shrink-0 items-center justify-between gap-3 border-t border-[var(--color-border)] px-5 py-3.5 sm:px-7">
        <button
          type="button"
          disabled={step === 0 || isSaving}
          onClick={() => setStep((current) => (current - 1) as SetupStep)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] disabled:invisible"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back
        </button>
        {step === 1 && (
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void continueFromAi(false)}
            className="min-h-11 rounded-lg px-3 text-xs font-semibold text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] disabled:opacity-50"
          >
            Skip key for now
          </button>
        )}
        {step < 2 ? (
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--color-accent-button)] px-4 text-xs font-semibold text-white shadow-sm transition hover:brightness-95 disabled:opacity-50"
          >
            {isSaving
              ? "Saving…"
              : step === 0
                ? "Continue"
                : "Save & continue"}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--color-accent-button)] px-4 text-xs font-semibold text-white shadow-sm transition hover:brightness-95 disabled:opacity-50"
          >
            {isSaving ? "Finishing…" : "Finish setup"}
            <Check className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </footer>
    </form>
  );
}
