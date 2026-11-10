use std::future::pending;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::sync::watch;

use crate::error::AppError;

use super::adapters::{self, StreamParser};
use super::types::{LlmEvent, Protocol, ToolCall};

pub struct Cancel {
    rx: Option<watch::Receiver<bool>>,
}

impl Cancel {
    pub fn new(rx: watch::Receiver<bool>) -> Self {
        Self { rx: Some(rx) }
    }

    pub fn none() -> Self {
        Self { rx: None }
    }

    pub fn cancelled(&self) -> bool {
        self.rx.as_ref().is_some_and(|r| *r.borrow())
    }

    pub async fn wait(&mut self) {
        match self.rx.as_mut() {
            Some(r) => {
                let _ = r.changed().await;
            }
            None => pending::<()>().await,
        }
    }
}

pub fn join_url(base: &str, path: &str) -> String {
    let mut b = base.trim().trim_end_matches('/').to_string();
    for suffix in ["/chat/completions", "/responses", "/completions"] {
        if b.ends_with(suffix) {
            b.truncate(b.len() - suffix.len());
            break;
        }
    }
    format!("{b}{path}")
}

fn error_for_status(status: u16, reason: &str) -> AppError {
    let msg = if reason.is_empty() {
        format!("HTTP {status}")
    } else {
        reason.to_string()
    };
    let e = if status == 401 || status == 403 {
        AppError::new("MODEL_AUTH_FAILED", format!("模型鉴权失败（{status}）：{msg}"))
    } else if status == 404 {
        AppError::new("MODEL_NOT_FOUND", format!("模型或接口地址不存在（404）：{msg}"))
    } else if status == 429 {
        AppError::new("MODEL_RATE_LIMITED", format!("模型服务商限流（429）：{msg}"))
    } else if status >= 500 {
        AppError::new("MODEL_SERVER_ERROR", format!("模型服务商错误（{status}）：{msg}"))
    } else {
        AppError::new("MODEL_REQUEST_FAILED", format!("模型请求失败（{status}）：{msg}"))
    };
    e.with_param("status", status as i64)
}

fn classify_transport_error(e: reqwest::Error) -> AppError {
    let msg = e.to_string();
    if e.is_timeout() {
        AppError::new("MODEL_TIMEOUT", format!("模型请求超时：{msg}"))
            .with_param("status", "timeout")
    } else {
        AppError::new("MODEL_REQUEST_FAILED", format!("无法连接模型服务：{msg}"))
            .with_param("status", "network")
    }
}

fn bearer(model: &Value) -> String {
    model.get("key").and_then(Value::as_str).unwrap_or("").to_string()
}

fn base_url(model: &Value) -> String {
    model.get("url").and_then(Value::as_str).unwrap_or("").to_string()
}

fn protocol_of(model: &Value) -> Protocol {
    Protocol::parse(model.get("protocol").and_then(Value::as_str).unwrap_or("chat"))
}

async fn send(
    model: &Value,
    body: &Value,
    timeout_ms: u64,
    cancel: &mut Cancel,
) -> Result<reqwest::Response, AppError> {
    let protocol = protocol_of(model);
    let url = join_url(&base_url(model), protocol.path());
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms.max(1000)))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| AppError::new("MODEL_REQUEST_FAILED", format!("HTTP 客户端初始化失败：{e}")))?;
    let payload = serde_json::to_string(body)
        .map_err(|e| AppError::new("MODEL_BAD_RESPONSE", format!("请求体序列化失败：{e}")))?;
    let request = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {}", bearer(model)))
        .body(payload)
        .send();
    let res = tokio::select! {
        r = request => r.map_err(classify_transport_error)?,
        _ = cancel.wait() => return Err(AppError::new("MODEL_TIMEOUT", "cancelled")),
    };
    if !res.status().is_success() {
        let status = res.status().as_u16();
        let text = res.text().await.unwrap_or_default();
        let parsed: Option<Value> = serde_json::from_str(&text).ok();
        let reason = adapters::extract_error(protocol, parsed.as_ref())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| text.chars().take(200).collect());
        return Err(error_for_status(status, &reason));
    }
    Ok(res)
}

pub async fn complete_once(
    model: &Value,
    messages: &[Value],
    timeout_ms: u64,
    max_tokens: Option<i64>,
    cancel: &mut Cancel,
) -> Result<(String, Vec<ToolCall>), AppError> {
    let protocol = protocol_of(model);
    let body = adapters::build_body(protocol, model, messages, None, false, max_tokens);
    let res = send(model, &body, timeout_ms, cancel).await?;
    let text = tokio::select! {
        r = res.text() => r.map_err(classify_transport_error)?,
        _ = cancel.wait() => return Err(AppError::new("MODEL_TIMEOUT", "cancelled")),
    };
    let data: Value = serde_json::from_str(&text).map_err(|_| {
        AppError::new(
            "MODEL_BAD_RESPONSE",
            format!("模型返回的不是合法 JSON：{}", text.chars().take(200).collect::<String>()),
        )
    })?;
    adapters::parse_non_stream(protocol, &data)
}

