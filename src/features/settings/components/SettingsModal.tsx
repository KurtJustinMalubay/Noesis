import { useEffect, useRef, useState } from "react";
import { open as openFileDialog, save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  ArrowLeft,
  Archive,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Command,
  Download,
  Eye,
  EyeOff,
  Flame,
  GraduationCap,
  HardDrive,
  KeyRound,
  Monitor,
  Puzzle,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  User,
  Volume2,
  X,
} from "lucide-react";
import { UpdateIndicator } from "../../../shared/layout/UpdateIndicator";
import { ConfirmDeleteModal } from "../../../shared/layout/ConfirmDeleteModal";
import { PrivacyTermsContent } from "../../../shared/layout/PrivacyTermsContent";
import { processProfileAvatarFile } from "../../../components/../utils/profileAvatar";
import { toUserErrorMessage } from "../../../components/../utils/errors";
import { SHELL_BREAKPOINT } from "../../../components/../utils/platform";
import { CURRENT_SCHEMA_VERSION } from "../../../components/../db/migrations";
import { collectLocalSettingsBackup } from "../../../components/../services/localSettingsBackup";
import {
  createLocalBackup,
  inspectLocalBackup,
  stageLocalBackupRestore,
} from "../../../components/../services/tauri/backupIpc";
import {
  APP_THEME_OPTIONS,
  getOpenAiPreset,
  getAiCredentialStorageError,
  getReviewsCompletedToday,
  loadAiSettings,
  LOCAL_CONTEXT_WINDOW_MAX,
  LOCAL_CONTEXT_WINDOW_MIN,
  LOCAL_OUTPUT_TOKENS_MAX,
  LOCAL_OUTPUT_TOKENS_MIN,
  OPENAI_COMPATIBLE_PRESETS,
  READING_SCALE_OPTIONS,
  saveAiSettings,
  GEMINI_MODEL_OPTIONS as MODEL_OPTIONS,
  type AiProvider,
  type AppTheme,
  type OpenAiCompatiblePresetId,
  type UserPreferences,
} from "../../../components/../ai/keyStore";
import {
  fetchOpenAiModels,
  fetchOpenCodeModels,
  testGeminiConnection,
  type OpenCodeModelOption,
} from "../../../components/../ai/geminiClient";
import { useNoesisStore } from "../../../components/../store/useNoesisStore";
import { usePluginStore } from "../../../components/../plugins/pluginStore";
import {
  BUILT_IN_PLUGINS,
  DRAWIO_PLUGIN_ID,
  FLASHCARDS_PLUGIN_ID,
  KOKORO_TTS_PLUGIN_ID,
} from "../../../components/../plugins/registry";
import { useDrawioRuntimeStore } from "../../../components/../plugins/drawioRuntimeStore";
import { useGamification } from "../../../hooks/useGamification";
import { getLevelProgress } from "../../../lib/gamification";
import {
  isSoundEnabled,
  playCorrectCue,
  setSoundEnabled,
} from "../../../lib/sound";
import {
  hapticTap,
  isHapticsEnabled,
  isHapticsSupported,
  setHapticsEnabled,
} from "../../../lib/haptics";
import { DRAWIO_DOWNLOAD_SIZE_BYTES } from "../../../components/../services/tauri/drawioIpc";
import { KokoroVoiceSettings } from "./KokoroVoiceSettings";
import {
  clearAllDatabaseData,
  clearGeneratedDiagnostics,
  compactDatabase,
  countGeneratedDiagnostics,
  getDatabaseStats,
  rebuildVaultIndex,
  type DatabaseStats,
} from "../../../components/../db/repositories/maintenanceRepo";
import {
  getNativeFullscreen,
  setNativeFullscreen,
} from "../../../components/../utils/windowControls";
import { isAndroidApp } from "../../../components/../utils/platform";
import {
  SegmentedSetting,
  SettingsField,
  settingsDropdownClass,
  settingsSelectClass,
  StatCard,
} from "./settings/SettingsPrimitives";

