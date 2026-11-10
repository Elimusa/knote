use std::sync::OnceLock;

use serde_json::{json, Map, Value};
use tauri::{AppHandle, Manager};

use crate::db;
use crate::error::AppError;
use crate::repos;
use crate::state::AppState;
use crate::web::search::{self, WebEntry};

use super::client::Cancel;
use super::prompt::{is_hhmm, is_iso_day};
use super::types::ToolCall;

static SCHEMAS: OnceLock<Value> = OnceLock::new();

fn schemas() -> &'static Value {
    SCHEMAS.get_or_init(|| {
        serde_json::from_str(include_str!("../../assets/tools.json"))
            .expect("assets/tools.json must be valid JSON")
    })
}

pub fn build_tools(web_enabled: bool) -> Vec<Value> {
    let mut out: Vec<Value> = schemas()["tools"].as_array().cloned().unwrap_or_default();
    if web_enabled {
        out.extend(schemas()["webTools"].as_array().cloned().unwrap_or_default());
    }
    out
}

pub fn is_known_tool(name: &str) -> bool {
    ["tools", "webTools"]
        .iter()
        .filter_map(|k| schemas()[k].as_array())
        .flatten()
        .any(|t| t.get("name").and_then(Value::as_str) == Some(name))
}

const TAB_TITLE: [(&str, &str); 3] = [
    ("schedule", "nav.schedule"),
    ("notes", "nav.notes"),
    ("essays", "nav.essays"),
];

fn tab_title(kind: &str) -> &'static str {
    TAB_TITLE
        .iter()
        .find(|(k, _)| *k == kind)
        .map(|(_, v)| *v)
        .unwrap_or("nav.schedule")
}

fn bad(msg: impl Into<String>) -> AppError {
    AppError::new("MODEL_BAD_RESPONSE", msg)
}

fn as_obj(args: &Value) -> Result<&Map<String, Value>, AppError> {
    args.as_object().ok_or_else(|| bad("工具参数不是对象"))
}

fn need_str(o: &Map<String, Value>, key: &str) -> Result<String, AppError> {
    match o.get(key).and_then(Value::as_str) {
        Some(s) if !s.trim().is_empty() => Ok(s.trim().to_string()),
        _ => Err(bad(format!("工具缺少必填字段：{key}"))),
    }
}

fn opt_str(o: &Map<String, Value>, key: &str) -> String {
    o.get(key).and_then(Value::as_str).unwrap_or("").trim().to_string()
}

fn maybe_str(o: &Map<String, Value>, key: &str) -> Option<String> {
    let s = o.get(key).and_then(Value::as_str)?.trim();
    (!s.is_empty()).then(|| s.to_string())
}

fn need_int(o: &Map<String, Value>, key: &str) -> Result<i64, AppError> {
    let n = match o.get(key) {
        Some(Value::Number(v)) => v.as_i64(),
        Some(Value::String(s)) => s.parse::<i64>().ok(),
        _ => None,
    };
    n.ok_or_else(|| bad(format!("工具字段 {key} 不是合法整数")))
}

fn need_kind(o: &Map<String, Value>) -> Result<String, AppError> {
    match o.get("kind").and_then(Value::as_str) {
        Some(v @ ("schedule" | "notes" | "essays")) => Ok(v.to_string()),
        other => Err(bad(format!("工具字段 kind 非法：{other:?}"))),
    }
}

fn act(level: &str, icon: &str, key: &str, params: Value) -> Value {
    json!({ "v": 2, "level": level, "icon": icon, "key": key, "params": params })
}
fn act_ok(key: &str, params: Value) -> Value {
    act("ok", "check", key, params)
}
fn act_info(key: &str, params: Value) -> Value {
    act("info", "check", key, params)
}
fn act_warn(key: &str, params: Value) -> Value {
    act("warn", "warn", key, params)
}
fn err_act(e: &AppError, level: &str) -> Value {
    let params = json!(e.params().cloned().unwrap_or_default());
    let mut row = act(
        level,
        if level == "warn" { "warn" } else { "err" },
        &format!("err.{}", e.code()),
        params,
    );
    row["code"] = json!(e.code());
    row
}

pub struct ToolResult {
    pub act: Value,
    pub open: Option<Value>,
    pub observation: Option<String>,
    pub web: Option<Value>,
}

pub struct CallOutcome {
    pub call_id: String,
    pub act: Option<Value>,
    pub observation: String,
}

pub struct ExecResult {
    pub outcomes: Vec<CallOutcome>,
    pub acts: Vec<Value>,
    pub open: Option<Value>,
    pub webs: Vec<Value>,
}

