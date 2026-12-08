import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import {
  downloadDrawioRuntime,
  getDrawioRuntimeStatus,
  type DrawioDownloadProgressPayload,
  type DrawioRuntimeStatus,
} from "../services/tauri/drawioIpc";

interface DrawioRuntimeState {
  status: DrawioRuntimeStatus | null;
  progress: DrawioDownloadProgressPayload | null;
  isChecking: boolean;
  isDownloading: boolean;
  error: string | null;
  refreshStatus: () => Promise<void>;
  download: () => Promise<void>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const useDrawioRuntimeStore = create<DrawioRuntimeState>((set) => ({
  status: null,
  progress: null,
  isChecking: false,
  isDownloading: false,
  error: null,
  refreshStatus: async () => {
    if (!isTauri()) {
      set({
        status: null,
        error: "The Draw.io runtime can only be installed in the desktop app.",
      });
      return;
    }

    set({ isChecking: true, error: null });
    try {
      const status = await getDrawioRuntimeStatus();
      set({ status });
    } catch (error) {
      set({ status: null, error: errorMessage(error) });
    } finally {
      set({ isChecking: false });
    }
  },
  download: async () => {
    if (!isTauri()) {
      set({
        error: "The Draw.io runtime can only be downloaded in the desktop app.",
      });
      return;
    }

    set({ isDownloading: true, progress: null, error: null });
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<DrawioDownloadProgressPayload>(
        "drawio://download-progress",
        ({ payload }) => set({ progress: payload })
      );
      const status = await downloadDrawioRuntime();
      set({ status, progress: null });
    } catch (error) {
      set({ error: errorMessage(error), progress: null });
    } finally {
      unlisten?.();
      set({ isDownloading: false });
    }
  },
}));
