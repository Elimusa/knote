use serde_json::{json, Value};

use crate::error::AppError;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Protocol {
    Chat,
    Responses,
}

impl Protocol {
    pub fn parse(s: &str) -> Self {
        if s == "responses" {
            Self::Responses
        } else {
            Self::Chat
        }
    }

    pub fn path(self) -> &'static str {
        match self {
            Self::Chat => "/chat/completions",
            Self::Responses => "/responses",
        }
    }
}

#[derive(Clone, Debug)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub args: Value,
}

#[derive(Clone, Debug)]
pub enum LlmEvent {
    Text(String),
    Reasoning(String),
    Tool(ToolCall),
    Done {
        full: String,
        finish_reason: Option<String>,
        reasoning_chars: usize,
    },
    Error {
        code: String,
        message: String,
    },
}

pub fn parse_args(raw: &str, name: &str) -> Result<Value, AppError> {
    let t = raw.trim();
    if t.is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_str(t).map_err(|e| {
        AppError::new(
            "MODEL_BAD_RESPONSE",
            format!("工具 {name} 的参数不是合法 JSON：{e}"),
        )
    })
}

pub fn message(role: &str, content: &str) -> Value {
    json!({ "role": role, "content": content })
}

pub fn assistant_with_tools(content: &str, calls: &[Value]) -> Value {
    json!({ "role": "assistant", "content": content, "toolCalls": calls })
}

pub fn tool_message(call_id: &str, observation: &str) -> Value {
    json!({ "role": "tool", "toolCallId": call_id, "content": observation })
}
