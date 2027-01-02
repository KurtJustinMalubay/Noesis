import { useCallback, useEffect, useRef, useState } from "react";
import type { SettingsTourSection } from "../features/guide/components/AppGuide";

type MainView = "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar";

export function useGuideController(args: {
  setActiveModal: (modal: "settings") => void;
  setTutorOpen: (open: boolean) => void;
  setMainView: (view: MainView) => void;
  preferences: {
    guideCompleted: boolean;
    guideStepIndex: number;
    showAppTutorial: boolean;
  };
  setPreferences: (prefs: any) => Promise<void>;
  showToast: (message: string | null) => void;
}) {
  const { setActiveModal, setTutorOpen, setMainView, preferences, setPreferences, showToast } = args;
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [hasOpenedGuide, setHasOpenedGuide] = useState(false);
  const [settingsGuideRequest, setSettingsGuideRequest] = useState<{
    section: SettingsTourSection;
    requestId: number;
  } | null>(null);
  const [settingsCloseRequest, setSettingsCloseRequest] = useState(0);
  const settingsGuideRequestId = useRef(0);

  useEffect(() => {
    if (isGuideOpen) setHasOpenedGuide(true);
  }, [isGuideOpen]);

  const openSettingsSectionFromGuide = useCallback(
    (section: SettingsTourSection) => {
      setSettingsGuideRequest({
        section,
        requestId: ++settingsGuideRequestId.current,
      });
      setActiveModal("settings");
    },
    [setActiveModal]
  );

  const closeSettingsFromGuide = useCallback(() => {
    setSettingsGuideRequest(null);
    setSettingsCloseRequest((request) => request + 1);
  }, []);

  const navigateGuideToView = useCallback(
    (view: "dashboard" | "graph" | "curriculum" | "calendar") => {
      setMainView(view);
      if (view !== "graph") setTutorOpen(false);
    },
    [setMainView, setTutorOpen]
  );

  const closeGuide = () => setIsGuideOpen(false);

  const setGuideOnStartup = (show: boolean) => {
    void setPreferences({ ...preferences, showAppTutorial: show }).catch((error) =>
      showToast(error instanceof Error ? error.message : String(error))
    );
  };

  const setGuideStepIndex = (guideStepIndex: number) => {
    if (preferences.guideStepIndex === guideStepIndex) return;
    void setPreferences({ ...preferences, guideStepIndex }).catch((error) =>
      showToast(error instanceof Error ? error.message : String(error))
    );
  };

  const completeGuide = () => {
    showToast("Guide finished — reopen anytime from Settings.");
    void setPreferences({
      ...preferences,
      guideCompleted: true,
      guideStepIndex: 0,
      showAppTutorial: false,
    }).catch((error) => showToast(error instanceof Error ? error.message : String(error)));
  };

  return {
    isGuideOpen,
    setIsGuideOpen,
    hasOpenedGuide,
    settingsGuideRequest,
    setSettingsGuideRequest,
    settingsCloseRequest,
    openSettingsSectionFromGuide,
    closeSettingsFromGuide,
    navigateGuideToView,
    closeGuide,
    completeGuide,
    setGuideStepIndex,
    setGuideOnStartup,
  };
}
