use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use serde_json::{json, Value};

use crate::error::AppError;
use crate::llm::adapters::StreamParser;
use crate::llm::client::{complete_once, stream_once, Cancel};
use crate::llm::types::{message, LlmEvent, Protocol, ToolCall};
use crate::web::{fetch, providers, search, ssrf};

struct MockResponse {
    status: u16,
    content_type: &'static str,
    chunks: Vec<Vec<u8>>,
}

impl MockResponse {
    fn json(status: u16, body: &str) -> Self {
        Self {
            status,
            content_type: "application/json",
            chunks: vec![body.as_bytes().to_vec()],
        }
    }

    fn sse(chunks: Vec<Vec<u8>>) -> Self {
        Self {
            status: 200,
            content_type: "text/event-stream",
            chunks,
        }
    }
}

struct MockServer {
    addr: SocketAddr,
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
    requests: Arc<Mutex<Vec<String>>>,
}

impl MockServer {
    fn start(responses: Vec<MockResponse>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock server");
        listener.set_nonblocking(true).expect("nonblocking");
        let addr = listener.local_addr().unwrap();
        let stop = Arc::new(AtomicBool::new(false));
        let queue = Arc::new(Mutex::new(VecDeque::from(responses)));
        let requests: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));

        let stop2 = stop.clone();
        let req2 = requests.clone();
        let handle = thread::spawn(move || {
            while !stop2.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let _ = stream.set_nonblocking(false);
                        if let Some(resp) = queue.lock().unwrap().pop_front() {
                            serve_one(stream, resp, &req2);
                        }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(2));
                    }
                    Err(_) => break,
                }
            }
        });
        Self {
            addr,
            stop,
            handle: Some(handle),
            requests,
        }
    }

    fn url(&self, path: &str) -> String {
        format!("http://{}{}", self.addr, path)
    }

    fn request(&self, index: usize) -> String {
        self.requests.lock().unwrap()[index].clone()
    }
}

impl Drop for MockServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

fn serve_one(stream: TcpStream, resp: MockResponse, requests: &Arc<Mutex<Vec<String>>>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    });
    let mut head = String::new();
    for _ in 0..64 {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {
                head.push_str(&line);
                if line == "\r\n" || line == "\n" {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    requests.lock().unwrap().push(head.clone());

    let body_len = head
        .lines()
        .find_map(|l| {
            let (k, v) = l.split_once(':')?;
            if k.trim().eq_ignore_ascii_case("content-length") {
                v.trim().parse::<usize>().ok()
            } else {
                None
            }
        })
        .unwrap_or(0);
    if body_len > 0 {
        let mut discard = vec![0u8; body_len];
        let _ = reader.read_exact(&mut discard);
    }

    let total: usize = resp.chunks.iter().map(Vec::len).sum();
    let reason = match resp.status {
        200 => "OK",
        401 => "Unauthorized",
        404 => "Not Found",
        429 => "Too Many Requests",
        503 => "Service Unavailable",
        _ => "OK",
    };
    let header = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        resp.status, reason, resp.content_type, total
    );
    let mut writer = stream;
    if writer.write_all(header.as_bytes()).is_err() {
        return;
    }
    let n = resp.chunks.len();
    for (i, chunk) in resp.chunks.iter().enumerate() {
        if writer.write_all(chunk).is_err() {
            return;
        }
        let _ = writer.flush();
        if i + 1 < n {
            thread::sleep(Duration::from_millis(20));
        }
    }
}

fn chat_model(base: &str) -> Value {
    json!({
        "url": base, "key": "test-key", "model": "mock-model",
        "protocol": "chat", "vision": false
    })
}

fn sse_line(data: &str) -> String {
    format!("data: {data}\n\n")
}

fn sse_named(event: &str, data: &str) -> String {
    format!("event: {event}\ndata: {data}\n\n")
}

fn split_inside_multibyte(body: &str) -> Vec<Vec<u8>> {
    let at = body.find('你').expect("test body must contain 你") + 1;
    let bytes = body.as_bytes();
    vec![bytes[..at].to_vec(), bytes[at..].to_vec()]
}

fn texts(events: &[LlmEvent]) -> String {
    events
        .iter()
        .filter_map(|e| match e {
            LlmEvent::Text(t) => Some(t.as_str()),
            _ => None,
        })
        .collect()
}

fn tools(events: &[LlmEvent]) -> Vec<&ToolCall> {
    events
        .iter()
        .filter_map(|e| match e {
            LlmEvent::Tool(c) => Some(c),
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn sse_stream_over_http_reassembles_multibyte_and_tool_calls() {
    let body = format!(
        "{}{}{}{}{}",
        sse_line(r#"{"choices":[{"delta":{"content":"你好"}}]}"#),
        sse_line(r#"{"choices":[{"delta":{"reasoning_content":"让我想想"}}]}"#),
        sse_line(
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"add_","arguments":"{\"ti"}}]}}]}"#
        ),
        sse_line(
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"note","arguments":"tle\":\"买牛奶\"}"}}]},"finish_reason":"tool_calls"}]}"#
        ),
        sse_line("[DONE]"),
    );
    let server = MockServer::start(vec![MockResponse::sse(split_inside_multibyte(&body))]);
    let model = chat_model(&server.url("/v1"));
    let mut cancel = Cancel::none();
    let mut events: Vec<LlmEvent> = Vec::new();
    stream_once(
        &model,
        &[message("user", "记一下")],
        None,
        8_000,
        &mut cancel,
        &mut |e| events.push(e),
    )
    .await;

    assert_eq!(texts(&events), "你好", "中文多字节跨 chunk 不得断裂或重复");
    assert!(events
        .iter()
        .any(|e| matches!(e, LlmEvent::Reasoning(r) if r == "让我想想")));
    let calls = tools(&events);
    assert_eq!(calls.len(), 1, "finish_reason 必须冲刷出累积的工具调用");
    assert_eq!(calls[0].id, "call_1");
    assert_eq!(calls[0].name, "add_note", "分片的 name 必须拼接");
    assert_eq!(calls[0].args["title"], "买牛奶", "分片的 arguments 必须拼接成合法 JSON");
    assert!(events.iter().any(|e| matches!(e, LlmEvent::Done { .. })), "必须有且仅以 Done 收尾");
    assert_eq!(
        events
            .iter()
            .filter(|e| matches!(e, LlmEvent::Done { .. }))
            .count(),
        1,
        "[DONE] 后的 flush 不得重复发 Done"
    );

    let req = server.request(0);
    assert!(req.contains("POST /v1/chat/completions"), "端点拼接错误: {req}");
    assert!(req.to_lowercase().contains("authorization: bearer test-key"), "缺少鉴权头: {req}");
}

