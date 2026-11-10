use std::time::Duration;

use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::chatstate::{ChatState, ChatStatus};
use crate::error::AppError;
use crate::repos::{self, LlmSnapshot};
use crate::state::{AppState, Store};
use crate::web::search::{self, WebEntry};

use super::client::{self, Cancel};
use super::texts::body_text;
use super::tools::{self, ToolCtx};
use super::types::{assistant_with_tools, tool_message, LlmEvent, ToolCall};

const MAX_TOOL_ROUNDS: i64 = 3;
const WEB_CONFIRM_TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Clone, Copy)]
pub struct ChatStart {
    pub user_msg_id: i64,
    pub ai_msg_id: i64,
}

pub struct ChatInput {
    pub conv_id: i64,
    pub user_text: String,
    pub ids: ChatStart,
    pub timeout_ms: u64,
    pub locale: String,
    pub images: Vec<String>,
    pub images_skipped: bool,
    pub snap: LlmSnapshot,
}

fn emit(app: &AppHandle, channel: &str, payload: Value) {
    if let Err(e) = app.emit(channel, payload) {
        tracing::warn!(channel, error = %e, "chat event emit failed");
    }
}

fn with_store<T>(
    app: &AppHandle,
    f: impl FnOnce(&mut Store) -> Result<T, AppError>,
) -> Result<T, AppError> {
    app.state::<AppState>().with(f)
}

fn write_message(app: &AppHandle, id: i64, patch: &Value) {
    if let Err(e) = with_store(app, |s| repos::update_message(s, id, patch)) {
        tracing::warn!(error = %e, msg_id = id, "updateMessage failed");
    }
}

fn unavailable_text(status: ChatStatus, locale: &str) -> String {
    let key = match status {
        ChatStatus::Misconfigured => "unavailable.misconfigured",
        ChatStatus::Offline => "unavailable.offline",
        _ => "unavailable.limited",
    };
    body_text(key, locale, None)
}

fn act_row(level: &str, icon: &str, key: &str, params: Value) -> Value {
    json!({ "v": 2, "level": level, "icon": icon, "key": key, "params": params })
}

