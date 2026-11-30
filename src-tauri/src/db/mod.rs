pub mod curriculum_repo;
pub mod workspace_repo;

use std::time::{SystemTime, UNIX_EPOCH};

use sqlx::{Sqlite, SqlitePool, Transaction};
use tauri::{AppHandle, Manager};
use tauri_plugin_sql::{DbInstances, DbPool};

use crate::error::{AppError, AppResult};

pub(crate) async fn get_sqlite_pool(app: &AppHandle) -> Result<SqlitePool, String> {
    let instances = app.state::<DbInstances>();
    let databases = instances.0.read().await;
    match databases.get("sqlite:noesis.db") {
        Some(DbPool::Sqlite(pool)) => Ok(pool.clone()),
        None => Err("The local Noesis database is not loaded.".to_string()),
    }
}

pub(crate) async fn get_app_sqlite_pool(app: &AppHandle) -> AppResult<SqlitePool> {
    get_sqlite_pool(app).await.map_err(AppError::not_found)
}

pub(crate) async fn rollback_transaction(
    transaction: Transaction<'_, Sqlite>,
    context: &str,
    cause: String,
) -> AppError {
    let message = match transaction.rollback().await {
        Ok(()) => format!("{context}: {cause}"),
        Err(rollback_error) => {
            format!("{context}: {cause}; rollback also failed: {rollback_error}")
        }
    };
    AppError::database(message)
}

pub(crate) fn current_time_millis() -> AppResult<i64> {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| AppError::internal(error.to_string()))?
        .as_millis();
    i64::try_from(millis).map_err(|error| AppError::internal(error.to_string()))
}
