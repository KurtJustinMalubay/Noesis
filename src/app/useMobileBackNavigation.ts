import { useCallback, useEffect, useRef } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { isAndroidApp } from "../utils/platform";

type MainView = "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar";

type UseMobileBackNavigationArgs = {
  isMobileMenuOpen: boolean;
  closeMobileMenu: () => void;
  isExitConfirmationOpen: boolean;
  setIsExitConfirmationOpen: (open: boolean) => void;
  isNotificationConsentOpen: boolean;
  setIsNotificationConsentOpen: (open: boolean) => void;
  isGuideOpen: boolean;
  setIsGuideOpen: (open: boolean) => void;
  activeModal: string;
  quickSetupCompleted: boolean;
  isTutorOpen: boolean;
  setTutorOpen: (open: boolean) => void;
  setActiveModal: (modal: "none") => void;
  mainView: MainView;
  hasSelectedNode: boolean;
  clearSelectedNode: () => void | Promise<void>;
  isExcalidrawLessonOpen: boolean;
  setIsExcalidrawLessonOpen: (open: boolean) => void;
  setMainView: (view: "dashboard") => void;
  showToast: (message: string) => void;
};

export function useMobileBackNavigation({
  isMobileMenuOpen,
  closeMobileMenu,
  isExitConfirmationOpen,
  setIsExitConfirmationOpen,
  isNotificationConsentOpen,
  setIsNotificationConsentOpen,
  isGuideOpen,
  setIsGuideOpen,
  activeModal,
  quickSetupCompleted,
  isTutorOpen,
  setTutorOpen,
  setActiveModal,
  mainView,
  hasSelectedNode,
  clearSelectedNode,
  isExcalidrawLessonOpen,
  setIsExcalidrawLessonOpen,
  setMainView,
  showToast,
}: UseMobileBackNavigationArgs) {
  const androidBackActionRef = useRef<(payload: { canGoBack: boolean }) => void>(
    () => {}
  );
  const settingsMobileBackHandlerRef = useRef<(() => boolean) | null>(null);
  const registerSettingsMobileBackHandler = useCallback(
    (handler: (() => boolean) | null) => {
      settingsMobileBackHandlerRef.current = handler;
    },
    []
  );

  androidBackActionRef.current = ({ canGoBack }) => {
    if (isMobileMenuOpen) {
      closeMobileMenu();
      return;
    }
    if (isExitConfirmationOpen) {
      setIsExitConfirmationOpen(false);
      return;
    }
    if (isNotificationConsentOpen) {
      setIsNotificationConsentOpen(false);
      return;
    }
    if (isGuideOpen) {
      setIsGuideOpen(false);
      return;
    }
    if (activeModal === "quick_setup" && !quickSetupCompleted) {
      return;
    }
    if (activeModal === "settings" && settingsMobileBackHandlerRef.current?.()) {
      return;
    }
    if (isTutorOpen) {
      setTutorOpen(false);
      return;
    }
    if (activeModal !== "none") {
      setActiveModal("none");
      return;
    }
    if (mainView === "graph" && hasSelectedNode) {
      void clearSelectedNode();
      return;
    }
    if (mainView === "excalidraw" && isExcalidrawLessonOpen) {
      setIsExcalidrawLessonOpen(false);
      return;
    }
    if (canGoBack) {
      window.history.back();
      return;
    }
    if (mainView !== "dashboard") {
      setMainView("dashboard");
      return;
    }
    setIsExitConfirmationOpen(true);
  };

  useEffect(() => {
    if (!isAndroidApp()) return;
    let disposed = false;
    let unregister: (() => Promise<void>) | undefined;
    void onBackButtonPress((payload) => {
      androidBackActionRef.current(payload);
    })
      .then((listener) => {
        if (disposed) {
          void listener.unregister();
          return;
        }
        unregister = () => listener.unregister();
      })
      .catch((error: unknown) => {
        if (!disposed) {
          showToast(
            `Couldn't enable Android back navigation: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      });
    return () => {
      disposed = true;
      void unregister?.();
    };
  }, [showToast]);

  return { registerSettingsMobileBackHandler };
}
