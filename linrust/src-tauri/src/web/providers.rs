use std::time::{Duration, Instant};

use serde_json::{json, Value};
use url::form_urlencoded::Serializer;

use crate::error::AppError;
use crate::llm::client::Cancel;

const TAVILY_ENDPOINT: &str = "https://api.tavily.com/search";
const BRAVE_ENDPOINT: &str = "https://api.search.brave.com/res/v1/web/search";
const BOCHA_ENDPOINT: &str = "https://api.bochaai.com/v1/web-search";
const ZHIPU_ENDPOINT: &str = "https://open.bigmodel.cn/api/paas/v4/web_search";

fn web_failed(reason: impl Into<String>) -> AppError {
    let r = reason.into();
    AppError::new("WEB_SEARCH_FAILED", format!("联网搜索失败：{r}"))
        .with_param("reason", r)
}

async fn fetch_json(
    url: &str,
    method: &str,
    headers: &[(&str, String)],
    body: Option<String>,
    timeout_ms: u64,
    cancel: &mut Cancel,
) -> Result<Value, AppError> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms.max(1000)))
        .build()
        .map_err(|e| web_failed(format!("HTTP 客户端初始化失败：{e}")))?;
    let mut req = match method {
        "POST" => client.post(url),
        _ => client.get(url),
    };
    req = req.header("Accept", "application/json");
    if method == "POST" {
        req = req.header("Content-Type", "application/json");
    }
    for (k, v) in headers {
        req = req.header(*k, v.as_str());
    }
    if let Some(b) = body {
        req = req.body(b);
    }
    let res = tokio::select! {
        r = req.send() => r.map_err(|e| web_failed(format!("无法连接搜索服务：{e}")))?,
        _ = cancel.wait() => return Err(web_failed("已取消")),
    };
    let status = res.status().as_u16();
    let text = tokio::select! {
        r = res.text() => r.map_err(|e| web_failed(format!("读取响应失败：{e}")))?,
        _ = cancel.wait() => return Err(web_failed("已取消")),
    };
    if !(200..300).contains(&status) {
        return Err(AppError::new(
            "WEB_SEARCH_FAILED",
            format!("联网搜索失败：搜索服务返回 HTTP {status}"),
        )
        .with_param("status", status as i64)
        .with_param("reason", text.chars().take(120).collect::<String>()));
    }
    serde_json::from_str(&text).map_err(|_| {
        AppError::new("WEB_SEARCH_FAILED", "联网搜索失败：搜索服务返回的不是合法 JSON")
            .with_param("reason", text.chars().take(120).collect::<String>())
    })
}

pub fn site_of(raw: &str) -> String {
    url::Url::parse(raw)
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .map(|h| h.strip_prefix("www.").unwrap_or(&h).to_string())
        .unwrap_or_else(|| raw.to_string())
}

fn date_only(v: Option<&str>) -> String {
    v.unwrap_or("").chars().take(10).collect()
}

fn item(title: Option<&str>, url: &str, site: String, date: String, snippet: Option<&str>, content: Option<&str>) -> Value {
    let mut v = json!({
        "title": title.unwrap_or(url),
        "url": url,
        "site": site,
        "date": date,
        "snippet": snippet.unwrap_or("")
    });
    if let Some(c) = content.filter(|s| !s.is_empty()) {
        v["content"] = json!(c);
    }
    v
}

fn query_string(pairs: &[(&str, String)]) -> String {
    let mut ser = Serializer::new(String::new());
    for (k, v) in pairs {
        ser.append_pair(k, v);
    }
    ser.finish()
}

