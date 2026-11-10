use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::attachments;
use crate::chatstate::ChatState;
use crate::db;
use crate::error::AppError;
use crate::ipc::IpcResult;
use crate::llm;
use crate::repos;
use crate::state::AppState;
use crate::web;

trait IntoIpc<T: Serialize> {
    fn into_ipc(self) -> IpcResult<T>;
}
impl<T: Serialize> IntoIpc<T> for Result<T, AppError> {
    fn into_ipc(self) -> IpcResult<T> {
        self.into()
    }
}

macro_rules! repo_command {
    ($name:ident, $repo:path) => {
        #[tauri::command]
        pub fn $name(state: State<'_, AppState>, req: Value) -> IpcResult<Value> {
            state.with(|s| $repo(s, &req)).into_ipc()
        }
    };
}

repo_command!(system_get, repos::system_get);

#[tauri::command]
pub fn db_ensure(state: State<'_, AppState>, req: Value) -> IpcResult<Value> {
    let _ = req;
    state
        .with(|s| {
            if !s.healthy {
                return Ok(json!({ "opened": false }));
            }
            let paths = s.paths();
            db::rebuild_if_needed(&s.conn, &paths)?;
            Ok(json!({ "opened": true }))
        })
        .into_ipc()
}

#[tauri::command]
pub fn system_set_dir(state: State<'_, AppState>, req: Value) -> IpcResult<Value> {
    (|| -> Result<Value, AppError> {
        let dir = req
            .get("dir")
            .and_then(Value::as_str)
            .ok_or_else(|| AppError::new("INVALID_INPUT", "missing dir"))?;
        let path = PathBuf::from(dir);
        crate::files::Paths::of(&path).assert_reachable()?;
        state.reopen(&path)?;
        state.set_data_dir_pointer(&path)?;
        Ok(json!({ "dir": path.to_string_lossy() }))
    })()
    .into_ipc()
}

repo_command!(data_schedule, repos::schedule_list);
repo_command!(data_notes, repos::notes_list);
repo_command!(data_essays, repos::essays_list);

repo_command!(note_list, repos::notes_list);
repo_command!(note_create, repos::note_create);
repo_command!(note_update, repos::note_update);
repo_command!(note_delete, repos::note_delete);
repo_command!(essay_create, repos::essay_create);
repo_command!(essay_update, repos::essay_update);
repo_command!(essay_delete, repos::essay_delete);

repo_command!(sch_create, repos::schedule_create);
repo_command!(sch_update, repos::schedule_update);
repo_command!(sch_toggle, repos::schedule_toggle);
repo_command!(sch_delete, repos::schedule_delete);

repo_command!(item_set_lock, repos::item_set_lock);
repo_command!(trash_list, repos::trash_list);
repo_command!(trash_restore, repos::trash_restore);
repo_command!(trash_purge, repos::trash_purge);
repo_command!(trash_clear, repos::trash_clear);

repo_command!(conv_list, repos::conv_list);
repo_command!(conv_create, repos::conv_create);
repo_command!(conv_switch, repos::conv_switch);
repo_command!(conv_rename, repos::conv_rename);
repo_command!(conv_delete, repos::conv_delete);
repo_command!(msg_list, repos::msg_list);

repo_command!(profile_get, repos::profile_get);
repo_command!(profile_save, repos::profile_save);
repo_command!(model_list, repos::model_list);
repo_command!(model_get, repos::model_get);
repo_command!(model_save, repos::model_save);
repo_command!(model_delete, repos::model_delete);
repo_command!(model_set_current, repos::model_set_current);
repo_command!(web_config_get, repos::web_config_get);
repo_command!(web_entry_save, repos::web_entry_save);
repo_command!(web_entry_delete, repos::web_entry_delete);
repo_command!(web_set_current, repos::web_set_current);
repo_command!(web_global_save, repos::web_global_save);
repo_command!(web_providers, repos::web_providers);
repo_command!(search_dict_get, repos::search_dict_get);
repo_command!(search_dict_save, repos::search_dict_save);

#[tauri::command]
pub fn chat_status_get(app: AppHandle, req: Value) -> IpcResult<Value> {
    let _ = req;
    let res: Result<Value, AppError> =
        Ok(json!({ "status": app.state::<ChatState>().status().as_str() }));
    res.into_ipc()
}
#[tauri::command]
pub fn app_quit(window: tauri::WebviewWindow) {
    let _ = window.destroy();
}

