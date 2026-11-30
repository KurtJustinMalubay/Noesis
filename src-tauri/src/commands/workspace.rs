use tauri::AppHandle;

use crate::{
    db::{
        get_app_sqlite_pool,
        workspace_repo::{
            persist_generated_workspace, remove_generated_workspace,
            restore_workspace_graph_snapshot_transaction,
        },
    },
    error::AppResult,
    models::{GeneratedEdge, GeneratedNode, GeneratedWorkspace},
};

#[tauri::command]
pub async fn save_generated_workspace(
    app: AppHandle,
    workspace: GeneratedWorkspace,
    nodes: Vec<GeneratedNode>,
    edges: Vec<GeneratedEdge>,
) -> AppResult<()> {
    let pool = get_app_sqlite_pool(&app).await?;
    persist_generated_workspace(&pool, &workspace, &nodes, &edges).await
}

#[tauri::command]
pub async fn delete_generated_workspace(app: AppHandle, workspace_id: String) -> AppResult<()> {
    let pool = get_app_sqlite_pool(&app).await?;
    remove_generated_workspace(&pool, &workspace_id).await
}

#[tauri::command]
pub async fn restore_workspace_graph_snapshot(
    app: AppHandle,
    workspace_id: String,
    target_nodes: Vec<GeneratedNode>,
    target_edges: Vec<GeneratedEdge>,
    current_node_ids: Vec<String>,
    layout_mode: String,
) -> AppResult<()> {
    let pool = get_app_sqlite_pool(&app).await?;
    restore_workspace_graph_snapshot_transaction(
        &pool,
        &workspace_id,
        &target_nodes,
        &target_edges,
        &current_node_ids,
        &layout_mode,
    )
    .await
}
