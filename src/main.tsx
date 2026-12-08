import React from "react";
import ReactDOM from "react-dom/client";
import { isTauri } from "@tauri-apps/api/core";
import {
  applyPendingLocalBackupRestore,
  cancelPendingLocalBackupRestore,
  getPendingBackupSettings,
} from "./services/tauri/backupIpc";
import { applyLocalSettingsBackup } from "./services/localSettingsBackup";
import { CURRENT_SCHEMA_VERSION } from "./db/migrations";
import "katex/dist/katex.min.css";
import "./index.css";

function BackupRestoreStartupError({ message }: { message: string }) {
  const [isCancelling, setIsCancelling] = React.useState(false);
  const [cancelError, setCancelError] = React.useState<string | null>(null);

  const cancelRestore = async () => {
    setIsCancelling(true);
    setCancelError(null);
    try {
      await cancelPendingLocalBackupRestore();
      window.location.reload();
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : String(error));
      setIsCancelling(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--color-app-bg)] p-6 text-[var(--color-ink)]">
      <section
        role="alert"
        className="w-full max-w-xl rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-6 shadow-xl"
      >
        <h1 className="text-lg font-bold">Backup restore could not finish</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--color-muted)]">
          Noesis stopped before opening your study workspace. You can retry
          startup, or cancel the staged restore and open the current local data.
        </p>
        <p className="mt-3 break-words rounded-lg bg-[var(--color-panel-subtle)] p-3 text-xs">
          {message}
        </p>
        {cancelError && (
          <p className="mt-3 text-xs text-rose-700" role="status">
            {cancelError}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={isCancelling}
            onClick={() => void cancelRestore()}
            className="rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-60"
          >
            Cancel restore
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-[var(--color-accent-button)] px-4 py-2 text-sm font-semibold text-[var(--color-accent-foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
          >
            Retry startup
          </button>
        </div>
      </section>
    </main>
  );
}

async function bootstrap() {
  const rootElement = document.getElementById("root");
  if (!rootElement) throw new Error("Noesis could not find its app root.");

  try {
    if (isTauri()) {
      const pendingSettings = await getPendingBackupSettings(
        CURRENT_SCHEMA_VERSION
      );
      if (pendingSettings !== null) {
        applyLocalSettingsBackup(pendingSettings);
      }
      await applyPendingLocalBackupRestore(CURRENT_SCHEMA_VERSION);
    }

    const [{ default: App }, { AppErrorBoundary }] = await Promise.all([
      import("./App"),
      import("./components/AppErrorBoundary"),
    ]);
    ReactDOM.createRoot(rootElement).render(
      <React.StrictMode>
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </React.StrictMode>
    );
  } catch (error) {
    ReactDOM.createRoot(rootElement).render(
      <BackupRestoreStartupError
        message={error instanceof Error ? error.message : String(error)}
      />
    );
  }
}

void bootstrap();