#[tauri::command]
pub fn export_diagnostics(app: AppHandle, req: Value) -> IpcResult<Value> {
    let _ = req;
    (|| -> Result<Value, AppError> {
        let st = app.state::<AppState>();
        let mut out = st.with(|s| repos::export_diagnostics(s, &Value::Null))?;
        out["logs"] = json!(recent_logs(&st.fixed_dir));
        Ok(out)
    })()
    .into_ipc()
}

fn recent_logs(fixed_dir: &Path) -> String {
    let mut files: Vec<PathBuf> = std::fs::read_dir(fixed_dir)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .map(|n| n.to_string_lossy().starts_with("Knote.log"))
                .unwrap_or(false)
        })
        .collect();
    files.sort();
    match files.last().and_then(|p| std::fs::read_to_string(p).ok()) {
        Some(text) => text
            .chars()
            .rev()
            .take(20_000)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect(),
        None => "<无法读取日志文件>".to_string(),
    }
}

#[tauri::command]
pub fn chat_send(app: AppHandle, req: Value) -> IpcResult<Value> {
    (|| -> Result<Value, AppError> {
        let conv_id = req
            .get("convId")
            .and_then(Value::as_i64)
            .ok_or_else(|| AppError::new("INVALID_INPUT", "missing convId"))?;
        let text = req.get("text").and_then(Value::as_str).unwrap_or("").to_string();
        let atts = req.get("atts").cloned().unwrap_or(Value::Null);

        let (snap, ids, images, images_skipped, locale, timeout_ms) =
            app.state::<AppState>().with(|s| {
                let snap = repos::llm_snapshot(s, conv_id)?;
                let vision = snap
                    .model
                    .as_ref()
                    .and_then(|m| m.get("vision").and_then(Value::as_bool))
                    .unwrap_or(false);
                let img_count = atts
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .filter(|x| x.get("kind").and_then(Value::as_str) == Some("image"))
                            .count()
                    })
                    .unwrap_or(0);
                let images = if vision && img_count > 0 {
                    repos::image_data_urls(s, &atts)
                } else {
                    Vec::new()
                };
                let user_msg_id =
                    repos::append_message(s, conv_id, "user", &text, &atts)?;
                let ai_msg_id =
                    repos::append_message(s, conv_id, "ai", "", &Value::Null)?;
                repos::set_current_conv(s, conv_id)?;
                let locale = snap
                    .profile
                    .get("lang")
                    .and_then(Value::as_str)
                    .unwrap_or("zh-CN")
                    .to_string();
                let secs = snap
                    .profile
                    .get("llmTimeout")
                    .and_then(Value::as_f64)
                    .unwrap_or(60.0)
                    .max(5.0);
                Ok((
                    snap,
                    llm::chat::ChatStart { user_msg_id, ai_msg_id },
                    images,
                    img_count > 0 && !vision,
                    locale,
                    (secs * 1000.0) as u64,
                ))
            })?;

        let rx = app.state::<ChatState>().begin(conv_id);
        let input = llm::chat::ChatInput {
            conv_id,
            user_text: text,
            ids,
            timeout_ms,
            locale,
            images,
            images_skipped,
            snap,
        };
        tauri::async_runtime::spawn(llm::chat::run_chat(
            app.clone(),
            input,
            llm::client::Cancel::new(rx),
        ));
        Ok(json!({ "userMsgId": ids.user_msg_id, "aiMsgId": ids.ai_msg_id }))
    })()
    .into_ipc()
}

#[tauri::command]
pub fn chat_stop(app: AppHandle, req: Value) -> IpcResult<Value> {
    let conv_id = req.get("convId").and_then(Value::as_i64).unwrap_or(0);
    app.state::<ChatState>().stop(conv_id);
    let res: Result<Value, AppError> = Ok(json!({ "ok": true }));
    res.into_ipc()
}

#[tauri::command]
pub async fn model_test(app: AppHandle, req: Value) -> IpcResult<Value> {
    let res: Result<Value, AppError> = async {
        let id = req
            .get("id")
            .and_then(Value::as_i64)
            .ok_or_else(|| AppError::new("INVALID_INPUT", "missing id"))?;
        let (model, profile) = app.state::<AppState>().with(|s| {
            Ok((
                repos::model_get(s, &json!({ "id": id }))?,
                repos::profile_get(s, &Value::Null)?,
            ))
        })?;
        let secs = profile
            .get("llmTimeout")
            .and_then(Value::as_f64)
            .unwrap_or(60.0)
            .max(5.0);
        let t0 = Instant::now();
        let mut cancel = llm::client::Cancel::none();
        llm::client::complete_once(
            &model,
            &[llm::types::message("user", "ping")],
            (secs * 1000.0) as u64,
            Some(8),
            &mut cancel,
        )
        .await?;
        app.state::<ChatState>().on_success(&app);
        tracing::info!(id, ms = t0.elapsed().as_millis(), "model:test ok");
        Ok(json!({
            "ok": true,
            "ms": t0.elapsed().as_millis(),
            "model": model.get("model").and_then(Value::as_str).unwrap_or("")
        }))
    }
    .await;
    res.into_ipc()
}

