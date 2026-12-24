import { useCallback, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { exit } from "@tauri-apps/plugin-process";
import {
  grantNativeNotificationConsent,
  hasNativeNotificationConsent,
  requestNativeNotificationPermission,
} from "../utils/nativeNotifications";

export function useNativeNotificationsController(showToast: (msg: string | null) => void) {
  const [nativeNotificationsEnabled, setNativeNotificationsEnabled] = useState(
    () => hasNativeNotificationConsent()
  );
  const [isNotificationConsentOpen, setIsNotificationConsentOpen] = useState(false);
  const [notificationConsentError, setNotificationConsentError] = useState<string | null>(null);
  const [isExitConfirmationOpen, setIsExitConfirmationOpen] = useState(false);
  const nativeNotificationsEnabledRef = useRef(nativeNotificationsEnabled);
  nativeNotificationsEnabledRef.current = nativeNotificationsEnabled;
  const notificationPromptDismissed = useRef(false);

  const enableNativeNotifications = useCallback(async () => {
    try {
      if (!(await requestNativeNotificationPermission())) {
        setNotificationConsentError(
          "Noesis can't show notifications until you allow them in your device settings."
        );
        return;
      }
    } catch (error) {
      setNotificationConsentError(
        `Couldn't request notification permission: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      return;
    }

    if (!grantNativeNotificationConsent()) {
      setNotificationConsentError(
        "Couldn't save your notification choice. Check local storage and try again."
      );
      return;
    }

    setNotificationConsentError(null);
    nativeNotificationsEnabledRef.current = true;
    setNativeNotificationsEnabled(true);
    setIsNotificationConsentOpen(false);
    showToast("Native notifications are enabled.");
  }, [showToast]);

  const requestExitConfirmation = useCallback(() => setIsExitConfirmationOpen(true), []);

  const promptForNativeNotifications = useCallback(() => {
    if (
      !isTauri() ||
      nativeNotificationsEnabledRef.current ||
      notificationPromptDismissed.current
    ) {
      return;
    }
    notificationPromptDismissed.current = true;
    setNotificationConsentError(null);
    setIsNotificationConsentOpen(true);
  }, []);

  return {
    nativeNotificationsEnabled,
    nativeNotificationsEnabledRef,
    notificationPromptDismissed,
    isNotificationConsentOpen,
    setIsNotificationConsentOpen,
    notificationConsentError,
    setNotificationConsentError,
    isExitConfirmationOpen,
    setIsExitConfirmationOpen,
    enableNativeNotifications,
    requestExitConfirmation,
    promptForNativeNotifications,
    exitApp: () => exit(0),
  };
}
