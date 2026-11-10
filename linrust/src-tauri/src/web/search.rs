use serde_json::{json, Value};

use crate::error::AppError;
use crate::llm::client::Cancel;

use super::providers;

const DEFAULT_COUNT: i64 = 5;
const MAX_COUNT: i64 = 10;
pub const WEB_TIMEOUT_MS: u64 = 15_000;
const OBS_CONTENT_MAX: usize = 300;
const OBS_MAX_ITEMS: usize = 10;

#[derive(Clone, Debug)]
pub struct WebEntry {
    pub provider: String,
    pub key: String,
    pub endpoint: String,
    pub enabled: bool,
}

pub fn current_entry(web: &Value) -> Option<WebEntry> {
    let current = web.get("currentId").and_then(Value::as_i64)?;
    let items = web.get("items").and_then(Value::as_array)?;
    let e = items
        .iter()
        .find(|e| e.get("id").and_then(Value::as_i64) == Some(current))?;
    Some(WebEntry {
        provider: e.get("provider").and_then(Value::as_str).unwrap_or("tavily").to_string(),
        key: e.get("key").and_then(Value::as_str).unwrap_or("").to_string(),
        endpoint: e.get("endpoint").and_then(Value::as_str).unwrap_or("").to_string(),
        enabled: e.get("enabled").and_then(Value::as_bool).unwrap_or(false),
    })
}

pub fn web_enabled(web: &Value) -> bool {
    let Some(e) = current_entry(web) else { return false };
    e.enabled && !e.key.is_empty()
}

pub fn provider_label(id: &str) -> &'static str {
    match id {
        "brave" => "Brave Search",
        "bocha" => "Bocha",
        "zhipu" => "Zhipu Web Search",
        _ => "Tavily",
    }
}

fn configured(entry: Option<&WebEntry>) -> Result<&WebEntry, AppError> {
    match entry {
        Some(e) if web_enabled_for(e) => Ok(e),
        _ => Err(AppError::new("WEB_NOT_CONFIGURED", "联网搜索未配置搜索服务")),
    }
}

fn web_enabled_for(e: &WebEntry) -> bool {
    e.enabled && !e.key.is_empty()
}

pub struct WebOutcome {
    pub items: Vec<Value>,
    pub ms: u64,
    pub provider: String,
}

pub async fn run_web_search(
    entry: Option<&WebEntry>,
    query: &str,
    count: i64,
    cancel: &mut Cancel,
) -> Result<WebOutcome, AppError> {
    let e = configured(entry)?;
    let n = if count <= 0 { DEFAULT_COUNT } else { count.min(MAX_COUNT) };
    let (items, _ms) = providers::search(
        &e.provider,
        query,
        n,
        &e.key,
        &e.endpoint,
        WEB_TIMEOUT_MS,
        cancel,
    )
    .await?;
    Ok(WebOutcome {
        items,
        ms: _ms,
        provider: provider_label(&e.provider).to_string(),
    })
}

pub async fn test_web_search(entry: Option<&WebEntry>, cancel: &mut Cancel) -> Result<(u64, usize), AppError> {
    let e = configured(entry)?;
    let t0 = std::time::Instant::now();
    let (items, _ms) = providers::search(
        &e.provider,
        "test",
        1,
        &e.key,
        &e.endpoint,
        WEB_TIMEOUT_MS,
        cancel,
    )
    .await?;
    Ok((t0.elapsed().as_millis() as u64, items.len()))
}

pub fn clip(s: &str, n: usize) -> String {
    let t: String = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars: Vec<char> = t.chars().collect();
    if chars.len() > n {
        format!("{}…", chars[..n].iter().collect::<String>())
    } else {
        t
    }
}

pub fn format_search_observation(query: &str, out: &WebOutcome) -> String {
    if out.items.is_empty() {
        return format!(
            "[web_search] query: {query} · 0 results (nothing found; tell the user honestly, do not invent content)"
        );
    }
    let mut lines = Vec::new();
    for (i, it) in out.items.iter().take(OBS_MAX_ITEMS).enumerate() {
        let title = clip(it.get("title").and_then(Value::as_str).unwrap_or(""), 80);
        let site = it.get("site").and_then(Value::as_str).unwrap_or("");
        let date = it.get("date").and_then(Value::as_str).unwrap_or("");
        let url = it.get("url").and_then(Value::as_str).unwrap_or("");
        let head = if date.is_empty() {
            format!("{}. {title} — {site}", i + 1)
        } else {
            format!("{}. {title} — {site} — {date}", i + 1)
        };
        let body = clip(
            it.get("content")
                .and_then(Value::as_str)
                .unwrap_or_else(|| it.get("snippet").and_then(Value::as_str).unwrap_or("")),
            OBS_CONTENT_MAX,
        );
        lines.push(if body.is_empty() {
            format!("{head}\n   url: {url}")
        } else {
            format!("{head}\n   {body}\n   url: {url}")
        });
    }
    let more = if out.items.len() > OBS_MAX_ITEMS {
        format!("\n({} more results not listed)", out.items.len() - OBS_MAX_ITEMS)
    } else {
        String::new()
    };
    format!(
        "[web_search] query: {query} · {} results · provider {} · {}ms\n{}{}\n(To read a page in full, call fetch_url on one of the urls above. Never invent content not present in these results.)",
        out.items.len(), out.provider, out.ms, lines.join("\n"), more
    )
}

pub fn format_search_failure_observation(query: &str, code: &str, reason: &str) -> String {
    format!(
        "[web_search] query: {query} · failed {code}: {reason}\n(Do not retry this tool. Tell the user honestly that web search is temporarily unavailable, and suggest checking System Settings.)"
    )
}

pub fn web_result(query: &str, out: &WebOutcome, at: i64) -> Value {
    json!({
        "query": query,
        "provider": out.provider,
        "at": at,
        "sources": out.items
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enabled_requires_current_active_entry_with_key() {
        let web = json!({
            "items": [
                {"id": 1, "provider": "tavily", "key": "k", "endpoint": "", "enabled": true}
            ],
            "currentId": 1,
            "confirmBeforeWeb": false,
            "maxRounds": 3
        });
        assert!(web_enabled(&web));
        let no_key = json!({ "items": [{"id": 1, "provider": "tavily", "key": "", "endpoint": "", "enabled": true}], "currentId": 1 });
        assert!(!web_enabled(&no_key));
        let disabled = json!({ "items": [{"id": 1, "provider": "tavily", "key": "k", "endpoint": "", "enabled": false}], "currentId": 1 });
        assert!(!web_enabled(&disabled));
        let bocha = json!({ "items": [{"id": 2, "provider": "bocha", "key": "sk-x", "endpoint": "", "enabled": true}], "currentId": 2 });
        assert!(web_enabled(&bocha));
    }

    #[test]
    fn observation_is_bounded_and_honest() {
        let out = WebOutcome {
            items: vec![json!({"title":"标题","url":"https://a.test","site":"a.test","date":"","snippet":"摘要"})],
            ms: 12,
            provider: "Tavily".to_string(),
        };
        let s = format_search_observation("天气", &out);
        assert!(s.contains("1 results"));
        assert!(s.contains("Never invent content"));
        let empty = WebOutcome { items: vec![], ms: 1, provider: "Tavily".to_string() };
        assert!(format_search_observation("x", &empty).contains("0 results"));
    }
}
