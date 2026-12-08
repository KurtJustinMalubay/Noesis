use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
};
use tauri::{AppHandle, Manager};
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

use crate::db::get_sqlite_pool;

const FORMAT_VERSION: u32 = 1;
const MAX_DATABASE_BYTES: u64 = 4 * 1024 * 1024 * 1024;
const MAX_SETTINGS_BYTES: u64 = 5 * 1024 * 1024;
const SETTINGS_FILE: &str = "local-settings.json";
const DATABASE_FILE: &str = "database.sqlite";
const MANIFEST_FILE: &str = "manifest.json";
const PENDING_DIRECTORY: &str = "noesis-restore-pending";

#[derive(Clone, Debug, Deserialize, Serialize)]
struct BackupManifest {
    format_version: u32,
    app_version: String,
    schema_version: i64,
}

struct BackupContents {
    manifest: BackupManifest,
    local_settings: String,
}

struct TemporaryFile(PathBuf);

impl Drop for TemporaryFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

struct TemporaryDirectory {
    path: PathBuf,
    keep: bool,
}

impl Drop for TemporaryDirectory {
    fn drop(&mut self) {
        if !self.keep {
            let _ = fs::remove_dir_all(&self.path);
        }
    }
}

fn app_data_directory(app: &AppHandle) -> Result<PathBuf, String> {
    let path = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not resolve app data directory: {error}"))?;
    fs::create_dir_all(&path)
        .map_err(|error| format!("Could not create app data directory: {error}"))?;
    Ok(path)
}

fn unique_path(directory: &Path, prefix: &str, extension: &str) -> PathBuf {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    directory.join(format!(
        "{prefix}-{}-{timestamp}.{extension}",
        std::process::id()
    ))
}

fn sanitize_local_settings(raw: &str) -> Result<String, String> {
    if raw.len() as u64 > MAX_SETTINGS_BYTES {
        return Err("The backup preferences are unexpectedly large.".to_string());
    }
    let mut settings: BTreeMap<String, String> = serde_json::from_str(raw)
        .map_err(|error| format!("The backup preferences are invalid: {error}"))?;
    settings.retain(|key, _| {
        matches!(
            key.as_str(),
            "noesis.preferences.v1"
                | "noesis.ai.settings.v1"
                | "noesis.plugins.v4"
                | "noesis.tutor-chat-settings.v1"
                | "noesis.quiz-preferences.v1"
                | "noesis.ai-usage.v1"
                | "noesis.native-notification-consent.v1"
        ) || key.starts_with("noesis.review-count.")
    });

    if let Some(raw_ai_settings) = settings.get_mut("noesis.ai.settings.v1") {
        let mut ai_settings: serde_json::Value = serde_json::from_str(raw_ai_settings)
            .map_err(|error| format!("The backup AI settings are invalid: {error}"))?;
        if let Some(object) = ai_settings.as_object_mut() {
            object.remove("apiKey");
            object.remove("openAiApiKeys");
            object.remove("openCodePassword");
        }
        *raw_ai_settings = serde_json::to_string(&ai_settings)
            .map_err(|error| format!("Could not sanitize backup AI settings: {error}"))?;
    }
    if let Some(raw_preferences) = settings.get_mut("noesis.preferences.v1") {
        let mut preferences: serde_json::Value = serde_json::from_str(raw_preferences)
            .map_err(|error| format!("The backup preferences are invalid: {error}"))?;
        if let Some(object) = preferences.as_object_mut() {
            object.remove("privacyAcknowledged");
        }
        *raw_preferences = serde_json::to_string(&preferences)
            .map_err(|error| format!("Could not sanitize backup preferences: {error}"))?;
    }

    serde_json::to_string(&settings)
        .map_err(|error| format!("Could not encode backup preferences: {error}"))
}

