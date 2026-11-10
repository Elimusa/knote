use std::path::Path;

use rusqlite::{params, Connection};
use serde_json::{json, Value};

use crate::error::AppError;
use crate::files::{self, Paths};
use crate::tokenizer;

pub const INDEX_SCHEMA_VERSION: i64 = 6;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS idx_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
  title, body,
  kind UNINDEXED,
  ref_id UNINDEXED,
  raw_title UNINDEXED,
  raw_body UNINDEXED,
  tokenize = 'unicode61'
);

CREATE TABLE IF NOT EXISTS docs_vec (
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  embedding BLOB NOT NULL,
  model_ver TEXT NOT NULL,
  PRIMARY KEY(kind, ref_id)
);
";

pub fn open_index_in_memory() -> Result<Connection, AppError> {
    let conn = Connection::open_in_memory()
        .map_err(|e| AppError::new("INDEX_OPEN_FAILED", format!("memory index failed: {e}")))?;
    conn.execute_batch(SCHEMA)?;
    Ok(conn)
}

pub fn open_index(path: &Path) -> Result<Connection, AppError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            AppError::new("INDEX_OPEN_FAILED", format!("create .index dir failed: {e}"))
        })?;
    }
    let conn = Connection::open(path)
        .map_err(|e| AppError::new("INDEX_OPEN_FAILED", format!("open index failed: {e}")))?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.execute_batch(SCHEMA)?;
    Ok(conn)
}

fn meta_get(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row("SELECT value FROM idx_meta WHERE key = ?1", [key], |r| {
        r.get::<_, String>(0)
    })
    .ok()
}

fn meta_set(conn: &Connection, key: &str, value: &str) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO idx_meta (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn load_custom_words(paths: &Paths) -> Vec<String> {
    files::read_json(&paths.search_dict())
        .ok()
        .flatten()
        .and_then(|v| v.get("words").cloned())
        .and_then(|v| v.as_array().cloned())
        .map(|list| {
            let mut out: Vec<String> = Vec::new();
            for w in list {
                let t: String = w.as_str().unwrap_or("").trim().chars().take(20).collect();
                if !t.is_empty() && !out.contains(&t) {
                    out.push(t);
                }
            }
            out
        })
        .unwrap_or_default()
}

fn custom_fingerprint(paths: &Paths) -> String {
    load_custom_words(paths).join("\u{1f}")
}

pub fn source_count(paths: &Paths) -> i64 {
    let n = files::list_files(&paths.notes_dir(), ".md").len()
        + files::list_files(&paths.essays_dir(), ".md").len()
        + files::list_files(&paths.conversations_dir(), ".json").len()
        + files::list_files(&paths.attachments_dir(), "").len();
    let sch = files::read_json(&paths.schedule())
        .ok()
        .flatten()
        .and_then(|v| v.get("items").and_then(Value::as_array).map(Vec::len))
        .unwrap_or(0);
    (n + sch) as i64
}

pub fn set_source_count(conn: &Connection, paths: &Paths) -> Result<(), AppError> {
    meta_set(conn, "sourceCount", &source_count(paths).to_string())
}

pub fn rebuild_if_needed(conn: &Connection, paths: &Paths) -> Result<(), AppError> {
    let schema = meta_get(conn, "indexSchema")
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(0);
    let count = meta_get(conn, "sourceCount")
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(-1);
    let dict = meta_get(conn, "searchDict").unwrap_or_default();
    let actual = source_count(paths);
    let actual_dict = custom_fingerprint(paths);
    if schema == INDEX_SCHEMA_VERSION && count == actual && dict == actual_dict {
        sem_reembed_if_stale(paths);
        return Ok(());
    }
    tracing::info!(schema, count, actual, dict_changed = (dict != actual_dict), "index rebuild");
    rebuild(conn, paths)?;
    Ok(())
}

use std::sync::atomic::{AtomicBool, Ordering};

static SEM_BUILDING: AtomicBool = AtomicBool::new(false);

pub fn sem_building() -> bool {
    SEM_BUILDING.load(Ordering::SeqCst)
}

fn sem_model_ver(conn: &Connection) -> Option<String> {
    meta_get(conn, "semModelVer")
}

pub fn sem_reembed_if_stale(paths: &Paths) {
    if !crate::sem::available() {
        return;
    }
    let conn = match open_index(&paths.index_db()) {
        Ok(c) => c,
        Err(e) => {
            tracing::warn!(error = %e, "sem reembed: open index failed");
            return;
        }
    };
    if sem_model_ver(&conn).as_deref() == Some(crate::sem::SEM_MODEL_VER) {
        return;
    }
    spawn_sem_build(paths.clone());
}

fn spawn_sem_build(paths: Paths) {
    if SEM_BUILDING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || loop {
        let result = sem_build_dirty(&paths);
        match result {
            Ok(n) if n > 0 => tracing::info!(n, "semantic vectors built"),
            Ok(_) => {}
            Err(e) => tracing::warn!(error = %e, "semantic vector build failed"),
        }
        SEM_BUILDING.store(false, Ordering::SeqCst);
        if sem_dirty_count(&paths) == 0 {
            return;
        }
        if SEM_BUILDING.swap(true, Ordering::SeqCst) {
            return;
        }
    });
}

