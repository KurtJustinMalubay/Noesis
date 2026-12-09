import { isTauri } from "@tauri-apps/api/core";

export function isAndroidApp(): boolean {
  return isTauri() && /android/i.test(navigator.userAgent);
}