pub struct ToolCtx<'a> {
    pub app: &'a AppHandle,
    pub entry: Option<&'a WebEntry>,
    pub web_declined: bool,
    pub cancel: &'a mut Cancel,
    pub ai_msg_id: i64,
}

fn repo_call<T>(
    app: &AppHandle,
    f: impl FnOnce(&mut crate::state::Store) -> Result<T, AppError>,
) -> Result<T, AppError> {
    app.state::<AppState>().with(f)
}

fn list_items(app: &AppHandle, call: fn(&mut crate::state::Store, &Value) -> Result<Value, AppError>) -> Result<Vec<Value>, AppError> {
    let v = repo_call(app, |s| call(s, &json!({})))?;
    Ok(v.get("items").and_then(Value::as_array).cloned().unwrap_or_default())
}

fn find_row(app: &AppHandle, kind: &str, id: i64) -> Result<Option<Value>, AppError> {
    let f: fn(&mut crate::state::Store, &Value) -> Result<Value, AppError> = match kind {
        "schedule" => repos::schedule_list,
        "essays" => repos::essays_list,
        _ => repos::notes_list,
    };
    Ok(list_items(app, f)?
        .into_iter()
        .find(|r| r.get("id").and_then(Value::as_i64) == Some(id)))
}

fn clip_one_line(s: &str, n: usize) -> String {
    let t = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars: Vec<char> = t.chars().collect();
    if chars.len() > n {
        format!("{}…", chars[..n].iter().collect::<String>())
    } else {
        t
    }
}

const SEARCH_OBS_MAX: usize = 12;

fn search_observation(query: &str, hits: &[Value]) -> String {
    if hits.is_empty() {
        return format!("[search] query: {query} · 0 hits (nothing in the user's own data matches)");
    }
    let lines: Vec<String> = hits
        .iter()
        .take(SEARCH_OBS_MAX)
        .enumerate()
        .map(|(i, h)| {
            let kind = h.get("kind").and_then(Value::as_str).unwrap_or("");
            let id = h.get("id").and_then(Value::as_i64).unwrap_or(0);
            let title = clip_one_line(h.get("title").and_then(Value::as_str).unwrap_or(""), 40);
            let snip = clip_one_line(h.get("snippet").and_then(Value::as_str).unwrap_or(""), 80);
            if snip.is_empty() {
                format!("{}. [{kind} #{id}] {title}", i + 1)
            } else {
                format!("{}. [{kind} #{id}] {title} — {snip}", i + 1)
            }
        })
        .collect();
    let more = if hits.len() > SEARCH_OBS_MAX {
        format!("\n({} more hits not listed)", hits.len() - SEARCH_OBS_MAX)
    } else {
        String::new()
    };
    format!(
        "[search] query: {query} · {} hits\n{}{}\n(The #id can be passed directly to delete_item / update_* / toggle_schedule.)",
        hits.len(),
        lines.join("\n"),
        more
    )
}

fn open_for(kind: &str) -> Option<Value> {
    Some(json!({ "kind": kind, "title": tab_title(kind) }))
}