fn sem_dirty_count(paths: &Paths) -> usize {
    let conn = match open_index(&paths.index_db()) {
        Ok(c) => c,
        Err(_) => return 0,
    };
    conn.query_row(
        "SELECT COUNT(*) FROM docs_fts f LEFT JOIN docs_vec v
         ON v.kind = f.kind AND v.ref_id = f.ref_id AND v.model_ver = ?1
         WHERE v.ref_id IS NULL",
        params![crate::sem::SEM_MODEL_VER],
        |r| r.get::<_, i64>(0),
    )
    .unwrap_or(0) as usize
}

fn sem_build_dirty(paths: &Paths) -> Result<usize, AppError> {
    let conn = open_index(&paths.index_db())?;
    let tx = conn.unchecked_transaction()?;
    let rows: Vec<(String, i64, String, String)> = {
        let mut stmt = tx.prepare(
            "SELECT f.kind, f.ref_id, f.raw_title, f.raw_body FROM docs_fts f
             LEFT JOIN docs_vec v ON v.kind = f.kind AND v.ref_id = f.ref_id AND v.model_ver = ?1
             WHERE v.ref_id IS NULL",
        )?;
        let rows = stmt
            .query_map(params![crate::sem::SEM_MODEL_VER], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let total = rows.len();
    let mut n = 0usize;
    for (kind, ref_id, title, body) in rows {
        match crate::sem::embed_doc(&title, &body) {
            Ok(v) => {
                tx.execute(
                    "INSERT INTO docs_vec (kind, ref_id, embedding, model_ver)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(kind, ref_id) DO UPDATE SET
                       embedding = excluded.embedding, model_ver = excluded.model_ver",
                    params![kind, ref_id, f32_to_blob(&v), crate::sem::SEM_MODEL_VER],
                )?;
                n += 1;
            }
            Err(e) => {
                tracing::warn!(kind = %kind, id = ref_id, error = %e, "skip embed");
            }
        }
    }
    if n == total {
        meta_set(&tx, "semModelVer", crate::sem::SEM_MODEL_VER)?;
        let count: i64 = tx.query_row("SELECT COUNT(*) FROM docs_vec", [], |r| r.get(0))?;
        meta_set(&tx, "semVecCount", &count.to_string())?;
    }
    tx.commit()?;
    Ok(n)
}

fn f32_to_blob(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|x| x.to_le_bytes()).collect()
}

fn blob_to_f32(blob: &[u8]) -> Vec<f32> {
    blob.chunks_exact(4)
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

pub fn search_vec(
    conn: &Connection,
    qvec: &[f32],
    k: usize,
) -> Result<Vec<(String, i64, f32)>, AppError> {
    let mut stmt = conn.prepare("SELECT kind, ref_id, embedding FROM docs_vec")?;
    let rows: Vec<(String, i64, Vec<u8>)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    let mut out: Vec<(String, i64, f32)> = Vec::with_capacity(rows.len());
    for (kind, id, blob) in rows {
        if blob.len() != qvec.len() * 4 {
            continue;
        }
        let v = blob_to_f32(&blob);
        out.push((kind, id, crate::sem::cosine(qvec, &v)));
    }
    out.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    out.truncate(k);
    Ok(out)
}

pub const SEM_VEC_MIN: f32 = 0.35;

pub fn vec_hits_to_values(
    conn: &Connection,
    hits: &[(String, i64, f32)],
    min_score: f32,
) -> Result<Vec<Value>, AppError> {
    let mut out = Vec::new();
    for (kind, id, score) in hits {
        if *score < min_score {
            continue;
        }
        let row: Option<(String, String)> = conn
            .query_row(
                "SELECT raw_title, raw_body FROM docs_fts WHERE kind = ?1 AND ref_id = ?2",
                params![kind, id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok();
        let (title, body) = row.unwrap_or_default();
        out.push(json!({
            "kind": kind,
            "id": id,
            "title": title,
            "snippet": make_snippet(&body, &[]),
            "_vec": score,
        }));
    }
    Ok(out)
}

pub fn rrf_merge(fts_hits: Vec<Value>, mut vec_hits: Vec<Value>, vec_n: usize) -> (Vec<Value>, bool) {
    const K: f64 = 60.0;
    let key = |v: &Value| {
        format!(
            "{}:{}",
            v.get("kind").and_then(Value::as_str).unwrap_or(""),
            v.get("id").and_then(Value::as_i64).unwrap_or(0)
        )
    };
    let mut scores: std::collections::BTreeMap<String, f64> = std::collections::BTreeMap::new();
    let mut rows: std::collections::BTreeMap<String, Value> = std::collections::BTreeMap::new();

    for (rank, h) in fts_hits.iter().enumerate() {
        let k = key(h);
        *scores.entry(k.clone()).or_insert(0.0) += 1.0 / (K + rank as f64);
        rows.insert(k, h.clone());
    }
    vec_hits.truncate(vec_n);
    let mut semantic_used = false;
    for (rank, h) in vec_hits.iter().enumerate() {
        semantic_used = true;
        let k = key(h);
        *scores.entry(k.clone()).or_insert(0.0) += 1.0 / (K + rank as f64);
        rows.entry(k).or_insert_with(|| h.clone());
    }
    let mut merged: Vec<(String, f64)> = scores.into_iter().collect();
    merged.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let hits = merged
        .into_iter()
        .filter_map(|(k, _)| rows.remove(&k))
        .collect();
    (hits, semantic_used)
}

#[cfg(test)]
mod rrf_tests {
    use super::*;

    fn hit(kind: &str, id: i64) -> Value {
        json!({ "kind": kind, "id": id, "title": "", "snippet": "" })
    }

    #[test]
    fn rrf_prefers_both_sources() {
        let fts = vec![hit("notes", 1), hit("notes", 2)];
        let vec = vec![hit("notes", 2), hit("notes", 3)];
        let (merged, semantic) = rrf_merge(fts, vec, 50);
        assert!(semantic);
        assert_eq!(merged[0]["kind"], "notes");
        assert_eq!(merged[0]["id"], 2);
        assert_eq!(merged.len(), 3);
    }

    #[test]
    fn rrf_fts_only_when_vec_empty() {
        let fts = vec![hit("essays", 7)];
        let (merged, semantic) = rrf_merge(fts, vec![], 50);
        assert!(!semantic);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0]["id"], 7);
    }

    #[test]
    fn rrf_vec_n_limits_influence() {
        let fts: Vec<Value> = (100..140).map(|i| hit("notes", i)).collect();
        let vec: Vec<Value> = (200..240).map(|i| hit("notes", i)).collect();
        let (merged, _) = rrf_merge(fts, vec, 5);
        let ids: Vec<i64> = merged.iter().filter_map(|v| v["id"].as_i64()).collect();
        assert!(ids.contains(&204));
        assert!(!ids.contains(&205));
    }

    #[test]
    fn blob_roundtrip() {
        let v = vec![1.5f32, -0.25, 3.75];
        assert_eq!(blob_to_f32(&f32_to_blob(&v)), v);
        assert_eq!(f32_to_blob(&v).len(), 12);
    }

    #[test]
    fn rebuild_heals_stale_fts_shape() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE VIRTUAL TABLE docs_fts USING fts5(title, body, tokenize='unicode61');
             CREATE TABLE idx_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        )
        .unwrap();
        meta_set(&conn, "indexSchema", "4").unwrap();

        let dir = std::env::temp_dir().join(format!("knote-db-heal-{}", files::now_ms()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let paths = files::Paths::of(&dir);

        rebuild(&conn, &paths).expect("rebuild 应删掉旧表并按当前 SCHEMA 重建");
        conn.execute("DELETE FROM docs_fts WHERE kind = 'notes' AND ref_id = 1", [])
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}

pub fn rebuild(conn: &Connection, paths: &Paths) -> Result<usize, AppError> {
    tokenizer::set_custom_words(&load_custom_words(paths));
    conn.execute_batch("DROP TABLE IF EXISTS docs_fts;")?;
    let stale = meta_get(conn, "indexSchema").and_then(|s| s.parse::<i64>().ok()) != Some(INDEX_SCHEMA_VERSION);
    if stale {
        conn.execute_batch("DROP TABLE IF EXISTS docs_vec;")?;
    }
    conn.execute_batch(SCHEMA)?;
    let tx = conn.unchecked_transaction()?;
    let mut n: usize = 0;
    let mut rowid: i64 = 1;

    if let Some(v) = files::read_json(&paths.schedule()).ok().flatten() {
        if let Some(items) = v.get("items").and_then(Value::as_array) {
            for row in items {
                let Some(id) = row.get("id").and_then(Value::as_i64) else {
                    continue;
                };
                let title = row.get("title").and_then(Value::as_str).unwrap_or("").to_string();
                let body = format!(
                    "{} {} {}",
                    row.get("day").and_then(Value::as_str).unwrap_or(""),
                    row.get("time").and_then(Value::as_str).unwrap_or(""),
                    row.get("detail").and_then(Value::as_str).unwrap_or("")
                );
                insert_doc(&tx, rowid, "schedule", id, &title, &body)?;
                rowid += 1;
                n += 1;
            }
        }
    }

    for (kind, dir) in [("notes", paths.notes_dir()), ("essays", paths.essays_dir())] {
        for (name, path) in files::list_files(&dir, ".md") {
            let text = match files::read_text(&path) {
                Ok(t) => t,
                Err(e) => {
                    tracing::warn!(file = %name, error = %e, "skip unreadable md");
                    continue;
                }
            };
            let doc = match files::decode_md(&text) {
                Ok(d) => d,
                Err(e) => {
                    tracing::warn!(file = %name, error = %e, "skip undecodable md");
                    continue;
                }
            };
            insert_doc(&tx, rowid, kind, doc.id, &doc.title, &doc.body)?;
            rowid += 1;
            n += 1;
        }
    }

    meta_set(&tx, "indexSchema", &INDEX_SCHEMA_VERSION.to_string())?;
    meta_set(&tx, "sourceCount", &source_count(paths).to_string())?;
    meta_set(&tx, "searchDict", &custom_fingerprint(paths))?;
    meta_set(&tx, "lastIndexedAt", &files::now_ms().to_string())?;
    tx.commit()?;
    if crate::sem::available() {
        spawn_sem_build(paths.clone());
    }
    Ok(n)
}

fn insert_doc(
    conn: &Connection,
    rowid: i64,
    kind: &str,
    ref_id: i64,
    title: &str,
    body: &str,
) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO docs_fts(rowid, title, body, kind, ref_id, raw_title, raw_body)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            rowid,
            tokenizer::segment_for_index(title),
            tokenizer::segment_for_index(body),
            kind,
            ref_id,
            title,
            body
        ],
    )?;
    Ok(())
}

