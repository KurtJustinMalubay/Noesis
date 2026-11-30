import { invoke, type InvokeArgs } from "@tauri-apps/api/core";

/**
 * Typed wrapper around Tauri's `invoke` so UI components and repositories
 * never call `@tauri-apps/api/core` directly.
 */
export async function invokeCommand<T>(
  command: string,
  args?: InvokeArgs
): Promise<T> {
  return invoke<T>(command, args);
}
