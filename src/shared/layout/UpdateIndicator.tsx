import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { Download, LoaderCircle, RefreshCw } from "lucide-react";
import { isMicrosoftStoreInstall as checkMicrosoftStoreInstall } from "../../services/tauri/appIpc";
import { ICON_STROKE_WIDTH } from "../ui/Icon";
import { isAndroidApp } from "../../utils/platform";

interface UpdateIndicatorProps {
  onToast: (message: string) => void;
}

export function UpdateIndicator({ onToast }: UpdateIndicatorProps) {
  const [update, setUpdate] = useState<Update | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [contentLength, setContentLength] = useState<number | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [isMicrosoftStoreInstall, setIsMicrosoftStoreInstall] = useState<
    boolean | null
  >(null);
  const checkInFlight = useRef(false);
  const initialCheckStarted = useRef(false);
  const installInFlight = useRef(false);

  const checkForUpdate = async (notify: boolean) => {
    if (
      !isTauri() ||
      isAndroidApp() ||
      checkInFlight.current ||
      installInFlight.current
    ) return;
    checkInFlight.current = true;
    setIsChecking(true);
    try {
      const available = await check();
      setUpdate(available);
      setCheckError(null);
      if (notify) {
        onToast(
          available
            ? `Noesis ${available.version} is ready to install.`
            : "Noesis is up to date."
        );
      }
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : String(error));
      if (notify) {
        onToast(
          `Couldn't check for updates: ${
            error instanceof Error ? error.message : String(error)
          }`
        );
      }
    } finally {
      checkInFlight.current = false;
      setIsChecking(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!isTauri() || isAndroidApp()) return;
    void checkMicrosoftStoreInstall()
      .then((isStoreInstall) => {
        if (active) setIsMicrosoftStoreInstall(isStoreInstall);
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message =
          error instanceof Error ? error.message : String(error);
        setCheckError(message);
        setIsMicrosoftStoreInstall(true);
        onToast(
          "Couldn't verify the app's update channel. Automatic updates are disabled to avoid conflicts with Microsoft Store updates."
        );
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (
      isMicrosoftStoreInstall !== false ||
      initialCheckStarted.current
    ) {
      return;
    }
    initialCheckStarted.current = true;
    void checkForUpdate(false);
  }, [isMicrosoftStoreInstall]);

  const installUpdate = async (available: Update) => {
    if (installInFlight.current || checkInFlight.current) return;
    installInFlight.current = true;
    setIsInstalling(true);
    setDownloadedBytes(0);
    setContentLength(null);
    try {
      await available.downloadAndInstall((event: DownloadEvent) => {
        if (event.event === "Started") {
          setDownloadedBytes(0);
          setContentLength(event.data.contentLength ?? null);
        } else if (event.event === "Progress") {
          setDownloadedBytes((downloaded) => downloaded + event.data.chunkLength);
        }
      });
      setUpdate(null);
      if (!navigator.userAgent.toLowerCase().includes("windows")) {
        await relaunch();
      }
    } catch (error) {
      onToast(
        `Couldn't install the update: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    } finally {
      installInFlight.current = false;
      setIsInstalling(false);
    }
  };

  if (!isTauri() || isAndroidApp() || isMicrosoftStoreInstall !== false) {
    return null;
  }

  const label = isInstalling
    ? contentLength
      ? `Updating ${Math.min(100, Math.round((downloadedBytes / contentLength) * 100))}%`
      : "Updating…"
    : update
      ? `Install Noesis ${update.version}`
      : "Check for updates";

  return (
    <div className="border-t border-hairline pt-3">
      <p className="px-2.5 pb-1.5 font-mono text-[12px] font-medium text-ink-3">
        App updates
      </p>
      <button
        type="button"
        onClick={() =>
          update
            ? void installUpdate(update)
            : void checkForUpdate(true)
        }
        disabled={isChecking || isInstalling}
        className={`flex min-h-9 w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[12px] font-medium transition-colors disabled:cursor-wait disabled:opacity-70 ${
          update
            ? "bg-accent-soft text-accent"
            : "text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
        }`}
        aria-label={update ? `Install Noesis ${update.version}` : "Check for updates"}
        title={
          update?.body ||
          (update
            ? `Install Noesis ${update.version}`
            : checkError
              ? `Update check failed: ${checkError}`
              : "Check for updates")
        }
      >
        {isChecking || isInstalling ? (
          <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
        ) : update ? (
          <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
        ) : (
          <RefreshCw className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
        )}
        <span aria-hidden="true" className="truncate">
          {label}
        </span>
      </button>
      {checkError && !update && (
        <p role="status" className="mt-1 px-2.5 text-[12px] leading-4 text-danger">
          {checkError}
        </p>
      )}
    </div>
  );
}


