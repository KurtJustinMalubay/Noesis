use std::collections::HashSet;

use sqlx::SqlitePool;

use crate::{
    db::{current_time_millis, rollback_transaction},
    error::{AppError, AppResult},
    models::{GeneratedEdge, GeneratedNode, GeneratedWorkspace},
};

pub async fn persist_generated_workspace(
    pool: &SqlitePool,
    workspace: &GeneratedWorkspace,
    nodes: &[GeneratedNode],
    edges: &[GeneratedEdge],
) -> AppResult<()> {
    if nodes.is_empty()
        || nodes.iter().any(|node| node.workspace_id != workspace.id)
        || edges.iter().any(|edge| {
            edge.workspace_id != workspace.id
                || !nodes.iter().any(|node| node.id == edge.source_id)
                || !nodes.iter().any(|node| node.id == edge.target_id)
        })
    {
        return Err(AppError::validation(
            "The generated study space graph is inconsistent.",
        ));
    }

    let mut transaction = pool.begin().await?;
    let save_result: Result<(), sqlx::Error> = async {
        sqlx::query(
            r#"INSERT INTO workspaces
               (id, title, root_domain, layout_mode, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)"#,
        )
        .bind(&workspace.id)
        .bind(&workspace.title)
        .bind(&workspace.root_domain)
        .bind(&workspace.layout_mode)
        .bind(workspace.created_at)
        .bind(workspace.updated_at)
        .execute(&mut *transaction)
        .await?;

        for node in nodes {
            sqlx::query(
                r#"INSERT INTO nodes (
                   id, workspace_id, title, summary_hint, status, mastery_score,
                   in_degree_unmastered, layer_index, pos_x, pos_y, is_hydrated,
                   lesson_markdown, mermaid_diagram, source_citations, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"#,
            )
            .bind(&node.id)
            .bind(&node.workspace_id)
            .bind(&node.title)
            .bind(&node.summary_hint)
            .bind(&node.status)
            .bind(node.mastery_score)
            .bind(node.in_degree_unmastered)
            .bind(node.layer_index)
            .bind(node.pos_x)
            .bind(node.pos_y)
            .bind(node.is_hydrated)
            .bind(&node.lesson_markdown)
            .bind(&node.mermaid_diagram)
            .bind(&node.source_citations)
            .bind(node.updated_at)
            .execute(&mut *transaction)
            .await?;
        }

        for edge in edges {
            sqlx::query("INSERT INTO edges (workspace_id, source_id, target_id) VALUES (?, ?, ?)")
                .bind(&edge.workspace_id)
                .bind(&edge.source_id)
                .bind(&edge.target_id)
                .execute(&mut *transaction)
                .await?;
        }

        Ok(())
    }
    .await;

    if let Err(error) = save_result {
        return Err(rollback_transaction(
            transaction,
            "Could not save generated study space",
            error.to_string(),
        )
        .await);
    }

    transaction.commit().await.map_err(|error| {
        AppError::database(format!("Could not commit generated study space: {error}"))
    })
}

pub async fn remove_generated_workspace(pool: &SqlitePool, workspace_id: &str) -> AppResult<()> {
    let mut transaction = pool.begin().await?;
    let delete_result: Result<(), sqlx::Error> = async {
        sqlx::query("DELETE FROM edges WHERE workspace_id = ?")
            .bind(workspace_id)
            .execute(&mut *transaction)
            .await?;
        sqlx::query("DELETE FROM nodes WHERE workspace_id = ?")
            .bind(workspace_id)
            .execute(&mut *transaction)
            .await?;
        sqlx::query("DELETE FROM workspaces WHERE id = ?")
            .bind(workspace_id)
            .execute(&mut *transaction)
            .await?;
        Ok(())
    }
    .await;

    if let Err(error) = delete_result {
        return Err(rollback_transaction(
            transaction,
            "Could not remove cancelled study space",
            error.to_string(),
        )
        .await);
    }

    transaction.commit().await.map_err(|error| {
        AppError::database(format!("Could not commit study space cleanup: {error}"))
    })
}