#[tokio::test]
async fn responses_event_name_only_stream_is_understood() {
    let body = format!(
        "{}{}{}{}{}{}",
        sse_named(
            "response.output_item.added",
            r#"{"item_id":"item_1","item":{"type":"function_call","name":"web_search","call_id":"call_9"}}"#
        ),
        sse_named("response.output_text.delta", r#"{"delta":"天气不错"}"#),
        sse_named(
            "response.function_call_arguments.delta",
            r#"{"item_id":"item_1","delta":"{\"query\":\""}"#
        ),
        sse_named(
            "response.function_call_arguments.done",
            r#"{"item_id":"item_1","arguments":"{\"query\":\"北京天气\"}"}"#
        ),
        sse_named("response.completed", r#"{"response":{"usage":null}}"#),
        sse_line("[DONE]"),
    );
    let bytes = body.as_bytes();
    let at = bytes.len() / 2;
    let server = MockServer::start(vec![MockResponse::sse(vec![
        bytes[..at].to_vec(),
        bytes[at..].to_vec(),
    ])]);
    let mut model = chat_model(&server.url(""));
    model["protocol"] = json!("responses");
    let mut cancel = Cancel::none();
    let mut events: Vec<LlmEvent> = Vec::new();
    stream_once(
        &model,
        &[message("user", "天气")],
        None,
        8_000,
        &mut cancel,
        &mut |e| events.push(e),
    )
    .await;

    assert_eq!(texts(&events), "天气不错");
    let calls = tools(&events);
    assert_eq!(calls.len(), 1, "event: 行应回填 type，否则整个流会被忽略");
    assert_eq!(calls[0].name, "web_search");
    assert_eq!(calls[0].id, "call_9");
    assert_eq!(calls[0].args["query"], "北京天气");
    assert!(events.iter().any(|e| matches!(e, LlmEvent::Done { .. })));
    assert!(server.request(0).contains("POST /responses"));
}

#[tokio::test]
async fn complete_once_parses_json_and_maps_http_errors() {
    let server = MockServer::start(vec![
        MockResponse::json(
            200,
            r#"{"choices":[{"message":{"content":"pong"},"finish_reason":"stop"}]}"#,
        ),
        MockResponse::json(401, r#"{"error":{"message":"bad key"}}"#),
        MockResponse::json(404, r#"{"error":{"message":"no such model"}}"#),
        MockResponse::json(429, r#"{"error":{"message":"slow down"}}"#),
    ]);
    let model = chat_model(&server.url("/v1"));
    let msgs = [message("user", "ping")];

    let mut c1 = Cancel::none();
    let (text, calls) = complete_once(&model, &msgs, 8_000, Some(8), &mut c1)
        .await
        .expect("200 response should parse");
    assert_eq!(text, "pong");
    assert!(calls.is_empty());

    let expected = [
        "MEGALITH_MODEL_AUTH_FAILED",
        "MEGALITH_MODEL_NOT_FOUND",
        "MEGALITH_MODEL_RATE_LIMITED",
    ];
    for (i, code) in expected.iter().enumerate() {
        let mut cancel = Cancel::none();
        let e: AppError = complete_once(&model, &msgs, 8_000, Some(8), &mut cancel)
            .await
            .expect_err("non-2xx must be an AppError");
        assert_eq!(e.code(), *code, "第 {} 个错误响应映射错误", i + 2);
        assert!(e.message().contains("bad key") || e.message().contains("no such model") || e.message().contains("slow down"));
    }
}

#[test]
fn adapters_accept_the_same_payloads_when_parsed_directly() {
    let mut p = StreamParser::new(Protocol::Chat);
    let data = json!({
        "choices": [{
            "delta": { "tool_calls": [{
                "index": 0,
                "id": "call_1",
                "function": { "name": "add_note", "arguments": "{\"title\":\"买牛奶\"}" }
            }] },
            "finish_reason": "tool_calls"
        }]
    });
    let out = p.push(&data);
    let calls = tools(&out);
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].args["title"], "买牛奶");
}

fn bocha_body() -> &'static str {
    r#"{"code":200,"data":{"webPages":{"value":[
        {"name":"示例","url":"https://www.example.com/a","snippet":"结果摘要","summary":"正文摘要","dateLastCrawled":"2026-11-06T10:00:00Z"},
        {"url":"https://b.test/page"}
    ]}}}"#
}

