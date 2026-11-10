use serde_json::Value;

use super::client::{complete_once, Cancel};
use super::types::message;

const MAX_TERMS: usize = 6;
const MAX_TERM_LEN: usize = 20;
const EXPAND_TIMEOUT_MS: u64 = 15_000;
const EXPAND_MAX_TOKENS: i64 = 1200;

const PROMPT: &str = "你是本地笔记检索的同义词扩展器。给定查询词，返回至多 6 个用于全文检索的等价或相关中文词，必须包含原词本身。只输出 JSON 字符串数组，不要任何解释、不要 markdown 代码块。\n查询：%s";

fn parse_terms(text: &str) -> Vec<String> {
    let t = text.trim();
    let stripped = t
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    let Some(start) = stripped.find('[') else { return Vec::new() };
    let end = stripped.rfind(']').unwrap_or(0);
    if end <= start {
        return Vec::new();
    }
    let Ok(v) = serde_json::from_str::<Value>(&stripped[start..=end]) else {
        return Vec::new();
    };
    v.as_array()
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= MAX_TERM_LEN)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

pub async fn expand_query(query: &str, model: Option<&Value>) -> Vec<String> {
    let q = query.trim();
    if q.is_empty() {
        return Vec::new();
    }
    let Some(m) = model else { return vec![q.to_string()] };
    let prompt = PROMPT.replace("%s", q);
    let mut cancel = Cancel::none();
    let res = complete_once(
        m,
        &[message("user", &prompt)],
        EXPAND_TIMEOUT_MS,
        Some(EXPAND_MAX_TOKENS),
        &mut cancel,
    )
    .await;
    let (text, _tools) = match res {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(error = %e, "query expansion failed, fall back to literal search");
            return vec![q.to_string()];
        }
    };
    let terms = parse_terms(&text);
    if terms.is_empty() {
        tracing::warn!(text = %text.chars().take(120).collect::<String>(), "query expansion produced no terms");
        return vec![q.to_string()];
    }
    let mut out: Vec<String> = Vec::new();
    for term in std::iter::once(q.to_string()).chain(terms) {
        if !out.contains(&term) {
            out.push(term);
        }
        if out.len() >= MAX_TERMS {
            break;
        }
    }
    tracing::info!(query = q, terms = ?out, "query expansion ok");
    out
}

pub fn did_expand(terms: &[String], query: &str) -> bool {
    terms.len() > 1 || (terms.len() == 1 && terms[0] != query.trim())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_fenced_and_noisy_output() {
        let terms = parse_terms("```json\n[\"会议\", \"开会\", \"议程\"]\n```");
        assert_eq!(terms, vec!["会议", "开会", "议程"]);
        assert!(parse_terms("抱歉我不会").is_empty());
        assert!(parse_terms("前缀 [\"笔记\"] 后缀").len() == 1);
    }

    #[test]
    fn did_expand_detects_real_expansion() {
        assert!(!did_expand(&["天气".to_string()], "天气"));
        assert!(did_expand(&["天气".to_string(), "气温".to_string()], "天气"));
    }
}