pub fn upsert_doc(
    conn: &Connection,
    paths: &Paths,
    kind: &str,
    ref_id: i64,
    title: &str,
    body: &str,
) -> Result<(), AppError> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "DELETE FROM docs_fts WHERE kind = ?1 AND ref_id = ?2",
        params![kind, ref_id],
    )?;
    let rowid: i64 = tx.query_row(
        "SELECT COALESCE(MAX(rowid), 0) + 1 FROM docs_fts",
        [],
        |r| r.get(0),
    )?;
    insert_doc(&tx, rowid, kind, ref_id, title, &body)?;
    if crate::sem::available() {
        tx.execute(
            "DELETE FROM docs_vec WHERE kind = ?1 AND ref_id = ?2",
            params![kind, ref_id],
        )?;
    }
    tx.commit()?;
    if crate::sem::available() {
        spawn_sem_build(paths.clone());
    }
    Ok(())
}

pub fn remove_doc(conn: &Connection, kind: &str, ref_id: i64) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM docs_fts WHERE kind = ?1 AND ref_id = ?2",
        params![kind, ref_id],
    )?;
    conn.execute(
        "DELETE FROM docs_vec WHERE kind = ?1 AND ref_id = ?2",
        params![kind, ref_id],
    )?;
    Ok(())
}

