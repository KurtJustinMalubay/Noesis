use std::collections::HashSet;

use sqlx::SqlitePool;

use crate::{
    db::{current_time_millis, rollback_transaction},
    error::{AppError, AppResult},
    models::{CurriculumTreeEdgeRecord, CurriculumTreeNodeRecord, CurriculumTreeRecord},
};

fn validate_curriculum_tree_graph(
    tree_id: &str,
    nodes: &[CurriculumTreeNodeRecord],
    edges: &[CurriculumTreeEdgeRecord],
) -> AppResult<HashSet<String>> {
    let node_ids: HashSet<String> = nodes.iter().map(|node| node.id.clone()).collect();
    if node_ids.len() != nodes.len()
        || nodes.iter().any(|node| node.tree_id != tree_id)
        || edges.iter().any(|edge| {
            edge.tree_id != tree_id
                || !node_ids.contains(&edge.source_id)
                || !node_ids.contains(&edge.target_id)
        })
    {
        return Err(AppError::validation(
            "The curriculum map graph is inconsistent.",
        ));
    }
    Ok(node_ids)
}

pub async fn persist_curriculum_tree(
    pool: &SqlitePool,
    tree: &CurriculumTreeRecord,
    nodes: &[CurriculumTreeNodeRecord],
    edges: &[CurriculumTreeEdgeRecord],
) -> AppResult<()> {
    validate_curriculum_tree_graph(&tree.id, nodes, edges)?;
    let mut transaction = pool.begin().await?;
    let result: Result<(), String> = async {
        sqlx::query(
            "INSERT INTO curriculum_trees (id, title, layout_mode, created_at, updated_at, archived_at) VALUES (?, ?, ?, ?, ?, NULL)",
        )
        .bind(&tree.id)
        .bind(&tree.title)
        .bind(&tree.layout_mode)
        .bind(tree.created_at)
        .bind(tree.updated_at)
        .execute(&mut *transaction)
        .await
        .map_err(|error| error.to_string())?;

        for node in nodes {
            sqlx::query(
                "INSERT INTO curriculum_tree_nodes (id, tree_id, workspace_id, title, summary_hint, group_title, layer_index, pos_x, pos_y) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(&node.id)
            .bind(&tree.id)
            .bind(&node.workspace_id)
            .bind(&node.title)
            .bind(&node.summary_hint)
            .bind(&node.group_title)
            .bind(node.layer_index)
            .bind(node.pos_x)
            .bind(node.pos_y)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
        }
        for edge in edges {
            sqlx::query(
                "INSERT INTO curriculum_tree_edges (tree_id, source_id, target_id) VALUES (?, ?, ?)",
            )
            .bind(&tree.id)
            .bind(&edge.source_id)
            .bind(&edge.target_id)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
        }
        Ok(())
    }
    .await;

    if let Err(error) = result {
        return Err(
            rollback_transaction(transaction, "Could not create curriculum map", error).await,
        );
    }
    transaction
        .commit()
        .await
        .map_err(|error| AppError::database(format!("Could not commit curriculum map: {error}")))
}

pub async fn remove_curriculum_tree_and_linked_workspaces(
    pool: &SqlitePool,
    tree_id: &str,
) -> AppResult<Vec<String>> {
    let mut transaction = pool.begin().await?;
    let result: Result<Vec<String>, String> = async {
        let linked_workspaces: Vec<(String, String, Option<i64>)> = sqlx::query_as(
            "SELECT DISTINCT workspaces.id, workspaces.title, workspaces.archived_at
             FROM curriculum_tree_nodes
             JOIN workspaces ON workspaces.id = curriculum_tree_nodes.workspace_id
             WHERE curriculum_tree_nodes.tree_id = ?",
        )
        .bind(tree_id)
        .fetch_all(&mut *transaction)
        .await
        .map_err(|error| error.to_string())?;

        let unarchived: Vec<&(String, String, Option<i64>)> = linked_workspaces
            .iter()
            .filter(|workspace| workspace.2.is_none())
            .collect();
        if !unarchived.is_empty() {
            let titles = unarchived
                .iter()
                .map(|workspace| format!("\"{}\"", workspace.1))
                .collect::<Vec<_>>()
                .join(", ");
            return Err(format!(
                "Archive linked study space{} {} before permanently deleting them.",
                if unarchived.len() == 1 { "" } else { "s" },
                titles
            ));
        }

        let workspace_ids: Vec<String> = linked_workspaces
            .iter()
            .map(|workspace| workspace.0.clone())
            .collect();
        let deleted_tree = sqlx::query("DELETE FROM curriculum_trees WHERE id = ?")
            .bind(tree_id)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
        if deleted_tree.rows_affected() == 0 {
            return Err("The curriculum map is no longer available.".to_string());
        }

        for workspace_id in &workspace_ids {
            let deleted_workspace = sqlx::query(
                "DELETE FROM workspaces WHERE id = ? AND archived_at IS NOT NULL",
            )
            .bind(workspace_id)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
            if deleted_workspace.rows_affected() == 0 {
                return Err(
                    "A linked study space could not be permanently deleted because it is no longer archived."
                        .to_string(),
                );
            }
        }
        Ok(workspace_ids)
    }
    .await;

    let workspace_ids = match result {
        Ok(workspace_ids) => workspace_ids,
        Err(error) => {
            return Err(rollback_transaction(
                transaction,
                "Could not permanently delete curriculum map",
                error,
            )
            .await);
        }
    };
    transaction.commit().await.map_err(|error| {
        AppError::database(format!("Could not commit curriculum map deletion: {error}"))
    })?;
    Ok(workspace_ids)
}

pub async fn restore_curriculum_tree_graph_transaction(
    pool: &SqlitePool,
    tree_id: &str,
    nodes: &[CurriculumTreeNodeRecord],
    edges: &[CurriculumTreeEdgeRecord],
    layout_mode: &str,
) -> AppResult<()> {
    validate_curriculum_tree_graph(tree_id, nodes, edges)?;
    let mut transaction = pool.begin().await?;
    let result: Result<(), String> = async {
        sqlx::query("DELETE FROM curriculum_tree_edges WHERE tree_id = ?")
            .bind(tree_id)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
        sqlx::query("DELETE FROM curriculum_tree_nodes WHERE tree_id = ?")
            .bind(tree_id)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
        for node in nodes {
            sqlx::query(
                "INSERT INTO curriculum_tree_nodes (id, tree_id, workspace_id, title, summary_hint, group_title, layer_index, pos_x, pos_y) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(&node.id)
            .bind(tree_id)
            .bind(&node.workspace_id)
            .bind(&node.title)
            .bind(&node.summary_hint)
            .bind(&node.group_title)
            .bind(node.layer_index)
            .bind(node.pos_x)
            .bind(node.pos_y)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
        }
        for edge in edges {
            sqlx::query(
                "INSERT INTO curriculum_tree_edges (tree_id, source_id, target_id) VALUES (?, ?, ?)",
            )
            .bind(tree_id)
            .bind(&edge.source_id)
            .bind(&edge.target_id)
            .execute(&mut *transaction)
            .await
            .map_err(|error| error.to_string())?;
        }
        let now = current_time_millis().map_err(|e| e.to_string())?;
        let updated_tree = sqlx::query(
            "UPDATE curriculum_trees SET layout_mode = ?, updated_at = ? WHERE id = ?",
        )
        .bind(layout_mode)
        .bind(now)
        .bind(tree_id)
        .execute(&mut *transaction)
        .await
        .map_err(|error| error.to_string())?;
        if updated_tree.rows_affected() == 0 {
            return Err("The curriculum map is no longer available.".to_string());
        }
        Ok(())
    }
    .await;

    if let Err(error) = result {
        return Err(
            rollback_transaction(transaction, "Could not restore curriculum map", error).await,
        );
    }
    transaction.commit().await.map_err(|error| {
        AppError::database(format!("Could not commit curriculum map restore: {error}"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    #[test]
    fn curriculum_tree_restore_is_atomic() {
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
                   id TEXT PRIMARY KEY, title TEXT NOT NULL, archived_at INTEGER
                 )",
            )
            .execute(&pool)
            .await
            .expect("workspace schema should create");
            sqlx::query(
                "INSERT INTO workspaces (id, title, archived_at)
                 VALUES ('workspace-1', 'Linked workspace', NULL)",
            )
            .execute(&pool)
            .await
            .expect("linked workspace should create");
            sqlx::query(
                "CREATE TABLE curriculum_trees (
                   id TEXT PRIMARY KEY, title TEXT NOT NULL, layout_mode TEXT NOT NULL,
                   created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, archived_at INTEGER
                 )",
            )
            .execute(&pool)
            .await
            .expect("curriculum tree schema should create");
            sqlx::query(
                "CREATE TABLE curriculum_tree_nodes (
                   id TEXT PRIMARY KEY,
                   tree_id TEXT NOT NULL REFERENCES curriculum_trees(id) ON DELETE CASCADE,
                   workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
                   title TEXT NOT NULL, summary_hint TEXT NOT NULL,
                   group_title TEXT NOT NULL DEFAULT '',
                   layer_index INTEGER NOT NULL, pos_x REAL NOT NULL, pos_y REAL NOT NULL
                 )",
            )
            .execute(&pool)
            .await
            .expect("curriculum node schema should create");
            sqlx::query(
                "CREATE TABLE curriculum_tree_edges (
                   tree_id TEXT NOT NULL REFERENCES curriculum_trees(id) ON DELETE CASCADE,
                   source_id TEXT NOT NULL REFERENCES curriculum_tree_nodes(id) ON DELETE CASCADE,
                   target_id TEXT NOT NULL REFERENCES curriculum_tree_nodes(id) ON DELETE CASCADE,
                   PRIMARY KEY (tree_id, source_id, target_id)
                 )",
            )
            .execute(&pool)
            .await
            .expect("curriculum edge schema should create");

            let tree = CurriculumTreeRecord {
                id: "tree-1".to_string(),
                title: "Test map".to_string(),
                layout_mode: "auto".to_string(),
                created_at: 1,
                updated_at: 1,
            };
            let initial_node = CurriculumTreeNodeRecord {
                id: "tree-node-1".to_string(),
                tree_id: tree.id.clone(),
                workspace_id: Some("workspace-1".to_string()),
                title: "Original".to_string(),
                summary_hint: "Original summary".to_string(),
                group_title: "Core Foundations".to_string(),
                layer_index: 0,
                pos_x: 0.0,
                pos_y: 0.0,
            };
            persist_curriculum_tree(&pool, &tree, &[initial_node], &[])
                .await
                .expect("initial curriculum graph should save");
            let active_delete_error = remove_curriculum_tree_and_linked_workspaces(&pool, &tree.id)
                .await
                .expect_err("active linked workspaces must block permanent deletion")
                .to_string();
            assert!(
                active_delete_error.contains("Archive linked study space"),
                "active workspace deletion should explain the archive requirement"
            );
            sqlx::query("UPDATE workspaces SET archived_at = 1 WHERE id = 'workspace-1'")
                .execute(&pool)
                .await
                .expect("linked workspace should archive");
            sqlx::query(
                "CREATE TRIGGER reject_test_tree_node BEFORE INSERT ON curriculum_tree_nodes
                 WHEN NEW.title = 'Trigger failure'
                 BEGIN SELECT RAISE(ABORT, 'triggered map restore failure'); END",
            )
            .execute(&pool)
            .await
            .expect("failure trigger should create");

            let updated_node = CurriculumTreeNodeRecord {
                id: "tree-node-1".to_string(),
                tree_id: tree.id.clone(),
                workspace_id: Some("workspace-1".to_string()),
                title: "Must roll back".to_string(),
                summary_hint: "Changed summary".to_string(),
                group_title: "Systems & Engineering".to_string(),
                layer_index: 0,
                pos_x: 10.0,
                pos_y: 10.0,
            };
            let failed_node = CurriculumTreeNodeRecord {
                id: "failed-tree-node".to_string(),
                tree_id: tree.id.clone(),
                workspace_id: None,
                title: "Trigger failure".to_string(),
                summary_hint: "Failure".to_string(),
                group_title: "Applied & Electives".to_string(),
                layer_index: 0,
                pos_x: 0.0,
                pos_y: 0.0,
            };
            let error = restore_curriculum_tree_graph_transaction(
                &pool,
                &tree.id,
                &[updated_node, failed_node],
                &[],
                "free",
            )
            .await
            .expect_err("trigger failure should reject the map snapshot")
            .to_string();
            assert!(
                error.contains("triggered map restore failure"),
                "the database error should be preserved: {error}"
            );
            let restored: (String, String) = sqlx::query_as(
                "SELECT curriculum_tree_nodes.title, curriculum_trees.layout_mode
                 FROM curriculum_tree_nodes
                 JOIN curriculum_trees ON curriculum_trees.id = curriculum_tree_nodes.tree_id
                 WHERE curriculum_tree_nodes.id = 'tree-node-1'",
            )
            .fetch_one(&pool)
            .await
            .expect("previous map state should remain available");
            assert_eq!(restored, ("Original".to_string(), "auto".to_string()));
            let failed_count: (i64,) = sqlx::query_as(
                "SELECT COUNT(*) FROM curriculum_tree_nodes WHERE id = 'failed-tree-node'",
            )
            .fetch_one(&pool)
            .await
            .expect("failed map insert should be queryable");
            assert_eq!(failed_count.0, 0);

            let deleted_workspaces = remove_curriculum_tree_and_linked_workspaces(&pool, &tree.id)
                .await
                .expect("archived linked workspace should be deletable");
            assert_eq!(deleted_workspaces, vec!["workspace-1".to_string()]);
            let remaining_counts: (i64, i64) = sqlx::query_as(
                "SELECT
                   (SELECT COUNT(*) FROM curriculum_trees WHERE id = 'tree-1'),
                   (SELECT COUNT(*) FROM workspaces WHERE id = 'workspace-1')",
            )
            .fetch_one(&pool)
            .await
            .expect("deleted curriculum and workspace should be queryable");
            assert_eq!(remaining_counts, (0, 0));
        });
    }
}