async fn exec_one(call: &ToolCall, ctx: &mut ToolCtx<'_>) -> Result<ToolResult, AppError> {
    let o = as_obj(&call.args)?;
    match call.name.as_str() {
        "add_schedule" => {
            let date = need_str(o, "date")?;
            let time = need_str(o, "time")?;
            let title = need_str(o, "title")?;
            if !is_iso_day(&date) {
                return Err(bad(format!("date 不是 YYYY-MM-DD：{date}")));
            }
            if !is_hhmm(&time) {
                return Err(bad(format!("time 不是 HH:mm：{time}")));
            }
            let detail = opt_str(o, "detail");
            repo_call(ctx.app, |s| {
                repos::schedule_create(s, &json!({ "day": date, "time": time, "title": title, "detail": detail }))
            })?;
            Ok(ToolResult {
                act: act_ok("act.addSchedule", json!({ "day": date, "time": time, "title": title })),
                open: open_for("schedule"),
                observation: None,
                web: None,
            })
        }
        "add_note" | "add_essay" => {
            let is_note = call.name == "add_note";
            let title = need_str(o, "title")?;
            let body_key = if is_note { "content" } else { "body" };
            let body = need_str(o, body_key)?;
            repo_call(ctx.app, |s| {
                if is_note {
                    repos::note_create(s, &json!({ "title": title, "content": body }))
                } else {
                    repos::essay_create(s, &json!({ "title": title, "body": body }))
                }
            })?;
            Ok(ToolResult {
                act: act_ok(if is_note { "act.addNote" } else { "act.addEssay" }, json!({ "title": title })),
                open: open_for(if is_note { "notes" } else { "essays" }),
                observation: None,
                web: None,
            })
        }
        "search" => {
            let query = need_str(o, "query")?;
            let result = repo_call(ctx.app, |s| {
                let paths = s.paths();
                db::search_rich(&s.conn, &paths, &query, &[])
            })?;
            let hits = result.get("hits").and_then(Value::as_array).cloned().unwrap_or_default();
            Ok(ToolResult {
                act: act_info("act.search", json!({ "query": query, "n": hits.len() })),
                open: Some(json!({ "kind": "search", "title": "tab.search", "titleParams": { "query": query }, "query": query })),
                observation: Some(search_observation(&query, &hits)),
                web: None,
            })
        }
        "delete_item" => {
            let kind = need_kind(o)?;
            let id = need_int(o, "id")?;
            if find_row(ctx.app, &kind, id)?.is_none() {
                return Ok(ToolResult {
                    act: act_warn("act.deleteNotFound", json!({ "what": kind, "id": id })),
                    open: None,
                    observation: Some(format!("[delete_item] not found: {kind} #{id}")),
                    web: None,
                });
            }
            repo_call(ctx.app, |s| match kind.as_str() {
                "schedule" => repos::schedule_delete(s, &json!({ "id": id })),
                "essays" => repos::essay_delete(s, &json!({ "id": id })),
                _ => repos::note_delete(s, &json!({ "id": id })),
            })?;
            Ok(ToolResult {
                act: act_ok("act.deleted", json!({ "what": kind, "id": id })),
                open: open_for(&kind),
                observation: None,
                web: None,
            })
        }
        "lock_item" => {
            let kind = need_kind(o)?;
            let id = need_int(o, "id")?;
            let Some(row) = find_row(ctx.app, &kind, id)? else {
                return Ok(ToolResult {
                    act: act_warn("act.lockNotFound", json!({ "what": kind, "id": id })),
                    open: None,
                    observation: Some(format!("[lock_item] not found: {kind} #{id}")),
                    web: None,
                });
            };
            if row.get("locked").and_then(Value::as_bool).unwrap_or(false) {
                return Ok(ToolResult {
                    act: act_info("act.alreadyLocked", json!({ "what": kind, "title": row.get("title").cloned().unwrap_or_default() })),
                    open: None,
                    observation: Some(format!("[lock_item] {kind} #{id} was already locked")),
                    web: None,
                });
            }
            repo_call(ctx.app, |s| repos::item_set_lock(s, &json!({ "kind": kind, "id": id, "locked": true })))?;
            Ok(ToolResult {
                act: act_ok("act.lockedOk", json!({ "what": kind, "title": row.get("title").cloned().unwrap_or_default() })),
                open: open_for(&kind),
                observation: None,
                web: None,
            })
        }
        "toggle_schedule" => {
            let id = need_int(o, "id")?;
            let Some(row) = find_row(ctx.app, "schedule", id)? else {
                return Ok(ToolResult {
                    act: act_warn("act.scheduleNotFound", json!({ "id": id })),
                    open: None,
                    observation: Some(format!("[toggle_schedule] not found: #{id}")),
                    web: None,
                });
            };
            let was_done = row.get("done").and_then(Value::as_bool).unwrap_or(false);
            repo_call(ctx.app, |s| repos::schedule_toggle(s, &json!({ "id": id })))?;
            Ok(ToolResult {
                act: act_ok(
                    if was_done { "act.toggleUndone" } else { "act.toggleDone" },
                    json!({ "title": row.get("title").cloned().unwrap_or_default() }),
                ),
                open: open_for("schedule"),
                observation: None,
                web: None,
            })
        }
        "update_schedule" | "update_note" | "update_essay" => {
            let id = need_int(o, "id")?;
            let kind = match call.name.as_str() {
                "update_schedule" => "schedule",
                "update_essay" => "essays",
                _ => "notes",
            };
            let Some(_row) = find_row(ctx.app, kind, id)? else {
                let key = match kind {
                    "schedule" => "act.scheduleNotFound",
                    "essays" => "act.essayNotFound",
                    _ => "act.noteNotFound",
                };
                return Ok(ToolResult {
                    act: act_warn(key, json!({ "id": id })),
                    open: None,
                    observation: Some(format!("[{}] not found: #{id}", call.name)),
                    web: None,
                });
            };
            let mut req = Map::new();
            req.insert("id".to_string(), json!(id));
            let fields: &[&str] = match kind {
                "schedule" => &["day", "time", "title", "detail"],
                "essays" => &["title", "body"],
                _ => &["title", "content"],
            };
            for k in fields {
                if let Some(v) = maybe_str(o, k) {
                    req.insert((*k).to_string(), json!(v));
                }
            }
            if let Some(day) = req.get("day").and_then(Value::as_str) {
                if !is_iso_day(day) {
                    return Err(bad(format!("date 不是 YYYY-MM-DD：{day}")));
                }
            }
            if let Some(time) = req.get("time").and_then(Value::as_str) {
                if !is_hhmm(time) {
                    return Err(bad(format!("time 不是 HH:mm：{time}")));
                }
            }
            let updated = repo_call(ctx.app, |s| match kind {
                "schedule" => repos::schedule_update(s, &Value::Object(req.clone())),
                "essays" => repos::essay_update(s, &Value::Object(req.clone())),
                _ => repos::note_update(s, &Value::Object(req.clone())),
            })?;
            let (key, params) = match kind {
                "schedule" => (
                    "act.updateSchedule",
                    json!({
                        "day": updated.get("day").cloned().unwrap_or_default(),
                        "time": updated.get("time").cloned().unwrap_or_default(),
                        "title": updated.get("title").cloned().unwrap_or_default()
                    }),
                ),
                "essays" => ("act.updateEssay", json!({ "title": updated.get("title").cloned().unwrap_or_default() })),
                _ => ("act.updateNote", json!({ "title": updated.get("title").cloned().unwrap_or_default() })),
            };
            Ok(ToolResult {
                act: act_ok(key, params),
                open: open_for(kind),
                observation: None,
                web: None,
            })
        }
        "open_tab" => {
            let v = o.get("kind").and_then(Value::as_str).unwrap_or("");
            if !matches!(v, "schedule" | "notes" | "essays" | "search") {
                return Err(bad(format!("open_tab kind 非法：{v}")));
            }
            if v == "search" {
                return Ok(ToolResult {
                    act: act_info("act.openSearch", json!({})),
                    open: Some(json!({ "kind": "search", "title": "nav.search" })),
                    observation: None,
                    web: None,
                });
            }
            let items = list_items(
                ctx.app,
                match v {
                    "schedule" => repos::schedule_list,
                    "essays" => repos::essays_list,
                    _ => repos::notes_list,
                },
            )?;
            let key = match v {
                "schedule" => "act.openSchedule",
                "essays" => "act.openEssays",
                _ => "act.openNotes",
            };
            Ok(ToolResult {
                act: act_info(key, json!({ "n": items.len() })),
                open: open_for(v),
                observation: None,
                web: None,
            })
        }
        "web_search" => {
            let query = need_str(o, "query")?;
            let count = if o.get("count").is_none() { 5 } else { need_int(o, "count")? };
            if ctx.web_declined {
                return Ok(ToolResult {
                    act: act_warn("act.webDeclined", json!({ "query": query })),
                    open: None,
                    observation: Some(format!(
                        "[web_search] query: {query} · declined by user (the user chose not to allow this web request). Do not retry; answer without web access or ask the user how to proceed."
                    )),
                    web: None,
                });
            }
            match search::run_web_search(ctx.entry, &query, count, ctx.cancel).await {
                Ok(out) => Ok(ToolResult {
                    act: act_info("act.webSearch", json!({ "query": query, "n": out.items.len(), "ms": out.ms })),
                    open: Some(json!({
                        "kind": "webresult", "title": "tab.webresult",
                        "titleParams": { "query": query }, "query": query,
                        "msgId": ctx.ai_msg_id
                    })),
                    observation: Some(search::format_search_observation(&query, &out)),
                    web: Some(search::web_result(&query, &out, crate::files::now_ms())),
                }),
                Err(e) => Ok(ToolResult {
                    act: {
                        let mut row = act_warn(&format!("err.{}", e.code()), json!({ "query": query }));
                        row["code"] = json!(e.code());
                        row
                    },
                    open: None,
                    observation: Some(search::format_search_failure_observation(&query, e.code(), e.message())),
                    web: None,
                }),
            }
        }
        "fetch_url" => {
            let url = need_str(o, "url")?;
            let max_chars = if o.get("max_chars").is_none() { 4000 } else { need_int(o, "max_chars")? };
            if ctx.web_declined {
                return Ok(ToolResult {
                    act: act_warn("act.webDeclined", json!({ "query": url })),
                    open: None,
                    observation: Some(format!(
                        "[fetch_url] {url} · declined by user (the user chose not to allow this web request). Do not retry; answer without this page or ask the user how to proceed."
                    )),
                    web: None,
                });
            }
            match crate::web::fetch::fetch_url(&url, max_chars, ctx.cancel).await {
                Ok(out) => Ok(ToolResult {
                    act: act_info(
                        "act.webFetch",
                        json!({ "title": if out.title.is_empty() { url.clone() } else { out.title.clone() }, "chars": out.chars }),
                    ),
                    open: None,
                    observation: Some(crate::web::fetch::format_fetch_observation(&out)),
                    web: None,
                }),
                Err(e) => Ok(ToolResult {
                    act: {
                        let mut row = act_warn(&format!("err.{}", e.code()), json!({ "url": url }));
                        row["code"] = json!(e.code());
                        row
                    },
                    open: None,
                    observation: Some(crate::web::fetch::format_fetch_failure_observation(&url, e.code(), e.message())),
                    web: None,
                }),
            }
        }
        _ => Err(bad(format!("未知工具：{}", call.name))),
    }
}