#[tokio::test]
async fn bocha_search_over_http_normalizes_results() {
    let server = MockServer::start(vec![
        MockResponse::json(200, bocha_body()),
        MockResponse::json(200, bocha_body()),
    ]);
    let endpoint = server.url("/v1/web-search");
    let mut cancel = Cancel::none();

    let (items, ms) = providers::search("bocha", "天气 北京", 5, "sk-test", &endpoint, 8_000, &mut cancel)
        .await
        .expect("bocha search should succeed");
    assert_eq!(items.len(), 2);
    assert_eq!(items[0]["title"], "示例");
    assert_eq!(items[0]["site"], "example.com", "site 应去掉 www.");
    assert_eq!(items[0]["date"], "2026-11-06");
    assert_eq!(items[0]["snippet"], "结果摘要");
    assert_eq!(items[0]["content"], "正文摘要");
    assert_eq!(items[1]["title"], "https://b.test/page", "缺标题回落 URL");
    assert!(ms < 8_000);

    let req = server.request(0);
    assert!(req.contains("POST /v1/web-search"), "博查端点拼接错误: {req}");
    assert!(req.contains("authorization: Bearer sk-test"), "Key 必须走 Bearer 头: {req}");
    let cl: usize = req
        .lines()
        .find_map(|l| l.strip_prefix("content-length: ").map(|v| v.trim().parse().unwrap_or(0)))
        .unwrap_or(0);
    assert!(cl > 0, "请求体（含查询词）必须随 POST 发送: {req}");

    let entry = search::WebEntry {
        provider: "bocha".into(),
        key: "sk-test".into(),
        endpoint,
        enabled: true,
    };
    let mut cancel2 = Cancel::none();
    let (test_ms, count) = search::test_web_search(Some(&entry), &mut cancel2)
        .await
        .expect("web:test should succeed");
    assert_eq!(count, 2);
    assert!(test_ms < 8_000);

    let url = server.url("/page");
    assert!(ssrf::check_url_safety(&url).is_some());
    let mut cancel3 = Cancel::none();
    let e = fetch::fetch_url(&url, 1000, &mut cancel3)
        .await
        .expect_err("本机地址必须被 WEB_BLOCKED 拒绝");
    assert_eq!(e.code(), "MEGALITH_WEB_BLOCKED");
}
