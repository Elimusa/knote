use std::collections::BTreeMap;

use serde_json::{json, Value};

use crate::error::AppError;

use super::types::{parse_args, LlmEvent, Protocol, ToolCall};

fn args_to_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => "{}".to_string(),
        other => serde_json::to_string(other).unwrap_or_else(|_| "{}".to_string()),
    }
}

fn chat_message(m: &Value) -> Value {
    let role = m.get("role").and_then(Value::as_str).unwrap_or("user");
    let content = m.get("content").and_then(Value::as_str).unwrap_or("");
    if role == "tool" {
        return json!({
            "role": "tool",
            "tool_call_id": m.get("toolCallId").and_then(Value::as_str).unwrap_or(""),
            "content": content
        });
    }
    let calls = m.get("toolCalls").and_then(Value::as_array);
    if role == "assistant" && calls.is_some_and(|c| !c.is_empty()) {
        let tool_calls: Vec<Value> = calls
            .unwrap()
            .iter()
            .map(|tc| {
                json!({
                    "id": tc.get("id").and_then(Value::as_str).unwrap_or(""),
                    "type": "function",
                    "function": {
                        "name": tc.get("name").and_then(Value::as_str).unwrap_or(""),
                        "arguments": args_to_string(tc.get("args").unwrap_or(&Value::Null))
                    }
                })
            })
            .collect();
        return json!({
            "role": "assistant",
            "content": if content.is_empty() { Value::Null } else { json!(content) },
            "tool_calls": tool_calls
        });
    }
    if let Some(images) = m.get("images").and_then(Value::as_array) {
        if !images.is_empty() {
            let mut parts = vec![json!({ "type": "text", "text": content })];
            for url in images {
                if let Some(u) = url.as_str() {
                    parts.push(json!({ "type": "image_url", "image_url": { "url": u } }));
                }
            }
            return json!({ "role": role, "content": parts });
        }
    }
    json!({ "role": role, "content": content })
}

fn responses_input(m: &Value) -> Vec<Value> {
    let role = m.get("role").and_then(Value::as_str).unwrap_or("user");
    let content = m.get("content").and_then(Value::as_str).unwrap_or("");
    if role == "tool" {
        return vec![json!({
            "type": "function_call_output",
            "call_id": m.get("toolCallId").and_then(Value::as_str).unwrap_or(""),
            "output": content
        })];
    }
    let calls = m.get("toolCalls").and_then(Value::as_array);
    if role == "assistant" && calls.is_some_and(|c| !c.is_empty()) {
        let mut out = Vec::new();
        if !content.is_empty() {
            out.push(json!({ "type": "message", "role": "assistant", "content": content }));
        }
        for tc in calls.unwrap() {
            out.push(json!({
                "type": "function_call",
                "call_id": tc.get("id").and_then(Value::as_str).unwrap_or(""),
                "name": tc.get("name").and_then(Value::as_str).unwrap_or(""),
                "arguments": args_to_string(tc.get("args").unwrap_or(&Value::Null))
            }));
        }
        return out;
    }
    if let Some(images) = m.get("images").and_then(Value::as_array) {
        if !images.is_empty() {
            let mut parts = vec![json!({ "type": "input_text", "text": content })];
            for url in images {
                if let Some(u) = url.as_str() {
                    parts.push(json!({ "type": "input_image", "image_url": u }));
                }
            }
            return vec![json!({ "type": "message", "role": role, "content": parts })];
        }
    }
    vec![json!({ "type": "message", "role": role, "content": content })]
}