fn read_backup_contents(source: &Path) -> Result<BackupContents, String> {
    let file = File::open(source)
        .map_err(|error| format!("Could not open the selected backup: {error}"))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|error| format!("The selected file is not a valid Noesis backup: {error}"))?;
    if archive.len() != 3 {
        return Err("The backup must contain exactly three Noesis data files.".to_string());
    }

    let expected_names = [MANIFEST_FILE, DATABASE_FILE, SETTINGS_FILE];
    let mut found = HashSet::new();
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|error| format!("Could not read the backup archive: {error}"))?;
        let name = entry
            .name()
            .map_err(|error| format!("Could not read a backup filename: {error}"))?;
        if !expected_names.contains(&name.as_ref()) || !found.insert(name.to_string()) {
            return Err("The backup contains an unexpected or duplicate file.".to_string());
        }
        match name.as_ref() {
            MANIFEST_FILE if entry.size() > 64 * 1024 => {
                return Err("The backup manifest is too large.".to_string());
            }
            SETTINGS_FILE if entry.size() > MAX_SETTINGS_BYTES => {
                return Err("The backup preferences are too large.".to_string());
            }
            DATABASE_FILE if entry.size() > MAX_DATABASE_BYTES => {
                return Err("The backup database exceeds the 4 GB safety limit.".to_string());
            }
            _ => {}
        }
    }
    if found.len() != expected_names.len() {
        return Err("The backup is missing required data.".to_string());
    }

    let mut manifest_json = String::new();
    archive
        .by_name(MANIFEST_FILE)
        .map_err(|error| format!("The backup manifest is missing: {error}"))?
        .read_to_string(&mut manifest_json)
        .map_err(|error| format!("Could not read the backup manifest: {error}"))?;
    let manifest: BackupManifest = serde_json::from_str(&manifest_json)
        .map_err(|error| format!("The backup manifest is invalid: {error}"))?;
    if manifest.format_version != FORMAT_VERSION {
        return Err(format!(
            "This backup format version ({}) is not supported by this Noesis version.",
            manifest.format_version
        ));
    }

    let mut settings_json = String::new();
    archive
        .by_name(SETTINGS_FILE)
        .map_err(|error| format!("The backup preferences are missing: {error}"))?
        .read_to_string(&mut settings_json)
        .map_err(|error| format!("Could not read backup preferences: {error}"))?;
    let local_settings = sanitize_local_settings(&settings_json)?;

    Ok(BackupContents {
        manifest,
        local_settings,
    })
}

fn extract_backup_database(source: &Path, destination: &Path) -> Result<(), String> {
    let file = File::open(source)
        .map_err(|error| format!("Could not open the selected backup: {error}"))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|error| format!("The selected file is not a valid Noesis backup: {error}"))?;
    let database = archive
        .by_name(DATABASE_FILE)
        .map_err(|error| format!("The backup database is missing: {error}"))?;
    if database.size() > MAX_DATABASE_BYTES {
        return Err("The backup database exceeds the 4 GB safety limit.".to_string());
    }
    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(destination)
        .map_err(|error| format!("Could not prepare the backup database: {error}"))?;
    let mut limited_database = database.take(MAX_DATABASE_BYTES + 1);
    let copied = std::io::copy(&mut limited_database, &mut output)
        .map_err(|error| format!("Could not extract the backup database: {error}"))?;
    if copied > MAX_DATABASE_BYTES {
        return Err("The backup database exceeds the 4 GB safety limit.".to_string());
    }
    output
        .sync_all()
        .map_err(|error| format!("Could not flush the extracted database: {error}"))?;
    Ok(())
}

async fn validate_database(
    path: &Path,
    expected_schema_version: Option<i64>,
) -> Result<i64, String> {
    let options = SqliteConnectOptions::new()
        .filename(path)
        .read_only(true)
        .create_if_missing(false);
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(options)
        .await
        .map_err(|error| format!("Could not open the backup database: {error}"))?;

    let result = async {
        let integrity: String = sqlx::query_scalar("PRAGMA quick_check(1)")
            .fetch_one(&pool)
            .await
            .map_err(|error| format!("Could not check the backup database: {error}"))?;
        if integrity != "ok" {
            return Err(format!(
                "The backup database failed its integrity check: {integrity}"
            ));
        }
        let schema_version: i64 = sqlx::query_scalar("PRAGMA user_version")
            .fetch_one(&pool)
            .await
            .map_err(|error| format!("Could not read the backup schema version: {error}"))?;
        if let Some(expected) = expected_schema_version
            && schema_version > expected
        {
            return Err(format!(
                "This backup uses database schema {schema_version}, newer than this app supports ({expected}). Update Noesis before restoring it."
            ));
        }
        Ok(schema_version)
    }
    .await;
    pool.close().await;
    result
}