#[tauri::command]
pub async fn web_test(app: AppHandle, req: Value) -> IpcResult<Value> {
    let _ = req;
    let res: Result<Value, AppError> = async {
        let config = app.state::<AppState>().with(|s| repos::web_config_full(s))?;
        let entry = web::search::current_entry(&config);
        let mut cancel = llm::client::Cancel::none();
        let (ms, count) = web::search::test_web_search(entry.as_ref(), &mut cancel).await?;
        tracing::info!(ms, count, "web:test ok");
        Ok(json!({ "ok": true, "ms": ms, "count": count }))
    }
    .await;
    res.into_ipc()
}

#[tauri::command]
pub async fn web_open_external(req: Value) -> IpcResult<Value> {
    let res: Result<Value, AppError> = async {
        let url = req.get("url").and_then(Value::as_str).unwrap_or("");
        if let Some(reason) = web::ssrf::check_url_safety(url) {
            return Err(AppError::new(
                "WEB_BLOCKED",
                format!("该地址已被安全策略拒绝：{reason}"),
            )
            .with_param("reason", reason));
        }
        open::that(url).map_err(|e| {
            AppError::new("WEB_BLOCKED", format!("无法打开外部链接：{e}"))
        })?;
        Ok(json!({ "ok": true }))
    }
    .await;
    res.into_ipc()
}

#[tauri::command]
pub fn web_confirm_reply(app: AppHandle, req: Value) -> IpcResult<Value> {
    let request_id = req.get("requestId").and_then(Value::as_i64).unwrap_or(0);
    let allowed = req.get("allowed").and_then(Value::as_bool).unwrap_or(false);
    app.state::<ChatState>().reply_confirm(request_id, allowed);
    let res: Result<Value, AppError> = Ok(json!({ "ok": true }));
    res.into_ipc()
}

repo_command!(att_write, attachments::att_write);
repo_command!(att_read, attachments::att_read);

#[tauri::command]
pub async fn pick_dir(app: tauri::AppHandle, req: Value) -> IpcResult<Value> {
    let _ = req;
    let dir = app
        .dialog()
        .file()
        .set_can_create_directories(true)
        .blocking_pick_folder()
        .and_then(|p| p.into_path().ok())
        .map(|p| p.to_string_lossy().to_string());
    Ok::<Value, AppError>(json!({ "dir": dir })).into_ipc()
}

#[tauri::command]
pub async fn search_query(app: AppHandle, req: Value) -> IpcResult<Value> {
    let q = req
        .get("q")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if q.is_empty() {
        let res: Result<Value, AppError> =
            Ok(json!({ "hits": [], "ms": 0, "expanded": false, "terms": [] }));
        return res.into_ipc();
    }
    let model = app
        .state::<AppState>()
        .with(|s| repos::current_model(s))
        .unwrap_or(None);
    let ai_terms = llm::expand::expand_query(&q, model.as_ref()).await;
    app.state::<AppState>()
        .with(|s| {
            let paths = s.paths();
            let mut res = db::search_rich(&s.conn, &paths, &q, &ai_terms)?;
            if crate::sem::available() && sem_enabled(&paths) {
                match crate::sem::embed(&q) {
                    Ok(qvec) => match db::search_vec(&s.conn, &qvec, 50) {
                        Ok(vhits) => {
                            let vvals = db::vec_hits_to_values(&s.conn, &vhits, db::SEM_VEC_MIN)?;
                            let fts = res
                                .get("hits")
                                .and_then(Value::as_array)
                                .cloned()
                                .unwrap_or_default();
                            let (merged, semantic) = db::rrf_merge(fts, vvals, 10);
                            res["hits"] = json!(merged);
                            res["semantic"] = json!(semantic);
                        }
                        Err(e) => {
                            tracing::warn!(error = %e, "search_vec failed, fts only");
                        }
                    },
                    Err(e) => {
                        tracing::warn!(error = %e, "query embed failed, fts only");
                    }
                }
            }
            if res.get("semantic").is_none() {
                res["semantic"] = json!(false);
            }
            Ok(res)
        })
        .into_ipc()
}

fn sem_enabled(paths: &crate::files::Paths) -> bool {
    repos::read_profile(paths)
        .ok()
        .and_then(|p| p.get("semEnabled").and_then(Value::as_bool))
        .unwrap_or(true)
}
