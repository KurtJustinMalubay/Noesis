use tauri::AppHandle;

use crate::{
    db::{
        curriculum_repo::{
            persist_curriculum_tree, remove_curriculum_tree_and_linked_workspaces,
            restore_curriculum_tree_graph_transaction,
        },
        get_app_sqlite_pool,
    },
    error::AppResult,
    models::{CurriculumTreeEdgeRecord, CurriculumTreeNodeRecord, CurriculumTreeRecord},
};

#[tauri::command]
pub async fn create_curriculum_tree(
    app: AppHandle,
    tree: CurriculumTreeRecord,
    nodes: Vec<CurriculumTreeNodeRecord>,
    edges: Vec<CurriculumTreeEdgeRecord>,
) -> AppResult<()> {
    let pool = get_app_sqlite_pool(&app).await?;
    persist_curriculum_tree(&pool, &tree, &nodes, &edges).await
}

#[tauri::command]
pub async fn delete_curriculum_tree_and_linked_workspaces(
    app: AppHandle,
    tree_id: String,
) -> AppResult<Vec<String>> {
    let pool = get_app_sqlite_pool(&app).await?;
    remove_curriculum_tree_and_linked_workspaces(&pool, &tree_id).await
}

#[tauri::command]
pub async fn restore_curriculum_tree_graph(
    app: AppHandle,
    tree_id: String,
    nodes: Vec<CurriculumTreeNodeRecord>,
    edges: Vec<CurriculumTreeEdgeRecord>,
    layout_mode: String,
) -> AppResult<()> {
    let pool = get_app_sqlite_pool(&app).await?;
    restore_curriculum_tree_graph_transaction(&pool, &tree_id, &nodes, &edges, &layout_mode).await
}
