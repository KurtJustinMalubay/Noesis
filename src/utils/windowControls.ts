import { getCurrentWindow } from "@tauri-apps/api/window";
import { isAndroidApp } from "./platform.ts";

export async function setNativeFullscreen(enabled: boolean): Promise<boolean> {
  if (isAndroidApp()) return true;
  const window = getCurrentWindow();
  await window.setFullscreen(enabled);
  return window.isFullscreen();
}

export async function getNativeFullscreen(): Promise<boolean> {
  if (isAndroidApp()) return true;
  return getCurrentWindow().isFullscreen();
}

export async function toggleNativeFullscreen(): Promise<boolean> {
  if (isAndroidApp()) return true;
  const window = getCurrentWindow();
  await window.setFullscreen(!(await window.isFullscreen()));
  return window.isFullscreen();
}
