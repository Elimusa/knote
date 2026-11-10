mod attachments;
mod chatstate;
mod commands;
mod db;
mod error;
mod files;
mod ipc;
mod llm;
mod repos;
mod sem;
mod state;
mod tokenizer;
mod web;

#[cfg(test)]
mod tests;

#[cfg(test)]
mod nettests;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                use tauri::Emitter;
                let _ = window.emit("close-requested", ());
            }
        })
        .setup(|app| {
            let fixed = app.path().app_data_dir()?;
            std::fs::create_dir_all(&fixed)?;

            let (writer, guard) = tracing_appender::non_blocking(
                tracing_appender::rolling::daily(&fixed, "Knote.log"),
            );
            std::mem::forget(guard);
            tracing_subscriber::fmt()
                .with_writer(writer)
                .with_ansi(false)
                .init();
            tracing::info!(dir = %fixed.display(), "Knote starting");

            let data_dir = state::data_dir_pointer(&fixed)?;
            let store = if data_dir.is_empty() {
                tracing::info!("first run: no data dir pointer, showing directory gate (FR-48)");
                state::first_run_store()
            } else {
                let dir = PathBuf::from(&data_dir);
                match state::open_store(&dir) {
                    Ok(s) => s,
                    Err(e) => state::fallback_store(&dir, &e),
                }
            };
            let healthy = store.healthy;
            app.manage(chatstate::ChatState::new(chatstate::ChatStatus::Online));
            app.manage(state::AppState {
                fixed_dir: fixed,
                store: Mutex::new(store),
            });
            tracing::info!(healthy, dir = %data_dir, "user store ready");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system_get,
            commands::db_ensure,
            commands::system_set_dir,
            commands::pick_dir,
            commands::att_write,
            commands::att_read,
            commands::data_schedule,
            commands::data_notes,
            commands::data_essays,
            commands::note_list,
            commands::note_create,
            commands::note_update,
            commands::note_delete,
            commands::essay_create,
            commands::essay_update,
            commands::essay_delete,
            commands::sch_create,
            commands::sch_update,
            commands::sch_toggle,
            commands::sch_delete,
            commands::item_set_lock,
            commands::trash_list,
            commands::trash_restore,
            commands::trash_purge,
            commands::trash_clear,
            commands::conv_list,
            commands::conv_create,
            commands::conv_switch,
            commands::conv_rename,
            commands::conv_delete,
            commands::msg_list,
            commands::profile_get,
            commands::profile_save,
            commands::model_list,
            commands::model_get,
            commands::model_save,
            commands::model_delete,
            commands::model_set_current,
            commands::web_config_get,
            commands::web_entry_save,
            commands::web_entry_delete,
            commands::web_set_current,
            commands::web_global_save,
            commands::web_providers,
            commands::search_dict_get,
            commands::search_dict_save,
            commands::search_query,
            commands::chat_status_get,
            commands::export_diagnostics,
            commands::chat_send,
            commands::chat_stop,
            commands::model_test,
            commands::web_test,
            commands::web_open_external,
            commands::web_confirm_reply,
            commands::app_quit,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Knote");
}