fn sse_payload(ev: &super::sse::SseEvent) -> Option<Value> {
    let mut data: Value = serde_json::from_str(&ev.data).ok()?;
    if !data.is_object() {
        return None;
    }
    if data.get("type").is_none() {
        if let Some(name) = ev.event.as_deref().filter(|s| !s.is_empty()) {
            data["type"] = json!(name);
        }
    }
    Some(data)
}

pub async fn stream_once<F>(
    model: &Value,
    messages: &[Value],
    tools: Option<&[Value]>,
    timeout_ms: u64,
    cancel: &mut Cancel,
    on_event: &mut F,
) where
    F: FnMut(LlmEvent),
{
    let protocol = protocol_of(model);
    let body = adapters::build_body(protocol, model, messages, tools, true, None);
    let mut res = match send(model, &body, timeout_ms, cancel).await {
        Ok(r) => r,
        Err(e) => {
            if !cancel.cancelled() {
                on_event(LlmEvent::Error {
                    code: e.code().to_string(),
                    message: e.message().to_string(),
                });
            }
            return;
        }
    };

    let mut parser = StreamParser::new(protocol);
    let mut sse = super::sse::SseBuffer::default();
    let mut finished = false;
    loop {
        let chunk = tokio::select! {
            c = res.chunk() => c,
            _ = cancel.wait() => return,
        };
        let bytes = match chunk {
            Ok(Some(b)) => b,
            Ok(None) => break,
            Err(e) => {
                if !cancel.cancelled() {
                    let err = classify_transport_error(e);
                    on_event(LlmEvent::Error {
                        code: err.code().to_string(),
                        message: err.message().to_string(),
                    });
                }
                return;
            }
        };
        let mut events = sse.feed(&bytes);
        for ev in events.drain(..) {
            if ev.data.trim() == "[DONE]" {
                finished = true;
                break;
            }
            let Some(data) = sse_payload(&ev) else {
                continue;
            };
            for out in parser.push(&data) {
                let terminal = matches!(out, LlmEvent::Done { .. } | LlmEvent::Error { .. });
                on_event(out);
                if terminal {
                    return;
                }
            }
        }
        if finished {
            break;
        }
    }
    for ev in sse.end() {
        if ev.data.trim() == "[DONE]" {
            break;
        }
        let Some(data) = sse_payload(&ev) else { continue };
        for out in parser.push(&data) {
            let terminal = matches!(out, LlmEvent::Done { .. } | LlmEvent::Error { .. });
            on_event(out);
            if terminal {
                return;
            }
        }
    }
    for out in parser.flush() {
        on_event(out);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn join_url_strips_trailing_endpoint() {
        assert_eq!(join_url("https://a.test/v1/", "/chat/completions"), "https://a.test/v1/chat/completions");
        assert_eq!(join_url("https://a.test/v1/chat/completions", "/chat/completions"), "https://a.test/v1/chat/completions");
        assert_eq!(join_url(" https://a.test/responses ", "/responses"), "https://a.test/responses");
    }

    #[test]
    fn status_mapping_matches_dictionary_codes() {
        assert_eq!(error_for_status(401, "bad key").short_code(), "MODEL_AUTH_FAILED");
        assert_eq!(error_for_status(404, "").short_code(), "MODEL_NOT_FOUND");
        assert_eq!(error_for_status(429, "").short_code(), "MODEL_RATE_LIMITED");
        assert_eq!(error_for_status(503, "").short_code(), "MODEL_SERVER_ERROR");
        assert_eq!(error_for_status(400, "").short_code(), "MODEL_REQUEST_FAILED");
    }

    #[test]
    fn sse_event_name_backfills_responses_type() {
        use super::super::sse::SseEvent;
        let ev = SseEvent {
            event: Some("response.output_text.delta".into()),
            data: r#"{"delta":"你好"}"#.into(),
        };
        let v = sse_payload(&ev).unwrap();
        assert_eq!(v["type"], "response.output_text.delta");
        assert_eq!(v["delta"], "你好");
        let ev2 = SseEvent {
            event: Some("response.completed".into()),
            data: r#"{"type":"response.completed"}"#.into(),
        };
        assert_eq!(sse_payload(&ev2).unwrap()["type"], "response.completed");
        assert!(sse_payload(&SseEvent { event: None, data: ": ping".into() }).is_none());
        assert!(sse_payload(&SseEvent { event: None, data: "[1,2]".into() }).is_none());
    }
}
