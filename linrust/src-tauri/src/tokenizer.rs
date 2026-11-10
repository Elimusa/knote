use std::sync::{OnceLock, RwLock};

use jieba_rs::Jieba;

static JIEBA: OnceLock<RwLock<Jieba>> = OnceLock::new();

fn jieba() -> &'static RwLock<Jieba> {
    JIEBA.get_or_init(|| RwLock::new(Jieba::new()))
}

pub fn set_custom_words(words: &[String]) {
    let mut j = Jieba::new();
    for w in words {
        let t = w.trim();
        if !t.is_empty() {
            j.add_word(t, Some(1_000_000), Some("user"));
        }
    }
    let lock = jieba();
    match lock.write() {
        Ok(mut guard) => *guard = j,
        Err(poisoned) => *poisoned.into_inner() = j,
    }
}

fn keep(tok: &str) -> bool {
    let t = tok.trim();
    !t.is_empty() && t.chars().any(|c| c.is_alphanumeric()) && !t.contains('"')
}

pub fn segment_for_index(text: &str) -> String {
    let guard = match jieba().read() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    guard
        .cut_for_search(text, true)
        .into_iter()
        .map(|s| s.trim())
        .filter(|s| keep(s))
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn segment_for_query(text: &str) -> Vec<String> {
    let guard = match jieba().read() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    guard
        .cut(text, true)
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| keep(s))
        .collect()
}
