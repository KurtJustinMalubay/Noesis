mod ai;
mod backup;
mod calendar;
mod commands;
mod db;
mod drawio;
mod error;
mod kokoro;
mod models;
mod secure_storage;
mod store_distribution;

pub(crate) use db::get_sqlite_pool;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }

    builder
        .register_uri_scheme_protocol("drawio", |context, request| {
            drawio::serve_asset(request, context.app_handle())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::greet,
            calendar::get_calendar_events,
            calendar::upsert_calendar_event,
            calendar::bulk_create_calendar_events,
            calendar::toggle_calendar_event,
            calendar::delete_calendar_event,
            calendar::toggle_mini_agenda_window,
            calendar::close_mini_agenda_window,
            commands::workspace::save_generated_workspace,
            commands::workspace::delete_generated_workspace,
            commands::workspace::restore_workspace_graph_snapshot,
            commands::curriculum::create_curriculum_tree,
            commands::curriculum::delete_curriculum_tree_and_linked_workspaces,
            commands::curriculum::restore_curriculum_tree_graph,
            ai::local_client::local_ai_request,
            ai::local_client::local_ai_stream,
            store_distribution::is_microsoft_store_install,
            drawio::drawio_runtime_status,
            drawio::drawio_download_runtime,
            kokoro::kokoro_model_status,
            kokoro::kokoro_download_model,
            kokoro::kokoro_delete_models,
            kokoro::kokoro_speak,
            kokoro::kokoro_stop,
            kokoro::kokoro_warmup,
            secure_storage::get_ai_credential,
            secure_storage::set_ai_credential,
            backup::create_local_backup,
            backup::inspect_local_backup,
            backup::stage_local_backup_restore,
            backup::get_pending_backup_settings,
            backup::apply_pending_local_backup_restore,
            backup::cancel_pending_local_backup_restore
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