pub fn build_body(
    protocol: Protocol,
    model: &Value,
    messages: &[Value],
    tools: Option<&[Value]>,
    stream: bool,
    max_tokens: Option<i64>,
) -> Value {
    let name = model.get("model").and_then(Value::as_str).unwrap_or("");
    match protocol {
        Protocol::Chat => {
            let mut body = json!({
                "model": name,
                "messages": messages.iter().map(chat_message).collect::<Vec<_>>(),
                "stream": stream
            });
            if let Some(list) = tools.filter(|t| !t.is_empty()) {
                body["tools"] = json!(list
                    .iter()
                    .map(|t| {
                        json!({
                            "type": "function",
                            "function": {
                                "name": t.get("name").and_then(Value::as_str).unwrap_or(""),
                                "description": t.get("description").and_then(Value::as_str).unwrap_or(""),
                                "parameters": t.get("parameters").cloned().unwrap_or_else(|| json!({}))
                            }
                        })
                    })
                    .collect::<Vec<_>>());
                body["tool_choice"] = json!("auto");
            }
            if let Some(n) = max_tokens {
                body["max_tokens"] = json!(n);
            }
            body
        }
        Protocol::Responses => {
            let mut body = json!({
                "model": name,
                "stream": stream,
                "store": false,
                "input": messages.iter().flat_map(responses_input).collect::<Vec<_>>()
            });
            if let Some(list) = tools.filter(|t| !t.is_empty()) {
                body["tools"] = json!(list
                    .iter()
                    .map(|t| {
                        json!({
                            "type": "function",
                            "name": t.get("name").and_then(Value::as_str).unwrap_or(""),
                            "description": t.get("description").and_then(Value::as_str).unwrap_or(""),
                            "parameters": t.get("parameters").cloned().unwrap_or_else(|| json!({}))
                        })
                    })
                    .collect::<Vec<_>>());
            }
            if let Some(n) = max_tokens {
                body["max_output_tokens"] = json!(n);
            }
            body
        }
    }
}