fn ok_observation(name: &str) -> String {
    format!("[{name}] ok")
}
fn fail_observation(name: &str, code: &str, message: &str) -> String {
    format!("[{name}] failed {code}: {message}")
}

const BENIGN: [&str; 3] = ["MEGALITH_ITEM_LOCKED", "MEGALITH_NOT_FOUND", "MEGALITH_INVALID_INPUT"];

pub async fn exec_tools(calls: &[ToolCall], mut ctx: ToolCtx<'_>) -> ExecResult {
    let mut outcomes: Vec<CallOutcome> = Vec::new();
    let mut open: Option<Value> = None;
    let mut webs: Vec<Value> = Vec::new();
    let mut stop_shown = false;
    for call in calls {
        let call_id = if call.id.is_empty() {
            format!("call_{}", outcomes.len())
        } else {
            call.id.clone()
        };
        if ctx.cancel.cancelled() {
            outcomes.push(CallOutcome {
                call_id,
                act: if stop_shown { None } else { Some(act_warn("act.stopped", json!({}))) },
                observation: fail_observation(&call.name, "ABORTED", "cancelled by user"),
            });
            stop_shown = true;
            continue;
        }
        if !is_known_tool(&call.name) {
            outcomes.push(CallOutcome {
                call_id,
                act: Some(act_warn("act.unknownTool", json!({ "name": call.name }))),
                observation: fail_observation(&call.name, "UNKNOWN_TOOL", "not in the allowed tool list"),
            });
            continue;
        }
        match exec_one(call, &mut ctx).await {
            Ok(r) => {
                if open.is_none() && r.open.is_some() {
                    open = r.open.clone();
                }
                if let Some(w) = &r.web {
                    webs.push(w.clone());
                }
                outcomes.push(CallOutcome {
                    call_id,
                    act: Some(r.act),
                    observation: r.observation.unwrap_or_else(|| ok_observation(&call.name)),
                });
            }
            Err(e) => {
                let benign = BENIGN.contains(&e.code());
                outcomes.push(CallOutcome {
                    call_id,
                    act: Some(if benign {
                        err_act(&e, "warn")
                    } else {
                        err_act(&e, "err")
                    }),
                    observation: fail_observation(&call.name, e.code(), e.message()),
                });
            }
        }
    }
    let acts: Vec<Value> = outcomes.iter().filter_map(|o| o.act.clone()).collect();
    ExecResult { outcomes, acts, open, webs }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schemas_are_faithful_and_web_tools_are_gated() {
        assert_eq!(build_tools(false).len(), 11);
        assert_eq!(build_tools(true).len(), 13);
        assert!(is_known_tool("web_search"));
        assert!(!is_known_tool("exec_command"));
        let all = build_tools(true);
        assert_eq!(all[0]["name"], "add_schedule");
        assert_eq!(all[0]["parameters"]["required"][0], "date");
    }

    #[test]
    fn validators_reject_bad_tool_args() {
        let o = json!({ "date": "明天", "time": "25:99", "title": "x" }).as_object().unwrap().clone();
        assert!(need_str(&o, "title").is_ok());
        assert!(!is_iso_day(&need_str(&o, "date").unwrap()));
        assert!(!is_hhmm(&need_str(&o, "time").unwrap()));
        assert!(need_int(&o, "id").is_err());
        assert!(need_kind(&json!({ "kind": "notes" }).as_object().unwrap()).is_ok());
    }

    #[test]
    fn search_observation_carries_ids() {
        let hits = vec![json!({ "kind": "notes", "id": 42, "title": "读书", "snippet": "笔记" })];
        let s = search_observation("读书", &hits);
        assert!(s.contains("[notes #42]"));
        assert!(s.contains("can be passed directly"));
    }
}