const W_WHOLE: i32 = 10;
const W_CUSTOM: i32 = 8;
const W_PART: i32 = 6;
const W_AI: i32 = 5;
const W_WORD: i32 = 4;
const W_BIGRAM: i32 = 3;
const DISPLAY_FLOOR: i32 = W_WORD;
const MAX_TERMS: usize = 48;

type TermAcc = std::collections::BTreeMap<String, i32>;

fn term_put(acc: &mut TermAcc, term: &str, weight: i32) {
    let t = term.trim();
    if t.is_empty() {
        return;
    }
    let e = acc.entry(t.to_string()).or_insert(0);
    *e = (*e).max(weight);
}

fn term_is_sep(c: char) -> bool {
    c.is_whitespace()
        || matches!(
            c,
            ',' | '，' | '。' | '、' | ';' | '；' | ':' | '：' | '!' | '！' | '?' | '？'
                | '"' | '\'' | '“' | '”' | '‘' | '’' | '(' | ')' | '（' | '）' | '[' | ']'
                | '【' | '】' | '<' | '>' | '《' | '》' | '/' | '\\' | '|' | '~' | '～'
                | '·' | '…' | '-' | '—' | '_' | '=' | '+' | '*' | '&' | '^' | '%' | '$'
                | '#' | '@'
        )
}

