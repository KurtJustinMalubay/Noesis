import { getCurrentWindow } from "@tauri-apps/api/window";
import { isAndroidApp } from "./platform.ts";

function isNonTauriBrowser(): boolean {
  return (
    typeof window !== "undefined" &&
    !("__TAURI_INTERNALS__" in window) &&
    !("__TAURI__" in window)
  );
}

export async function setNativeFullscreen(enabled: boolean): Promise<boolean> {
  if (isAndroidApp()) return true;
  if (isNonTauriBrowser()) return enabled;
  const window = getCurrentWindow();
  await window.setFullscreen(enabled);
  return window.isFullscreen();
}

export async function getNativeFullscreen(): Promise<boolean> {
  if (isAndroidApp()) return true;
  if (isNonTauriBrowser()) return false;
  return getCurrentWindow().isFullscreen();
}

export async function toggleNativeFullscreen(): Promise<boolean> {
  if (isAndroidApp()) return true;
  if (isNonTauriBrowser()) return false;
  const window = getCurrentWindow();
  await window.setFullscreen(!(await window.isFullscreen()));
  return window.isFullscreen();
}