async fn extract_and_validate_backup(
    app: &AppHandle,
    source: &Path,
    expected_schema_version: i64,
) -> Result<(BackupContents, TemporaryFile), String> {
    let contents = read_backup_contents(source)?;
    if contents.manifest.schema_version < 0
        || contents.manifest.schema_version > expected_schema_version
    {
        return Err(format!(
            "This backup uses database schema {}, but this app supports schema {} or older.",
            contents.manifest.schema_version, expected_schema_version
        ));
    }

    let temporary_path = unique_path(&app_data_directory(app)?, "noesis-backup-restore", "sqlite");
    let temporary_file = TemporaryFile(temporary_path);
    extract_backup_database(source, &temporary_file.0)?;
    let actual_schema = validate_database(&temporary_file.0, Some(expected_schema_version)).await?;
    if actual_schema != contents.manifest.schema_version {
        return Err("The backup manifest does not match its database schema.".to_string());
    }
    Ok((contents, temporary_file))
}

fn next_to_destination(
    destination: &Path,
    prefix: &str,
    extension: &str,
) -> Result<PathBuf, String> {
    let parent = destination
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .ok_or_else(|| "Choose a valid backup location.".to_string())?;
    if !parent.is_dir() {
        return Err("The selected backup folder does not exist.".to_string());
    }
    Ok(unique_path(parent, prefix, extension))
}

fn write_backup_archive(
    destination: &Path,
    database_path: &Path,
    manifest: &BackupManifest,
    local_settings: &str,
) -> Result<(), String> {
    let archive_path = next_to_destination(destination, "noesis-backup", "tmp")?;
    let archive_file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&archive_path)
        .map_err(|error| format!("Could not create the backup archive: {error}"))?;
    let temporary_archive = TemporaryFile(archive_path.clone());
    let mut writer = ZipWriter::new(archive_file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    writer
        .start_file(MANIFEST_FILE, options)
        .map_err(|error| format!("Could not write the backup manifest: {error}"))?;
    let manifest_json = serde_json::to_vec(manifest)
        .map_err(|error| format!("Could not encode the backup manifest: {error}"))?;
    writer
        .write_all(&manifest_json)
        .map_err(|error| format!("Could not write the backup manifest: {error}"))?;

    writer
        .start_file(DATABASE_FILE, options)
        .map_err(|error| format!("Could not write the backup database: {error}"))?;
    let mut database = File::open(database_path)
        .map_err(|error| format!("Could not open the database snapshot: {error}"))?;
    if database
        .metadata()
        .map_err(|error| format!("Could not inspect the database snapshot: {error}"))?
        .len()
        > MAX_DATABASE_BYTES
    {
        return Err("The database exceeds the 4 GB backup safety limit.".to_string());
    }
    std::io::copy(&mut database, &mut writer)
        .map_err(|error| format!("Could not write the backup database: {error}"))?;

    writer
        .start_file(SETTINGS_FILE, options)
        .map_err(|error| format!("Could not write backup preferences: {error}"))?;
    writer
        .write_all(local_settings.as_bytes())
        .map_err(|error| format!("Could not write backup preferences: {error}"))?;
    writer
        .finish()
        .map_err(|error| format!("Could not finish the backup archive: {error}"))?;

    replace_file(&temporary_archive.0, destination)?;
    Ok(())
}

fn replace_file(source: &Path, destination: &Path) -> Result<(), String> {
    let previous = if destination.exists() {
        let parent = destination
            .parent()
            .ok_or_else(|| "Choose a valid backup location.".to_string())?;
        let old_path = unique_path(parent, "noesis-backup-previous", "tmp");
        fs::rename(destination, &old_path)
            .map_err(|error| format!("Could not preserve the existing backup: {error}"))?;
        Some(old_path)
    } else {
        None
    };

    if let Err(error) = fs::rename(source, destination) {
        if let Some(previous_path) = previous.as_ref() {
            let _ = fs::rename(previous_path, destination);
        }
        return Err(format!("Could not finalize the backup file: {error}"));
    }
    if let Some(previous_path) = previous {
        fs::remove_file(previous_path).map_err(|error| {
            format!(
                "The new backup was created, but the previous backup could not be removed: {error}"
            )
        })?;
    }
    Ok(())
}