fn merge_webs(into: &mut Option<Value>, from: &[Value]) {
    for w in from {
        if into.is_none() {
            *into = Some(w.clone());
            continue;
        }
        let cur = into.as_mut().unwrap();
        let mut seen: Vec<String> = cur["sources"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|s| s.get("url").and_then(Value::as_str).map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        for s in w["sources"].as_array().into_iter().flatten() {
            let url = s.get("url").and_then(Value::as_str).unwrap_or("");
            if !seen.iter().any(|u| u == url) {
                seen.push(url.to_string());
                cur["sources"].as_array_mut().unwrap().push(s.clone());
            }
        }
    }
}

pub async fn run_chat(app: AppHandle, input: ChatInput, cancel: Cancel) {
    let conv_id = input.conv_id;
    run_inner(&app, input, cancel).await;
    app.state::<ChatState>().end(conv_id);
}

async fn run_inner(app: &AppHandle, input: ChatInput, mut cancel: Cancel) {
    let ChatInput {
        conv_id,
        user_text,
        ids,
        timeout_ms,
        locale,
        images,
        images_skipped,
        snap,
    } = input;
    let ai_msg_id = ids.ai_msg_id;
    let chat_state = app.state::<ChatState>();

    let Some(model) = snap.model.clone() else {
        let acts = vec![act_row(
            "err",
            "err",
            "act.modelNotConfigured",
            json!({ "code": "MEGALITH_MODEL_NOT_CONFIGURED" }),
        )];
        write_message(
            app,
            ai_msg_id,
            &json!({ "text": body_text("noModel", &locale, None), "act": acts }),
        );
        emit_done(app, ai_msg_id, Value::Null);
        return;
    };

    let status = chat_state.status();
    if status != ChatStatus::Online {
        let acts = vec![act_row("warn", "warn", "act.aiUnavailable", json!({}))];
        write_message(
            app,
            ai_msg_id,
            &json!({ "text": unavailable_text(status, &locale), "act": acts }),
        );
        emit_done(app, ai_msg_id, Value::Null);
        return;
    }

    let web_on = snap.web_enabled;
    let entry: Option<WebEntry> = if web_on { search::current_entry(&snap.web) } else { None };
    let confirm_before_web = snap
        .web
        .get("confirmBeforeWeb")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let tools = tools::build_tools(web_on);
    let max_rounds = if web_on {
        snap.web
            .get("maxRounds")
            .and_then(Value::as_i64)
            .unwrap_or(MAX_TOOL_ROUNDS)
            .clamp(1, 6)
    } else {
        MAX_TOOL_ROUNDS
    };
    let mut messages = super::prompt::build_messages(&user_text, &locale, web_on, &images, &snap);

    let mut full = String::new();
    let mut reasoning = String::new();
    let mut reasoning_chars: usize = 0;
    let mut finish_reason: Option<String> = None;
    let mut acts: Vec<Value> = Vec::new();
    if images_skipped {
        acts.push(act_row("warn", "warn", "act.imageSkipped", json!({})));
        emit(app, "chat:act", json!({ "aiMsgId": ai_msg_id, "rows": acts }));
    }
    let mut open: Option<Value> = None;
    let mut web_result: Option<Value> = None;
    let mut stream_error: Option<(String, String)> = None;
    let t0 = std::time::Instant::now();
    let protocol = model.get("protocol").and_then(Value::as_str).unwrap_or("chat");
    tracing::info!(
        conv = conv_id,
        protocol = %protocol,
        tools = tools.len(),
        max_rounds,
        "llm chat start"
    );

    for round in 0..=max_rounds {
        let last_round = round == max_rounds;
        let mut round_text = String::new();
        let mut round_tools: Vec<ToolCall> = Vec::new();
        let mut round_finish: Option<String> = None;
        let mut round_reasoning_chars: usize = 0;
        let mut round_error: Option<(String, String)> = None;
        let app_ref = app;
        client::stream_once(
            &model,
            &messages,
            if last_round { None } else { Some(&tools) },
            timeout_ms,
            &mut cancel,
            &mut |ev| match ev {
                LlmEvent::Text(delta) => {
                    round_text.push_str(&delta);
                    emit(app_ref, "chat:chunk", json!({ "aiMsgId": ai_msg_id, "delta": delta }));
                }
                LlmEvent::Reasoning(delta) => {
                    reasoning.push_str(&delta);
                    emit(app_ref, "chat:reasoning", json!({ "aiMsgId": ai_msg_id, "delta": delta }));
                }
                LlmEvent::Tool(call) => round_tools.push(call),
                LlmEvent::Done {
                    full: f,
                    finish_reason: fr,
                    reasoning_chars: rc,
                } => {
                    if !f.is_empty() {
                        round_text = f;
                    }
                    if let Some(v) = fr {
                        round_finish = Some(v);
                    }
                    if rc > 0 {
                        round_reasoning_chars = rc;
                    }
                }
                LlmEvent::Error { code, message } => round_error = Some((code, message)),
            },
        )
        .await;

        full.push_str(&round_text);
        reasoning_chars += round_reasoning_chars;
        if round_finish.is_some() {
            finish_reason = round_finish;
        }
        if cancel.cancelled() {
            break;
        }
        if let Some(e) = round_error {
            stream_error = Some(e);
            break;
        }
        if round_tools.is_empty() || last_round {
            break;
        }

        let mut web_declined = false;
        if web_on && confirm_before_web {
            let mut targets: Vec<String> = Vec::new();
            for tc in &round_tools {
                let target = match tc.name.as_str() {
                    "web_search" => tc
                        .args
                        .get("query")
                        .and_then(Value::as_str)
                        .map(|q| format!("search: {q}")),
                    "fetch_url" => tc.args.get("url").and_then(Value::as_str).map(str::to_string),
                    _ => None,
                };
                if let Some(t) = target.filter(|t| !targets.contains(t)) {
                    targets.push(t);
                }
            }
            if !targets.is_empty() {
                let (request_id, rx) = chat_state.new_confirm();
                emit(
                    app,
                    "chat:webConfirm",
                    json!({ "aiMsgId": ai_msg_id, "targets": targets, "requestId": request_id }),
                );
                let allowed = tokio::select! {
                    v = rx => v.unwrap_or(false),
                    _ = cancel.wait() => false,
                    _ = tokio::time::sleep(WEB_CONFIRM_TIMEOUT) => false,
                };
                chat_state.drop_confirm(request_id);
                web_declined = !allowed;
            }
        }

        let exec = tools::exec_tools(
            &round_tools,
            ToolCtx {
                app,
                entry: entry.as_ref(),
                web_declined,
                cancel: &mut cancel,
                ai_msg_id,
            },
        )
        .await;
        if !exec.acts.is_empty() {
            emit(app, "chat:act", json!({ "aiMsgId": ai_msg_id, "rows": exec.acts }));
            acts.extend(
                exec.outcomes
                    .iter()
                    .filter_map(|o| o.act.clone())
                    .collect::<Vec<_>>(),
            );
        }
        if open.is_none() {
            open = exec.open.clone();
        }
        merge_webs(&mut web_result, &exec.webs);

        let refs: Vec<Value> = round_tools
            .iter()
            .enumerate()
            .map(|(i, tc)| {
                let id = exec
                    .outcomes
                    .get(i)
                    .map(|o| o.call_id.clone())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| tc.id.clone());
                json!({ "id": id, "name": tc.name, "args": tc.args })
            })
            .collect();
        messages.push(assistant_with_tools(&round_text, &refs));
        for o in &exec.outcomes {
            messages.push(tool_message(&o.call_id, &o.observation));
        }
    }

    if cancel.cancelled() {
        if !acts.iter().any(|a| a.get("key").and_then(Value::as_str) == Some("act.stopped")) {
            acts.push(act_row("warn", "stop", "act.stopped", json!({})));
        }
        let text = if full.is_empty() {
            body_text("stopped", &locale, None)
        } else {
            full
        };
        write_message(app, ai_msg_id, &stopped_patch(&text, &acts, &reasoning));
        emit_done(app, ai_msg_id, Value::Null);
        return;
    }

    if let Some((code, message)) = stream_error {
        chat_state.on_error_code(app, &code);
        let st_now = chat_state.status();
        let explain = if st_now != ChatStatus::Online {
            unavailable_text(st_now, &locale)
        } else {
            body_text("modelFailed", &locale, Some(&json!({ "message": message })))
        };
        let reply = if full.is_empty() {
            explain
        } else {
            format!("{full}\n\n---\n{explain}")
        };
        acts.push(act_row(
            "err",
            "err",
            "act.streamError",
            json!({ "code": code, "message": message }),
        ));
        write_message(app, ai_msg_id, &final_patch(&reply, &acts, &reasoning, None));
        emit(
            app,
            "chat:error",
            json!({ "aiMsgId": ai_msg_id, "code": code, "message": message }),
        );
        emit_done(app, ai_msg_id, Value::Null);
        return;
    }

    chat_state.on_success(app);
    let truncated = finish_reason.as_deref() == Some("length");
    if truncated {
        tracing::warn!(conv = conv_id, text_len = full.chars().count(), reasoning_chars, "llm chat truncated by max_tokens");
    } else {
        tracing::info!(
            conv = conv_id,
            ms = t0.elapsed().as_millis(),
            text_len = full.chars().count(),
            acts = acts.len(),
            "llm chat done"
        );
    }
    let text = if full.is_empty() && acts.is_empty() {
        body_text(if truncated { "truncatedNoBody" } else { "emptyReply" }, &locale, None)
    } else if truncated && full.is_empty() {
        body_text("truncatedWithActs", &locale, None)
    } else {
        full
    };
    write_message(
        app,
        ai_msg_id,
        &final_patch(&text, &acts, &reasoning, web_result.as_ref()),
    );
    emit_done(app, ai_msg_id, open.unwrap_or(Value::Null));
}

