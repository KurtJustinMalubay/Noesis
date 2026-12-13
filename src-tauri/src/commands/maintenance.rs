use sqlx::SqlitePool;
use tauri::AppHandle;

use crate::db::{get_sqlite_pool, rollback_transaction};

const DATA_TABLES_TO_CLEAR: &[&str] = &[
    "calendar_events",
    "tutor_messages",
    "tutor_threads",
    "curriculum_tree_edges",
    "curriculum_tree_nodes",
    "curriculum_trees",
    "lesson_examples",
    "plugin_boards",
    "flashcards",
    "node_quizzes",
    "edges",
    "nodes",
    "doc_chunks",
    "document_workspaces",
    "documents",
    "workspaces",
];

#[tauri::command]
pub async fn clear_local_database_data(app: AppHandle) -> Result<(), String> {
    let pool = get_sqlite_pool(&app).await?;
    clear_database_records(&pool).await
}

async fn clear_database_records(pool: &SqlitePool) -> Result<(), String> {
    let mut transaction = pool
        .begin()
        .await
        .map_err(|error| format!("Could not start clearing local database data: {error}"))?;

    for table in DATA_TABLES_TO_CLEAR {
        let statement = format!("DELETE FROM {table}");
        if let Err(error) = sqlx::query(&statement).execute(&mut *transaction).await {
            return Err(rollback_transaction(
                transaction,
                "Could not clear local database data",
                error.to_string(),
            )
            .await
            .to_string());
        }
    }

    transaction
        .commit()
        .await
        .map_err(|error| format!("Could not commit clearing local database data: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn create_test_schema(pool: &SqlitePool) {
        let statements = [
            "CREATE TABLE workspaces (id TEXT PRIMARY KEY)",
            "CREATE TABLE nodes (id TEXT PRIMARY KEY, workspace_id TEXT REFERENCES workspaces(id))",
            "CREATE TABLE edges (workspace_id TEXT REFERENCES workspaces(id), source_id TEXT REFERENCES nodes(id), target_id TEXT REFERENCES nodes(id))",
            "CREATE TABLE flashcards (id TEXT PRIMARY KEY, node_id TEXT REFERENCES nodes(id))",
            "CREATE TABLE node_quizzes (node_id TEXT PRIMARY KEY REFERENCES nodes(id))",
            "CREATE TABLE documents (id TEXT PRIMARY KEY, workspace_id TEXT REFERENCES workspaces(id))",
            "CREATE TABLE document_workspaces (doc_id TEXT REFERENCES documents(id), workspace_id TEXT REFERENCES workspaces(id))",
            "CREATE TABLE doc_chunks (id INTEGER PRIMARY KEY, doc_id TEXT REFERENCES documents(id), heading TEXT, content TEXT)",
            "CREATE VIRTUAL TABLE doc_chunks_fts USING fts5(heading, content, content='doc_chunks', content_rowid='id')",
            "CREATE TRIGGER trg_doc_chunks_ad AFTER DELETE ON doc_chunks BEGIN INSERT INTO doc_chunks_fts(doc_chunks_fts, rowid, heading, content) VALUES ('delete', old.id, old.heading, old.content); END",
            "CREATE TABLE tutor_threads (id TEXT PRIMARY KEY, workspace_id TEXT REFERENCES workspaces(id), node_id TEXT REFERENCES nodes(id))",
            "CREATE TABLE tutor_messages (id TEXT PRIMARY KEY, thread_id TEXT REFERENCES tutor_threads(id))",
            "CREATE TABLE lesson_examples (id TEXT PRIMARY KEY, node_id TEXT REFERENCES nodes(id))",
            "CREATE TABLE plugin_boards (id TEXT PRIMARY KEY, workspace_id TEXT REFERENCES workspaces(id), node_id TEXT REFERENCES nodes(id))",
            "CREATE TABLE curriculum_trees (id TEXT PRIMARY KEY)",
            "CREATE TABLE curriculum_tree_nodes (id TEXT PRIMARY KEY, tree_id TEXT REFERENCES curriculum_trees(id), workspace_id TEXT REFERENCES workspaces(id), group_title TEXT NOT NULL DEFAULT '')",
            "CREATE TABLE curriculum_tree_edges (tree_id TEXT REFERENCES curriculum_trees(id), source_id TEXT REFERENCES curriculum_tree_nodes(id), target_id TEXT REFERENCES curriculum_tree_nodes(id))",
            "CREATE TABLE calendar_events (id TEXT PRIMARY KEY, workspace_id TEXT REFERENCES workspaces(id), quiz_node_id TEXT REFERENCES node_quizzes(node_id))",
        ];

        for statement in statements {
            sqlx::query(statement)
                .execute(pool)
                .await
                .expect("test schema statement should succeed");
        }
        sqlx::query("CREATE TRIGGER trg_doc_chunks_ai AFTER INSERT ON doc_chunks BEGIN INSERT INTO doc_chunks_fts(rowid, heading, content) VALUES (new.id, new.heading, new.content); END")
            .execute(pool)
            .await
            .expect("FTS insert trigger should be created");
        sqlx::query("PRAGMA user_version = 17")
            .execute(pool)
            .await
            .expect("test schema version should be set");
    }

    async fn seed_test_data(pool: &SqlitePool) {
        let statements = [
            "INSERT INTO workspaces VALUES ('workspace-1')",
            "INSERT INTO nodes VALUES ('node-1', 'workspace-1')",
            "INSERT INTO edges VALUES ('workspace-1', 'node-1', 'node-1')",
            "INSERT INTO flashcards VALUES ('flashcard-1', 'node-1')",
            "INSERT INTO node_quizzes VALUES ('node-1')",
            "INSERT INTO documents VALUES ('document-1', 'workspace-1')",
            "INSERT INTO document_workspaces VALUES ('document-1', 'workspace-1')",
            "INSERT INTO doc_chunks VALUES (1, 'document-1', 'Heading', 'searchable needle')",
            "INSERT INTO tutor_threads VALUES ('thread-1', 'workspace-1', 'node-1')",
            "INSERT INTO tutor_messages VALUES ('message-1', 'thread-1')",
            "INSERT INTO lesson_examples VALUES ('example-1', 'node-1')",
            "INSERT INTO plugin_boards VALUES ('board-1', 'workspace-1', 'node-1')",
            "INSERT INTO curriculum_trees VALUES ('tree-1')",
            "INSERT INTO curriculum_tree_nodes VALUES ('tree-node-1', 'tree-1', 'workspace-1', 'Core Foundations')",
            "INSERT INTO curriculum_tree_edges VALUES ('tree-1', 'tree-node-1', 'tree-node-1')",
            "INSERT INTO calendar_events VALUES ('event-1', 'workspace-1', 'node-1')",
        ];

        for statement in statements {
            sqlx::query(statement)
                .execute(pool)
                .await
                .expect("test data statement should succeed");
        }
    }

    async fn count_rows(pool: &SqlitePool, table: &str) -> i64 {
        let statement = format!("SELECT COUNT(*) FROM {table}");
        sqlx::query_scalar(&statement)
            .fetch_one(pool)
            .await
            .expect("test row count should be readable")
    }

    #[test]
    fn clearing_database_data_is_atomic_and_preserves_schema() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect("sqlite::memory:")
                .await
                .expect("in-memory database should open");
            sqlx::query("PRAGMA foreign_keys = ON")
                .execute(&pool)
                .await
                .expect("foreign keys should enable");
            create_test_schema(&pool).await;
            seed_test_data(&pool).await;

            sqlx::query("CREATE TRIGGER fail_tutor_thread_delete BEFORE DELETE ON tutor_threads BEGIN SELECT RAISE(ABORT, 'forced failure'); END")
                .execute(&pool)
                .await
                .expect("failure trigger should be created");
            let failure = clear_database_records(&pool)
                .await
                .expect_err("failed deletes should abort the transaction");
            assert!(failure.contains("forced failure"));
            assert_eq!(count_rows(&pool, "calendar_events").await, 1);
            assert_eq!(count_rows(&pool, "tutor_messages").await, 1);
            assert_eq!(count_rows(&pool, "workspaces").await, 1);

            sqlx::query("DROP TRIGGER fail_tutor_thread_delete")
                .execute(&pool)
                .await
                .expect("failure trigger should be removed");
            clear_database_records(&pool)
                .await
                .expect("all database records should clear");

            for table in DATA_TABLES_TO_CLEAR {
                assert_eq!(count_rows(&pool, table).await, 0, "{table} should be empty");
            }

            let searchable_rows: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM doc_chunks_fts WHERE doc_chunks_fts MATCH 'needle'",
            )
            .fetch_one(&pool)
            .await
            .expect("FTS index should remain queryable");
            assert_eq!(
                searchable_rows, 0,
                "document search index should be cleared"
            );

            let schema_version: i64 = sqlx::query_scalar("PRAGMA user_version")
                .fetch_one(&pool)
                .await
                .expect("schema version should remain readable");
            assert_eq!(schema_version, 17, "schema version should be preserved");

            let workspace_table_exists: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'workspaces'",
            )
            .fetch_one(&pool)
            .await
            .expect("schema table should remain queryable");
            assert_eq!(workspace_table_exists, 1, "database schema should remain");
        });
    }
}