function formatPluginSize(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SettingsModal({
  onToast,
  onClose,
  onRegisterMobileBackHandler,
  onQuizCacheCleared,
  onOpenArchive,
  onOpenGuide,
  guideSectionRequest,
  closeRequest,
}: {
  onToast: (msg: string) => void;
  onClose: () => void;
  onRegisterMobileBackHandler: (
    handler: (() => boolean) | null
  ) => void;
  onQuizCacheCleared: () => void;
  onOpenArchive: () => void;
  onOpenGuide: () => void;
  guideSectionRequest: {
    section: "canvas" | "ai";
    requestId: number;
  } | null;
  closeRequest: number;
}) {
  const {
    progress: gamificationProgress,
    quests: gamificationQuests,
    updateDailyGoal,
  } = useGamification();
  const [soundEffectsEnabled, setSoundEffectsEnabled] = useState(() =>
    isSoundEnabled()
  );
  const handleToggleSoundEffects = (enabled: boolean) => {
    setSoundEffectsEnabled(enabled);
    setSoundEnabled(enabled);
    if (enabled) playCorrectCue();
  };
  const [hapticFeedbackEnabled, setHapticFeedbackEnabled] = useState(() =>
    isHapticsEnabled()
  );
  const hapticsSupported = isHapticsSupported();
  const handleToggleHapticFeedback = (enabled: boolean) => {
    setHapticFeedbackEnabled(enabled);
    setHapticsEnabled(enabled);
    if (enabled) hapticTap();
  };
  type Section =
    | "profile"
    | "ai"
    | "canvas"
    | "plugins"
    | "voice"
    | "study"
    | "vault"
    | "privacy"
    | "shortcuts";
  const sectionGroups: Array<{
    group: string;
    label: string;
    items: Array<{
      id: Section;
      title: string;
      icon: typeof Sparkles;
    }>;
  }> = [
    {
      group: "General",
      label: "General",
      items: [
        {
          id: "profile",
          title: "Profile",
          icon: User,
        },
        {
          id: "canvas",
          title: "Appearance",
          icon: Monitor,
        },
        {
          id: "shortcuts",
          title: "Shortcuts",
          icon: Command,
        },
      ],
    },
    {
      group: "AI & Tools",
      label: "AI and tools",
      items: [
        {
          id: "ai",
          title: "AI",
          icon: Sparkles,
        },
        {
          id: "voice",
          title: "Voice and audio",
          icon: Volume2,
        },
        {
          id: "plugins",
          title: "Plugins",
          icon: Puzzle,
        },
      ],
    },
    {
      group: "Study & Data",
      label: "Study and data",
      items: [
        {
          id: "study",
          title: "Study",
          icon: GraduationCap,
        },
        {
          id: "vault",
          title: "Storage",
          icon: HardDrive,
        },
        {
          id: "privacy",
          title: "Terms and privacy",
          icon: ShieldCheck,
        },
      ],
    },
  ];
  const sections = sectionGroups.flatMap((group) => group.items);
  const store = useNoesisStore();
  const pluginStore = usePluginStore();
  const drawioRuntime = useDrawioRuntimeStore();
  const initial = loadAiSettings();
  const [provider, setProvider] = useState<AiProvider>(initial.provider);
  const [apiKey, setApiKey] = useState(initial.apiKey);
  const [openAiPreset, setOpenAiPreset] = useState<OpenAiCompatiblePresetId>(
    initial.openAiPreset
  );
  const [openAiApiKeys, setOpenAiApiKeys] = useState<
    Partial<Record<OpenAiCompatiblePresetId, string>>
  >(initial.openAiApiKeys);
  const [openAiFastModel, setOpenAiFastModel] = useState(
    initial.openAiFastModel || initial.localModel
  );
  const [openAiSynthesisModel, setOpenAiSynthesisModel] = useState(
    initial.openAiSynthesisModel || initial.localModel
  );
  const [openCodeBaseUrl, setOpenCodeBaseUrl] = useState(
    initial.openCodeBaseUrl
  );
  const [openCodeModel, setOpenCodeModel] = useState(initial.openCodeModel);
  const [openCodeUsername, setOpenCodeUsername] = useState(
    initial.openCodeUsername
  );
  const [openCodePassword, setOpenCodePassword] = useState(
    initial.openCodePassword
  );
  const [localBaseUrl, setLocalBaseUrl] = useState(initial.localBaseUrl);
  const [localContextWindowTokens, setLocalContextWindowTokens] = useState(
    String(initial.localContextWindowTokens)
  );
  const [localMaxOutputTokens, setLocalMaxOutputTokens] = useState(
    String(initial.localMaxOutputTokens)
  );
  const [localTemperature, setLocalTemperature] = useState(
    String(initial.localTemperature)
  );
  const [localTopP, setLocalTopP] = useState(String(initial.localTopP));
  const [lessonDepth, setLessonDepth] = useState(initial.lessonDepth);
  const [creativityPreset, setCreativityPreset] =
    useState(initial.creativityPreset);
  const [fastModelSelection, setFastModelSelection] = useState(
    MODEL_OPTIONS.some((model) => model.id === initial.fastModel)
      ? initial.fastModel
      : "custom"
  );
  const [customFastModel, setCustomFastModel] = useState(
    MODEL_OPTIONS.some((model) => model.id === initial.fastModel)
      ? ""
      : initial.fastModel
  );
  const [synthesisModelSelection, setSynthesisModelSelection] = useState(
    MODEL_OPTIONS.some((model) => model.id === initial.synthesisModel)
      ? initial.synthesisModel
      : "custom"
  );
  const [customSynthesisModel, setCustomSynthesisModel] = useState(
    MODEL_OPTIONS.some((model) => model.id === initial.synthesisModel)
      ? ""
      : initial.synthesisModel
  );
  const [preferences, setPreferences] = useState(store.preferences);
  const [enabledPluginIds, setEnabledPluginIds] = useState(
    pluginStore.enabledPluginIds
  );
  const [section, setSection] = useState<Section>(
    guideSectionRequest?.section ?? "profile"
  );
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => window.matchMedia(`(max-width: ${SHELL_BREAKPOINT}px)`).matches
  );
  const [mobileSettingsPage, setMobileSettingsPage] = useState<
    "navigation" | "section"
  >(() =>
    window.matchMedia(`(max-width: ${SHELL_BREAKPOINT}px)`).matches && !guideSectionRequest
      ? "navigation"
      : "section"
  );
  const isMobileNavigation =
    isMobileViewport && mobileSettingsPage === "navigation";
  const findGroupForSection = (target: Section) =>
    sectionGroups.find((g) => g.items.some((item) => item.id === target))
      ?.group ?? sectionGroups[0].group;
  const [expandedGroup, setExpandedGroup] = useState<string | null>(() =>
    findGroupForSection(guideSectionRequest?.section ?? "profile")
  );
  const [showUnsavedChanges, setShowUnsavedChanges] = useState(false);
  const [isKeyVisible, setIsKeyVisible] = useState(false);
  const [isOpenAiKeyVisible, setIsOpenAiKeyVisible] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [isFetchingOpenCodeModels, setIsFetchingOpenCodeModels] =
    useState(false);
  const [availableOpenCodeModels, setAvailableOpenCodeModels] = useState<
    OpenCodeModelOption[]
  >([]);
  const [availableLocalModels, setAvailableLocalModels] = useState<string[]>([]);
  const [isMaintaining, setIsMaintaining] = useState(false);
  const [quizCacheDeleteCount, setQuizCacheDeleteCount] = useState<
    number | null
  >(null);
  const [isClearAllDataRequested, setIsClearAllDataRequested] = useState(false);
  const [stats, setStats] = useState<DatabaseStats | null>(null);
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);
  const [isCheckingBackup, setIsCheckingBackup] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const mobileNavigationBackRef = useRef<HTMLButtonElement>(null);
  const mobileSectionBackRef = useRef<HTMLButtonElement>(null);
  const previousMobileNavigationRef = useRef(isMobileNavigation);
  const didSaveRef = useRef(false);
  const initialThemeRef = useRef({
    theme: store.preferences.theme,
    highContrastText: store.preferences.highContrastText,
  });
  const currentOpenAiPreset = getOpenAiPreset(openAiPreset);
  const currentOpenAiApiKey = openAiApiKeys[openAiPreset] ?? "";
  const initialDraftSnapshot = useRef<string | null>(null);
  const draftSnapshot = JSON.stringify({
    provider,
    apiKey,
    openAiPreset,
    openAiApiKeys,
    openAiFastModel,
    openAiSynthesisModel,
    openCodeBaseUrl,
    openCodeModel,
    openCodeUsername,
    openCodePassword,
    localBaseUrl,
    localContextWindowTokens,
    localMaxOutputTokens,
    localTemperature,
    localTopP,
    lessonDepth,
    creativityPreset,
    fastModelSelection,
    customFastModel,
    synthesisModelSelection,
    customSynthesisModel,
    preferences,
    enabledPluginIds: [...enabledPluginIds].sort(),
  });
  if (initialDraftSnapshot.current === null) {
    initialDraftSnapshot.current = draftSnapshot;
  }
  const hasUnsavedChanges = draftSnapshot !== initialDraftSnapshot.current;

  const updateShowGuideOnStartup = (show: boolean) => {
    setPreferences((current) => ({ ...current, showAppTutorial: show }));
  };
  const fastModel =
    fastModelSelection === "custom" ? customFastModel : fastModelSelection;
  const synthesisModel =
    synthesisModelSelection === "custom"
      ? customSynthesisModel
      : synthesisModelSelection;
  const contextWindowValue = Number(localContextWindowTokens);
  const outputTokenValue = Number(localMaxOutputTokens);
  const temperatureValue = Number(localTemperature);
  const topPValue = Number(localTopP);
  const effectiveOutputTokenBudget = Math.min(
    outputTokenValue,
    contextWindowValue - 128 - 384
  );
  const estimatedPromptTokenBudget = Math.max(
    0,
    contextWindowValue - effectiveOutputTokenBudget - 128
  );

  const refreshStats = async () => {
    try {
      setStats(await getDatabaseStats());
    } catch (err) {
      onToast(toUserErrorMessage(err, "Couldn't load local storage details."));
    }
  };

  const updateAppearance = (mode: "dark" | "light", theme: AppTheme) => {
    const nextPreferences = {
      ...preferences,
      appearanceMode: mode,
      theme,
      ...(mode === "dark"
        ? { lastDarkThemeId: theme }
        : { lastLightThemeId: theme }),
    };
    setPreferences(nextPreferences);
  };

  const requestClose = () => {
    if (hasUnsavedChanges) {
      setShowUnsavedChanges(true);
      return;
    }
    onClose();
  };

  const lastCloseRequest = useRef(closeRequest);
  useEffect(() => {
    if (lastCloseRequest.current === closeRequest) return;
    lastCloseRequest.current = closeRequest;
    requestClose();
  }, [closeRequest, hasUnsavedChanges]);

  useEffect(() => {
    const mobileViewport = window.matchMedia(`(max-width: ${SHELL_BREAKPOINT}px)`);
    const updateViewport = () => setIsMobileViewport(mobileViewport.matches);
    updateViewport();
    mobileViewport.addEventListener("change", updateViewport);
    return () => mobileViewport.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    if (guideSectionRequest) {
      setSection(guideSectionRequest.section);
      setExpandedGroup(findGroupForSection(guideSectionRequest.section));
      setMobileSettingsPage("section");
    }
  }, [guideSectionRequest]);

  useEffect(() => {
    if (!isMobileViewport) {
      onRegisterMobileBackHandler(null);
      return () => onRegisterMobileBackHandler(null);
    }

    const handleMobileBack = () => {
      if (showUnsavedChanges) {
        setShowUnsavedChanges(false);
      } else if (mobileSettingsPage === "section") {
        setMobileSettingsPage("navigation");
      } else {
        requestClose();
      }
      return true;
    };

    onRegisterMobileBackHandler(handleMobileBack);
    return () => onRegisterMobileBackHandler(null);
  }, [
    hasUnsavedChanges,
    isMobileViewport,
    mobileSettingsPage,
    onClose,
    onRegisterMobileBackHandler,
    showUnsavedChanges,
  ]);

  useEffect(() => {
    if (previousMobileNavigationRef.current === isMobileNavigation) return;
    previousMobileNavigationRef.current = isMobileNavigation;
    (isMobileNavigation
      ? mobileNavigationBackRef
      : mobileSectionBackRef
    ).current?.focus({ preventScroll: true });
  }, [isMobileNavigation]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (
        document.querySelector(
          "[data-confirm-delete], [data-exit-confirmation]"
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (showUnsavedChanges) setShowUnsavedChanges(false);
      else if (isMobileNavigation) requestClose();
      else if (isMobileViewport) setMobileSettingsPage("navigation");
      else requestClose();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [
    hasUnsavedChanges,
    isMobileNavigation,
    isMobileViewport,
    onClose,
    showUnsavedChanges,
  ]);

  useEffect(() => {
    void refreshStats();
  }, []);

  useEffect(() => {
    if (section === "plugins") void drawioRuntime.refreshStatus();
  }, [drawioRuntime.refreshStatus, section]);

  useEffect(() => {
    const applyThemePreview = (theme: AppTheme, highContrastText: boolean) => {
      document.documentElement.setAttribute("data-theme", theme);
      document.documentElement.setAttribute(
        "data-high-contrast-text",
        String(highContrastText)
      );
      const appShell = document.querySelector<HTMLElement>(".app-shell");
      if (appShell) {
        appShell.setAttribute("data-theme", theme);
        appShell.setAttribute(
          "data-high-contrast-text",
          String(highContrastText)
        );
      }
    };
    applyThemePreview(preferences.theme, preferences.highContrastText);
  }, [preferences.theme, preferences.highContrastText]);

  useEffect(() => {
    const saved = initialThemeRef.current;
    return () => {
      if (didSaveRef.current) return;
      document.documentElement.setAttribute("data-theme", saved.theme);
      document.documentElement.setAttribute(
        "data-high-contrast-text",
        String(saved.highContrastText)
      );
      const appShell = document.querySelector<HTMLElement>(".app-shell");
      if (appShell) {
        appShell.setAttribute("data-theme", saved.theme);
        appShell.setAttribute(
          "data-high-contrast-text",
          String(saved.highContrastText)
        );
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getNativeFullscreen()
      .then((fullscreen) => {
        if (active) setIsFullscreen(fullscreen);
      })
      .catch((error: unknown) =>
        onToast(toUserErrorMessage(error, "Couldn't read fullscreen status."))
      );
    return () => {
      active = false;
    };
  }, [onToast]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (
        provider === "gemini" &&
        ((fastModelSelection === "custom" && !customFastModel.trim()) ||
          (synthesisModelSelection === "custom" &&
            !customSynthesisModel.trim()))
      ) {
        onToast("Enter a model ID for each custom model.");
        return;
      }
      const trimmedFastOpenAiModel =
        openAiFastModel.trim() || openAiSynthesisModel.trim();
      const trimmedSynthesisOpenAiModel =
        openAiSynthesisModel.trim() || trimmedFastOpenAiModel;
      if (
        provider === "openai-compatible" &&
        (!localBaseUrl.trim() || !trimmedFastOpenAiModel)
      ) {
        onToast("Enter a base URL and at least one model name.");
        return;
      }
      if (provider === "opencode" && !openCodeBaseUrl.trim()) {
        onToast("Enter the URL for your OpenCode server.");
        return;
      }
      if (
        provider !== "gemini" &&
        (!Number.isInteger(contextWindowValue) ||
          contextWindowValue < LOCAL_CONTEXT_WINDOW_MIN ||
          contextWindowValue > LOCAL_CONTEXT_WINDOW_MAX ||
          !Number.isInteger(outputTokenValue) ||
          outputTokenValue < LOCAL_OUTPUT_TOKENS_MIN ||
          outputTokenValue > LOCAL_OUTPUT_TOKENS_MAX ||
          !Number.isFinite(temperatureValue) ||
          temperatureValue < 0 ||
          temperatureValue > 2 ||
          !Number.isFinite(topPValue) ||
          topPValue < 0 ||
          topPValue > 1)
      ) {
        onToast("Check the model context, token, temperature, and top-p values.");
        return;
      }
      await saveAiSettings({
        provider,
        apiKey,
        fastModel,
        synthesisModel,
        creativityPreset,
        openAiPreset,
        openAiApiKeys,
        openAiFastModel: trimmedFastOpenAiModel,
        openAiSynthesisModel: trimmedSynthesisOpenAiModel,
        openCodeBaseUrl,
        openCodeModel,
        openCodeUsername,
        openCodePassword,
        localBaseUrl,
        localModel: trimmedFastOpenAiModel,
        localContextWindowTokens: contextWindowValue,
        localMaxOutputTokens: outputTokenValue,
        localTemperature: temperatureValue,
        localTopP: topPValue,
        lessonDepth,
      });
      await store.setPreferences(preferences);
      pluginStore.setEnabledPluginIds(enabledPluginIds);
      didSaveRef.current = true;
      onToast("Saved on this device.");
      onClose();
    } catch (err) {
      onToast(toUserErrorMessage(err, "Couldn't save preferences."));
    }
  };

  const handleSelectOpenAiPreset = (nextPresetId: OpenAiCompatiblePresetId) => {
    const nextPreset = getOpenAiPreset(nextPresetId);
    setOpenAiPreset(nextPresetId);
    if (nextPreset.defaultBaseUrl) {
      setLocalBaseUrl(nextPreset.defaultBaseUrl);
    }
    setLocalContextWindowTokens(String(nextPreset.defaultContextWindowTokens));
    setLocalMaxOutputTokens(String(nextPreset.defaultMaxOutputTokens));
    setAvailableLocalModels([]);
  };

  const handleConnectionTest = async () => {
    setIsTestingConnection(true);
    try {
      const credential =
        provider === "gemini"
          ? apiKey.trim()
          : provider === "openai-compatible"
            ? currentOpenAiApiKey.trim()
            : openCodePassword;
      const credentialStorageError =
        getAiCredentialStorageError(credential);
      if (credentialStorageError) {
        throw new Error(credentialStorageError);
      }
      const openAiTestModel =
        openAiFastModel.trim() || openAiSynthesisModel.trim();
      await testGeminiConnection({
        provider,
        apiKey:
          provider === "gemini"
            ? apiKey.trim()
            : provider === "openai-compatible"
              ? currentOpenAiApiKey.trim() || undefined
              : undefined,
        modelId:
          provider === "gemini"
            ? fastModel
            : provider === "openai-compatible"
              ? openAiTestModel
              : provider === "opencode"
                ? openCodeModel.trim() || undefined
                : undefined,
        baseUrl:
          provider === "opencode"
            ? openCodeBaseUrl.trim()
            : localBaseUrl.trim(),
        openCodeUsername,
        openCodePassword,
      });
      onToast(
        provider === "gemini"
          ? "Gemini connection successful."
          : provider === "opencode"
            ? "OpenCode connection successful."
            : `${currentOpenAiPreset.label} connection successful.`
      );
    } catch (err) {
      onToast(toUserErrorMessage(err, "Couldn't test the AI connection."));
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleFetchLocalModels = async () => {
    setIsFetchingModels(true);
    try {
      const credentialStorageError = getAiCredentialStorageError(
        currentOpenAiApiKey.trim()
      );
      if (credentialStorageError) {
        throw new Error(credentialStorageError);
      }
      const models = await fetchOpenAiModels(
        localBaseUrl,
        currentOpenAiApiKey.trim() || undefined
      );
      setAvailableLocalModels(models);
      if (models.length > 0) {
        if (!openAiFastModel.trim()) setOpenAiFastModel(models[0]);
        if (!openAiSynthesisModel.trim()) setOpenAiSynthesisModel(models[0]);
      }
      onToast(
        models.length
          ? `Found ${models.length} model${models.length === 1 ? "" : "s"}.`
          : "The endpoint returned no models."
      );
    } catch (error) {
      onToast(toUserErrorMessage(error, "Couldn't fetch models."));
    } finally {
      setIsFetchingModels(false);
    }
  };

  const handleFetchOpenCodeModels = async () => {
    setIsFetchingOpenCodeModels(true);
    try {
      const credentialStorageError =
        getAiCredentialStorageError(openCodePassword);
      if (credentialStorageError) {
        throw new Error(credentialStorageError);
      }
      const models = await fetchOpenCodeModels(
        openCodeBaseUrl,
        openCodeUsername,
        openCodePassword || undefined
      );
      setAvailableOpenCodeModels(models);
      onToast(
        models.length
          ? `Found ${models.length} OpenCode model${models.length === 1 ? "" : "s"}.`
          : "No enabled chat models were returned. You can still use the OpenCode default."
      );
    } catch (error) {
      onToast(toUserErrorMessage(error, "Couldn't fetch OpenCode models."));
    } finally {
      setIsFetchingOpenCodeModels(false);
    }
  };

  const runMaintenance = async (
    action: () => Promise<void>,
    message: string
  ) => {
    setIsMaintaining(true);
    try {
      await action();
      setStats(await getDatabaseStats());
      onToast(message);
    } catch (err) {
      onToast(toUserErrorMessage(err, "Couldn't complete maintenance."));
    } finally {
      setIsMaintaining(false);
    }
  };

  const requestClearQuizCache = async () => {
    try {
      setQuizCacheDeleteCount(await countGeneratedDiagnostics());
    } catch (error) {
      onToast(toUserErrorMessage(error, "Couldn't clear generated quiz cache."));
    }
  };

  const confirmClearQuizCache = async () => {
    await clearGeneratedDiagnostics();
    onQuizCacheCleared();
    onToast("Generated quiz cache cleared.");
    void refreshStats();
  };

  const confirmClearAllDatabaseData = async () => {
    await clearAllDatabaseData();
    window.location.reload();
  };

  const handleCreateBackup = async () => {
    setIsCreatingBackup(true);
    setBackupStatus(null);
    try {
      const destination = await saveFileDialog({
        title: "Create a Noesis backup",
        defaultPath: "noesis-backup.noesisbackup",
        filters: [{ name: "Noesis Backup", extensions: ["noesisbackup"] }],
      });
      if (!destination) return;
      await createLocalBackup(destination, collectLocalSettingsBackup());
      setBackupStatus("Backup created successfully.");
      onToast("Local backup created.");
    } catch (error) {
      const message = toUserErrorMessage(error, "Couldn't create backup.");
      setBackupStatus(message);
      onToast(message);
    } finally {
      setIsCreatingBackup(false);
    }
  };

  const handleChooseBackup = async () => {
    setIsCheckingBackup(true);
    setBackupStatus(null);
    setRestoreCandidate(null);
    try {
      const selected = await openFileDialog({
        title: "Choose a Noesis backup",
        multiple: false,
        directory: false,
        filters: [{ name: "Noesis Backup", extensions: ["noesisbackup"] }],
      });
      if (!selected || Array.isArray(selected)) return;
      await inspectLocalBackup(selected, CURRENT_SCHEMA_VERSION);
      setRestoreCandidate(selected);
      setBackupStatus("Backup verified. Review the restore warning before continuing.");
    } catch (error) {
      const message = toUserErrorMessage(error, "Couldn't verify backup.");
      setBackupStatus(message);
      onToast(message);
    } finally {
      setIsCheckingBackup(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!restoreCandidate || isRestoringBackup) return;
    setIsRestoringBackup(true);
    setBackupStatus(null);
    let restoreStaged = false;
    try {
      await stageLocalBackupRestore(
        restoreCandidate,
        CURRENT_SCHEMA_VERSION
      );
      restoreStaged = true;
      setBackupStatus("Restore staged. Restarting Noesis…");
      await relaunch();
    } catch (error) {
      const detail = toUserErrorMessage(error, "Couldn't restore backup.");
      const message = restoreStaged
        ? `Restore is staged. Restart Noesis manually to finish: ${detail}`
        : detail;
      setBackupStatus(message);
      onToast(message);
      setIsRestoringBackup(false);
    }
  };

  return (
    <>
    <form
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onSubmit={handleSave}
      className="settings-form settings-shell flex w-full max-w-[940px] overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-ink)] shadow-[0_16px_48px_rgba(27,39,47,0.16)]"
    >
      <aside
        aria-hidden={isMobileViewport && !isMobileNavigation}
        inert={isMobileViewport && !isMobileNavigation}
        data-mobile-visible={isMobileNavigation ? "true" : "false"}
        className="settings-sections flex w-[232px] shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-panel-subtle)] py-3.5 px-0"
      >
        <div className="settings-sidebar-heading flex shrink-0 items-center gap-2 px-3.5 py-1.5 text-sm font-bold text-[var(--color-ink)]">
          <button
            ref={mobileNavigationBackRef}
            type="button"
            onClick={requestClose}
            className="settings-mobile-nav-back items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
            aria-label="Back to app"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back</span>
          </button>
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--color-accent)]" />
            <span>Settings</span>
          </div>
        </div>
        <div className="settings-navigation-scroll mt-2 min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-0">
          <nav aria-label="Settings sections" className="space-y-2">
            {sectionGroups.map((group) => {
              const isExpanded =
                isMobileNavigation || expandedGroup === group.group;
              const hasActiveSection = group.items.some(
                (item) => item.id === section
              );
              return (
                <div key={group.group} className="space-y-0.5">
                  {isMobileNavigation ? (
                    <p className="px-5 py-1.5 font-mono text-[11px] font-semibold text-[var(--color-muted)]">
                      {group.label}
                    </p>
                  ) : (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() =>
                        setExpandedGroup((current) =>
                          current === group.group ? null : group.group
                        )
                      }
                      className={`flex w-full items-center justify-between rounded-none px-5 py-1.5 text-left font-mono text-[11px] font-semibold transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] ${
                        hasActiveSection && !isExpanded
                          ? "text-[var(--color-accent)]"
                          : "text-[var(--color-muted)]"
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <span>{group.label}</span>
                        {hasActiveSection && !isExpanded && (
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)]"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ease-out ${
                          isExpanded ? "rotate-0" : "-rotate-90"
                        }`}
                      />
                    </button>
                  )}
                  <div
                    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                      isExpanded
                        ? "grid-rows-[1fr] opacity-100"
                        : "grid-rows-[0fr] opacity-0"
                    }`}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div className="space-y-0.5 pt-0.5">
                        {group.items.map(
                          ({ id, title, icon: Icon }) => (
                            <button
                              key={id}
                              type="button"
                              tabIndex={isExpanded ? 0 : -1}
                              data-guide={
                                id === "ai"
                                  ? "settings-ai"
                                  : id === "canvas"
                                    ? "settings-appearance"
                                    : undefined
                              }
                              aria-pressed={section === id}
                              onClick={() => {
                                setSection(id);
                                setExpandedGroup(group.group);
                                setMobileSettingsPage("section");
                              }}
                              className={`flex w-full items-center gap-2.5 rounded-none px-5 py-2 text-left text-xs font-medium transition ${
                                section === id
                                  ? "bg-[var(--color-selected)] font-semibold text-[var(--color-accent)]"
                                  : "text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                              }`}
                            >
                              <Icon className="h-4 w-4 shrink-0" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate">{title}</span>
                              </span>
                              {isMobileNavigation && (
                                <ChevronRight
                                  className="h-4 w-4 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </nav>

          <div className="space-y-0.5 border-t border-[var(--color-border)] pt-3">
            <p className="px-5 pb-1 font-mono text-[11px] font-semibold text-[var(--color-muted)]">
              More
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenArchive();
              }}
              className="flex w-full items-center gap-2.5 rounded-none px-5 py-2 text-left text-xs font-medium text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
            >
              <Archive className="h-4 w-4 shrink-0" />
              Archive
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGuide();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
            >
              <CircleHelp className="h-4 w-4 shrink-0" />
              App guide
            </button>
          </div>

          <UpdateIndicator onToast={onToast} />
        </div>
        {isMobileNavigation && hasUnsavedChanges && (
          <div className="settings-mobile-save border-t border-[var(--color-border)] pt-3">
            <button
              type="submit"
              className="min-h-12 w-full rounded-lg bg-[var(--color-accent-button)] px-4 py-2 text-sm font-semibold text-[var(--color-accent-foreground)] transition hover:brightness-95"
            >
              Save preferences
            </button>
          </div>
        )}
      </aside>

      <div
        aria-hidden={isMobileNavigation}
        inert={isMobileNavigation}
        data-mobile-hidden={isMobileNavigation ? "true" : "false"}
        className="settings-main flex min-w-0 flex-1 flex-col bg-[var(--color-panel)]"
      >
        <header className="settings-main-header flex items-center justify-between border-b border-[var(--color-border)] px-6 py-4">
          <div className="settings-desktop-heading min-w-0">
            <h2
              id="settings-section-dialog-title"
              className="text-sm font-bold text-[var(--color-ink)]"
            >
              {sections.find((item) => item.id === section)?.title}
            </h2>
          </div>
          <div className="settings-mobile-heading">
            <button
              ref={mobileSectionBackRef}
              type="button"
              onClick={() => setMobileSettingsPage("navigation")}
              className="settings-mobile-section-back rounded-lg px-2 py-1.5 text-xs font-semibold text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
              aria-label="Back to settings sections"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Settings</span>
            </button>
            <div className="settings-mobile-section-copy min-w-0 flex-1">
              <h2 className="truncate text-sm font-bold text-[var(--color-ink)]">
                {sections.find((item) => item.id === section)?.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="rounded-lg p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
              aria-label="Close settings"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="settings-desktop-close rounded-lg p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="settings-content mobile-native-scroll flex-1 space-y-5 overflow-y-auto px-6 py-5 select-text">
          {guideSectionRequest && (
            <div className="rounded-[var(--radius-card)] border border-[var(--color-accent-soft)] bg-[var(--color-accent-soft)]/60 px-3 py-2 text-xs leading-5 text-[var(--color-ink)]">
              <span className="font-semibold text-[var(--color-accent)]">Guide: </span>
              {guideSectionRequest.section === "canvas"
                ? "Choose an appearance option to preview it. You can change this later."
                : "Review AI setup here. You can skip this step and set it up later."}
            </div>
          )}
          {section === "profile" && (() => {
            const levelInfo = getLevelProgress(gamificationProgress?.xp ?? 0);
            const dailyXp = gamificationProgress?.dailyXp ?? 0;
            const dailyGoal = gamificationProgress?.dailyGoal ?? 50;
            const dailyPercent = Math.min(
              100,
              Math.round((dailyXp / Math.max(1, dailyGoal)) * 100)
            );
            const completedQuests = gamificationQuests.filter(
              (q) => q.completed
            ).length;
            return (
            <section className="space-y-4">
              {gamificationProgress && (
                <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--color-accent-soft)] px-2.5 font-mono text-[11px] font-bold text-[var(--color-accent)]">
                        <Trophy className="h-3 w-3" aria-hidden="true" />
                        Lv. {levelInfo.level}
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-[var(--color-ink)]">
                          Study progress
                        </p>
                        <p className="font-mono text-[10px] tabular-nums text-[var(--color-muted)]">
                          {gamificationProgress.xp} total XP
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-[var(--color-ink)]">
                        <Flame className="h-3.5 w-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                        {gamificationProgress.streakCount}d
                      </span>
                      {gamificationProgress.streakFreezes > 0 && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2 py-1 font-mono text-[10px] font-semibold tabular-nums text-[var(--color-muted)]"
                          title="Streak freeze available"
                        >
                          <Shield className="h-3 w-3 text-[var(--color-accent)]" aria-hidden="true" />
                          {gamificationProgress.streakFreezes}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between text-[10px] text-[var(--color-muted)]">
                        <span>Next level</span>
                        <span className="font-mono tabular-nums">
                          {levelInfo.xpInLevel} / {levelInfo.xpNeeded} XP
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
                        <div
                          className="h-full rounded-full bg-[var(--color-accent)] transition-[width] duration-300"
                          style={{ width: `${levelInfo.percent}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[10px] text-[var(--color-muted)]">
                        <span>Today's goal</span>
                        <span className="font-mono tabular-nums">
                          {dailyXp} / {dailyGoal} XP
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
                        <div
                          className="h-full rounded-full bg-[var(--color-success)] transition-[width] duration-300"
                          style={{ width: `${dailyPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
                    <span className="text-[11px] text-[var(--color-muted)]">
                      Daily quests:{" "}
                      <span className="font-mono font-semibold tabular-nums text-[var(--color-ink)]">
                        {completedQuests} / {gamificationQuests.length}
                      </span>{" "}
                      completed
                    </span>
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-[var(--color-ink)]">
                      <span className="text-[var(--color-muted)]">Daily goal</span>
                      <select
                        value={dailyGoal}
                        onChange={(event) => {
                          const nextGoal = Number(event.target.value);
                          void updateDailyGoal(nextGoal).then(() => {
                            onToast(`Daily XP goal set to ${nextGoal} XP.`);
                          });
                        }}
                        className="settings-dropdown rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)]"
                      >
                        <option value={20}>Casual · 20 XP</option>
                        <option value={50}>Regular · 50 XP</option>
                        <option value={100}>Intense · 100 XP</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}

              <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4">
                <h3 className="text-xs font-semibold text-[var(--color-ink)]">
                  Profile
                </h3>
                <p className="mt-1 text-[11px] leading-5 text-[var(--color-muted)]">
                  Saved on this device. Your name, focus, and learning level may
                  be sent to your AI provider when needed.
                </p>
                <div className="mt-3 space-y-3">
                  <div className="flex items-center gap-3.5">
                    <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--color-border)] bg-[var(--color-accent-soft)] text-base font-bold text-[var(--color-accent)]">
                      {preferences.profileAvatar ? (
                        <img
                          src={preferences.profileAvatar}
                          alt="Profile picture"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        preferences.profileName.trim().charAt(0).toUpperCase() || (
                          <User className="h-5 w-5" />
                        )
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-[var(--color-ink)]">
                        Profile picture{" "}
                        <span className="font-normal text-[var(--color-muted)]">
                          (optional)
                        </span>
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]">
                          <Camera className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                          {preferences.profileAvatar ? "Change photo" : "Upload photo"}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            className="sr-only"
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.target.value = "";
                              if (!file) return;
                              void processProfileAvatarFile(file)
                                .then((dataUrl) => {
                                  setPreferences((current) => ({
                                    ...current,
                                    profileAvatar: dataUrl,
                                    profilePromptSeen: true,
                                  }));
                                })
                                .catch((error: unknown) => {
                                  onToast(
                                    toUserErrorMessage(
                                      error,
                                      "Couldn't load profile picture."
                                    )
                                  );
                                });
                            }}
                          />
                        </label>
                        {preferences.profileAvatar && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreferences((current) => ({
                                ...current,
                                profileAvatar: "",
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-[var(--color-muted)] transition hover:bg-rose-500/10 hover:text-rose-600"
                          >
                            <Trash2 className="h-3 w-3" />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-[var(--color-ink)]">
                      Your name
                    </span>
                    <input
                      type="text"
                      value={preferences.profileName}
                      maxLength={80}
                      onChange={(event) =>
                        setPreferences((current) => ({
                          ...current,
                          profileName: event.target.value,
                          profilePromptSeen: true,
                        }))
                      }
                      placeholder="e.g. Alex"
                      className={settingsSelectClass}
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-[var(--color-ink)]">
                      What are you studying? (optional)
                    </span>
                    <input
                      type="text"
                      value={preferences.profileFocus}
                      maxLength={120}
                      onChange={(event) =>
                        setPreferences((current) => ({
                          ...current,
                          profileFocus: event.target.value,
                          profilePromptSeen: true,
                        }))
                      }
                      placeholder="e.g. Computer Science, Pre-Med, Spanish"
                      className={settingsSelectClass}
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-[var(--color-ink)]">
                      Learning level (optional)
                    </span>
                    <input
                      type="text"
                      value={preferences.profileLearningLevel}
                      maxLength={80}
                      onChange={(event) =>
                        setPreferences((current) => ({
                          ...current,
                          profileLearningLevel: event.target.value,
                        }))
                      }
                      placeholder="e.g. introductory, high school, university"
                      className={settingsSelectClass}
                    />
                    <span className="mt-1 block text-[10px] leading-4 text-[var(--color-muted)]">
                      Noesis won't guess your age or grade.
                    </span>
                  </label>
                </div>
              </div>
            </section>
            );
          })()}

          {section === "ai" && (
            <>
              <SettingsField label="Provider">
                <select
                  value={provider}
                  onChange={(event) =>
                    setProvider(event.target.value as AiProvider)
                  }
                  className={settingsDropdownClass}
                >
                  <option value="gemini">Google Gemini (default)</option>
                  <option value="openai-compatible">
                    OpenAI-compatible (cloud and local)
                  </option>
                  <option value="opencode">OpenCode server (experimental)</option>
                </select>
              </SettingsField>
              {provider === "gemini" ? (
                <>
                  <p className="rounded-lg bg-[var(--color-accent-soft)] px-3 py-2 text-[11px] leading-4 text-[var(--color-ink)]">
                    Free account? Try Flash-Lite.
                  </p>
                  <section>
                    <h3 className="text-xs font-semibold text-slate-800">Gemini API key</h3>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Saved on this device. Sent only to Google.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <input
                        type={isKeyVisible ? "text" : "password"}
                        value={apiKey}
                        onChange={(event) => setApiKey(event.target.value)}
                        placeholder="Paste API key"
                        autoComplete="off"
                        className="min-w-0 flex-1 rounded-lg border border-[#dedfdc] bg-[#fbfaf8] px-3 py-2.5 text-xs text-slate-800 focus:border-[#6f9ab6] focus:outline-none focus:ring-2 focus:ring-[#d9e7ef]"
                      />
                      <button
                        type="button"
                        onClick={() => setIsKeyVisible((visible) => !visible)}
                        className="rounded-lg border border-[#dedfdc] px-3 text-slate-600 hover:bg-[#f8f7f4]"
                        aria-label={isKeyVisible ? "Hide API key" : "Show API key"}
                      >
                        {isKeyVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        disabled={isTestingConnection || !apiKey.trim()}
                        onClick={() => void handleConnectionTest()}
                        className="rounded-lg border border-[#d7e3e5] bg-[#f4f8f7] px-3 text-xs font-semibold text-[var(--color-ink)] hover:bg-[#eaf2f0] disabled:opacity-50"
                      >
                        {isTestingConnection ? "Testing…" : "Test"}
                      </button>
                    </div>
                    <a
                      href="https://aistudio.google.com/app/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex text-[11px] font-semibold text-[var(--color-accent)] hover:underline"
                    >
                      Get an API key from Google AI Studio
                    </a>
                  </section>

                  <details className="disclosure-chevron settings-disclosure rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4">
                    <summary className="cursor-pointer py-3 text-xs font-semibold text-[var(--color-ink)]">
                      Model selection
                    </summary>
                    <div className="space-y-5 border-t border-[var(--color-border)] py-4">
                  <SettingsField label="Quick model">
                    <select
                      value={fastModelSelection}
                      onChange={(event) =>
                        setFastModelSelection(event.target.value)
                      }
                      className={settingsDropdownClass}
                    >
                      {MODEL_OPTIONS.map((model) => (
                        <option key={model.id} value={model.id}>{model.label}</option>
                      ))}
                      <option value="custom">Custom model ID…</option>
                    </select>
                    {fastModelSelection === "custom" && (
                      <input
                        value={customFastModel}
                        onChange={(event) => setCustomFastModel(event.target.value)}
                        placeholder="Custom quick model"
                        className={settingsSelectClass}
                      />
                    )}
                  </SettingsField>
                  <SettingsField label="Main model">
                    <select
                      value={synthesisModelSelection}
                      onChange={(event) =>
                        setSynthesisModelSelection(event.target.value)
                      }
                      className={settingsDropdownClass}
                    >
                      {MODEL_OPTIONS.map((model) => (
                        <option key={model.id} value={model.id}>{model.label}</option>
                      ))}
                      <option value="custom">Custom model ID…</option>
                    </select>
                    {synthesisModelSelection === "custom" && (
                      <input
                        value={customSynthesisModel}
                        onChange={(event) =>
                          setCustomSynthesisModel(event.target.value)
                        }
                        placeholder="Custom main model"
                        className={settingsSelectClass}
                      />
                    )}
                  </SettingsField>
                    </div>
                  </details>
                </>
              ) : provider === "opencode" ? (
                <>
                  <p className="rounded-lg bg-[var(--color-accent-soft)] px-3 py-2 text-[11px] leading-5 text-[var(--color-ink)]">
                    Prompts and relevant study context go to your OpenCode
                    server and its configured model. Keep the server local or
                    protect it with Basic Auth. Noesis disables session tools
                    and deletes temporary sessions. Responses aren't streamed;
                    they arrive after the session finishes. Agent instructions
                    can affect answers.
                  </p>
                  <SettingsField label="OpenCode server URL">
                    <input
                      value={openCodeBaseUrl}
                      onChange={(event) => {
                        setOpenCodeBaseUrl(event.target.value);
                        setAvailableOpenCodeModels([]);
                      }}
                      placeholder="http://127.0.0.1:4096"
                      className={settingsSelectClass}
                    />
                    <p className="mt-1 text-[10px] leading-4 text-slate-500">
                      Start the server with <code>opencode serve</code>. Enter
                      its root URL, not an API path.
                    </p>
                  </SettingsField>
                  <SettingsField label="Model">
                    <div className="flex flex-col gap-2 shell:flex-row">
                      <select
                        value={openCodeModel}
                        onChange={(event) => setOpenCodeModel(event.target.value)}
                        className={`${settingsDropdownClass} min-w-0 flex-1`}
                      >
                        <option value="">Use OpenCode server default</option>
                        {openCodeModel &&
                          !availableOpenCodeModels.some(
                            (model) => model.reference === openCodeModel
                          ) && (
                            <option value={openCodeModel}>
                              {openCodeModel} (not currently detected)
                            </option>
                          )}
                        {availableOpenCodeModels.map((model) => (
                          <option key={model.reference} value={model.reference}>
                            {model.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={
                          isFetchingOpenCodeModels || !openCodeBaseUrl.trim()
                        }
                        onClick={() => void handleFetchOpenCodeModels()}
                        className="rounded-lg border border-[#d7e3e5] bg-[#f4f8f7] px-3 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[#eaf2f0] disabled:opacity-50"
                        aria-busy={isFetchingOpenCodeModels}
                      >
                        {isFetchingOpenCodeModels ? "Loading…" : "Fetch models"}
                      </button>
                      <span role="status" className="sr-only">
                        {isFetchingOpenCodeModels
                          ? "Fetching OpenCode models."
                          : ""}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] leading-4 text-slate-500">
                      Fetch models from your server, then choose one here. Leave
                      the default selected to use OpenCode's configured model.
                    </p>
                  </SettingsField>
                  <div className="grid gap-3 shell:grid-cols-2">
                    <SettingsField label="Basic Auth username">
                      <input
                        value={openCodeUsername}
                        onChange={(event) =>
                          setOpenCodeUsername(event.target.value)
                        }
                        autoComplete="username"
                        placeholder="opencode"
                        className={settingsSelectClass}
                      />
                    </SettingsField>
                    <SettingsField label="Basic Auth password (optional)">
                      <input
                        type="password"
                        value={openCodePassword}
                        onChange={(event) =>
                          setOpenCodePassword(event.target.value)
                        }
                        autoComplete="current-password"
                        placeholder="Only if server authentication is enabled"
                        className={settingsSelectClass}
                      />
                    </SettingsField>
                  </div>
                  <p className="text-[10px] leading-4 text-slate-500">
                    Credentials are stored locally and sent only to this server.
                  </p>
                  <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3">
                    <div className="text-[11px] text-slate-600">
                      <div className="font-semibold text-[var(--color-ink)]">
                        Test OpenCode connection
                      </div>
                      <div>
                        Checks the selected model with a short request.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isTestingConnection || !openCodeBaseUrl.trim()}
                      onClick={() => void handleConnectionTest()}
                      className="rounded-lg border border-[#d7e3e5] bg-[#f4f8f7] px-3 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[#eaf2f0] disabled:opacity-50"
                    >
                      {isTestingConnection ? "Testing…" : "Test"}
                    </button>
                  </div>
                  <details className="disclosure-chevron settings-disclosure rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4">
                    <summary className="cursor-pointer py-3 text-xs font-semibold text-[var(--color-ink)]">
                      Context and response guidance
                    </summary>
                    <section className="space-y-3 border-t border-[var(--color-border)] py-4">
                      <p className="text-[11px] leading-5 text-slate-500">
                        These values help Noesis keep prompts compact. OpenCode
                        does not enforce this limit; Noesis uses it as guidance.
                      </p>
                      <div className="grid gap-3 shell:grid-cols-2">
                        <SettingsField label="Context window (tokens)">
                          <input
                            type="number"
                            min={LOCAL_CONTEXT_WINDOW_MIN}
                            max={LOCAL_CONTEXT_WINDOW_MAX}
                            step={256}
                            value={localContextWindowTokens}
                            onChange={(event) =>
                              setLocalContextWindowTokens(event.target.value)
                            }
                            className={settingsSelectClass}
                          />
                        </SettingsField>
                        <SettingsField label="Response length limit">
                          <input
                            type="number"
                            min={LOCAL_OUTPUT_TOKENS_MIN}
                            max={LOCAL_OUTPUT_TOKENS_MAX}
                            step={128}
                            value={localMaxOutputTokens}
                            onChange={(event) =>
                              setLocalMaxOutputTokens(event.target.value)
                            }
                            className={settingsSelectClass}
                          />
                        </SettingsField>
                      </div>
                    </section>
                  </details>
                </>
              ) : (
                <>
                  <SettingsField label="Provider preset">
                    <select
                      value={openAiPreset}
                      onChange={(event) =>
                        handleSelectOpenAiPreset(
                          event.target.value as OpenAiCompatiblePresetId
                        )
                      }
                      className={settingsDropdownClass}
                    >
                      <optgroup label="Cloud APIs">
                        {OPENAI_COMPATIBLE_PRESETS.filter(
                          (preset) => preset.kind === "cloud"
                        ).map((preset) => (
                          <option key={preset.id} value={preset.id}>
                            {preset.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Local servers">
                        {OPENAI_COMPATIBLE_PRESETS.filter(
                          (preset) => preset.kind === "local"
                        ).map((preset) => (
                          <option key={preset.id} value={preset.id}>
                            {preset.label}
                          </option>
                        ))}
                      </optgroup>
                      {OPENAI_COMPATIBLE_PRESETS.filter(
                        (preset) => preset.kind === "custom"
                      ).map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </SettingsField>

                  <section>
                    <h3 className="text-xs font-semibold text-slate-800">
                      {currentOpenAiPreset.label} API key{" "}
                      {!currentOpenAiPreset.requiresApiKey && (
                        <span className="font-normal text-slate-500">
                          (optional)
                        </span>
                      )}
                    </h3>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Saved on this device. Sent only to your chosen endpoint.
                    </p>
                    {currentOpenAiPreset.requiresApiKey &&
                      !currentOpenAiApiKey.trim() && (
                        <p className="mt-1 text-[11px] leading-4 text-amber-700">
                          Add your API key later. AI features need it to work.
                        </p>
                      )}
                    <div className="mt-2 flex gap-2">
                      <input
                        type={isOpenAiKeyVisible ? "text" : "password"}
                        value={currentOpenAiApiKey}
                        onChange={(event) =>
                          setOpenAiApiKeys((prev) => ({
                            ...prev,
                            [openAiPreset]: event.target.value,
                          }))
                        }
                        placeholder={
                          currentOpenAiPreset.requiresApiKey
                            ? `Paste ${currentOpenAiPreset.label} API key`
                            : "Optional API key (leave blank for local servers)"
                        }
                        autoComplete="off"
                        className="min-w-0 flex-1 rounded-lg border border-[#dedfdc] bg-[#fbfaf8] px-3 py-2.5 text-xs text-slate-800 focus:border-[#6f9ab6] focus:outline-none focus:ring-2 focus:ring-[#d9e7ef]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setIsOpenAiKeyVisible((visible) => !visible)
                        }
                        className="rounded-lg border border-[#dedfdc] px-3 text-slate-600 hover:bg-[#f8f7f4]"
                        aria-label={
                          isOpenAiKeyVisible ? "Hide API key" : "Show API key"
                        }
                      >
                        {isOpenAiKeyVisible ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={
                          isTestingConnection ||
                          (!openAiFastModel.trim() &&
                            !openAiSynthesisModel.trim()) ||
                          !localBaseUrl.trim() ||
                          (currentOpenAiPreset.requiresApiKey &&
                            !currentOpenAiApiKey.trim())
                        }
                        onClick={() => void handleConnectionTest()}
                        className="rounded-lg border border-[#d7e3e5] bg-[#f4f8f7] px-3 text-xs font-semibold text-[var(--color-ink)] hover:bg-[#eaf2f0] disabled:opacity-50"
                      >
                        {isTestingConnection ? "Testing…" : "Test"}
                      </button>
                    </div>
                    {currentOpenAiPreset.keyUrl && (
                      <a
                        href={currentOpenAiPreset.keyUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex text-[11px] font-semibold text-[var(--color-accent)] hover:underline"
                      >
                        Get an API key from {currentOpenAiPreset.label}
                      </a>
                    )}
                  </section>

                  <SettingsField label="Base URL">
                    <input
                      value={localBaseUrl}
                      onChange={(event) => setLocalBaseUrl(event.target.value)}
                      placeholder={
                        currentOpenAiPreset.defaultBaseUrl ||
                        "https://api.example.com/v1"
                      }
                      className={settingsSelectClass}
                    />
                    <p className="mt-1 text-[10px] leading-4 text-slate-500">
                      {currentOpenAiPreset.hint ??
                        "Enter the base URL, /v1 URL, or chat-completions URL; Noesis normalizes model discovery and chat routes."}
                    </p>
                  </SettingsField>

                  <details
                    open
                    className="disclosure-chevron settings-disclosure rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4"
                  >
                    <summary className="cursor-pointer py-3 text-xs font-semibold text-[var(--color-ink)]">
                      Model selection
                    </summary>
                    <div className="space-y-4 border-t border-[var(--color-border)] py-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] text-slate-500">
                          Choose separate models for quick tasks and deep lessons.
                        </p>
                        <button
                          type="button"
                          disabled={
                            isFetchingModels ||
                            !localBaseUrl.trim() ||
                            (currentOpenAiPreset.requiresApiKey &&
                              !currentOpenAiApiKey.trim())
                          }
                          onClick={() => void handleFetchLocalModels()}
                          className="shrink-0 rounded-lg border border-[#d7e3e5] bg-[#f4f8f7] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[#eaf2f0] disabled:opacity-50"
                        >
                          {isFetchingModels ? "Fetching…" : "Detect models"}
                        </button>
                      </div>

                      <SettingsField label="Quick model">
                        <input
                          value={openAiFastModel}
                          onChange={(event) =>
                            setOpenAiFastModel(event.target.value)
                          }
                          placeholder={currentOpenAiPreset.placeholderFastModel}
                          className={settingsSelectClass}
                        />
                        {availableLocalModels.length > 0 && (
                          <select
                            value={
                              availableLocalModels.includes(openAiFastModel)
                                ? openAiFastModel
                                : ""
                            }
                            onChange={(event) =>
                              setOpenAiFastModel(event.target.value)
                            }
                            className={`${settingsDropdownClass} mt-2`}
                          >
                            <option value="">Choose a detected model…</option>
                            {availableLocalModels.map((model) => (
                              <option key={model} value={model}>
                                {model}
                              </option>
                            ))}
                          </select>
                        )}
                      </SettingsField>

                      <SettingsField label="Main model">
                        <input
                          value={openAiSynthesisModel}
                          onChange={(event) =>
                            setOpenAiSynthesisModel(event.target.value)
                          }
                          placeholder={
                            currentOpenAiPreset.placeholderSynthesisModel
                          }
                          className={settingsSelectClass}
                        />
                        {availableLocalModels.length > 0 && (
                          <select
                            value={
                              availableLocalModels.includes(
                                openAiSynthesisModel
                              )
                                ? openAiSynthesisModel
                                : ""
                            }
                            onChange={(event) =>
                              setOpenAiSynthesisModel(event.target.value)
                            }
                            className={`${settingsDropdownClass} mt-2`}
                          >
                            <option value="">Choose a detected model…</option>
                            {availableLocalModels.map((model) => (
                              <option key={model} value={model}>
                                {model}
                              </option>
                            ))}
                          </select>
                        )}
                      </SettingsField>
                    </div>
                  </details>

                  <details className="disclosure-chevron settings-disclosure rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4">
                    <summary className="cursor-pointer py-3 text-xs font-semibold text-[var(--color-ink)]">
                      Advanced inference limits
                    </summary>
                    <section className="border-t border-[var(--color-border)] py-4">
                    <p className="mt-1 text-[11px] leading-5 text-slate-500">
                      These limits budget requests in Noesis; set the model
                      runtime to support the same or a larger context window.
                    </p>
                    <div className="mt-3 grid gap-3 shell:grid-cols-2">
                      <SettingsField label="Context window (tokens)">
                        <input
                          type="number"
                          min={LOCAL_CONTEXT_WINDOW_MIN}
                          max={LOCAL_CONTEXT_WINDOW_MAX}
                          step={256}
                          value={localContextWindowTokens}
                          onChange={(event) =>
                            setLocalContextWindowTokens(event.target.value)
                          }
                          className={settingsSelectClass}
                        />
                      </SettingsField>
                      <SettingsField label="Maximum response tokens">
                        <input
                          type="number"
                          min={LOCAL_OUTPUT_TOKENS_MIN}
                          max={LOCAL_OUTPUT_TOKENS_MAX}
                          step={128}
                          value={localMaxOutputTokens}
                          onChange={(event) =>
                            setLocalMaxOutputTokens(event.target.value)
                          }
                          className={settingsSelectClass}
                        />
                      </SettingsField>
                      <SettingsField label="Temperature (0-2)">
                        <input
                          type="number"
                          min={0}
                          max={2}
                          step={0.1}
                          value={localTemperature}
                          onChange={(event) =>
                            setLocalTemperature(event.target.value)
                          }
                          className={settingsSelectClass}
                        />
                      </SettingsField>
                      <SettingsField label="Top-p (0-1)">
                        <input
                          type="number"
                          min={0}
                          max={1}
                          step={0.05}
                          value={localTopP}
                          onChange={(event) => setLocalTopP(event.target.value)}
                          className={settingsSelectClass}
                        />
                      </SettingsField>
                    </div>
                    <p className="mt-2 text-[10px] text-slate-500">
                      {Number.isFinite(estimatedPromptTokenBudget)
                        ? `About ${estimatedPromptTokenBudget.toLocaleString()} tokens are available for your prompt.`
                        : "Enter a valid context and response token limit to see the prompt budget."}
                    </p>
                    </section>
                  </details>
                </>
              )}
              <details className="disclosure-chevron settings-disclosure rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4">
                <summary className="cursor-pointer py-3 text-xs font-semibold text-[var(--color-ink)]">
                  Lesson generation preferences
                </summary>
                <div className="space-y-5 border-t border-[var(--color-border)] py-4">
              <SettingsField label="Lesson detail">
                <select
                  value={lessonDepth}
                  onChange={(event) =>
                    setLessonDepth(
                      event.target.value as typeof lessonDepth
                    )
                  }
                  className={settingsDropdownClass}
                >
                  <option value="quick">Quick</option>
                  <option value="standard">Balanced (recommended)</option>
                  <option value="detailed">Detailed</option>
                </select>
              </SettingsField>
              <SettingsField label="Creativity preset">
                <select
                  value={creativityPreset}
                  onChange={(event) =>
                    setCreativityPreset(
                      event.target.value as typeof creativityPreset
                    )
                  }
                  className={settingsDropdownClass}
                >
                  <option value="focused">Focused</option>
                  <option value="balanced">Balanced</option>
                  <option value="exploratory">Exploratory</option>
                </select>
              </SettingsField>
                </div>
              </details>
            </>
          )}

          {section === "canvas" && (
            <>
              <SettingsField label="Appearance mode">
                <SegmentedSetting
                  value={preferences.appearanceMode}
                  options={[
                    ["dark", "Dark"],
                    ["light", "Light"],
                  ]}
                  onChange={(value) => {
                    const mode = value as "dark" | "light";
                    updateAppearance(
                      mode,
                      mode === "dark"
                        ? preferences.lastDarkThemeId
                        : preferences.lastLightThemeId
                    );
                  }}
                />
              </SettingsField>
              <SettingsField label="Theme">
                <p className="mb-2 text-[11px] leading-4 text-[var(--color-muted)]">
                  Preview palettes. Save preferences to keep your selection.
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {APP_THEME_OPTIONS.filter(
                    (theme) => theme.mode === preferences.appearanceMode
                  ).map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      data-guide-action="appearance-choice"
                      aria-label={`${theme.label}${
                        preferences.theme === theme.id ? ", selected" : ""
                      }`}
                      aria-pressed={preferences.theme === theme.id}
                      onClick={() =>
                        updateAppearance(preferences.appearanceMode, theme.id)
                      }
                      className={`rounded-[var(--radius-card)] p-2 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] ${
                        preferences.theme === theme.id
                          ? "bg-[var(--color-selected)] ring-1 ring-[var(--color-accent)]/40 shadow-[0_1px_2px_rgba(15,23,42,0.06)]"
                          : "bg-transparent ring-1 ring-[var(--color-border)] hover:bg-[var(--color-panel-subtle)] hover:ring-[var(--color-border-strong)]"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="mb-2 flex h-14 overflow-hidden rounded-[calc(var(--radius-control)-1px)] ring-1 ring-black/10"
                        style={{ backgroundColor: theme.swatches[0] }}
                      >
                        <span
                          className="flex w-1/4 shrink-0 flex-col gap-1 p-1.5"
                          style={{ backgroundColor: theme.swatches[1] }}
                        >
                          <span
                            className="h-1 w-3/4 rounded-full"
                            style={{ backgroundColor: theme.swatches[2] }}
                          />
                          <span
                            className="h-1 w-full rounded-full opacity-40"
                            style={{ backgroundColor: theme.swatches[0] }}
                          />
                          <span
                            className="h-1 w-2/3 rounded-full opacity-40"
                            style={{ backgroundColor: theme.swatches[0] }}
                          />
                        </span>
                        <span className="min-w-0 flex-1 p-1.5">
                          <span
                            className="flex h-full flex-col justify-between rounded-md p-1.5"
                            style={{ backgroundColor: theme.swatches[1] }}
                          >
                            <span
                              className="h-1 w-2/3 rounded-full opacity-40"
                              style={{ backgroundColor: theme.swatches[0] }}
                            />
                            <span
                              className="h-1 w-2/5 rounded-full"
                              style={{ backgroundColor: theme.swatches[2] }}
                            />
                          </span>
                        </span>
                      </span>
                      <span className="flex min-w-0 items-center justify-between gap-1.5">
                        <span className="truncate text-[10px] font-semibold text-[var(--color-ink)]">
                          {theme.label}
                        </span>
                        {preferences.theme === theme.id && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-[9px] font-semibold text-[var(--color-accent)]">
                            <Check className="h-3 w-3" aria-hidden="true" />
                            Selected
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              </SettingsField>
              <SettingsField label="Font family">
                <select
                  value={preferences.fontFamily}
                  onChange={(event) =>
                    setPreferences({
                      ...preferences,
                      fontFamily: event.target.value as UserPreferences["fontFamily"],
                    })
                  }
                  className={settingsDropdownClass}
                >
                  <option value="system">System default</option>
                  <option value="geometric">Modern geometric</option>
                  <option value="editorial">Editorial serif</option>
                  <option value="hyperlegible">Atkinson Hyperlegible</option>
                  <option value="monospace">Developer monospace</option>
                </select>
              </SettingsField>
              <SettingsField label="Reading scale">
                <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="reading-scale"
                      className="text-xs font-medium text-[var(--color-ink)]"
                    >
                      Reading size
                    </label>
                    <output
                      className="rounded-full bg-[var(--color-accent-soft)] px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-[var(--color-accent)]"
                    >
                      {preferences.readingScale}%
                    </output>
                  </div>
                  <input
                    id="reading-scale"
                    type="range"
                    min={READING_SCALE_OPTIONS[0]}
                    max={READING_SCALE_OPTIONS[READING_SCALE_OPTIONS.length - 1]}
                    step={5}
                    value={preferences.readingScale}
                    aria-label="Reading scale"
                    aria-valuetext={`${preferences.readingScale}%`}
                    onChange={(event) => {
                      const readingScale = READING_SCALE_OPTIONS.find(
                        (scale) => scale === Number(event.currentTarget.value)
                      );
                      if (readingScale === undefined) return;
                      setPreferences({ ...preferences, readingScale });
                    }}
                    className="mt-3 w-full cursor-pointer accent-[var(--color-accent)]"
                  />
                  <div className="mt-1 flex justify-between text-[9px] text-[var(--color-muted)]">
                    <span>85% · Compact</span>
                    <span>100% · Default</span>
                    <span>120% · Large</span>
                  </div>
                  <div className="mt-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2">
                    <p className="text-[10px] text-[var(--color-muted)]">
                      Reading preview
                    </p>
                    <p
                      className="mt-1 leading-relaxed text-[var(--color-ink)]"
                      style={{
                        fontSize: `${(preferences.readingScale / 100) * 0.875}rem`,
                      }}
                    >
                      Make lesson text comfortable to read.
                    </p>
                  </div>
                  <p className="mt-2 text-[10px] leading-4 text-[var(--color-muted)]">
                    Adjusts lesson and Tutor text. Limited to 85%-120%.
                  </p>
                </div>
              </SettingsField>
              <SettingsField label="Motion">
                <label className="flex items-center justify-between gap-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-3">
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-[var(--color-ink)]">
                      Reduce motion
                    </span>
                    <span className="mt-1 block text-[11px] leading-4 text-[var(--color-muted)]">
                      Minimize animations and transitions. System motion
                      preferences are always respected.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={preferences.reduceMotion}
                    onChange={(event) =>
                      setPreferences({
                        ...preferences,
                        reduceMotion: event.target.checked,
                      })
                    }
                    className="h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                  />
                </label>
              </SettingsField>
              <SettingsField label="Text visibility">
                <label className="flex items-center justify-between gap-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-3">
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-[var(--color-ink)]">
                      High-contrast text
                    </span>
                    <span className="mt-1 block text-[11px] leading-4 text-[var(--color-muted)]">
                      Strengthen text contrast while keeping your theme colors.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={preferences.highContrastText}
                    onChange={(event) =>
                      setPreferences({
                        ...preferences,
                        highContrastText: event.target.checked,
                      })
                    }
                    className="h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                  />
                </label>
              </SettingsField>
              <details className="disclosure-chevron settings-disclosure rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-4">
                <summary className="cursor-pointer py-3 text-xs font-semibold text-[var(--color-ink)]">
                  Advanced
                </summary>
                <div className="space-y-5 border-t border-[var(--color-border)] py-4">
              <SettingsField label="Canvas background">
                <label className="flex items-center justify-between rounded-[var(--radius-card)] border border-[#e7e7e1] bg-[#fbfaf8] px-3 py-3 text-xs text-slate-700">
                  <span>Show canvas dots</span>
                  <input
                    type="checkbox"
                    checked={preferences.showCanvasDots}
                    onChange={(event) =>
                      setPreferences({
                        ...preferences,
                        showCanvasDots: event.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-[var(--color-accent-button)]"
                  />
                </label>
              </SettingsField>
              <SettingsField label="Connector style">
                <SegmentedSetting
                  value={preferences.edgeRouting}
                  options={[
                    ["curved", "Curved"],
                    ["orthogonal", "Stepped"],
                  ]}
                  onChange={(value) =>
                    setPreferences({
                      ...preferences,
                      edgeRouting: value as UserPreferences["edgeRouting"],
                    })
                  }
                />
              </SettingsField>
              <SettingsField label="Spacing">
                <SegmentedSetting
                  value={preferences.nodeDensity}
                  options={[
                    ["comfortable", "Comfortable"],
                    ["compact", "Compact"],
                  ]}
                  onChange={(value) =>
                    setPreferences({
                      ...preferences,
                      nodeDensity: value as UserPreferences["nodeDensity"],
                    })
                  }
                />
              </SettingsField>
              <SettingsField label="Window">
                {isAndroidApp() ? (
                  <p className="rounded-[var(--radius-card)] border border-[#e7e7e1] bg-[#fbfaf8] px-3 py-3 text-xs leading-5 text-slate-600">
                    Android always uses the full-screen app layout.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <label className="flex items-center justify-between rounded-[var(--radius-card)] border border-[#e7e7e1] bg-[#fbfaf8] px-3 py-3 text-xs text-slate-700">
                      <span>Launch in fullscreen</span>
                      <input
                        type="checkbox"
                        checked={preferences.launchInFullscreen}
                        onChange={(event) =>
                          setPreferences({
                            ...preferences,
                            launchInFullscreen: event.target.checked,
                          })
                        }
                        className="h-4 w-4 accent-[var(--color-accent-button)]"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        void setNativeFullscreen(!isFullscreen)
                          .then(setIsFullscreen)
                          .catch((error: unknown) =>
                            onToast(
                              toUserErrorMessage(
                                error,
                                "Couldn't change fullscreen mode."
                              )
                            )
                          )
                      }
                      className="w-full rounded-[var(--radius-card)] border border-[#e7e7e1] bg-[#fbfaf8] px-3 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-white"
                    >
                      {isFullscreen ? "Exit fullscreen now" : "Enter fullscreen now"}
                    </button>
                  </div>
                )}
              </SettingsField>
                </div>
              </details>
            </>
          )}

          {section === "plugins" && (
            <section className="space-y-3">
              <p className="text-[11px] leading-5 text-slate-600">
                Enable built-in study tools. Large plugin runtimes are
                downloaded only when you choose; custom executable plugins are
                not supported.
              </p>
              {BUILT_IN_PLUGINS.map((plugin) => {
                const enabled = enabledPluginIds.includes(plugin.id);
                return (
                  <div
                    key={plugin.id}
                    className="flex items-start justify-between gap-4 rounded-[var(--radius-card)] border border-[#e7e7e1] bg-[#fbfaf8] px-3 py-3"
                  >
                    <div className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-800">
                        {plugin.name}
                      </span>
                      <span className="mt-1 block text-[10px] leading-4 text-slate-500">
                        {plugin.description}
                      </span>
                      {plugin.id === KOKORO_TTS_PLUGIN_ID && enabled && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.preventDefault();
                            setSection("voice");
                          }}
                          className="mt-2 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Volume2 className="h-3 w-3" />
                          Configure and download voice model
                        </button>
                      )}
                      {plugin.id === DRAWIO_PLUGIN_ID && (
                        <div className="mt-3 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full border px-2 py-1 text-[10px] font-medium ${
                                drawioRuntime.status?.installed
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : "border-slate-200 bg-white text-slate-600"
                              }`}
                            >
                              {drawioRuntime.isChecking
                                ? "Checking editor…"
                                : drawioRuntime.status?.installed
                                  ? `Ready · ${formatPluginSize(drawioRuntime.status.installedSizeBytes)}`
                                  : `Optional download · ${formatPluginSize(drawioRuntime.status?.downloadSizeBytes ?? DRAWIO_DOWNLOAD_SIZE_BYTES)}`}
                            </span>
                            <button
                              type="button"
                              disabled={
                                drawioRuntime.isChecking ||
                                drawioRuntime.isDownloading ||
                                drawioRuntime.status?.installed === true
                              }
                              onClick={(event) => {
                                event.preventDefault();
                                void drawioRuntime.download();
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent-button)] px-2.5 py-1.5 text-[10px] font-semibold text-[var(--color-accent-foreground)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Download className="h-3 w-3" />
                              {drawioRuntime.isDownloading
                                ? "Downloading·"
                                : drawioRuntime.status?.installed
                                  ? "Downloaded"
                                  : "Download full editor"}
                            </button>
                          </div>
                          {drawioRuntime.isDownloading && (
                            <div
                              className="space-y-1"
                              role="status"
                              aria-live="polite"
                            >
                              <div className="flex justify-between text-[10px] text-slate-500">
                                <span>
                                  Downloading full Draw.io editor
                                </span>
                                <span>
                                  {drawioRuntime.progress?.percent ?? 0}%
                                </span>
                              </div>
                              <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className="h-full bg-[var(--color-accent-button)] transition-[width]"
                                  style={{
                                    width: `${drawioRuntime.progress?.percent ?? 0}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}
                          {drawioRuntime.error && (
                            <p
                              role="alert"
                              className="text-[10px] leading-4 text-rose-700"
                            >
                              {drawioRuntime.error}
                            </p>
                          )}
                          <span className="block text-[10px] leading-4 text-slate-500">
                            Downloading installs the official offline editor
                            separately from Noesis. Enable the plugin after it
                            finishes.
                          </span>
                        </div>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={
                        plugin.id === DRAWIO_PLUGIN_ID &&
                        !drawioRuntime.status?.installed &&
                        !enabled
                      }
                      onChange={(event) => {
                        setEnabledPluginIds((current) =>
                          event.target.checked
                            ? [...new Set([...current, plugin.id])]
                            : current.filter((id) => id !== plugin.id)
                        );
                      }}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent-button)]"
                      aria-label={`Enable ${plugin.name}`}
                      title={
                        plugin.id === DRAWIO_PLUGIN_ID &&
                        !drawioRuntime.status?.installed
                          ? "Download the full editor before enabling this plugin."
                          : undefined
                      }
                    />
                  </div>
                );
              })}
            </section>
          )}

          {section === "voice" && (
            <KokoroVoiceSettings
              preferences={preferences}
              onUpdatePreferences={setPreferences}
              kokoroEnabled={enabledPluginIds.includes(KOKORO_TTS_PLUGIN_ID)}
              onToast={onToast}
            />
          )}

          {section === "study" && (
            <>
              <SettingsField label="Quiz pass score">
                <select
                  value={preferences.masteryPassThreshold}
                  onChange={(event) =>
                    setPreferences({
                      ...preferences,
                      masteryPassThreshold: Number(
                        event.target.value
                      ) as UserPreferences["masteryPassThreshold"],
                    })
                  }
                  className={settingsDropdownClass}
                >
                  <option value={70}>70%</option>
                  <option value={80}>80% (recommended)</option>
                  <option value={90}>90%</option>
                </select>
              </SettingsField>
              {enabledPluginIds.includes(FLASHCARDS_PLUGIN_ID) && (
                <SettingsField label="Daily flashcard review limit">
                  <select
                    value={preferences.dailyReviewLimit}
                    onChange={(event) =>
                      setPreferences({
                        ...preferences,
                        dailyReviewLimit: Number(
                          event.target.value
                        ) as UserPreferences["dailyReviewLimit"],
                      })
                    }
                    className={settingsDropdownClass}
                  >
                    <option value={10}>10 cards per day</option>
                    <option value={20}>20 cards per day</option>
                    <option value={40}>40 cards per day</option>
                    <option value={0}>No daily limit</option>
                  </select>
                  <p className="mt-1.5 text-[10px] text-slate-500">
                    {preferences.dailyReviewLimit === 0
                      ? "All cards that are due are included."
                      : `Reviews completed today: ${Math.min(
                          preferences.dailyReviewLimit,
                          getReviewsCompletedToday()
                        )} / ${preferences.dailyReviewLimit}`}
                  </p>
                </SettingsField>
              )}
              <label className="flex items-center justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-3 text-xs text-[var(--color-ink)]">
                <span>Sound effects</span>
                <input
                  type="checkbox"
                  checked={soundEffectsEnabled}
                  onChange={(event) =>
                    handleToggleSoundEffects(event.target.checked)
                  }
                  className="h-4 w-4 accent-[var(--color-accent-button)]"
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-3 text-xs text-[var(--color-ink)]">
                <div className="min-w-0">
                  <span className="block">Haptic feedback</span>
                  {!hapticsSupported && (
                    <span className="mt-0.5 block text-[10px] text-[var(--color-muted)]">
                      Uses subtle vibration on supported mobile devices.
                    </span>
                  )}
                </div>
                <input
                  type="checkbox"
                  checked={hapticFeedbackEnabled}
                  onChange={(event) =>
                    handleToggleHapticFeedback(event.target.checked)
                  }
                  className="h-4 w-4 shrink-0 accent-[var(--color-accent-button)]"
                />
              </label>
              <label className="flex items-center justify-between rounded-[var(--radius-card)] border border-[#e7e7e1] bg-[#fbfaf8] px-3 py-3 text-xs text-slate-700">
                <span>Show guide on startup</span>
                <input
                  type="checkbox"
                  checked={preferences.showAppTutorial}
                  onChange={(event) =>
                    updateShowGuideOnStartup(event.target.checked)
                  }
                  className="h-4 w-4 accent-[var(--color-accent-button)]"
                />
              </label>
            </>
          )}

          {section === "vault" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <StatCard label="Study spaces" value={stats?.workspaceCount} />
                <StatCard label="Concepts" value={stats?.nodeCount} />
                <StatCard label="Documents" value={stats?.documentCount} />
                <StatCard label="Searchable parts" value={stats?.chunkCount} />
                <StatCard
                  label="Storage size"
                  value={
                    stats
                      ? `${(stats.databaseSizeBytes / (1024 * 1024)).toFixed(2)} MB`
                      : undefined
                  }
                />
              </div>
              <section
                aria-labelledby="local-backup-heading"
                className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-4"
              >
                <h3
                  id="local-backup-heading"
                  className="text-xs font-semibold text-[var(--color-ink)]"
                >
                  Local backup
                </h3>
                <p className="mt-1 text-[11px] leading-5 text-[var(--color-muted)]">
                  Back up study data, extracted document text, boards, and
                  saved preferences. Original imported files aren't retained.
                  AI credentials are excluded and stay on this device. Backup
                  files aren't encrypted; save them somewhere private.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={
                      isCreatingBackup || isCheckingBackup || isRestoringBackup
                    }
                    onClick={() => void handleCreateBackup()}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--color-accent-button)] px-3 py-2 text-[11px] font-semibold text-[var(--color-accent-foreground)] transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {isCreatingBackup ? "Creating backup·" : "Create backup"}
                  </button>
                  <button
                    type="button"
                    disabled={
                      isCreatingBackup || isCheckingBackup || isRestoringBackup
                    }
                    onClick={() => void handleChooseBackup()}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-[11px] font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-50"
                  >
                    <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                    {isCheckingBackup ? "Checking backup·" : "Choose backup"}
                  </button>
                </div>
                {restoreCandidate && (
                  <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
                    <p className="text-[11px] font-semibold">
                      Restore {restoreCandidate.split(/[\\/]/).pop()}?
                    </p>
                    <p className="mt-1 text-[10px] leading-4">
                      This replaces your local study data and preferences.
                      Your current AI credentials are preserved; the backup
                      contains none. Noesis will restart to apply it.
                    </p>
                    <div className="mt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={isRestoringBackup}
                        onClick={() => setRestoreCandidate(null)}
                        className="min-h-9 rounded-lg border border-amber-400 px-3 py-1.5 text-[10px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isRestoringBackup}
                        onClick={() => void handleRestoreBackup()}
                        className="min-h-9 rounded-lg bg-amber-900 px-3 py-1.5 text-[10px] font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-50"
                      >
                        {isRestoringBackup ? "Restoring·" : "Restore and restart"}
                      </button>
                    </div>
                  </div>
                )}
                {backupStatus && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="mt-2 text-[10px] leading-4 text-[var(--color-muted)]"
                  >
                    {backupStatus}
                  </p>
                )}
              </section>
              <div className="rounded-[var(--radius-card)] border border-[#e7e7e1] bg-[#fbfaf8] p-4">
                <h3 className="text-xs font-semibold text-slate-800">
                  Storage and search
                </h3>
                <p className="mt-1 text-[11px] leading-5 text-slate-500">
                  Rebuild search, optimize storage, or clear quiz cache. Documents and graphs stay intact.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isMaintaining}
                    onClick={() =>
                      void runMaintenance(rebuildVaultIndex, "Vault search index rebuilt.")
                    }
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-[#dce4e5] bg-white px-2 py-2 text-[10px] font-semibold text-slate-700 hover:bg-[#f5f7f5] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Rebuild search index
                  </button>
                  <button
                    type="button"
                    disabled={isMaintaining}
                    onClick={() =>
                      void runMaintenance(compactDatabase, "Storage optimized.")
                    }
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-[#dce4e5] bg-white px-2 py-2 text-[10px] font-semibold text-slate-700 hover:bg-[#f5f7f5] disabled:opacity-50"
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    Optimize storage
                  </button>
                  <button
                    type="button"
                    disabled={isMaintaining}
                    onClick={() => void requestClearQuizCache()}
                    className="col-span-2 rounded-lg border border-[#eadfda] bg-white px-2 py-2 text-[10px] font-semibold text-[var(--color-ink)] hover:bg-[#fcf7f5] disabled:opacity-50"
                  >
                    Clear generated quiz cache
                  </button>
                  <button
                    type="button"
                    disabled={
                      isMaintaining ||
                      isCreatingBackup ||
                      isCheckingBackup ||
                      isRestoringBackup
                    }
                    onClick={() => setIsClearAllDataRequested(true)}
                    className="col-span-2 inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-rose-300 bg-[var(--color-panel)] px-3 py-2 text-[11px] font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Trash2
                      className="h-3.5 w-3.5 text-rose-700"
                      aria-hidden="true"
                    />
                    Clear all database data
                  </button>
                </div>
              </div>
            </>
          )}

          {section === "privacy" && <PrivacyTermsContent />}

          {section === "shortcuts" && (
            <section className="space-y-2">
              <p className="text-[11px] leading-5 text-[var(--color-muted)]">
                Shortcuts work when you are not typing in a field.
              </p>
              {[
                ["Ctrl + J", "Show or hide the Tutor"],
                ["Ctrl + Shift + J", "Toggle expanded Tutor"],
                ["Ctrl + 1-5", "Switch between Home, Calendar, Learn, Study, and Excalidraw (when enabled)"],
                ["Ctrl + \\", "Show or hide the sidebar"],
                ["Ctrl + Shift + D", "Toggle light / dark mode"],
                ["Ctrl + N", "Create study space"],
                ["Ctrl + Shift + V", "Open document vault"],
                ["Ctrl + Shift + A", "Open archive"],
                ["Ctrl + ,", "Open settings"],
                ["F11 / Ctrl + Shift + F", "Toggle fullscreen"],
                ["Ctrl + Z", "Undo the last study space edit"],
                ["Ctrl + Y / Ctrl + Shift + Z", "Redo a study space edit"],
                ["Esc", "Close the topmost popup or dialog"],
                ["Space", "Reveal a flashcard answer"],
                ["1-4", "Rate a revealed flashcard"],
              ].map(([shortcut, action]) => (
                <div
                  key={shortcut}
                  className="flex items-center justify-between gap-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-2.5"
                >
                  <kbd className="shrink-0 rounded-md border border-[var(--color-border)] bg-[var(--color-panel)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--color-ink)]">
                    {shortcut}
                  </kbd>
                  <span className="text-right text-[11px] text-[var(--color-muted)]">
                    {action}
                  </span>
                </div>
              ))}
            </section>
          )}
        </div>

        <footer className="settings-footer flex justify-end gap-2 border-t border-[var(--color-border)] px-6 py-3">
          <button
            type="button"
            onClick={requestClose}
            className="rounded-lg px-3 py-2 text-xs text-slate-600 transition hover:bg-[#f3f2ee]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg bg-[var(--color-accent-button)] px-4 py-2 text-xs font-semibold text-[var(--color-accent-foreground)] transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent-button)]"
          >
            Save preferences
          </button>
        </footer>
      </div>
    </form>
    {quizCacheDeleteCount !== null && (
      <ConfirmDeleteModal
        title="Clear generated quiz cache?"
        itemName="Generated quizzes"
        description="Saved quiz records will be removed. You can generate quizzes again."
        deleteLabel="Clear cache"
        impactItems={[
          { label: "Cached quizzes", value: quizCacheDeleteCount },
        ]}
        onCancel={() => setQuizCacheDeleteCount(null)}
        onConfirm={confirmClearQuizCache}
        onError={(error: unknown) =>
          onToast(
            toUserErrorMessage(error, "Couldn't clear generated quiz cache.")
          )
        }
      />
    )}
    {isClearAllDataRequested && (
      <ConfirmDeleteModal
        title="Clear all database data?"
        itemName="All local study records"
        description="This permanently removes all study data from the database, including study spaces, concepts, quizzes, flashcards, documents and extracted text, boards, curricula, Tutor conversations, and calendar events."
        confirmationPhrase="CLEAR ALL DATA"
        deleteLabel="Clear all data"
        onCancel={() => setIsClearAllDataRequested(false)}
        onConfirm={confirmClearAllDatabaseData}
        onError={(error: unknown) =>
          onToast(
            toUserErrorMessage(
              error,
              "Couldn't clear all database data. Check the database and retry."
            )
          )
        }
      >
        <p className="mt-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3 text-xs leading-5 text-[var(--color-ink)]">
          This cannot be undone. Create a backup first from Storage if you may
          want to restore this data. Your saved app preferences and AI
          credentials are stored separately and will be kept. Unsaved changes
          in this Settings window will be discarded when Noesis restarts.
        </p>
      </ConfirmDeleteModal>
    )}
    {showUnsavedChanges && (
      <div
        className="fixed inset-0 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm" style={{ zIndex: "var(--z-confirm)" }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            setShowUnsavedChanges(false);
          }
        }}
      >
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="unsaved-settings-title"
          className="w-full max-w-[380px] rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel)] p-5 text-[var(--color-ink)] shadow-2xl"
        >
          <h2
            id="unsaved-settings-title"
            className="text-sm font-semibold"
          >
            Discard unsaved changes?
          </h2>
          <p className="mt-2 text-xs leading-5 text-[var(--color-muted)]">
            Your settings stay unchanged unless you save.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowUnsavedChanges(false)}
              className="rounded-lg border border-[var(--color-border)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-hover)]"
            >
              Keep editing
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[var(--color-accent-button)] px-3.5 py-2 text-xs font-semibold text-[var(--color-accent-foreground)] hover:brightness-95"
            >
              Discard changes
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}