fn tool_calls_from_chat(list: Option<&Vec<Value>>) -> Result<Vec<ToolCall>, AppError> {
    let mut out = Vec::new();
    for tc in list.into_iter().flatten() {
        let name = tc
            .get("function")
            .and_then(|f| f.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("");
        if name.is_empty() {
            continue;
        }
        let raw = tc
            .get("function")
            .and_then(|f| f.get("arguments"))
            .and_then(Value::as_str)
            .unwrap_or("");
        out.push(ToolCall {
            id: tc.get("id").and_then(Value::as_str).unwrap_or("").to_string(),
            name: name.to_string(),
            args: parse_args(raw, name)?,
        });
    }
    Ok(out)
}

pub fn parse_non_stream(protocol: Protocol, data: &Value) -> Result<(String, Vec<ToolCall>), AppError> {
    match protocol {
        Protocol::Chat => {
            let msg = data
                .get("choices")
                .and_then(Value::as_array)
                .and_then(|c| c.first())
                .and_then(|c| c.get("message"))
                .ok_or_else(|| AppError::new("MODEL_BAD_RESPONSE", "响应中没有 choices[0].message"))?;
            let text = msg.get("content").and_then(Value::as_str).unwrap_or("").to_string();
            let tools = tool_calls_from_chat(msg.get("tool_calls").and_then(Value::as_array))?;
            Ok((text, tools))
        }
        Protocol::Responses => {
            if let Some(e) = data.get("error").filter(|v| !v.is_null()) {
                return Err(AppError::new(
                    "MODEL_BAD_RESPONSE",
                    format!("模型返回错误：{}", e.get("message").and_then(Value::as_str).unwrap_or("")),
                ));
            }
            let mut text = String::new();
            let mut tools = Vec::new();
            for item in data.get("output").and_then(Value::as_array).into_iter().flatten() {
                match item.get("type").and_then(Value::as_str).unwrap_or("") {
                    "message" => {
                        for part in item.get("content").and_then(Value::as_array).into_iter().flatten() {
                            if part.get("type").and_then(Value::as_str) == Some("output_text") {
                                if let Some(t) = part.get("text").and_then(Value::as_str) {
                                    text.push_str(t);
                                }
                            }
                        }
                    }
                    "function_call" => {
                        let name = item.get("name").and_then(Value::as_str).unwrap_or("");
                        if name.is_empty() {
                            continue;
                        }
                        let raw = item.get("arguments").and_then(Value::as_str).unwrap_or("");
                        tools.push(ToolCall {
                            id: item.get("call_id").and_then(Value::as_str).unwrap_or("").to_string(),
                            name: name.to_string(),
                            args: parse_args(raw, name)?,
                        });
                    }
                    _ => {}
                }
            }
            Ok((text, tools))
        }
    }
}

pub fn extract_error(protocol: Protocol, data: Option<&Value>) -> Option<String> {
    let e = data?.get("error")?;
    if e.is_null() {
        return None;
    }
    let msg = e.get("message").and_then(Value::as_str).unwrap_or("").to_string();
    let code = e
        .get("code")
        .or_else(|| e.get("type"))
        .and_then(Value::as_str)
        .unwrap_or("");
    match protocol {
        Protocol::Chat => Some(if msg.is_empty() { code.to_string() } else { msg }),
        Protocol::Responses => Some(if msg.is_empty() { code.to_string() } else { msg }),
    }
}

#[derive(Default)]
struct Pending {
    id: String,
    name: String,
    args: String,
}

pub struct StreamParser {
    protocol: Protocol,
    text: String,
    reasoning_chars: usize,
    finish_reason: Option<String>,
    done_emitted: bool,
    chat_pending: BTreeMap<i64, Pending>,
    resp_pending: BTreeMap<String, Pending>,
}

impl StreamParser {
    pub fn new(protocol: Protocol) -> Self {
        Self {
            protocol,
            text: String::new(),
            reasoning_chars: 0,
            finish_reason: None,
            done_emitted: false,
            chat_pending: BTreeMap::new(),
            resp_pending: BTreeMap::new(),
        }
    }

    pub fn push(&mut self, data: &Value) -> Vec<LlmEvent> {
        match self.protocol {
            Protocol::Chat => self.push_chat(data),
            Protocol::Responses => self.push_responses(data),
        }
    }

    pub fn flush(&mut self) -> Vec<LlmEvent> {
        self.finish()
    }

    fn push_chat(&mut self, data: &Value) -> Vec<LlmEvent> {
        let mut out = Vec::new();
        for c in data.get("choices").and_then(Value::as_array).into_iter().flatten() {
            let delta = c.get("delta");
            if let Some(r) = delta.and_then(|d| d.get("reasoning_content")).and_then(Value::as_str) {
                if !r.is_empty() {
                    self.reasoning_chars += r.chars().count();
                    out.push(LlmEvent::Reasoning(r.to_string()));
                }
            }
            if let Some(t) = delta.and_then(|d| d.get("content")).and_then(Value::as_str) {
                if !t.is_empty() {
                    self.text.push_str(t);
                    out.push(LlmEvent::Text(t.to_string()));
                }
            }
            if let Some(calls) = delta
                .and_then(|d| d.get("tool_calls"))
                .and_then(Value::as_array)
            {
                for tc in calls {
                    let key = tc.get("index").and_then(Value::as_i64).unwrap_or(0);
                    let cur = self.chat_pending.entry(key).or_default();
                    if let Some(id) = tc.get("id").and_then(Value::as_str) {
                        cur.id = id.to_string();
                    }
                    if let Some(f) = tc.get("function") {
                        if let Some(n) = f.get("name").and_then(Value::as_str) {
                            cur.name.push_str(n);
                        }
                        if let Some(a) = f.get("arguments").and_then(Value::as_str) {
                            cur.args.push_str(a);
                        }
                    }
                }
            }
            if let Some(fr) = c.get("finish_reason").and_then(Value::as_str) {
                self.finish_reason = Some(fr.to_string());
                out.extend(self.finish());
            }
        }
        out
    }

    fn push_responses(&mut self, data: &Value) -> Vec<LlmEvent> {
        let mut out = Vec::new();
        let kind = data.get("type").and_then(Value::as_str).unwrap_or("");
        match kind {
            "response.output_text.delta" => {
                if let Some(d) = data.get("delta").and_then(Value::as_str) {
                    if !d.is_empty() {
                        self.text.push_str(d);
                        out.push(LlmEvent::Text(d.to_string()));
                    }
                }
            }
            "response.reasoning_text.delta" | "response.reasoning_summary_text.delta" => {
                if let Some(d) = data.get("delta").and_then(Value::as_str) {
                    if !d.is_empty() {
                        self.reasoning_chars += d.chars().count();
                        out.push(LlmEvent::Reasoning(d.to_string()));
                    }
                }
            }
            "response.output_item.added" => {
                let item = data.get("item").or_else(|| {
                    data.get("response")
                        .and_then(|r| r.get("output"))
                        .and_then(Value::as_array)
                        .and_then(|a| a.first())
                });
                if let Some(it) = item.filter(|i| i.get("type").and_then(Value::as_str) == Some("function_call")) {
                    let name = it.get("name").and_then(Value::as_str).unwrap_or("");
                    if !name.is_empty() {
                        let key = data
                            .get("item_id")
                            .and_then(Value::as_str)
                            .or_else(|| it.get("call_id").and_then(Value::as_str))
                            .unwrap_or("0")
                            .to_string();
                        let cur = self.resp_pending.entry(key).or_default();
                        cur.name = name.to_string();
                        if let Some(id) = it.get("call_id").and_then(Value::as_str) {
                            if cur.id.is_empty() {
                                cur.id = id.to_string();
                            }
                        }
                    }
                }
            }
            "response.function_call_arguments.delta" => {
                let key = data
                    .get("item_id")
                    .or_else(|| data.get("call_id"))
                    .and_then(Value::as_str)
                    .unwrap_or("0")
                    .to_string();
                let cur = self.resp_pending.entry(key).or_default();
                if let Some(id) = data.get("call_id").and_then(Value::as_str) {
                    if cur.id.is_empty() {
                        cur.id = id.to_string();
                    }
                }
                if let Some(d) = data.get("delta").and_then(Value::as_str) {
                    cur.args.push_str(d);
                }
            }
            "response.function_call_arguments.done" => {
                let key = data
                    .get("item_id")
                    .or_else(|| data.get("call_id"))
                    .and_then(Value::as_str)
                    .unwrap_or("0")
                    .to_string();
                let cur = self.resp_pending.entry(key).or_default();
                if let Some(id) = data.get("call_id").and_then(Value::as_str) {
                    if cur.id.is_empty() {
                        cur.id = id.to_string();
                    }
                }
                if let Some(a) = data.get("arguments").and_then(Value::as_str) {
                    cur.args = a.to_string();
                }
                if let Some(n) = data.get("name").and_then(Value::as_str) {
                    cur.name = n.to_string();
                }
            }
            "response.completed" => {
                self.finish_reason = Some("stop".to_string());
                out.extend(self.finish());
            }
            "response.incomplete" => {
                self.finish_reason = Some("length".to_string());
                out.extend(self.finish());
            }
            "response.failed" => {
                let msg = data
                    .get("response")
                    .and_then(|r| r.get("error"))
                    .and_then(|e| e.get("message"))
                    .and_then(Value::as_str)
                    .unwrap_or("模型返回失败状态");
                out.push(LlmEvent::Error {
                    code: "MEGALITH_MODEL_SERVER_ERROR".to_string(),
                    message: msg.to_string(),
                });
                self.done_emitted = true;
            }
            _ => {}
        }
        out
    }

    fn finish(&mut self) -> Vec<LlmEvent> {
        if self.done_emitted {
            return Vec::new();
        }
        self.done_emitted = true;
        let mut out = Vec::new();
        let pending: Vec<Pending> = match self.protocol {
            Protocol::Chat => {
                let mut keys: Vec<i64> = self.chat_pending.keys().copied().collect();
                keys.sort();
                keys.into_iter()
                    .filter_map(|k| self.chat_pending.remove(&k))
                    .collect()
            }
            Protocol::Responses => {
                let keys: Vec<String> = self.resp_pending.keys().cloned().collect();
                keys.into_iter()
                    .filter_map(|k| self.resp_pending.remove(&k))
                    .collect()
            }
        };
        for p in pending {
            if p.name.is_empty() {
                continue;
            }
            match parse_args(&p.args, &p.name) {
                Ok(args) => out.push(LlmEvent::Tool(ToolCall {
                    id: p.id,
                    name: p.name,
                    args,
                })),
                Err(e) => out.push(LlmEvent::Error {
                    code: e.code().to_string(),
                    message: e.message().to_string(),
                }),
            }
        }
        out.push(LlmEvent::Done {
            full: self.text.clone(),
            finish_reason: self.finish_reason.clone(),
            reasoning_chars: self.reasoning_chars,
        });
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn chat_stream_accumulates_fragmented_tool_arguments() {
        let mut p = StreamParser::new(Protocol::Chat);
        let mut all = Vec::new();
        let d1: Value = serde_json::from_str(
            r#"{"choices":[{"delta":{"content":"你好","tool_calls":[{"index":0,"id":"call_1","function":{"name":"add_","arguments":"{\"ti"}}]}}]}"#,
        )
        .unwrap();
        let d2: Value = serde_json::from_str(
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"note","arguments":"tle\":\"买牛奶\"}"}}]},"finish_reason":"tool_calls"}]}"#,
        )
        .unwrap();
        all.extend(p.push(&d1));
        all.extend(p.push(&d2));
        assert!(all.iter().any(|e| matches!(e, LlmEvent::Text(t) if t == "你好")));
        let calls: Vec<&ToolCall> = all.iter().filter_map(|e| match e { LlmEvent::Tool(c) => Some(c), _ => None }).collect();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].name, "add_note");
        assert_eq!(calls[0].id, "call_1");
        assert_eq!(calls[0].args["title"], "买牛奶");
        assert!(all.iter().any(|e| matches!(e, LlmEvent::Done { .. })));
    }

    #[test]
    fn reasoning_is_never_mixed_into_text() {
        let mut p = StreamParser::new(Protocol::Chat);
        let all = p.push(&json!({"choices":[{"delta":{"reasoning_content":"让我想想"}}]}));
        assert_eq!(all.len(), 1);
        assert!(matches!(all[0], LlmEvent::Reasoning(_)));
        let done = p.flush();
        match &done[0] {
            LlmEvent::Done { full, reasoning_chars, .. } => {
                assert_eq!(full, "");
                assert_eq!(*reasoning_chars, 4);
            }
            _ => panic!("expected done"),
        }
    }

    #[test]
    fn responses_parser_uses_one_key_for_name_and_args() {
        let mut p = StreamParser::new(Protocol::Responses);
        p.push(&json!({"type":"response.output_item.added","item_id":"item_1","item":{"type":"function_call","name":"web_search","call_id":"call_9"}}));
        p.push(&json!({"type":"response.function_call_arguments.delta","item_id":"item_1","call_id":"call_9","delta":"{\"query\":"}));
        p.push(&json!({"type":"response.function_call_arguments.done","item_id":"item_1","call_id":"call_9","arguments":"{\"query\":\"天气\"}"}));
        let out = p.push(&json!({"type":"response.completed","response":{"usage":null}}));
        let calls: Vec<&ToolCall> = out.iter().filter_map(|e| match e { LlmEvent::Tool(c) => Some(c), _ => None }).collect();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].name, "web_search");
        assert_eq!(calls[0].id, "call_9");
        assert_eq!(calls[0].args["query"], "天气");
    }

    #[test]
    fn build_body_chat_and_responses_shapes() {
        let model = json!({"model":"gpt-x","url":"https://example.test/v1","key":"k","protocol":"chat"});
        let tools = [json!({"name":"add_note","description":"d","parameters":{"type":"object","properties":{}}})];
        let chat = build_body(Protocol::Chat, &model, &[super::super::types::message("user", "hi")], Some(&tools), true, Some(8));
        assert_eq!(chat["messages"][0]["role"], "user");
        assert_eq!(chat["tools"][0]["function"]["name"], "add_note");
        assert_eq!(chat["max_tokens"], 8);
        let resp = build_body(Protocol::Responses, &model, &[super::super::types::message("user", "hi")], Some(&tools), false, Some(8));
        assert_eq!(resp["input"][0]["type"], "message");
        assert_eq!(resp["tools"][0]["name"], "add_note");
        assert_eq!(resp["max_output_tokens"], 8);
        assert_eq!(resp["store"], false);
    }
}