#[tauri::command]
pub async fn create_local_backup(
    app: AppHandle,
    destination: String,
    local_settings_json: String,
) -> Result<(), String> {
    let destination = PathBuf::from(destination);
    if !destination
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.eq_ignore_ascii_case("noesisbackup"))
        .unwrap_or(false)
    {
        return Err("Choose a file ending in .noesisbackup.".to_string());
    }
    let local_settings = sanitize_local_settings(&local_settings_json)?;
    let app_data = app_data_directory(&app)?;
    let snapshot_path = unique_path(&app_data, "noesis-backup-snapshot", "sqlite");
    let snapshot = TemporaryFile(snapshot_path);

    let pool: SqlitePool = get_sqlite_pool(&app).await?;
    let path_string = snapshot
        .0
        .to_str()
        .ok_or_else(|| "The temporary database path is not valid Unicode.".to_string())?
        .to_string();
    sqlx::query("VACUUM INTO ?")
        .bind(path_string)
        .execute(&pool)
        .await
        .map_err(|error| format!("Could not create a consistent database snapshot: {error}"))?;

    let schema_version = validate_database(&snapshot.0, None).await?;
    let manifest = BackupManifest {
        format_version: FORMAT_VERSION,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        schema_version,
    };
    write_backup_archive(&destination, &snapshot.0, &manifest, &local_settings)?;
    Ok(())
}

#[tauri::command]
pub async fn inspect_local_backup(
    app: AppHandle,
    source: String,
    expected_schema_version: i64,
) -> Result<String, String> {
    let (contents, _snapshot) =
        extract_and_validate_backup(&app, Path::new(&source), expected_schema_version).await?;
    Ok(contents.local_settings)
}

#[tauri::command]
pub async fn stage_local_backup_restore(
    app: AppHandle,
    source: String,
    expected_schema_version: i64,
) -> Result<(), String> {
    let (contents, snapshot) =
        extract_and_validate_backup(&app, Path::new(&source), expected_schema_version).await?;
    let app_data = app_data_directory(&app)?;
    let pending = app_data.join(PENDING_DIRECTORY);
    if pending.exists() {
        return Err(
            "A restore is already pending. Restart Noesis before choosing another backup."
                .to_string(),
        );
    }

    let staging = TemporaryDirectory {
        path: unique_path(&app_data, "noesis-restore-staging", "tmp"),
        keep: false,
    };
    fs::create_dir(&staging.path)
        .map_err(|error| format!("Could not prepare the restore: {error}"))?;
    fs::rename(&snapshot.0, staging.path.join(DATABASE_FILE))
        .map_err(|error| format!("Could not stage the backup database: {error}"))?;
    fs::write(
        staging.path.join(SETTINGS_FILE),
        contents.local_settings.as_bytes(),
    )
    .map_err(|error| format!("Could not stage backup preferences: {error}"))?;
    let manifest_json = serde_json::to_vec(&contents.manifest)
        .map_err(|error| format!("Could not encode restore metadata: {error}"))?;
    fs::write(staging.path.join(MANIFEST_FILE), manifest_json)
        .map_err(|error| format!("Could not stage restore metadata: {error}"))?;
    fs::rename(&staging.path, &pending)
        .map_err(|error| format!("Could not schedule the restore: {error}"))?;
    Ok(())
}

