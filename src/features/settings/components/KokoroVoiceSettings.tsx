import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Download, Trash2, Volume2, VolumeX } from "lucide-react";
import {
  KOKORO_VOICE_OPTIONS,
  type KokoroVoiceId,
  type UserPreferences,
} from "../../../ai/keyStore";
import {
  deleteKokoroModels,
  downloadKokoroModel,
  getKokoroModelStatus,
  speakWithKokoro,
  warmupKokoroVoice,
  type KokoroDownloadProgressPayload,
  type KokoroStatus,
} from "../../../services/tauri/kokoroIpc";
import { speakText, stopSpeaking } from "../../../utils/speech";
import { isAndroidApp } from "../../../utils/platform";
import { settingsDropdownClass } from "./settings/SettingsPrimitives";

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function KokoroVoiceSettings({
  preferences,
  onUpdatePreferences,
  kokoroEnabled,
  onToast,
}: {
  preferences: UserPreferences;
  onUpdatePreferences: (next: UserPreferences) => void;
  kokoroEnabled: boolean;
  onToast: (message: string) => void;
}) {
  const [status, setStatus] = useState<KokoroStatus | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] =
    useState<KokoroDownloadProgressPayload | null>(null);
  const [isTestingVoice, setIsTestingVoice] = useState(false);

  const refreshStatus = async () => {
    if (!isTauri() || isAndroidApp()) return;
    try {
      const next = await getKokoroModelStatus();
      setStatus(next);
      if (next.modelReady) {
        void warmupKokoroVoice(preferences.kokoroVoice).catch(() => {});
      }
    } catch {
      setStatus(null);
    }
  };

  useEffect(() => {
    if (!kokoroEnabled || !isTauri() || isAndroidApp()) return;
    void refreshStatus();

    let unlisten: (() => void) | undefined;
    void listen<KokoroDownloadProgressPayload>(
      "kokoro://download-progress",
      (event) => {
        setDownloadProgress(event.payload);
      }
    ).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, [kokoroEnabled]);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const handleDownload = async () => {
    if (!isTauri() || isAndroidApp()) {
      onToast("Kokoro model downloads require the desktop app.");
      return;
    }
    setIsDownloading(true);
    setDownloadProgress(null);
    try {
      const nextStatus = await downloadKokoroModel(preferences.kokoroVoice);
      setStatus(nextStatus);
      onToast("Kokoro voice is ready.");
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : "Couldn't download the Kokoro voice."
      );
    } finally {
      setIsDownloading(false);
      setDownloadProgress(null);
    }
  };

  const handleDeleteModels = async () => {
    if (!isTauri() || isAndroidApp()) return;
    try {
      await deleteKokoroModels();
      await refreshStatus();
      onToast("Removed downloaded Kokoro voice files.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTestVoice = () => {
    if (isTestingVoice) {
      stopSpeaking();
      setIsTestingVoice(false);
      return;
    }

    const sample =
      "Hello. This is how your Noesis study voice sounds during lessons and tutoring.";

    if (
      kokoroEnabled &&
      isTauri() &&
      !isAndroidApp() &&
      status?.modelReady &&
      status.downloadedVoices.includes(preferences.kokoroVoice)
    ) {
      setIsTestingVoice(true);
      void speakWithKokoro({
        text: sample,
        voice: preferences.kokoroVoice,
        speed: preferences.kokoroSpeed,
      })
        .then(() => {
          setIsTestingVoice(false);
        })
        .catch((err) => {
          onToast(
            err instanceof Error
              ? `Kokoro voice failed (${err.message}); using system voice.`
              : `Kokoro voice failed (${String(err)}); using system voice.`
          );
          const started = speakText(sample, {
            rate: preferences.webSpeechRate,
            pitch: preferences.webSpeechPitch,
            onStart: () => setIsTestingVoice(true),
            onEnd: () => setIsTestingVoice(false),
            onError: (msg) => {
              setIsTestingVoice(false);
              onToast(msg);
            },
          });
          if (!started) setIsTestingVoice(false);
        });
      return;
    }

    setIsTestingVoice(true);
    const started = speakText(sample, {
      rate: preferences.webSpeechRate,
      pitch: preferences.webSpeechPitch,
      onStart: () => setIsTestingVoice(true),
      onEnd: () => setIsTestingVoice(false),
      onError: (msg) => {
        setIsTestingVoice(false);
        onToast(msg);
      },
    });
    if (!started) {
      setIsTestingVoice(false);
    }
  };

  const selectedVoiceDownloaded =
    status?.downloadedVoices.includes(preferences.kokoroVoice) ?? false;

  return (
    <div className="space-y-5">
      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
              {isAndroidApp()
                ? "System voice"
                : "System voice (fallback)"}
            </h3>
            <p className="mt-1 text-[13px] leading-5 text-ink-2">
              {isAndroidApp()
                ? "Uses your device's installed text-to-speech engine."
                : "Used when Kokoro is disabled or if a neural voice model is not downloaded yet."}
            </p>
          </div>
          <button
            type="button"
            onClick={handleTestVoice}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-control border border-hairline bg-raised px-3 py-1.5 text-[13px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-8"
          >
            {isTestingVoice ? (
              <>
                <VolumeX className="h-3.5 w-3.5 text-ink-2" />
                Stop
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5 text-ink-2" />
                Test voice
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 divide-y divide-hairline sm:grid-cols-2 sm:gap-6 sm:divide-y-0">
          <label className="block pt-3.5 sm:pt-0">
            <div className="mb-1.5 flex items-center justify-between text-[13px]">
              <span className="font-medium text-ink-1">Speed</span>
              <span className="font-mono text-[12px] tabular-nums text-ink-2">
                {preferences.webSpeechRate.toFixed(1)}×
              </span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.1}
              value={preferences.webSpeechRate}
              onChange={(event) =>
                onUpdatePreferences({
                  ...preferences,
                  webSpeechRate: Number(event.target.value),
                })
              }
              className="w-full cursor-pointer accent-[var(--color-accent-button)]"
            />
          </label>

          <label className="block pt-3.5 sm:pt-0">
            <div className="mb-1.5 flex items-center justify-between text-[13px]">
              <span className="font-medium text-ink-1">Pitch</span>
              <span className="font-mono text-[12px] tabular-nums text-ink-2">
                {preferences.webSpeechPitch.toFixed(1)}
              </span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.5}
              step={0.1}
              value={preferences.webSpeechPitch}
              onChange={(event) =>
                onUpdatePreferences({
                  ...preferences,
                  webSpeechPitch: Number(event.target.value),
                })
              }
              className="w-full cursor-pointer accent-[var(--color-accent-button)]"
            />
          </label>
        </div>
      </section>

      {!isAndroidApp() &&
        (!kokoroEnabled ? (
        <section className="border-t border-hairline pt-5">
          <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
            Kokoro voice
          </h3>
          <p className="mt-1 text-[13px] leading-5 text-ink-2">
            Offline neural speech. Enable Kokoro in Plugins to download the voice
            model (~95 MB, stored outside the app installer).
          </p>
        </section>
      ) : (
        <section className="space-y-4 border-t border-hairline pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1">
                  Kokoro voice
                </h3>
                <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-2">
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      status?.modelReady && selectedVoiceDownloaded
                        ? "bg-success"
                        : "bg-warning"
                    }`}
                  />
                  {status?.modelReady && selectedVoiceDownloaded
                    ? `Ready · ${formatBytes(status.modelSizeBytes)}`
                    : "Model download required"}
                </span>
              </div>
              <p className="mt-1 text-[13px] leading-5 text-ink-2">
                Models are downloaded on demand to your app data folder (~95 MB)
                to keep the installer small.
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {status?.modelReady && (
                <button
                  type="button"
                  onClick={() => void handleDeleteModels()}
                  disabled={isDownloading}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-hairline bg-transparent px-3 py-1.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-[var(--color-danger-soft)] hover:text-danger disabled:opacity-50 shell:min-h-8"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleDownload()}
                disabled={isDownloading}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-control bg-accent-btn px-3 py-1.5 text-[13px] font-medium text-accent-fg transition-opacity hover:brightness-105 disabled:opacity-50 shell:min-h-8"
              >
                <Download className="h-3.5 w-3.5" />
                {isDownloading
                  ? "Downloading…"
                  : !status?.modelReady
                    ? "Download model (~95 MB)"
                    : !selectedVoiceDownloaded
                      ? "Download voice (~0.5 MB)"
                      : "Check files"}
              </button>
            </div>
          </div>

          {isDownloading && (
            <div className="space-y-1.5" role="status" aria-live="polite">
              <div className="flex items-center justify-between text-[12px] text-ink-2">
                <span>
                  Downloading {downloadProgress?.stage ?? "files"}…
                </span>
                <span className="font-mono tabular-nums">
                  {downloadProgress?.percent ?? 0}%
                </span>
              </div>
              <div className="h-0.5 w-full overflow-hidden bg-hairline">
                <div
                  className="h-full bg-accent-btn transition-[width]"
                  style={{ width: `${downloadProgress?.percent ?? 5}%` }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">
            <label className="block">
              <span className="block text-[13px] font-medium text-ink-1">
                Voice
              </span>
              <select
                value={preferences.kokoroVoice}
                onChange={(event) =>
                  onUpdatePreferences({
                    ...preferences,
                    kokoroVoice: event.target.value as KokoroVoiceId,
                  })
                }
                className={settingsDropdownClass}
              >
                {KOKORO_VOICE_OPTIONS.map((voice) => {
                  const downloaded = status?.downloadedVoices.includes(voice.id);
                  return (
                    <option key={voice.id} value={voice.id}>
                      {voice.label}
                      {downloaded ? " ✓" : ""}
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="block">
              <div className="mb-1.5 flex items-center justify-between text-[13px]">
                <span className="font-medium text-ink-1">Kokoro speed</span>
                <span className="font-mono text-[12px] tabular-nums text-ink-2">
                  {preferences.kokoroSpeed.toFixed(1)}×
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={preferences.kokoroSpeed}
                onChange={(event) =>
                  onUpdatePreferences({
                    ...preferences,
                    kokoroSpeed: Number(event.target.value),
                  })
                }
                className="mt-2 w-full cursor-pointer accent-[var(--color-accent-button)]"
              />
            </label>
          </div>
        </section>
        ))}
    </div>
  );
}