fn stopped_patch(text: &str, acts: &[Value], reasoning: &str) -> Value {
    let mut p = Map::new();
    p.insert("text".into(), json!(text));
    p.insert("act".into(), if acts.is_empty() { Value::Null } else { json!(acts) });
    p.insert("reasoning".into(), if reasoning.is_empty() { Value::Null } else { json!(reasoning) });
    Value::Object(p)
}

fn final_patch(text: &str, acts: &[Value], reasoning: &str, web: Option<&Value>) -> Value {
    let mut p = Map::new();
    p.insert("text".into(), json!(text));
    p.insert("act".into(), if acts.is_empty() { Value::Null } else { json!(acts) });
    p.insert("reasoning".into(), if reasoning.is_empty() { Value::Null } else { json!(reasoning) });
    if let Some(w) = web {
        p.insert("web".into(), w.clone());
    }
    Value::Object(p)
}

fn emit_done(app: &AppHandle, ai_msg_id: i64, open: Value) {
    emit(app, "chat:done", json!({ "aiMsgId": ai_msg_id, "open": open }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merges_web_sources_without_duplicate_urls() {
        let mut acc: Option<Value> = None;
        merge_webs(
            &mut acc,
            &[json!({ "query": "a", "provider": "Tavily", "at": 1, "sources": [
                { "url": "https://x.test", "title": "X" },
                { "url": "https://y.test", "title": "Y" }
            ] })],
        );
        merge_webs(
            &mut acc,
            &[json!({ "query": "b", "provider": "Tavily", "at": 2, "sources": [
                { "url": "https://y.test", "title": "Y2" },
                { "url": "https://z.test", "title": "Z" }
            ] })],
        );
        let sources = acc.unwrap()["sources"].as_array().unwrap().clone();
        assert_eq!(sources.len(), 3);
        assert_eq!(sources[0]["url"], "https://x.test");
    }

    #[test]
    fn patches_keep_contract_shapes() {
        let p = final_patch("hi", &[], "", None);
        assert_eq!(p["act"], Value::Null);
        assert_eq!(p["reasoning"], Value::Null);
        assert!(p.get("web").is_none());
    }
}