pub async fn search(
    provider: &str,
    query: &str,
    count: i64,
    key: &str,
    endpoint: &str,
    timeout_ms: u64,
    cancel: &mut Cancel,
) -> Result<(Vec<Value>, u64), AppError> {
    let t0 = Instant::now();
    let items = match provider {
        "tavily" => {
            let ep = if endpoint.trim().is_empty() { TAVILY_ENDPOINT } else { endpoint.trim() };
            let body = json!({
                "api_key": key,
                "query": query,
                "max_results": count,
                "search_depth": "basic",
                "include_answer": false
            })
            .to_string();
            let data = fetch_json(ep, "POST", &[], Some(body), timeout_ms, cancel).await?;
            data.get("results")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|r| {
                            let u = r.get("url").and_then(Value::as_str)?;
                            Some(item(
                                Some(r.get("title").and_then(Value::as_str).unwrap_or(u)),
                                u,
                                site_of(u),
                                date_only(r.get("published_date").and_then(Value::as_str)),
                                r.get("content").and_then(Value::as_str),
                                r.get("content").and_then(Value::as_str),
                            ))
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default()
        }
        "brave" => {
            let ep = if endpoint.trim().is_empty() { BRAVE_ENDPOINT } else { endpoint.trim() };
            let qs = query_string(&[("q", query.to_string()), ("count", count.to_string())]);
            let url = format!("{ep}?{qs}");
            let headers = vec![("X-Subscription-Token", key.to_string())];
            let data = fetch_json(&url, "GET", &headers, None, timeout_ms, cancel).await?;
            data.get("web")
                .and_then(|w| w.get("results"))
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|r| {
                            let u = r.get("url").and_then(Value::as_str)?;
                            Some(item(
                                Some(r.get("title").and_then(Value::as_str).unwrap_or(u)),
                                u,
                                site_of(u),
                                date_only(r.get("page_age").and_then(Value::as_str)),
                                r.get("description").and_then(Value::as_str),
                                None,
                            ))
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default()
        }
        "bocha" => {
            let ep = if endpoint.trim().is_empty() { BOCHA_ENDPOINT } else { endpoint.trim() };
            let body = json!({
                "query": query,
                "summary": true,
                "count": count,
                "freshness": "noLimit"
            })
            .to_string();
            let headers = vec![("Authorization", format!("Bearer {key}"))];
            let data = fetch_json(ep, "POST", &headers, Some(body), timeout_ms, cancel).await?;
            data.pointer("/data/webPages/value")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|r| {
                            let u = r.get("url").and_then(Value::as_str)?;
                            Some(item(
                                Some(r.get("name").and_then(Value::as_str).unwrap_or(u)),
                                u,
                                site_of(u),
                                date_only(r.get("dateLastCrawled").and_then(Value::as_str)),
                                r.get("snippet").and_then(Value::as_str),
                                r.get("summary").and_then(Value::as_str),
                            ))
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default()
        }
        "zhipu" => {
            let ep = if endpoint.trim().is_empty() { ZHIPU_ENDPOINT } else { endpoint.trim() };
            let body = json!({
                "search_engine": "search_std",
                "search_query": query,
                "count": count
            })
            .to_string();
            let headers = vec![("Authorization", format!("Bearer {key}"))];
            let data = fetch_json(ep, "POST", &headers, Some(body), timeout_ms, cancel).await?;
            data.get("search_result")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|r| {
                            let u = r.get("link").or_else(|| r.get("url")).and_then(Value::as_str)?;
                            Some(item(
                                Some(r.get("title").and_then(Value::as_str).unwrap_or(u)),
                                u,
                                site_of(u),
                                date_only(r.get("publish_date").and_then(Value::as_str)),
                                r.get("content").and_then(Value::as_str),
                                None,
                            ))
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default()
        }
        _ => {
            return Err(AppError::new("WEB_NOT_CONFIGURED", "联网搜索未配置搜索服务"));
        }
    };
    Ok((items, t0.elapsed().as_millis() as u64))
}

pub fn providers_list() -> Vec<Value> {
    vec![
        json!({ "id": "tavily", "label": "Tavily", "needsKey": true }),
        json!({ "id": "brave", "label": "Brave Search", "needsKey": true }),
        json!({ "id": "bocha", "label": "博查 Bocha", "needsKey": true }),
        json!({ "id": "zhipu", "label": "智谱 Web Search", "needsKey": true }),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn site_of_strips_www() {
        assert_eq!(site_of("https://www.example.com/a"), "example.com");
        assert_eq!(site_of("not-a-url"), "not-a-url");
    }

    #[test]
    fn provider_registry_matches_ui() {
        let p = providers_list();
        assert_eq!(p.len(), 4);
        assert_eq!(p[0]["id"], "tavily");
        assert_eq!(p[2]["id"], "bocha");
        assert_eq!(p[3]["id"], "zhipu");
        assert!(p.iter().all(|x| x["needsKey"] == true));
    }
}