fn term_is_cjk(c: char) -> bool {
    matches!(c, '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}')
}

fn term_decompose(acc: &mut TermAcc, text: &str, part_weight: i32) {
    let flush = |acc: &mut TermAcc, run: &mut String| {
        let chars: Vec<char> = run.chars().collect();
        if chars.len() >= 2 {
            for i in 0..chars.len() - 1 {
                let bg = format!("{}{}", chars[i], chars[i + 1]);
                term_put(acc, &bg, W_BIGRAM);
            }
            term_put(acc, run, W_WORD);
        }
        run.clear();
    };
    for part in text.split(term_is_sep).filter(|p| !p.is_empty()) {
        if part != text {
            term_put(acc, part, part_weight);
        }
        for w in tokenizer::segment_for_query(part) {
            if w.chars().count() >= 2 {
                term_put(acc, &w, W_WORD);
            }
        }
        let mut run = String::new();
        for c in part.chars() {
            if term_is_cjk(c) {
                run.push(c);
            } else {
                flush(acc, &mut run);
            }
        }
        flush(acc, &mut run);
    }
}

pub fn search_rich(
    conn: &Connection,
    paths: &Paths,
    query: &str,
    ai_terms: &[String],
) -> Result<Value, AppError> {
    let started = std::time::Instant::now();
    let q = query.trim();
    if q.is_empty() {
        return Ok(json!({ "hits": [], "ms": 0, "expanded": false, "terms": [] }));
    }
    let mut acc: TermAcc = TermAcc::new();
    term_put(&mut acc, q, W_WHOLE);
    for w in load_custom_words(paths) {
        if q.contains(&w) {
            term_put(&mut acc, &w, W_CUSTOM);
        }
    }
    term_decompose(&mut acc, q, W_PART);
    for t in ai_terms {
        let term = t.trim();
        if term.is_empty() || term == q {
            continue;
        }
        term_put(&mut acc, term, W_AI);
        term_decompose(&mut acc, term, W_WORD);
    }
    let mut terms: Vec<(String, i32)> = acc.into_iter().collect();
    terms.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| b.0.chars().count().cmp(&a.0.chars().count())));
    terms.truncate(MAX_TERMS);

    struct Hit {
        score: i64,
        kind: String,
        id: i64,
        title: String,
        body: String,
    }
    let mut scored: std::collections::BTreeMap<String, Hit> = std::collections::BTreeMap::new();
    for (term, weight) in &terms {
        let expr = format!("\"{}\"", term.replace('"', ""));
        let result: rusqlite::Result<Vec<(String, i64, String, String)>> = (|| {
            let mut stmt = conn.prepare(
                "SELECT kind, ref_id, raw_title, raw_body FROM docs_fts
                 WHERE docs_fts MATCH ?1 ORDER BY bm25(docs_fts) LIMIT 20",
            )?;
            let rows = stmt
                .query_map([&expr], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })();
        let rows = match result {
            Ok(v) => v,
            Err(e) => {
                tracing::warn!(term = %term, error = %e, "skip invalid fts term");
                continue;
            }
        };
        for (idx, (kind, id, title, body)) in rows.into_iter().enumerate() {
            let key = format!("{kind}:{id}");
            let gain = *weight as i64 * (20 - idx as i64);
            let entry = scored.entry(key).or_insert_with(|| Hit {
                score: 0,
                kind: kind.clone(),
                id,
                title: title.clone(),
                body: body.clone(),
            });
            entry.score += gain;
        }
    }
    let mut hits: Vec<Hit> = scored.into_values().collect();
    hits.sort_by(|a, b| b.score.cmp(&a.score));
    hits.truncate(50);
    let display_terms: Vec<String> = terms
        .iter()
        .filter(|(_, w)| *w >= DISPLAY_FLOOR)
        .map(|(t, _)| t.clone())
        .collect();
    let display = if display_terms.is_empty() {
        vec![q.to_string()]
    } else {
        display_terms.clone()
    };
    let rows: Vec<Value> = hits
        .iter()
        .map(|h| {
            json!({
                "kind": h.kind,
                "id": h.id,
                "title": h.title,
                "snippet": make_snippet(&h.body, &display_terms)
            })
        })
        .collect();
    Ok(json!({
        "hits": rows,
        "ms": started.elapsed().as_millis(),
        "expanded": crate::llm::expand::did_expand(ai_terms, q),
        "terms": display
    }))
}

fn make_snippet(content: &str, tokens: &[String]) -> String {
    let content = content.trim();
    if content.is_empty() {
        return String::new();
    }
    let mut pos: Option<usize> = None;
    for t in tokens {
        if t.is_empty() {
            continue;
        }
        if let Some(i) = content.find(t.as_str()) {
            let ci = content[..i].chars().count();
            pos = Some(pos.map_or(ci, |p| p.min(ci)));
        }
    }
    let chars: Vec<char> = content.chars().collect();
    let ci = pos.unwrap_or(0);
    let lo = ci.saturating_sub(30);
    let hi = (ci + 60).min(chars.len());
    let mut out = String::new();
    if lo > 0 {
        out.push('…');
    }
    out.extend(chars[lo..hi].iter());
    if hi < chars.len() {
        out.push('…');
    }
    out
}