#[tauri::command]
pub async fn get_pending_backup_settings(
    app: AppHandle,
    expected_schema_version: i64,
) -> Result<Option<String>, String> {
    let app_data = app_data_directory(&app)?;
    let pending = app_data.join(PENDING_DIRECTORY);
    if !pending.exists() {
        return Ok(None);
    }
    let settings_path = pending.join(SETTINGS_FILE);
    if !settings_path.is_file() {
        if !pending.join(DATABASE_FILE).exists()
            && validate_database(&app_data.join("noesis.db"), Some(expected_schema_version))
                .await
                .is_ok()
        {
            return Ok(None);
        }
        return Err("The pending backup is incomplete and cannot be applied.".to_string());
    }
    let raw_settings = fs::read_to_string(&settings_path)
        .map_err(|error| format!("Could not read pending backup preferences: {error}"))?;
    let local_settings = sanitize_local_settings(&raw_settings)?;
    let manifest_json = fs::read_to_string(pending.join(MANIFEST_FILE))
        .map_err(|error| format!("Could not read pending backup metadata: {error}"))?;
    let manifest: BackupManifest = serde_json::from_str(&manifest_json)
        .map_err(|error| format!("Pending backup metadata is invalid: {error}"))?;
    if manifest.format_version != FORMAT_VERSION
        || manifest.schema_version > expected_schema_version
    {
        return Err("The pending backup is not compatible with this Noesis version.".to_string());
    }
    if pending.join(DATABASE_FILE).exists() {
        let version =
            validate_database(&pending.join(DATABASE_FILE), Some(expected_schema_version)).await?;
        if version != manifest.schema_version {
            return Err("Pending backup metadata does not match its database.".to_string());
        }
    } else {
        validate_database(&app_data.join("noesis.db"), Some(expected_schema_version)).await?;
    }
    Ok(Some(local_settings))
}

fn move_existing_file(
    source: &Path,
    app_data: &Path,
    label: &str,
) -> Result<Option<PathBuf>, String> {
    if !source.exists() {
        return Ok(None);
    }
    let previous = unique_path(app_data, label, "pre-restore");
    fs::rename(source, &previous)
        .map_err(|error| format!("Could not preserve existing local data: {error}"))?;
    Ok(Some(previous))
}

#[tauri::command]
pub async fn apply_pending_local_backup_restore(
    app: AppHandle,
    expected_schema_version: i64,
) -> Result<(), String> {
    let app_data = app_data_directory(&app)?;
    let pending = app_data.join(PENDING_DIRECTORY);
    if !pending.exists() {
        return Ok(());
    }
    let pending_database = pending.join(DATABASE_FILE);
    let live_database = app_data.join("noesis.db");

    if !pending_database.exists() {
        validate_database(&live_database, Some(expected_schema_version)).await?;
        fs::remove_dir_all(&pending)
            .map_err(|error| format!("Could not finish the pending restore: {error}"))?;
        return Ok(());
    }
    let manifest_json = fs::read_to_string(pending.join(MANIFEST_FILE))
        .map_err(|error| format!("Could not read pending backup metadata: {error}"))?;
    let manifest: BackupManifest = serde_json::from_str(&manifest_json)
        .map_err(|error| format!("Pending backup metadata is invalid: {error}"))?;
    if manifest.format_version != FORMAT_VERSION
        || manifest.schema_version > expected_schema_version
    {
        return Err("The pending backup requires a newer Noesis version.".to_string());
    }
    let schema_version =
        validate_database(&pending_database, Some(expected_schema_version)).await?;
    if schema_version != manifest.schema_version {
        return Err("Pending backup metadata does not match its database.".to_string());
    }

    let mut moved_files = Vec::new();
    let wal_database = app_data.join("noesis.db-wal");
    let shm_database = app_data.join("noesis.db-shm");
    for (path, label) in [
        (live_database.as_path(), "noesis-db"),
        (wal_database.as_path(), "noesis-db-wal"),
        (shm_database.as_path(), "noesis-db-shm"),
    ] {
        match move_existing_file(path, &app_data, label) {
            Ok(Some(previous)) => moved_files.push((path.to_path_buf(), previous)),
            Ok(None) => {}
            Err(error) => {
                restore_moved_files(&moved_files);
                return Err(error);
            }
        }
    }
    if let Err(error) = fs::rename(&pending_database, &live_database) {
        restore_moved_files(&moved_files);
        return Err(format!("Could not activate the restored database: {error}"));
    }

    fs::remove_dir_all(&pending)
        .map_err(|error| format!("The database was restored, but cleanup failed: {error}"))?;
    Ok(())
}

