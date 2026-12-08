import { invoke, isTauri } from "@tauri-apps/api/core";

export async function getAiCredential(
  key: string
): Promise<string | null> {
  if (!isTauri()) {
    throw new Error("Secure AI credential storage requires the Noesis desktop app.");
  }
  return invoke<string | null>("get_ai_credential", { key });
}

export async function setAiCredential(
  key: string,
  secret: string
): Promise<void> {
  if (!isTauri()) {
    throw new Error("Secure AI credential storage requires the Noesis desktop app.");
  }
  await invoke("set_ai_credential", { key, secret });
}

export function hasNativeCredentialStore(): boolean {
  return isTauri();
}
