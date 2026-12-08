import { invoke } from "@tauri-apps/api/core";

export function createLocalBackup(
  destination: string,
  localSettingsJson: string
): Promise<void> {
  return invoke("create_local_backup", {
    destination,
    localSettingsJson,
  });
}

export function inspectLocalBackup(
  source: string,
  expectedSchemaVersion: number
): Promise<string> {
  return invoke<string>("inspect_local_backup", {
    source,
    expectedSchemaVersion,
  });
}

export function stageLocalBackupRestore(
  source: string,
  expectedSchemaVersion: number
): Promise<void> {
  return invoke("stage_local_backup_restore", {
    source,
    expectedSchemaVersion,
  });
}

export function getPendingBackupSettings(
  expectedSchemaVersion: number
): Promise<string | null> {
  return invoke<string | null>("get_pending_backup_settings", {
    expectedSchemaVersion,
  });
}

export function applyPendingLocalBackupRestore(
  expectedSchemaVersion: number
): Promise<void> {
  return invoke("apply_pending_local_backup_restore", {
    expectedSchemaVersion,
  });
}

export function cancelPendingLocalBackupRestore(): Promise<void> {
  return invoke("cancel_pending_local_backup_restore");
}