#[tauri::command]
pub fn cancel_pending_local_backup_restore(app: AppHandle) -> Result<(), String> {
    let pending = app_data_directory(&app)?.join(PENDING_DIRECTORY);
    if pending.exists() {
        fs::remove_dir_all(&pending)
            .map_err(|error| format!("Could not cancel the pending restore: {error}"))?;
    }
    Ok(())
}

fn restore_moved_files(moved_files: &[(PathBuf, PathBuf)]) {
    for (original, previous) in moved_files.iter().rev() {
        let _ = fs::rename(previous, original);
    }
}

#[cfg(test)]
mod tests {
    use std::{collections::BTreeMap, fs};

    use sqlx::{
        Executor,
        sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    };

    use super::sanitize_local_settings;
    use super::{
        BackupManifest, FORMAT_VERSION, extract_backup_database, read_backup_contents, unique_path,
        validate_database, write_backup_archive,
    };

    #[test]
    fn portable_settings_remove_ai_credentials_and_unrecognized_keys() {
        let input = r#"{
          "noesis.preferences.v1":"{\"privacyAcknowledged\":true}",
          "noesis.ai.settings.v1":"{\"apiKey\":\"secret\",\"openAiApiKeys\":{\"openai\":\"secret2\"},\"openCodePassword\":\"secret3\",\"provider\":\"gemini\"}",
          "noesis.plugins.v4":"[]",
          "other.secret":"hidden"
        }"#;
        let sanitized = sanitize_local_settings(input).expect("settings should sanitize");
        let entries: BTreeMap<String, String> =
            serde_json::from_str(&sanitized).expect("sanitized settings should parse");
        let ai_settings: serde_json::Value = serde_json::from_str(
            entries
                .get("noesis.ai.settings.v1")
                .expect("AI settings should be present"),
        )
        .expect("AI settings should parse");
        let preferences: serde_json::Value = serde_json::from_str(
            entries
                .get("noesis.preferences.v1")
                .expect("preferences should be present"),
        )
        .expect("preferences should parse");
        assert!(!sanitized.contains("secret"));
        assert!(!sanitized.contains("other.secret"));
        assert_eq!(ai_settings["provider"], "gemini");
        assert!(preferences.get("privacyAcknowledged").is_none());
        assert!(!sanitized.contains("privacyAcknowledged"));
    }

    #[test]
    fn backup_archive_round_trips_a_consistent_sqlite_snapshot() {
        tauri::async_runtime::block_on(async {
            let directory = unique_path(&std::env::temp_dir(), "noesis-backup-test", "tmp");
            fs::create_dir_all(&directory).expect("temporary test directory should be created");
            let source = directory.join("source.sqlite");
            let snapshot = directory.join("snapshot.sqlite");
            let archive = directory.join("round-trip.noesisbackup");
            let extracted = directory.join("extracted.sqlite");
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(
                    SqliteConnectOptions::new()
                        .filename(&source)
                        .create_if_missing(true),
                )
                .await
                .expect("test database should open");
            pool.execute("CREATE TABLE sample (value TEXT NOT NULL)")
                .await
                .expect("test table should be created");
            pool.execute("INSERT INTO sample (value) VALUES ('preserved')")
                .await
                .expect("test row should be inserted");
            sqlx::query("VACUUM INTO ?")
                .bind(snapshot.to_string_lossy().to_string())
                .execute(&pool)
                .await
                .expect("SQLite should create a bound snapshot");
            pool.close().await;

            let schema_version = validate_database(&snapshot, None)
                .await
                .expect("snapshot should be valid");
            let manifest = BackupManifest {
                format_version: FORMAT_VERSION,
                app_version: "test".to_string(),
                schema_version,
            };
            write_backup_archive(
                &archive,
                &snapshot,
                &manifest,
                r#"{"noesis.preferences.v1":"{}"}"#,
            )
            .expect("backup archive should be written");
            let contents =
                read_backup_contents(&archive).expect("backup archive should be readable");
            assert_eq!(contents.manifest.schema_version, schema_version);
            extract_backup_database(&archive, &extracted)
                .expect("database should be extracted safely");
            assert_eq!(
                validate_database(&extracted, Some(schema_version))
                    .await
                    .expect("extracted database should be valid"),
                schema_version
            );
            fs::remove_dir_all(directory).expect("temporary test data should be removed");
        });
    }
}