pub async fn restore_workspace_graph_snapshot_transaction(
    pool: &SqlitePool,
    workspace_id: &str,
    target_nodes: &[GeneratedNode],
    target_edges: &[GeneratedEdge],
    current_node_ids: &[String],
    layout_mode: &str,
) -> AppResult<()> {
    let target_ids: HashSet<String> = target_nodes.iter().map(|node| node.id.clone()).collect();
    if target_ids.len() != target_nodes.len()
        || target_nodes
            .iter()
            .any(|node| node.workspace_id != workspace_id)
        || target_edges.iter().any(|edge| {
            edge.workspace_id != workspace_id
                || !target_ids.contains(&edge.source_id)
                || !target_ids.contains(&edge.target_id)
        })
    {
        return Err(AppError::validation(
            "The study space graph snapshot is inconsistent.",
        ));
    }

    let current_ids: HashSet<String> = current_node_ids.iter().cloned().collect();
    let mut transaction = pool.begin().await?;
    let result: Result<(), String> = async {
        let now = current_time_millis().map_err(|e| e.to_string())?;
        for node in target_nodes {
            if !current_ids.contains(&node.id) {
                let existing_workspace: Option<String> =
                    sqlx::query_scalar("SELECT workspace_id FROM nodes WHERE id = ?")
                        .bind(&node.id)
                        .fetch_optional(&mut *transaction)
                        .await
                        .map_err(|error| error.to_string())?;
                if let Some(existing_workspace) = existing_workspace {
                    if existing_workspace != workspace_id {
                        return Err(
                            "A concept in the history is no longer available in this study space."
                                .to_string(),
                        );
                    }
                    sqlx::query("UPDATE nodes SET archived_at = NULL WHERE id = ?")
                        .bind(&node.id)
                        .execute(&mut *transaction)
                        .await
                        .map_err(|error| error.to_string())?;
                } else {
                    sqlx::query(
                        "INSERT INTO nodes (id, workspace_id, title, summary_hint, status, mastery_score, in_degree_unmastered, layer_index, pos_x, pos_y, is_hydrated, lesson_markdown, mermaid_diagram, source_citations, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    )
                    .bind(&node.id)
                    .bind(workspace_id)
                    .bind(&node.title)
                    .bind(&node.summary_hint)
                    .bind(&node.status)
                    .bind(node.mastery_score)
                    .bind(node.in_degree_unmastered)
                    .bind(node.layer_index)
                    .bind(node.pos_x)
                    .bind(node.pos_y)
                    .bind(node.is_hydrated)
                    .bind(&node.lesson_markdown)
                    .bind(&node.mermaid_diagram)
                    .bind(&node.source_citations)
                    .bind(node.updated_at)
                    .execute(&mut *transaction)
                    .await
                    .map_err(|error| error.to_string())?;
                }
            }
            let updated = sqlx::query(
                "UPDATE nodes SET title = ?, summary_hint = ?, status = ?, mastery_score = ?, in_degree_unmastered = ?, layer_index = ?, pos_x = ?, pos_y = ?, updated_at = ? WHERE id = ? AND workspace_id = ?",
            )
            .bind(&node.title)
            .bind(&node.summary_hint)
            .bind(&node.status)
            .bind(node.mastery_score)
            .bind(node.in_degree_unmastered)
            .bind(node.layer_index)
            .bind(node.pos_x)
            .bind(node.pos_y)
            .bind(now)
            .bind(&node.id)
            .bind(workspace_id)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
            if updated.rows_affected() == 0 {
                return Err("A concept in the history is no longer available.".to_string());
            }
        }

        for node_id in current_node_ids {
            if !target_ids.contains(node_id) {
                let archived = sqlx::query(
                    "UPDATE nodes SET archived_at = ?, updated_at = ? WHERE id = ? AND workspace_id = ?",
                )
                .bind(now)
                .bind(now)
                .bind(node_id)
                .bind(workspace_id)
                .execute(&mut *transaction)
                .await
                .map_err(|error| error.to_string())?;
                if archived.rows_affected() == 0 {
                    return Err("A concept in the current graph is no longer available.".to_string());
                }
            }
        }

        let target_edge_keys: HashSet<(String, String)> = target_edges
            .iter()
            .map(|edge| (edge.source_id.clone(), edge.target_id.clone()))
            .collect();
        let current_edges: Vec<(String, String)> = sqlx::query_as(
            "SELECT source_id, target_id FROM edges WHERE workspace_id = ?",
        )
        .bind(workspace_id)
        .fetch_all(&mut *transaction)
        .await
        .map_err(|error| error.to_string())?;
        for (source_id, target_id) in current_edges {
            if !target_edge_keys.contains(&(source_id.clone(), target_id.clone())) {
                sqlx::query(
                    "DELETE FROM edges WHERE workspace_id = ? AND source_id = ? AND target_id = ?",
                )
                .bind(workspace_id)
                .bind(source_id)
                .bind(target_id)
                .execute(&mut *transaction)
                .await
                .map_err(|error| error.to_string())?;
            }
        }
        for edge in target_edges {
            sqlx::query(
                "INSERT OR IGNORE INTO edges (workspace_id, source_id, target_id) VALUES (?, ?, ?)",
            )
            .bind(workspace_id)
            .bind(&edge.source_id)
            .bind(&edge.target_id)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
        }
        let updated_workspace =
            sqlx::query("UPDATE workspaces SET layout_mode = ? WHERE id = ?")
                .bind(layout_mode)
                .bind(workspace_id)
                .execute(&mut *transaction)
                .await
                .map_err(|error| error.to_string())?;
        if updated_workspace.rows_affected() == 0 {
            return Err("The study space is no longer available.".to_string());
        }
        Ok(())
    }
    .await;

    if let Err(error) = result {
        return Err(rollback_transaction(
            transaction,
            "Could not restore study space graph",
            error,
        )
        .await);
    }
    transaction.commit().await.map_err(|error| {
        AppError::database(format!(
            "Could not commit study space graph restore: {error}"
        ))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    fn test_workspace() -> GeneratedWorkspace {
        GeneratedWorkspace {
            id: "workspace-1".to_string(),
            title: "Test workspace".to_string(),
            root_domain: "Test".to_string(),
            layout_mode: "auto".to_string(),
            created_at: 1,
            updated_at: 1,
        }
    }

    fn test_node(workspace_id: &str) -> GeneratedNode {
        GeneratedNode {
            id: "node-1".to_string(),
            workspace_id: workspace_id.to_string(),
            title: "Test node".to_string(),
            summary_hint: "Test summary".to_string(),
            status: "unlocked".to_string(),
            mastery_score: 0.0,
            in_degree_unmastered: 0,
            layer_index: 0,
            pos_x: 0.0,
            pos_y: 0.0,
            is_hydrated: 0,
            lesson_markdown: None,
            mermaid_diagram: None,
            source_citations: None,
            updated_at: 1,
        }
    }

    fn test_node_with_id(workspace_id: &str, id: &str, title: &str) -> GeneratedNode {
        let mut node = test_node(workspace_id);
        node.id = id.to_string();
        node.title = title.to_string();
        node
    }

    #[test]
    fn generated_workspace_saves_atomically_and_can_be_removed() {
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
            sqlx::query(
                "CREATE TABLE workspaces (
                   id TEXT PRIMARY KEY, title TEXT NOT NULL, root_domain TEXT NOT NULL,
                   layout_mode TEXT NOT NULL, created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL
                 )",
            )
            .execute(&pool)
            .await
            .expect("workspace schema should create");
            sqlx::query(
                "CREATE TABLE nodes (
                   id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id),
                   title TEXT NOT NULL, summary_hint TEXT NOT NULL, status TEXT NOT NULL,
                   mastery_score REAL NOT NULL, in_degree_unmastered INTEGER NOT NULL,
                   layer_index INTEGER NOT NULL, pos_x REAL NOT NULL, pos_y REAL NOT NULL,
                   is_hydrated INTEGER NOT NULL, lesson_markdown TEXT, mermaid_diagram TEXT,
                   source_citations TEXT, updated_at INTEGER NOT NULL
                 )",
            )
            .execute(&pool)
            .await
            .expect("node schema should create");
            sqlx::query(
                "CREATE TABLE edges (
                   workspace_id TEXT NOT NULL REFERENCES workspaces(id),
                   source_id TEXT NOT NULL REFERENCES nodes(id),
                   target_id TEXT NOT NULL REFERENCES nodes(id),
                   PRIMARY KEY (source_id, target_id)
                 )",
            )
            .execute(&pool)
            .await
            .expect("edge schema should create");

            let workspace = test_workspace();
            let node = test_node(&workspace.id);
            let node_id = node.id.clone();
            persist_generated_workspace(&pool, &workspace, &[node], &[])
                .await
                .expect("valid workspace graph should save");
            let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM nodes WHERE workspace_id = ?")
                .bind(&workspace.id)
                .fetch_one(&pool)
                .await
                .expect("saved node count should be readable");
            assert_eq!(count.0, 1);

            remove_generated_workspace(&pool, &workspace.id)
                .await
                .expect("workspace cleanup should succeed");
            let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM workspaces WHERE id = ?")
                .bind(&workspace.id)
                .fetch_one(&pool)
                .await
                .expect("workspace count should be readable");
            assert_eq!(count.0, 0);
            let graph_counts: (i64, i64) = sqlx::query_as(
                "SELECT
                   (SELECT COUNT(*) FROM nodes WHERE workspace_id = ?),
                   (SELECT COUNT(*) FROM edges WHERE workspace_id = ?)",
            )
            .bind(&workspace.id)
            .bind(&workspace.id)
            .fetch_one(&pool)
            .await
            .expect("graph counts should be readable after cleanup");
            assert_eq!(graph_counts, (0, 0));

            let duplicate_edges = [
                GeneratedEdge {
                    workspace_id: workspace.id.clone(),
                    source_id: node_id.clone(),
                    target_id: node_id.clone(),
                },
                GeneratedEdge {
                    workspace_id: workspace.id.clone(),
                    source_id: node_id.clone(),
                    target_id: node_id,
                },
            ];
            let failed_node = test_node(&workspace.id);
            assert!(
                persist_generated_workspace(&pool, &workspace, &[failed_node], &duplicate_edges)
                    .await
                    .is_err(),
                "duplicate edges should fail the transaction"
            );
            let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM workspaces WHERE id = ?")
                .bind(&workspace.id)
                .fetch_one(&pool)
                .await
                .expect("workspace count should be readable after rollback");
            assert_eq!(count.0, 0, "failed graph save must roll back its workspace");
            let graph_counts: (i64, i64) = sqlx::query_as(
                "SELECT
                   (SELECT COUNT(*) FROM nodes WHERE workspace_id = ?),
                   (SELECT COUNT(*) FROM edges WHERE workspace_id = ?)",
            )
            .bind(&workspace.id)
            .bind(&workspace.id)
            .fetch_one(&pool)
            .await
            .expect("graph counts should be readable after rollback");
            assert_eq!(graph_counts, (0, 0));
        });
    }

    #[test]
    fn workspace_graph_restore_is_atomic_and_preserves_the_original_error() {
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
            sqlx::query(
                "CREATE TABLE workspaces (
                   id TEXT PRIMARY KEY, title TEXT NOT NULL, root_domain TEXT NOT NULL,
                   layout_mode TEXT NOT NULL, created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL, archived_at INTEGER
                 )",
            )
            .execute(&pool)
            .await
            .expect("workspace schema should create");
            sqlx::query(
                "CREATE TABLE nodes (
                   id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id),
                   title TEXT NOT NULL, summary_hint TEXT NOT NULL, status TEXT NOT NULL,
                   mastery_score REAL NOT NULL, in_degree_unmastered INTEGER NOT NULL,
                   layer_index INTEGER NOT NULL, pos_x REAL NOT NULL, pos_y REAL NOT NULL,
                   is_hydrated INTEGER NOT NULL, lesson_markdown TEXT, mermaid_diagram TEXT,
                   source_citations TEXT, updated_at INTEGER NOT NULL, archived_at INTEGER
                 )",
            )
            .execute(&pool)
            .await
            .expect("node schema should create");
            sqlx::query(
                "CREATE TABLE edges (
                   workspace_id TEXT NOT NULL REFERENCES workspaces(id),
                   source_id TEXT NOT NULL REFERENCES nodes(id),
                   target_id TEXT NOT NULL REFERENCES nodes(id),
                   PRIMARY KEY (source_id, target_id)
                 )",
            )
            .execute(&pool)
            .await
            .expect("edge schema should create");

            let workspace = test_workspace();
            let initial_nodes = [
                test_node_with_id(&workspace.id, "node-1", "Original"),
                test_node_with_id(&workspace.id, "node-2", "To archive"),
            ];
            persist_generated_workspace(&pool, &workspace, &initial_nodes, &[])
                .await
                .expect("initial workspace graph should save");

            let restored_node = test_node_with_id(&workspace.id, "node-1", "Restored");
            restore_workspace_graph_snapshot_transaction(
                &pool,
                &workspace.id,
                &[restored_node],
                &[],
                &["node-1".to_string(), "node-2".to_string()],
                "auto",
            )
            .await
            .expect("valid graph snapshot should restore");
            let restored_title: (String,) =
                sqlx::query_as("SELECT title FROM nodes WHERE id = 'node-1'")
                    .fetch_one(&pool)
                    .await
                    .expect("restored node should remain available");
            assert_eq!(restored_title.0, "Restored");
            let archived_at: (Option<i64>,) =
                sqlx::query_as("SELECT archived_at FROM nodes WHERE id = 'node-2'")
                    .fetch_one(&pool)
                    .await
                    .expect("removed node should remain archived");
            assert!(archived_at.0.is_some());

            sqlx::query(
                "CREATE TRIGGER reject_test_node BEFORE INSERT ON nodes
                 WHEN NEW.title = 'Trigger failure'
                 BEGIN SELECT RAISE(ABORT, 'triggered restore failure'); END",
            )
            .execute(&pool)
            .await
            .expect("failure trigger should create");
            let changed_node = test_node_with_id(&workspace.id, "node-1", "Must roll back");
            let failed_node = test_node_with_id(&workspace.id, "failed-node", "Trigger failure");
            let error = restore_workspace_graph_snapshot_transaction(
                &pool,
                &workspace.id,
                &[changed_node, failed_node],
                &[],
                &["node-1".to_string()],
                "auto",
            )
            .await
            .expect_err("trigger failure should reject the snapshot")
            .to_string();
            assert!(
                error.contains("triggered restore failure"),
                "the database error should be preserved: {error}"
            );
            let restored_title: (String,) =
                sqlx::query_as("SELECT title FROM nodes WHERE id = 'node-1'")
                    .fetch_one(&pool)
                    .await
                    .expect("previous node state should remain available");
            assert_eq!(restored_title.0, "Restored");
            let failed_count: (i64,) =
                sqlx::query_as("SELECT COUNT(*) FROM nodes WHERE id = 'failed-node'")
                    .fetch_one(&pool)
                    .await
                    .expect("failed insert should be queryable");
            assert_eq!(failed_count.0, 0);
        });
    }
}
