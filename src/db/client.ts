import Database from "@tauri-apps/plugin-sql";
import { runMigrations } from "./migrations";

export const DB_URL = "sqlite:noesis.db";

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

export function isBrowserDevPreview(): boolean {
  return Boolean(import.meta.env.DEV) && !isTauriRuntime();
}

function createPreviewDb(): Database {
  const noop = async () => ({ rowsAffected: 0, lastInsertId: 0 });
  const emptySelect = async <T,>() => [] as T;
  return {
    execute: noop,
    select: emptySelect,
    close: async () => true,
  } as unknown as Database;
}

let dbInstance: Database | null = null;
let initPromise: Promise<Database> | null = null;

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  if (isBrowserDevPreview()) {
    console.info("[Noesis] Running in browser dev preview mode (SQLite bypassed).");
    dbInstance = createPreviewDb();
    return dbInstance;
  }

  initPromise = (async () => {
    const db = await Database.load(DB_URL);
    await runMigrations(db);
    const integrity = await db.select<Array<{ quick_check: string }>>(
      "PRAGMA quick_check(1);"
    );
    if (integrity[0]?.quick_check !== "ok") {
      throw new Error(
        `Local database integrity check failed: ${
          integrity[0]?.quick_check ?? "no result returned"
        }`
      );
    }
    dbInstance = db;
    return db;
  })();

  try {
    return await initPromise;
  } catch (error) {
    initPromise = null;
    throw error;
  }
}