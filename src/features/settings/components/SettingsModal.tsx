import { useEffect, useRef, useState } from "react";
import { open as openFileDialog, save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  ArrowLeft,
  Archive,
  Camera,
  Check,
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
  UserRound,
  Volume2,
  X,
} from "lucide-react";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { ToggleSwitch } from "../../../shared/ui/ToggleSwitch";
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
  FLAGSHIP_THEME_OPTIONS,
  isFlagshipTheme,
  SECONDARY_THEME_OPTIONS,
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
  getActiveSoundPack,
  getSoundVolume,
  isSoundEnabled,
  playCorrectCue,
  playTapCue,
  previewSoundPack,
  setActiveSoundPack,
  setSoundEnabled,
  setSoundVolume,
} from "../../../lib/sound";
import { getAtelierUnlocks } from "../../../db/repositories/folioRepo";
import {
  ATELIER_ITEMS,
  type SoundPackId,
} from "../../../lib/atelierCatalog";
import {
  loadHabitReminderSettings,
  saveHabitReminderSettings,
} from "../../../utils/habitReminders";
import {
  isQuizAutoAdvanceEnabled,
  setCalmModeEnabled,
  setQuizAutoAdvanceEnabled,
  useCalmMode,
} from "../../../lib/calmMode";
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
  SettingsRow,
  SettingsSection,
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
  const [soundVolume, setSoundVolumeState] = useState(() => getSoundVolume());
  const [activeSoundPack, setActiveSoundPackState] = useState<SoundPackId>(
    () => getActiveSoundPack()
  );
  const [unlockedSoundPacks, setUnlockedSoundPacks] = useState<
    ReadonlySet<SoundPackId>
  >(() => new Set<SoundPackId>(["default"]));
  useEffect(() => {
    let active = true;
    void getAtelierUnlocks()
      .then((unlocks) => {
        if (!active) return;
        const unlockedIds = new Set(unlocks.map((entry) => entry.itemId));
        const packs = new Set<SoundPackId>(["default"]);
        for (const item of ATELIER_ITEMS) {
          if (item.category === "sound" && item.soundPackId && unlockedIds.has(item.id)) {
            packs.add(item.soundPackId);
          }
        }
        setUnlockedSoundPacks(packs);
      })
      .catch(() => {
        // Keep default pack available if unlocks cannot be loaded.
      });
    return () => {
      active = false;
    };
  }, [gamificationProgress?.inkBalance]);
  const [habitReminder, setHabitReminder] = useState(() =>
    loadHabitReminderSettings()
  );
  const handleToggleSoundEffects = (enabled: boolean) => {
    setSoundEffectsEnabled(enabled);
    setSoundEnabled(enabled);
    if (enabled) playCorrectCue();
  };
  const handleChangeSoundVolume = (nextVolume: number) => {
    setSoundVolumeState(nextVolume);
    setSoundVolume(nextVolume);
  };
  const handleSelectSoundPack = (pack: SoundPackId) => {
    setActiveSoundPackState(pack);
    setActiveSoundPack(pack);
    previewSoundPack(pack);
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
  const calmModeEnabled = useCalmMode();
  const [quizAutoAdvanceEnabled, setQuizAutoAdvanceEnabledState] = useState(() =>
    isQuizAutoAdvanceEnabled()
  );
  const handleToggleQuizAutoAdvance = (enabled: boolean) => {
    setQuizAutoAdvanceEnabledState(enabled);
    setQuizAutoAdvanceEnabled(enabled);
  };
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => window.matchMedia(`(max-width: ${SHELL_BREAKPOINT - 0.02}px)`).matches
  );
  const showShortcuts = !isAndroidApp() && !isMobileViewport;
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
  const allSectionGroups: Array<{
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
          icon: UserRound,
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
          title: "Study & Motivation",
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
  const sectionGroups = allSectionGroups
    .map((group) => ({
      ...group,
      items: showShortcuts
        ? group.items
        : group.items.filter((item) => item.id !== "shortcuts"),
    }))
    .filter((group) => group.items.length > 0);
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
  const [webGroundingMode, setWebGroundingMode] = useState(
    initial.webGroundingMode ?? "auto"
  );
  const [webSearchProvider, setWebSearchProvider] = useState(
    initial.webSearchProvider ?? "auto"
  );
  const [webSearchApiKey, setWebSearchApiKey] = useState(
    initial.webSearchApiKey ?? ""
  );
  const [searxngBaseUrl, setSearxngBaseUrl] = useState(
    initial.searxngBaseUrl ?? ""
  );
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
  const [mobileSettingsPage, setMobileSettingsPage] = useState<
    "navigation" | "section"
  >(() =>
    window.matchMedia(`(max-width: ${SHELL_BREAKPOINT - 0.02}px)`).matches && !guideSectionRequest
      ? "navigation"
      : "section"
  );
  const isMobileNavigation =
    isMobileViewport && mobileSettingsPage === "navigation";
  const [showUnsavedChanges, setShowUnsavedChanges] = useState(false);
  const [pendingExitAction, setPendingExitAction] = useState<
    "close" | "archive" | "guide"
  >("close");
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
  const [morePalettesOpen, setMorePalettesOpen] = useState(
    () => !isFlagshipTheme(store.preferences.theme)
  );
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
    webGroundingMode,
    webSearchProvider,
    webSearchApiKey,
    searxngBaseUrl,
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

  const runExitAction = (action: "close" | "archive" | "guide") => {
    onClose();
    if (action === "archive") onOpenArchive();
    else if (action === "guide") onOpenGuide();
  };

  const requestExit = (action: "close" | "archive" | "guide" = "close") => {
    if (hasUnsavedChanges) {
      setPendingExitAction(action);
      setShowUnsavedChanges(true);
      return;
    }
    runExitAction(action);
  };

  const requestClose = () => requestExit("close");

  const dismissUnsavedChanges = () => {
    setShowUnsavedChanges(false);
    setPendingExitAction("close");
  };

  const lastCloseRequest = useRef(closeRequest);
  useEffect(() => {
    if (lastCloseRequest.current === closeRequest) return;
    lastCloseRequest.current = closeRequest;
    requestClose();
  }, [closeRequest, hasUnsavedChanges]);

  useEffect(() => {
    const mobileViewport = window.matchMedia(`(max-width: ${SHELL_BREAKPOINT - 0.02}px)`);
    const updateViewport = () => setIsMobileViewport(mobileViewport.matches);
    updateViewport();
    mobileViewport.addEventListener("change", updateViewport);
    return () => mobileViewport.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    if (!showShortcuts && section === "shortcuts") {
      setSection("profile");
    }
  }, [showShortcuts, section]);

  useEffect(() => {
    if (guideSectionRequest) {
      setSection(guideSectionRequest.section);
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
        dismissUnsavedChanges();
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
      if (showUnsavedChanges) dismissUnsavedChanges();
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
        webGroundingMode,
        webSearchProvider,
        webSearchApiKey,
        searxngBaseUrl,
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
      className="settings-form settings-shell flex w-full max-w-[940px] overflow-hidden rounded-modal border border-hairline bg-raised text-ink-1 shadow-overlay"
    >
      <aside
        aria-hidden={isMobileViewport && !isMobileNavigation}
        inert={isMobileViewport && !isMobileNavigation}
        data-mobile-visible={isMobileNavigation ? "true" : "false"}
        className="settings-sections flex w-[224px] shrink-0 flex-col border-r border-hairline bg-rail py-3 px-2.5"
      >
        <div className="settings-sidebar-heading flex shrink-0 items-center gap-2 px-2 py-1.5 text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
          <button
            ref={mobileNavigationBackRef}
            type="button"
            onClick={requestClose}
            className="settings-mobile-nav-back items-center gap-1 rounded-control px-2 py-1.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
            aria-label="Back to app"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            <span>Back</span>
          </button>
          <div className="flex items-center gap-2">
            <KeyRound className="hidden h-4 w-4 text-ink-2 shell:block" strokeWidth={ICON_STROKE_WIDTH} />
            <span>Settings</span>
          </div>
        </div>
        <div className="settings-navigation-scroll mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden">
          <nav aria-label="Settings sections" className="space-y-3.5">
            {sectionGroups.map((group) => (
              <div key={group.group} className="space-y-0.5">
                <p className="px-2.5 pb-1 text-[12px] font-medium text-ink-3">
                  {group.label}
                </p>
                <div className="space-y-0.5">
                  {group.items.map(({ id, title, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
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
                        setMobileSettingsPage("section");
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                        section === id
                          ? "bg-[var(--color-selected)] font-medium text-ink-1"
                          : "font-normal text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          section === id ? "text-accent" : "text-ink-3"
                        }`}
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{title}</span>
                      </span>
                      {isMobileNavigation && (
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-ink-3"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </nav>

          <div className="space-y-0.5 border-t border-hairline pt-3">
            <p className="px-2.5 pb-1 text-[12px] font-medium text-ink-3">
              More
            </p>
            <button
              type="button"
              onClick={() => requestExit("archive")}
              className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-[13px] font-normal text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
            >
              <Archive className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} />
              Archive
            </button>
            <button
              type="button"
              onClick={() => requestExit("guide")}
              className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-[13px] font-normal text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
            >
              <CircleHelp className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} />
              App guide
            </button>
          </div>

          <UpdateIndicator onToast={onToast} />
        </div>
        {isMobileNavigation && hasUnsavedChanges && (
          <div className="settings-mobile-save border-t border-hairline pt-3">
            <button
              type="submit"
              className="min-h-12 w-full rounded-control bg-accent-btn px-4 py-2 text-[14px] font-medium text-accent-fg transition-opacity hover:brightness-105"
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
        className="settings-main flex min-w-0 flex-1 flex-col bg-raised"
      >
        <header className="settings-main-header flex items-center justify-between border-b border-hairline px-6 py-3.5">
          <div className="settings-desktop-heading min-w-0">
            <h2
              id="settings-section-dialog-title"
              className="text-[15px] font-semibold tracking-[-0.015em] text-ink-1"
            >
              {sections.find((item) => item.id === section)?.title}
            </h2>
          </div>
          <div className="settings-mobile-heading">
            <button
              ref={mobileSectionBackRef}
              type="button"
              onClick={() => setMobileSettingsPage("navigation")}
              className="settings-mobile-section-back rounded-control px-2 py-1.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
              aria-label="Back to settings sections"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              <span>Settings</span>
            </button>
            <div className="settings-mobile-section-copy min-w-0 flex-1">
              <h2 className="truncate text-[15px] font-semibold tracking-[-0.015em] text-ink-1">
                {sections.find((item) => item.id === section)?.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="inline-flex items-center justify-center rounded-control p-2 text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
              aria-label="Close settings"
            >
              <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} />
            </button>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="settings-desktop-close hidden shell:inline-flex rounded-control p-1.5 text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} />
          </button>
        </header>

        <div className="settings-content mobile-native-scroll flex-1 space-y-6 overflow-y-auto px-6 py-5 select-text">
          {guideSectionRequest && (
            <div className="rounded-control border border-hairline bg-well px-3 py-2 text-[13px] leading-5 text-ink-1">
              <span className="font-medium text-accent">Guide: </span>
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
            <div className="space-y-6">
              {gamificationProgress && (
                <section className="space-y-4 border-b border-hairline pb-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Trophy className="h-4 w-4 text-accent" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                          Study progress
                        </span>
                        <span className="font-mono text-[12px] tabular-nums text-ink-2">
                          Lv. {levelInfo.level} · {gamificationProgress.xp} XP
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-[12px] font-medium tabular-nums text-ink-2">
                      <span className="inline-flex items-center gap-1 font-mono text-ink-1">
                        <Flame className="h-3.5 w-3.5 text-accent" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                        {gamificationProgress.streakCount}d
                      </span>
                      {gamificationProgress.streakFreezes > 0 && (
                        <span
                          className="inline-flex items-center gap-1 font-mono text-ink-2"
                          title="Streak freeze available"
                        >
                          <Shield className="h-3.5 w-3.5 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                          {gamificationProgress.streakFreezes}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between text-[12px] text-ink-3">
                        <span>Next level</span>
                        <span className="font-mono tabular-nums text-ink-2">
                          {levelInfo.xpInLevel} / {levelInfo.xpNeeded} XP
                        </span>
                      </div>
                      <div className="mt-1.5 h-0.5 w-full overflow-hidden bg-hairline">
                        <div
                          className="h-full bg-accent transition-[width] duration-300"
                          style={{ width: `${levelInfo.percent}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[12px] text-ink-3">
                        <span>Today's goal</span>
                        <span className="font-mono tabular-nums text-ink-2">
                          {dailyXp} / {dailyGoal} XP
                        </span>
                      </div>
                      <div className="mt-1.5 h-0.5 w-full overflow-hidden bg-hairline">
                        <div
                          className="h-full bg-success transition-[width] duration-300"
                          style={{ width: `${dailyPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[12px] text-ink-3">
                      Daily quests:{" "}
                      <span className="font-mono font-medium tabular-nums text-ink-1">
                        {completedQuests} / {gamificationQuests.length}
                      </span>{" "}
                      completed
                    </span>
                    <button
                      type="button"
                      onClick={() => setSection("study")}
                      className="inline-flex min-h-8 items-center gap-1 rounded-control px-2 py-1 text-[12px] font-medium text-accent transition-colors hover:bg-[var(--color-hover)]"
                    >
                      <span>Daily goal: {dailyGoal} XP</span>
                      <ChevronRight className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    </button>
                  </div>
                </section>
              )}

              <section className="space-y-4">
                <div>
                  <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                    Profile
                  </h3>
                  <p className="mt-1 text-[13px] leading-5 text-ink-2">
                    Saved on this device. Your name, focus, and learning level may
                    be sent to your AI provider when needed.
                  </p>
                </div>
                <div className="divide-y divide-hairline">
                  <div className="flex items-center gap-3.5 py-3.5">
                    <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hairline bg-well text-base font-semibold text-ink-1">
                      {preferences.profileAvatar ? (
                        <img
                          src={preferences.profileAvatar}
                          alt="Profile picture"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        preferences.profileName.trim().charAt(0).toUpperCase() || (
                          <UserRound className="h-5 w-5 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} />
                        )
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-ink-1">
                        Profile picture{" "}
                        <span className="font-normal text-ink-3">
                          (optional)
                        </span>
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-control border border-hairline bg-raised px-3 py-1.5 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] shell:min-h-8">
                          <Camera className="h-3.5 w-3.5 text-ink-2" strokeWidth={ICON_STROKE_WIDTH} />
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
                            className="inline-flex min-h-9 items-center gap-1 rounded-control px-2.5 py-1.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-danger-soft)] hover:text-danger shell:min-h-8"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-4 py-4">
                    <label className="block">
                      <span className="text-[13px] font-medium text-ink-1">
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
                      <span className="text-[13px] font-medium text-ink-1">
                        What are you studying?{" "}
                        <span className="font-normal text-ink-3">(optional)</span>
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
                      <span className="text-[13px] font-medium text-ink-1">
                        Learning level{" "}
                        <span className="font-normal text-ink-3">(optional)</span>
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
                      <span className="mt-1.5 block text-[12px] leading-4 text-ink-3">
                        Noesis won't guess your age or grade.
                      </span>
                    </label>
                  </div>
                </div>
              </section>
            </div>
            );
          })()}

          {section === "ai" && (
            <div className="space-y-5">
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
                  <p className="rounded-control border border-hairline bg-well px-3 py-2 text-[12px] leading-5 text-ink-2">
                    Free account? Try Flash-Lite.
                  </p>
                  <section className="border-t border-hairline pt-5">
                    <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">Gemini API key</h3>
                    <p className="mt-1 text-[13px] text-ink-2">
                      Saved on this device. Sent only to Google.
                    </p>
                    <div className="mt-2.5 flex gap-2">
                      <input
                        type={isKeyVisible ? "text" : "password"}
                        value={apiKey}
                        onChange={(event) => setApiKey(event.target.value)}
                        placeholder="Paste API key"
                        autoComplete="off"
                        className="min-w-0 flex-1 rounded-control border border-hairline bg-well px-3 py-2 text-[13px] text-ink-1 placeholder:text-ink-4 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-soft"
                      />
                      <button
                        type="button"
                        onClick={() => setIsKeyVisible((visible) => !visible)}
                        className="rounded-control border border-hairline bg-raised px-3 text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
                        aria-label={isKeyVisible ? "Hide API key" : "Show API key"}
                      >
                        {isKeyVisible ? <EyeOff className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} /> : <Eye className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} />}
                      </button>
                      <button
                        type="button"
                        disabled={isTestingConnection || !apiKey.trim()}
                        onClick={() => void handleConnectionTest()}
                        className="rounded-control border border-hairline bg-raised px-3 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-50"
                      >
                        {isTestingConnection ? "Testing…" : "Test"}
                      </button>
                    </div>
                    <a
                      href="https://aistudio.google.com/app/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2.5 inline-flex text-[12px] font-medium text-accent hover:underline"
                    >
                      Get an API key from Google AI Studio
                    </a>
                  </section>

                  <details className="disclosure-chevron settings-disclosure border-t border-hairline pt-1">
                    <summary className="cursor-pointer py-2.5 text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                      Model selection
                    </summary>
                    <div className="space-y-4 pb-2 pt-2">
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
                  <p className="rounded-control border border-hairline bg-well px-3 py-2.5 text-[12px] leading-5 text-ink-2">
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
                    <p className="mt-1.5 text-[12px] leading-4 text-ink-3">
                      Start the server with <code className="font-mono">opencode serve</code>. Enter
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
                        className="mt-1.5 rounded-control border border-hairline bg-raised px-3 py-2 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-50"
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
                    <p className="mt-1.5 text-[12px] leading-4 text-ink-3">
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
                  <p className="text-[12px] leading-4 text-ink-3">
                    Credentials are stored locally and sent only to this server.
                  </p>
                  <div className="border-t border-hairline">
                    <SettingsRow
                      label="Test OpenCode connection"
                      description="Checks the selected model with a short request."
                      action={
                        <button
                          type="button"
                          disabled={isTestingConnection || !openCodeBaseUrl.trim()}
                          onClick={() => void handleConnectionTest()}
                          className="min-h-11 rounded-control border border-hairline bg-raised px-3 py-1.5 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-50 shell:min-h-8"
                        >
                          {isTestingConnection ? "Testing…" : "Test"}
                        </button>
                      }
                    />
                  </div>
                  <details className="disclosure-chevron settings-disclosure border-t border-hairline pt-1">
                    <summary className="cursor-pointer py-2.5 text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                      Context and response guidance
                    </summary>
                    <section className="space-y-3 pb-2 pt-2">
                      <p className="text-[13px] leading-5 text-ink-2">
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

                  <section className="border-t border-hairline pt-5">
                    <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                      {currentOpenAiPreset.label} API key{" "}
                      {!currentOpenAiPreset.requiresApiKey && (
                        <span className="font-normal text-ink-3">
                          (optional)
                        </span>
                      )}
                    </h3>
                    <p className="mt-1 text-[13px] text-ink-2">
                      Saved on this device. Sent only to your chosen endpoint.
                    </p>
                    {currentOpenAiPreset.requiresApiKey &&
                      !currentOpenAiApiKey.trim() && (
                        <p className="mt-1 text-[12px] leading-4 text-warning">
                          Add your API key later. AI features need it to work.
                        </p>
                      )}
                    <div className="mt-2.5 flex gap-2">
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
                        className="min-w-0 flex-1 rounded-control border border-hairline bg-well px-3 py-2 text-[13px] text-ink-1 placeholder:text-ink-4 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-soft"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setIsOpenAiKeyVisible((visible) => !visible)
                        }
                        className="rounded-control border border-hairline bg-raised px-3 text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
                        aria-label={
                          isOpenAiKeyVisible ? "Hide API key" : "Show API key"
                        }
                      >
                        {isOpenAiKeyVisible ? (
                          <EyeOff className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} />
                        ) : (
                          <Eye className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} />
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
                        className="rounded-control border border-hairline bg-raised px-3 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-50"
                      >
                        {isTestingConnection ? "Testing…" : "Test"}
                      </button>
                    </div>
                    {currentOpenAiPreset.keyUrl && (
                      <a
                        href={currentOpenAiPreset.keyUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2.5 inline-flex text-[12px] font-medium text-accent hover:underline"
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
                    <p className="mt-1.5 text-[12px] leading-4 text-ink-3">
                      {currentOpenAiPreset.hint ??
                        "Enter the base URL, /v1 URL, or chat-completions URL; Noesis normalizes model discovery and chat routes."}
                    </p>
                  </SettingsField>

                  <details
                    open
                    className="disclosure-chevron settings-disclosure border-t border-hairline pt-1"
                  >
                    <summary className="cursor-pointer py-2.5 text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                      Model selection
                    </summary>
                    <div className="space-y-4 pb-2 pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[13px] text-ink-2">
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
                          className="min-h-11 shrink-0 rounded-control border border-hairline bg-raised px-3 py-1.5 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-50 shell:min-h-8"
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

                  <details className="disclosure-chevron settings-disclosure border-t border-hairline pt-1">
                    <summary className="cursor-pointer py-2.5 text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                      Advanced inference limits
                    </summary>
                    <section className="pb-2 pt-2">
                    <p className="text-[13px] leading-5 text-ink-2">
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
                    <p className="mt-2 text-[12px] text-ink-3">
                      {Number.isFinite(estimatedPromptTokenBudget)
                        ? `About ${estimatedPromptTokenBudget.toLocaleString()} tokens are available for your prompt.`
                        : "Enter a valid context and response token limit to see the prompt budget."}
                    </p>
                    </section>
                  </details>
                </>
              )}
              <details className="disclosure-chevron settings-disclosure border-t border-hairline pt-1">
                <summary className="cursor-pointer py-2.5 text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                  Lesson generation preferences
                </summary>
                <div className="space-y-4 pb-2 pt-2">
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
              <SettingsField label="Web grounding">
                <select
                  value={webGroundingMode}
                  onChange={(event) =>
                    setWebGroundingMode(
                      event.target.value as typeof webGroundingMode
                    )
                  }
                  className={settingsDropdownClass}
                >
                  <option value="auto">Vault first, web when thin (recommended)</option>
                  <option value="always">Always blend Vault + web</option>
                  <option value="off">Local Vault only</option>
                </select>
                <p className="mt-1 text-[12px] text-ink-3">
                  Uses your local Vault first. Auto fetches web sources only when Vault coverage is thin.
                </p>
              </SettingsField>
              {webGroundingMode !== "off" && (
                <>
                  <SettingsField label="Web search source">
                    <select
                      value={webSearchProvider}
                      onChange={(event) =>
                        setWebSearchProvider(
                          event.target.value as typeof webSearchProvider
                        )
                      }
                      className={settingsDropdownClass}
                    >
                      <option value="auto">Auto (recommended)</option>
                      <option value="keyless">Keyless open sources (Wikipedia, Wikibooks, MDN, arXiv)</option>
                      <option value="tavily">Tavily API (BYOK)</option>
                      <option value="brave">Brave Search API (BYOK)</option>
                      <option value="searxng">SearXNG instance</option>
                    </select>
                    <p className="mt-1 text-[12px] text-ink-3">
                      Auto uses Google Search grounding on Gemini (capped below the 5,000/mo free pool) and keyless open APIs elsewhere.
                    </p>
                  </SettingsField>
                  {(webSearchProvider === "tavily" || webSearchProvider === "brave") && (
                    <SettingsField label={webSearchProvider === "tavily" ? "Tavily API key" : "Brave Search API key"}>
                      <input
                        type="password"
                        value={webSearchApiKey}
                        onChange={(event) => setWebSearchApiKey(event.target.value)}
                        placeholder="Paste API key…"
                        className={settingsSelectClass}
                      />
                    </SettingsField>
                  )}
                  {webSearchProvider === "searxng" && (
                    <SettingsField label="SearXNG base URL">
                      <input
                        value={searxngBaseUrl}
                        onChange={(event) => setSearxngBaseUrl(event.target.value)}
                        placeholder="https://searx.example.com"
                        className={settingsSelectClass}
                      />
                    </SettingsField>
                  )}
                </>
              )}
                </div>
              </details>
            </div>
          )}

          {section === "canvas" && (
            <div className="space-y-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                    Appearance mode
                  </h3>
                  <p className="mt-0.5 text-[13px] text-ink-2">
                    Switches between your last light and dark palette.
                  </p>
                </div>
                <SegmentedSetting
                  value={preferences.appearanceMode}
                  options={[
                    ["dark", "Dark"],
                    ["light", "Light"],
                  ]}
                  className="sm:w-44 sm:shrink-0"
                  onChange={(value) => {
                    const mode = value as "dark" | "light";
                    const nextTheme =
                      mode === "dark"
                        ? preferences.lastDarkThemeId
                        : preferences.lastLightThemeId;
                    updateAppearance(mode, nextTheme);
                    if (!isFlagshipTheme(nextTheme)) {
                      setMorePalettesOpen(true);
                    }
                  }}
                />
              </div>

              <section
                aria-labelledby="signature-themes-heading"
                className="border-t border-hairline pt-5"
              >
                <div>
                  <h3
                    id="signature-themes-heading"
                    className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1"
                  >
                    Signature themes
                  </h3>
                  <p className="mt-1 text-[13px] text-ink-2">
                    Preview palettes. Save preferences to keep your selection.
                  </p>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {FLAGSHIP_THEME_OPTIONS.map((option) => {
                    const selected = preferences.theme === option.id;
                    const modeWord =
                      option.id === "amoled-obsidian"
                        ? "OLED"
                        : option.mode === "light"
                          ? "Light"
                          : "Dark";
                    return (
                      <button
                        key={option.id}
                        type="button"
                        data-guide-action="appearance-choice"
                        aria-label={`${option.label}, ${modeWord}${
                          selected ? ", selected" : ""
                        }`}
                        aria-pressed={selected}
                        onClick={() => updateAppearance(option.mode, option.id)}
                        className={`rounded-card border p-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] ${
                          selected
                            ? "border-accent ring-1 ring-accent"
                            : "border-hairline hover:border-strong-line"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-[68px] overflow-hidden rounded-control border border-hairline"
                          style={{ backgroundColor: option.preview.canvas }}
                        >
                          <span
                            className="flex w-[26%] shrink-0 flex-col gap-1.5 p-1.5"
                            style={{
                              backgroundColor: option.preview.rail,
                              borderRight: "1px solid rgba(127,127,127,0.16)",
                            }}
                          >
                            <span
                              className="h-1 w-3/4 rounded-xs"
                              style={{
                                backgroundColor: option.preview.ink,
                                opacity: 0.55,
                              }}
                            />
                            <span
                              className="h-1 w-full rounded-xs"
                              style={{
                                backgroundColor: option.preview.ink,
                                opacity: 0.28,
                              }}
                            />
                            <span
                              className="h-1 w-2/3 rounded-xs"
                              style={{
                                backgroundColor: option.preview.ink,
                                opacity: 0.2,
                              }}
                            />
                          </span>
                          <span className="min-w-0 flex-1 p-2">
                            <span
                              className="flex h-full flex-col justify-between rounded-xs p-2"
                              style={{
                                backgroundColor: option.preview.raised,
                                border: "1px solid rgba(127,127,127,0.16)",
                              }}
                            >
                              <span className="space-y-1">
                                <span
                                  className="block h-1.5 w-3/5 rounded-xs"
                                  style={{
                                    backgroundColor: option.preview.ink,
                                    opacity: 0.85,
                                  }}
                                />
                                <span
                                  className="block h-1 w-4/5 rounded-xs"
                                  style={{
                                    backgroundColor: option.preview.ink,
                                    opacity: 0.25,
                                  }}
                                />
                              </span>
                              <span
                                className="block h-2 w-7 rounded-xs"
                                style={{
                                  backgroundColor: option.preview.accent,
                                }}
                              />
                            </span>
                          </span>
                        </span>
                        <span className="mt-2.5 flex items-center justify-between gap-2">
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-medium text-ink-1">
                              {option.label}
                            </span>
                            <span className="block text-[12px] text-ink-3">
                              {modeWord}
                            </span>
                          </span>
                          {selected && (
                            <Check
                              className="h-3.5 w-3.5 shrink-0 text-accent"
                              strokeWidth={ICON_STROKE_WIDTH}
                              aria-hidden="true"
                            />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <details
                  open={morePalettesOpen}
                  onToggle={(event) =>
                    setMorePalettesOpen(event.currentTarget.open)
                  }
                  className="disclosure-chevron settings-disclosure mt-4 border-t border-hairline pt-1"
                >
                  <summary className="cursor-pointer py-2 text-[13px] font-medium text-ink-2 hover:text-ink-1">
                    <span>More palettes</span>
                    <span className="font-mono text-[12px] tabular-nums text-ink-3">
                      {SECONDARY_THEME_OPTIONS.length}
                    </span>
                  </summary>
                  <div className="grid grid-cols-2 gap-2 pb-1 pt-2 sm:grid-cols-3">
                    {SECONDARY_THEME_OPTIONS.map((option) => {
                      const selected = preferences.theme === option.id;
                      const modeWord =
                        option.mode === "light" ? "Light" : "Dark";
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-label={`${option.label}, ${modeWord}${
                            selected ? ", selected" : ""
                          }`}
                          aria-pressed={selected}
                          onClick={() =>
                            updateAppearance(option.mode, option.id)
                          }
                          className={`flex items-center gap-2 rounded-card border px-2.5 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] ${
                            selected
                              ? "border-accent ring-1 ring-accent"
                              : "border-hairline hover:border-strong-line"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="flex h-5 w-7 shrink-0 overflow-hidden rounded-xs border border-hairline"
                            style={{ backgroundColor: option.preview.canvas }}
                          >
                            <span
                              className="h-full w-2 shrink-0"
                              style={{ backgroundColor: option.preview.rail }}
                            />
                            <span className="flex flex-1 items-center justify-center">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor: option.preview.accent,
                                }}
                              />
                            </span>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12px] font-medium text-ink-1">
                              {option.label}
                            </span>
                            <span className="block text-[11px] text-ink-3">
                              {modeWord}
                            </span>
                          </span>
                          {selected && (
                            <Check
                              className="h-3.5 w-3.5 shrink-0 text-accent"
                              strokeWidth={ICON_STROKE_WIDTH}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </details>
              </section>

              <section
                aria-labelledby="typography-heading"
                className="space-y-4 border-t border-hairline pt-5"
              >
                <h3
                  id="typography-heading"
                  className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1"
                >
                  Typography
                </h3>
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
                    <option value="system">Default (Inter + Newsreader)</option>
                    <option value="geometric">Inter (sans-serif)</option>
                    <option value="editorial">Newsreader (editorial serif)</option>
                    <option value="hyperlegible">Atkinson Hyperlegible</option>
                    <option value="monospace">JetBrains Mono</option>
                  </select>
                </SettingsField>
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="reading-scale"
                      className="text-[13px] font-medium text-ink-1"
                    >
                      Reading scale
                    </label>
                    <output
                      htmlFor="reading-scale"
                      className="font-mono text-[13px] font-medium tabular-nums text-ink-1"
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
                    className="mt-2.5 w-full cursor-pointer accent-[var(--color-accent)]"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-ink-3">
                    <span>85% · Compact</span>
                    <span>100% · Default</span>
                    <span>120% · Large</span>
                  </div>
                  <div className="mt-3 rounded-control border border-hairline bg-well px-3 py-2.5">
                    <p className="text-[12px] text-ink-3">Reading preview</p>
                    <p
                      className="mt-1 font-lesson leading-relaxed text-ink-1"
                      style={{
                        fontSize: `${(preferences.readingScale / 100) * 0.9375}rem`,
                      }}
                    >
                      Make lesson text comfortable to read.
                    </p>
                  </div>
                  <p className="mt-1.5 text-[12px] leading-4 text-ink-3">
                    Adjusts lesson and Tutor text. Limited to 85%–120%.
                  </p>
                </div>
              </section>

              <SettingsSection
                id="accessibility-motion-heading"
                title="Accessibility & motion"
                divided
              >
                <SettingsRow
                  htmlFor="pref-reduce-motion"
                  labelId="pref-reduce-motion-label"
                  descriptionId="pref-reduce-motion-desc"
                  label="Reduce motion"
                  description="Minimize animations and transitions. System motion preferences are always respected."
                  action={
                    <ToggleSwitch
                      id="pref-reduce-motion"
                      aria-labelledby="pref-reduce-motion-label"
                      aria-describedby="pref-reduce-motion-desc"
                      checked={preferences.reduceMotion}
                      onChange={(checked) =>
                        setPreferences({
                          ...preferences,
                          reduceMotion: checked,
                        })
                      }
                    />
                  }
                />
                <SettingsRow
                  htmlFor="pref-high-contrast"
                  labelId="pref-high-contrast-label"
                  descriptionId="pref-high-contrast-desc"
                  label="High-contrast text"
                  description="Strengthen text contrast while keeping your theme colors."
                  action={
                    <ToggleSwitch
                      id="pref-high-contrast"
                      aria-labelledby="pref-high-contrast-label"
                      aria-describedby="pref-high-contrast-desc"
                      checked={preferences.highContrastText}
                      onChange={(checked) =>
                        setPreferences({
                          ...preferences,
                          highContrastText: checked,
                        })
                      }
                    />
                  }
                />
              </SettingsSection>

              <details className="disclosure-chevron settings-disclosure border-t border-hairline pt-1">
                <summary className="cursor-pointer py-2.5 text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                  Advanced
                </summary>
                <div className="divide-y divide-hairline pb-1">
                  <SettingsRow
                    htmlFor="pref-canvas-dots"
                    labelId="pref-canvas-dots-label"
                    label="Show canvas dots"
                    action={
                      <ToggleSwitch
                        id="pref-canvas-dots"
                        aria-labelledby="pref-canvas-dots-label"
                        checked={preferences.showCanvasDots}
                        onChange={(checked) =>
                          setPreferences({
                            ...preferences,
                            showCanvasDots: checked,
                          })
                        }
                      />
                    }
                  />
                  <div className="py-3.5">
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
                  </div>
                  <div className="py-3.5">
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
                  </div>
                  <div className="py-3.5">
                    <SettingsField label="Window">
                      {isAndroidApp() ? (
                        <p className="text-[13px] leading-5 text-ink-2">
                          Android always uses the full-screen app layout.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-4">
                            <label
                              htmlFor="pref-launch-fullscreen"
                              id="pref-launch-fullscreen-label"
                              className="cursor-pointer text-[14px] font-medium text-ink-1"
                            >
                              Launch in fullscreen
                            </label>
                            <ToggleSwitch
                              id="pref-launch-fullscreen"
                              aria-labelledby="pref-launch-fullscreen-label"
                              checked={preferences.launchInFullscreen}
                              onChange={(checked) =>
                                setPreferences({
                                  ...preferences,
                                  launchInFullscreen: checked,
                                })
                              }
                            />
                          </div>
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
                            className="inline-flex min-h-11 items-center rounded-control border border-hairline bg-raised px-3 py-1.5 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] shell:min-h-8"
                          >
                            {isFullscreen ? "Exit fullscreen now" : "Enter fullscreen now"}
                          </button>
                        </div>
                      )}
                    </SettingsField>
                  </div>
                </div>
              </details>
            </div>
          )}

          {section === "plugins" && (
            <section className="space-y-3">
              <p className="text-[13px] leading-5 text-ink-2">
                Enable built-in study tools. Large plugin runtimes are
                downloaded only when you choose; custom executable plugins are
                not supported.
              </p>
              <div className="divide-y divide-hairline border-t border-hairline">
                {BUILT_IN_PLUGINS.map((plugin) => {
                  const enabled = enabledPluginIds.includes(plugin.id);
                  const toggleId = `plugin-toggle-${plugin.id}`;
                  const labelId = `plugin-label-${plugin.id}`;
                  const descId = `plugin-desc-${plugin.id}`;
                  const drawioBlocked =
                    plugin.id === DRAWIO_PLUGIN_ID &&
                    !drawioRuntime.status?.installed &&
                    !enabled;
                  return (
                    <div
                      key={plugin.id}
                      className="flex items-start justify-between gap-4 py-3.5"
                    >
                      <div className="min-w-0 flex-1">
                        <label
                          htmlFor={toggleId}
                          className={`block ${
                            drawioBlocked ? "cursor-not-allowed" : "cursor-pointer"
                          }`}
                        >
                          <span
                            id={labelId}
                            className="block text-[14px] font-medium leading-5 text-ink-1"
                          >
                            {plugin.name}
                          </span>
                          <span
                            id={descId}
                            className="mt-0.5 block text-[13px] leading-5 text-ink-2"
                          >
                            {plugin.description}
                          </span>
                        </label>
                        {plugin.id === KOKORO_TTS_PLUGIN_ID && enabled && (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.preventDefault();
                              setSection("voice");
                            }}
                            className="mt-2.5 inline-flex min-h-9 items-center gap-1.5 rounded-control border border-hairline bg-raised px-2.5 py-1.5 text-[12px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] shell:min-h-8"
                          >
                            <Volume2 className="h-3.5 w-3.5 text-ink-2" strokeWidth={ICON_STROKE_WIDTH} />
                            Configure and download voice model
                          </button>
                        )}
                        {plugin.id === DRAWIO_PLUGIN_ID && (
                          <div className="mt-2.5 space-y-2">
                            <div className="flex flex-wrap items-center gap-3">
                              <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-2">
                                <span
                                  aria-hidden="true"
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                    drawioRuntime.status?.installed
                                      ? "bg-success"
                                      : "bg-ink-4"
                                  }`}
                                />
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
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-control bg-accent-btn px-2.5 py-1.5 text-[12px] font-medium text-accent-fg transition-opacity hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 shell:min-h-8"
                              >
                                <Download className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} />
                                {drawioRuntime.isDownloading
                                  ? "Downloading…"
                                  : drawioRuntime.status?.installed
                                    ? "Downloaded"
                                    : "Download full editor"}
                              </button>
                            </div>
                            {drawioRuntime.isDownloading && (
                              <div
                                className="space-y-1.5"
                                role="status"
                                aria-live="polite"
                              >
                                <div className="flex justify-between text-[12px] text-ink-2">
                                  <span>
                                    Downloading full Draw.io editor
                                  </span>
                                  <span className="font-mono tabular-nums">
                                    {drawioRuntime.progress?.percent ?? 0}%
                                  </span>
                                </div>
                                <div className="h-0.5 w-full overflow-hidden bg-hairline">
                                  <div
                                    className="h-full bg-accent-btn transition-[width]"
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
                                className="text-[12px] leading-4 text-danger"
                              >
                                {drawioRuntime.error}
                              </p>
                            )}
                            <span className="block text-[12px] leading-4 text-ink-3">
                              Downloading installs the official offline editor
                              separately from Noesis. Enable the plugin after it
                              finishes.
                            </span>
                          </div>
                        )}
                      </div>
                      <span
                        className="shrink-0 pt-0.5"
                        title={
                          plugin.id === DRAWIO_PLUGIN_ID &&
                          !drawioRuntime.status?.installed
                            ? "Download the full editor before enabling this plugin."
                            : undefined
                        }
                      >
                        <ToggleSwitch
                          id={toggleId}
                          aria-labelledby={labelId}
                          aria-describedby={descId}
                          checked={enabled}
                          disabled={drawioBlocked}
                          onChange={(checked) => {
                            setEnabledPluginIds((current) =>
                              checked
                                ? [...new Set([...current, plugin.id])]
                                : current.filter((id) => id !== plugin.id)
                            );
                          }}
                        />
                      </span>
                    </div>
                  );
                })}
              </div>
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

          {section === "study" && (() => {
            const dailyGoal = gamificationProgress?.dailyGoal ?? 50;
            return (
              <div className="space-y-6">
                <SettingsSection
                  id="study-motivation-heading"
                  title="Motivation & feedback"
                  description="Changes save automatically."
                >
                  <div className="space-y-2.5 py-3.5">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <span className="block text-[14px] font-medium text-ink-1">
                          Daily XP goal
                        </span>
                        <span className="mt-0.5 block text-[12px] text-ink-3">
                          Casual (20 XP) · Regular (50 XP) · Intense (100 XP)
                        </span>
                      </div>
                      <SegmentedSetting
                        value={String(dailyGoal)}
                        options={[
                          ["20", "20 XP"],
                          ["50", "50 XP"],
                          ["100", "100 XP"],
                        ]}
                        className="sm:w-64 sm:shrink-0"
                        onChange={(value) => {
                          const nextGoal = Number(value);
                          void updateDailyGoal(nextGoal).then(() => {
                            onToast(`Daily XP goal set to ${nextGoal} XP.`);
                          });
                        }}
                      />
                    </div>
                  </div>

                  <SettingsRow
                    htmlFor="pref-calm-mode"
                    labelId="pref-calm-mode-label"
                    descriptionId="pref-calm-mode-desc"
                    label="Calm mode"
                    description="Hide XP, streaks, combo badges, and daily quests while keeping spaced-repetition review active."
                    align="start"
                    action={
                      <ToggleSwitch
                        id="pref-calm-mode"
                        aria-labelledby="pref-calm-mode-label"
                        aria-describedby="pref-calm-mode-desc"
                        checked={calmModeEnabled}
                        onChange={setCalmModeEnabled}
                      />
                    }
                  />

                  <SettingsRow
                    htmlFor="pref-sound-effects"
                    labelId="pref-sound-effects-label"
                    descriptionId="pref-sound-effects-desc"
                    label="Sound effects"
                    description="Calm tactile cues for learning milestones, page turns, and long AI generations. Automatically ducks during Read-Aloud."
                    align="start"
                    action={
                      <ToggleSwitch
                        id="pref-sound-effects"
                        aria-labelledby="pref-sound-effects-label"
                        aria-describedby="pref-sound-effects-desc"
                        checked={soundEffectsEnabled}
                        onChange={handleToggleSoundEffects}
                      />
                    }
                  />

                  {soundEffectsEnabled && (
                    <div className="space-y-3 border-t border-hairline/70 px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label
                          htmlFor="pref-sound-volume"
                          className="text-[13px] font-medium text-ink-2"
                        >
                          Effects volume
                        </label>
                        <div className="flex items-center gap-3">
                          <input
                            id="pref-sound-volume"
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={Math.round(soundVolume * 100)}
                            onChange={(event) =>
                              handleChangeSoundVolume(Number(event.target.value) / 100)
                            }
                            onPointerUp={() => playTapCue()}
                            onKeyUp={() => playTapCue()}
                            className="h-1.5 w-32 cursor-pointer accent-[var(--color-accent)]"
                          />
                          <span className="w-9 text-right font-mono text-[12px] text-ink-3">
                            {Math.round(soundVolume * 100)}%
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label
                          htmlFor="pref-sound-pack"
                          className="text-[13px] font-medium text-ink-2"
                        >
                          Sound pack
                        </label>
                        <div className="flex items-center gap-2">
                          <select
                            id="pref-sound-pack"
                            value={activeSoundPack}
                            onChange={(event) =>
                              handleSelectSoundPack(event.target.value as SoundPackId)
                            }
                            className="h-9 rounded-control border border-hairline bg-raised px-2.5 text-[13px] text-ink-1"
                          >
                            <option value="default">Archival Studio</option>
                            {ATELIER_ITEMS.filter(
                              (item) =>
                                item.category === "sound" &&
                                item.soundPackId &&
                                unlockedSoundPacks.has(item.soundPackId)
                            ).map((item) => (
                              <option key={item.id} value={item.soundPackId}>
                                {item.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => previewSoundPack(activeSoundPack)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-control border border-hairline bg-raised px-3 text-[12px] font-medium text-ink-1 transition-colors hover:border-strong-line"
                          >
                            <Volume2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                            Preview
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  <SettingsRow
                    htmlFor="pref-habit-reminder"
                    labelId="pref-habit-reminder-label"
                    descriptionId="pref-habit-reminder-desc"
                    label="Daily study reminder"
                    description="Opt-in gentle nudge at your preferred time if today's goal isn't met yet."
                    align="start"
                    action={
                      <div className="flex items-center gap-2">
                        {habitReminder.enabled && (
                          <input
                            type="time"
                            value={habitReminder.time}
                            aria-label="Preferred study reminder time"
                            onChange={(e) => {
                              const next = { ...habitReminder, time: e.target.value };
                              setHabitReminder(next);
                              saveHabitReminderSettings(next);
                              onToast(`Daily reminder set for ${next.time}.`);
                            }}
                            className="h-9 rounded-control border border-hairline bg-raised px-2 font-mono text-[12px] text-ink-1"
                          />
                        )}
                        <ToggleSwitch
                          id="pref-habit-reminder"
                          aria-labelledby="pref-habit-reminder-label"
                          aria-describedby="pref-habit-reminder-desc"
                          checked={habitReminder.enabled}
                          onChange={(checked) => {
                            const next = { ...habitReminder, enabled: checked };
                            setHabitReminder(next);
                            saveHabitReminderSettings(next);
                            onToast(
                              checked
                                ? `Daily study reminder on for ${next.time}.`
                                : "Daily study reminder turned off."
                            );
                          }}
                        />
                      </div>
                    }
                  />

                  <SettingsRow
                    htmlFor="pref-haptics"
                    labelId="pref-haptics-label"
                    descriptionId={!hapticsSupported ? "pref-haptics-desc" : undefined}
                    label="Haptic feedback"
                    description={
                      !hapticsSupported
                        ? "Uses subtle vibration on supported mobile devices."
                        : undefined
                    }
                    align="start"
                    action={
                      <ToggleSwitch
                        id="pref-haptics"
                        aria-labelledby="pref-haptics-label"
                        aria-describedby={!hapticsSupported ? "pref-haptics-desc" : undefined}
                        checked={hapticFeedbackEnabled}
                        onChange={handleToggleHapticFeedback}
                      />
                    }
                  />

                  <SettingsRow
                    htmlFor="pref-quiz-auto-advance"
                    labelId="pref-quiz-auto-advance-label"
                    descriptionId="pref-quiz-auto-advance-desc"
                    label="Quiz auto-advance on correct"
                    description="Automatically advance after 800ms when you answer correctly."
                    align="start"
                    action={
                      <ToggleSwitch
                        id="pref-quiz-auto-advance"
                        aria-labelledby="pref-quiz-auto-advance-label"
                        aria-describedby="pref-quiz-auto-advance-desc"
                        checked={quizAutoAdvanceEnabled}
                        onChange={handleToggleQuizAutoAdvance}
                      />
                    }
                  />
                </SettingsSection>

                <section
                  aria-labelledby="study-rules-heading"
                  className="space-y-4 border-t border-hairline pt-5"
                >
                  <div>
                    <h3
                      id="study-rules-heading"
                      className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1"
                    >
                      Study rules
                    </h3>
                    <p className="mt-1 text-[13px] leading-5 text-ink-2">
                      Save preferences to keep changes below.
                    </p>
                  </div>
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
                      <p className="mt-1.5 text-[12px] text-ink-3">
                        {preferences.dailyReviewLimit === 0
                          ? "All cards that are due are included."
                          : `Reviews completed today: ${Math.min(
                              preferences.dailyReviewLimit,
                              getReviewsCompletedToday()
                            )} / ${preferences.dailyReviewLimit}`}
                      </p>
                    </SettingsField>
                  )}
                  <div className="border-t border-hairline">
                    <SettingsRow
                      htmlFor="pref-show-guide"
                      labelId="pref-show-guide-label"
                      label="Show guide on startup"
                      action={
                        <ToggleSwitch
                          id="pref-show-guide"
                          aria-labelledby="pref-show-guide-label"
                          checked={preferences.showAppTutorial}
                          onChange={updateShowGuideOnStartup}
                        />
                      }
                    />
                  </div>
                </section>
              </div>
            );
          })()}

          {section === "vault" && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-hairline pb-5 sm:grid-cols-5">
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
              <section aria-labelledby="local-backup-heading">
                <h3
                  id="local-backup-heading"
                  className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1"
                >
                  Local backup
                </h3>
                <p className="mt-1 text-[13px] leading-5 text-ink-2">
                  Back up study data, extracted document text, boards, and
                  saved preferences. Original imported files aren't retained.
                  AI credentials are excluded and stay on this device. Backup
                  files aren't encrypted; save them somewhere private.
                </p>
                <div className="mt-3.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={
                      isCreatingBackup || isCheckingBackup || isRestoringBackup
                    }
                    onClick={() => void handleCreateBackup()}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control bg-accent-btn px-3.5 py-2 text-[13px] font-medium text-accent-fg transition-opacity hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-50 shell:min-h-9"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    {isCreatingBackup ? "Creating backup…" : "Create backup"}
                  </button>
                  <button
                    type="button"
                    disabled={
                      isCreatingBackup || isCheckingBackup || isRestoringBackup
                    }
                    onClick={() => void handleChooseBackup()}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control border border-hairline bg-raised px-3.5 py-2 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-50 shell:min-h-9"
                  >
                    <Archive className="h-3.5 w-3.5 text-ink-2" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    {isCheckingBackup ? "Checking backup…" : "Choose backup"}
                  </button>
                </div>
                {restoreCandidate && (
                  <div className="mt-3.5 rounded-card border border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)] p-3.5 text-ink-1">
                    <p className="break-all text-[13px] font-medium">
                      Restore {restoreCandidate.split(/[\\/]/).pop()}?
                    </p>
                    <p className="mt-1 text-[12px] leading-5 text-ink-2">
                      This replaces your local study data and preferences.
                      Your current AI credentials are preserved; the backup
                      contains none. Noesis will restart to apply it.
                    </p>
                    <div className="mt-3 flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={isRestoringBackup}
                        onClick={() => setRestoreCandidate(null)}
                        className="min-h-9 rounded-control border border-hairline bg-raised px-3 py-1.5 text-[12px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isRestoringBackup}
                        onClick={() => void handleRestoreBackup()}
                        className="min-h-9 rounded-control bg-danger px-3 py-1.5 text-[12px] font-medium text-[var(--color-danger-foreground)] transition-opacity hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-50"
                      >
                        {isRestoringBackup ? "Restoring…" : "Restore and restart"}
                      </button>
                    </div>
                  </div>
                )}
                {backupStatus && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="mt-2.5 text-[12px] leading-4 text-ink-3"
                  >
                    {backupStatus}
                  </p>
                )}
              </section>
              <section className="border-t border-hairline pt-5">
                <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                  Storage and search
                </h3>
                <p className="mt-1 text-[13px] leading-5 text-ink-2">
                  Rebuild search, optimize storage, or clear quiz cache. Documents and graphs stay intact.
                </p>
                <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isMaintaining}
                    onClick={() =>
                      void runMaintenance(rebuildVaultIndex, "Vault search index rebuilt.")
                    }
                    className="flex min-h-11 items-center justify-center gap-1.5 rounded-control border border-hairline bg-raised px-3 py-2 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-50 shell:min-h-9"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-ink-2" strokeWidth={ICON_STROKE_WIDTH} />
                    Rebuild search index
                  </button>
                  <button
                    type="button"
                    disabled={isMaintaining}
                    onClick={() =>
                      void runMaintenance(compactDatabase, "Storage optimized.")
                    }
                    className="flex min-h-11 items-center justify-center gap-1.5 rounded-control border border-hairline bg-raised px-3 py-2 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] disabled:opacity-50 shell:min-h-9"
                  >
                    <HardDrive className="h-3.5 w-3.5 text-ink-2" strokeWidth={ICON_STROKE_WIDTH} />
                    Optimize storage
                  </button>
                  <button
                    type="button"
                    disabled={isMaintaining}
                    onClick={() => void requestClearQuizCache()}
                    className="min-h-11 rounded-control border border-[var(--color-danger-border)] bg-transparent px-3 py-2 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-danger-soft)] disabled:opacity-50 sm:col-span-2 shell:min-h-9"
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
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-[var(--color-danger-border)] bg-transparent px-3 py-2 text-[13px] font-medium text-danger transition-colors hover:bg-[var(--color-danger-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-danger)] disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-2"
                  >
                    <Trash2
                      className="h-3.5 w-3.5 text-danger"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                    Clear all database data
                  </button>
                </div>
              </section>
            </div>
          )}

          {section === "privacy" && <PrivacyTermsContent />}

          {section === "shortcuts" && showShortcuts && (
            <section className="space-y-2">
              <p className="text-[13px] leading-5 text-ink-2">
                Shortcuts work when you are not typing in a field.
              </p>
              <div className="divide-y divide-hairline border-t border-hairline">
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
                    className="flex items-center justify-between gap-4 py-2.5"
                  >
                    <span className="text-[13px] text-ink-2">{action}</span>
                    <kbd className="shrink-0 rounded-xs border border-hairline bg-well px-2 py-0.5 font-mono text-[11px] font-medium text-ink-1">
                      {shortcut}
                    </kbd>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <footer className="settings-footer flex justify-end gap-2 border-t border-hairline px-6 py-3">
          <button
            type="button"
            onClick={requestClose}
            className="rounded-control px-3 py-1.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-control bg-accent-btn px-4 py-1.5 text-[13px] font-medium text-accent-fg transition-opacity hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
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
        <p className="mt-3 rounded-control border border-hairline bg-well p-3 text-[13px] leading-5 text-ink-1">
          This cannot be undone. Create a backup first from Storage if you may
          want to restore this data. Your saved app preferences and AI
          credentials are stored separately and will be kept. Unsaved changes
          in this Settings window will be discarded when Noesis restarts.
        </p>
      </ConfirmDeleteModal>
    )}
    {showUnsavedChanges && (
      <div
        className="fixed inset-0 flex items-center justify-center bg-[var(--color-scrim)] p-4 backdrop-blur-sm" style={{ zIndex: "var(--z-confirm)" }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            dismissUnsavedChanges();
          }
        }}
      >
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="unsaved-settings-title"
          className="w-full max-w-[380px] rounded-modal border border-hairline bg-overlay p-5 text-ink-1 shadow-overlay"
        >
          <h2
            id="unsaved-settings-title"
            className="text-[15px] font-semibold tracking-[-0.01em] text-ink-1"
          >
            Discard unsaved changes?
          </h2>
          <p className="mt-2 text-[13px] leading-5 text-ink-2">
            Your settings stay unchanged unless you save.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={dismissUnsavedChanges}
              className="rounded-control border border-hairline bg-raised px-3.5 py-2 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)]"
            >
              Keep editing
            </button>
            <button
              type="button"
              onClick={() => runExitAction(pendingExitAction)}
              className="rounded-control bg-accent-btn px-3.5 py-2 text-[13px] font-medium text-accent-fg transition-opacity hover:brightness-105"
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


