use serde_json::{json, Value};

use crate::db;
use crate::error::AppError;
use crate::files::{self, MdDoc, Paths};
use crate::state::Store;

pub use crate::files::now_ms;

const KINDS: [&str; 4] = ["notes", "essays", "conversations", "schedule"];

fn invalid(field: &str) -> AppError {
    AppError::new("INVALID_INPUT", format!("missing or invalid field: {field}"))
        .with_param("reason", field.to_string())
}

fn req_str(v: &Value, k: &str) -> Result<String, AppError> {
    v.get(k)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| invalid(k))
}
fn opt_str(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(str::to_string)
}
fn req_i64(v: &Value, k: &str) -> Result<i64, AppError> {
    v.get(k).and_then(Value::as_i64).ok_or_else(|| invalid(k))
}
fn opt_bool(v: &Value, k: &str) -> Option<bool> {
    v.get(k).and_then(Value::as_bool)
}

fn new_id(paths: &Paths) -> i64 {
    let mut id = now_ms();
    loop {
        if !paths.note_file(id).exists()
            && !paths.essay_file(id).exists()
            && !paths.conv_file(id).exists()
        {
            return id;
        }
        id += 1;
    }
}

fn locked_err(kind: &str, id: i64) -> AppError {
    AppError::new("ITEM_LOCKED", format!("{kind} #{id} is locked"))
        .with_param("what", kind.to_string())
        .with_param("id", id.to_string())
}

fn not_found(kind: &str, id: i64) -> AppError {
    AppError::new("NOT_FOUND", format!("{kind} #{id} not found"))
        .with_param("what", kind.to_string())
        .with_param("id", id)
}

fn ok_flag() -> Value {
    json!({ "ok": true })
}

fn md_row(doc: &MdDoc, body_key: &str) -> Value {
    json!({
        "id": doc.id,
        "title": doc.title,
        body_key: doc.body,
        "updated": doc.updated,
        "locked": doc.locked
    })
}

fn read_md(paths: &Paths, kind: &str, id: i64) -> Result<Option<MdDoc>, AppError> {
    let p = if kind == "notes" {
        paths.note_file(id)
    } else {
        paths.essay_file(id)
    };
    if !p.exists() {
        return Ok(None);
    }
    Ok(Some(files::decode_md(&files::read_text(&p)?)?))
}

fn list_md(s: &Store, kind: &str, body_key: &str) -> Result<Value, AppError> {
    let paths = s.paths();
    let dir = if kind == "notes" {
        paths.notes_dir()
    } else {
        paths.essays_dir()
    };
    let mut items: Vec<Value> = Vec::new();
    for (name, path) in files::list_files(&dir, ".md") {
        match files::read_text(&path).and_then(|t| files::decode_md(&t)) {
            Ok(doc) => items.push(md_row(&doc, body_key)),
            Err(e) => tracing::warn!(file = %name, error = %e, "skip bad md in list"),
        }
    }
    items.sort_by(|a, b| {
        b.get("updated")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            .cmp(&a.get("updated").and_then(Value::as_i64).unwrap_or(0))
    });
    Ok(json!({ "items": items }))
}

pub fn notes_list(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    list_md(s, "notes", "content")
}
pub fn essays_list(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    list_md(s, "essays", "body")
}

fn create_md(s: &mut Store, req: &Value, kind: &str, body_key: &str) -> Result<Value, AppError> {
    s.assert_writable()?;
    let title = opt_str(req, "title").unwrap_or_default().trim().to_string();
    if title.is_empty() {
        return Err(invalid("title"));
    }
    let body = opt_str(req, body_key).unwrap_or_default();
    let paths = s.paths();
    let id = new_id(&paths);
    let doc = MdDoc {
        id,
        title: title.clone(),
        updated: now_ms(),
        body: body.clone(),
        locked: false,
    };
    let file = if kind == "notes" {
        paths.note_file(id)
    } else {
        paths.essay_file(id)
    };
    files::write_atomic(&file, files::encode_md(&doc).as_bytes())?;
    db::upsert_doc(&s.conn, &paths, kind, id, &title, &body)?;
    db::set_source_count(&s.conn, &paths)?;
    Ok(md_row(&doc, body_key))
}

pub fn note_create(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    create_md(s, req, "notes", "content")
}
pub fn essay_create(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    create_md(s, req, "essays", "body")
}

fn update_md(s: &mut Store, req: &Value, kind: &str, body_key: &str) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let old = read_md(&paths, kind, id)?.ok_or_else(|| not_found(kind, id))?;
    if old.locked {
        return Err(locked_err(kind, id));
    }
    let doc = MdDoc {
        id,
        title: opt_str(req, "title").unwrap_or(old.title),
        updated: now_ms(),
        body: opt_str(req, body_key).unwrap_or(old.body),
        locked: false,
    };
    let file = if kind == "notes" {
        paths.note_file(id)
    } else {
        paths.essay_file(id)
    };
    files::write_atomic(&file, files::encode_md(&doc).as_bytes())?;
    db::upsert_doc(&s.conn, &paths, kind, id, &doc.title, &doc.body)?;
    Ok(md_row(&doc, body_key))
}

pub fn note_update(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    update_md(s, req, "notes", "content")
}
pub fn essay_update(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    update_md(s, req, "essays", "body")
}

fn delete_md(s: &mut Store, req: &Value, kind: &str) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let doc = match read_md(&paths, kind, id)? {
        None => return Ok(ok_flag()),
        Some(d) => d,
    };
    if doc.locked {
        return Err(locked_err(kind, id));
    }
    let file = if kind == "notes" {
        paths.note_file(id)
    } else {
        paths.essay_file(id)
    };
    trash_put(&paths, kind, id, files::encode_md(&doc).as_bytes(), None)?;
    files::remove_file_if_exists(&file)?;
    db::remove_doc(&s.conn, kind, id)?;
    db::set_source_count(&s.conn, &paths)?;
    Ok(ok_flag())
}

pub fn note_delete(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    delete_md(s, req, "notes")
}
pub fn essay_delete(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    delete_md(s, req, "essays")
}

fn read_schedule(paths: &Paths) -> Result<Vec<Value>, AppError> {
    Ok(files::read_json(&paths.schedule())?
        .and_then(|v| v.get("items").cloned())
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default())
}

fn write_schedule(paths: &Paths, items: &[Value]) -> Result<(), AppError> {
    files::write_json(&paths.schedule(), &json!({ "items": items }))
}

fn schedule_body(row: &Value) -> String {
    format!(
        "{} {} {}",
        row.get("day").and_then(Value::as_str).unwrap_or(""),
        row.get("time").and_then(Value::as_str).unwrap_or(""),
        row.get("detail").and_then(Value::as_str).unwrap_or("")
    )
}

fn index_schedule(s: &Store, row: &Value) -> Result<(), AppError> {
    if let Some(id) = row.get("id").and_then(Value::as_i64) {
        db::upsert_doc(
            &s.conn,
            &s.paths(),
            "schedule",
            id,
            row.get("title").and_then(Value::as_str).unwrap_or(""),
            &schedule_body(row),
        )?;
    }
    Ok(())
}

fn iso_day_ok(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| {
            (i == 4 || i == 7) || c.is_ascii_digit()
        })
}
fn hhmm_ok(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5
        && b[2] == b':'
        && b.iter().enumerate().all(|(i, c)| i == 2 || c.is_ascii_digit())
}

pub fn schedule_list(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    Ok(json!({ "items": read_schedule(&s.paths())? }))
}

pub fn schedule_create(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let day = req_str(req, "day")?;
    let time = req_str(req, "time")?;
    let title = req_str(req, "title")?.trim().to_string();
    if title.is_empty() {
        return Err(invalid("title"));
    }
    if !iso_day_ok(&day) || !hhmm_ok(&time) {
        return Err(invalid("day/time"));
    }
    let paths = s.paths();
    let mut items = read_schedule(&paths)?;
    let mut id = now_ms();
    while items.iter().any(|r| r.get("id").and_then(Value::as_i64) == Some(id)) {
        id += 1;
    }
    let row = json!({
        "id": id, "day": day, "time": time, "title": title,
        "detail": opt_str(req, "detail").unwrap_or_default(),
        "done": false, "locked": false
    });
    items.push(row.clone());
    write_schedule(&paths, &items)?;
    index_schedule(s, &row)?;
    db::set_source_count(&s.conn, &paths)?;
    Ok(row)
}

fn find_schedule(items: &[Value], id: i64) -> Option<usize> {
    items
        .iter()
        .position(|r| r.get("id").and_then(Value::as_i64) == Some(id))
}

pub fn schedule_update(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let mut items = read_schedule(&paths)?;
    let idx = find_schedule(&items, id).ok_or_else(|| not_found("schedule", id))?;
    if items[idx].get("locked").and_then(Value::as_bool).unwrap_or(false) {
        return Err(locked_err("schedule", id));
    }
    let mut row = items[idx].clone();
    for k in ["day", "time", "title", "detail"] {
        if let Some(v) = req.get(k).cloned() {
            row[k] = v;
        }
    }
    if let Some(day) = row.get("day").and_then(Value::as_str) {
        if !iso_day_ok(day) {
            return Err(invalid("day"));
        }
    }
    if let Some(time) = row.get("time").and_then(Value::as_str) {
        if !hhmm_ok(time) {
            return Err(invalid("time"));
        }
    }
    items[idx] = row.clone();
    write_schedule(&paths, &items)?;
    index_schedule(s, &row)?;
    Ok(row)
}

pub fn schedule_toggle(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let mut items = read_schedule(&paths)?;
    let idx = find_schedule(&items, id).ok_or_else(|| not_found("schedule", id))?;
    if items[idx].get("locked").and_then(Value::as_bool).unwrap_or(false) {
        return Err(locked_err("schedule", id));
    }
    let done = !items[idx].get("done").and_then(Value::as_bool).unwrap_or(false);
    items[idx]["done"] = json!(done);
    write_schedule(&paths, &items)?;
    Ok(ok_flag())
}

pub fn schedule_delete(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let mut items = read_schedule(&paths)?;
    let idx = match find_schedule(&items, id) {
        None => return Ok(ok_flag()),
        Some(i) => i,
    };
    if items[idx].get("locked").and_then(Value::as_bool).unwrap_or(false) {
        return Err(locked_err("schedule", id));
    }
    let snapshot = items[idx].clone();
    let bytes = serde_json::to_string_pretty(&snapshot)
        .map_err(|e| AppError::new("FILE_WRITE_FAILED", format!("serialize snapshot: {e}")))?;
    trash_put(&paths, "schedule", id, bytes.as_bytes(), Some(snapshot))?;
    items.remove(idx);
    write_schedule(&paths, &items)?;
    db::remove_doc(&s.conn, "schedule", id)?;
    db::set_source_count(&s.conn, &paths)?;
    Ok(ok_flag())
}

pub fn item_set_lock(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let kind = req_str(req, "kind")?;
    let id = req_i64(req, "id")?;
    let locked = opt_bool(req, "locked").unwrap_or(true);
    let paths = s.paths();
    match kind.as_str() {
        "notes" | "essays" => {
            let mut doc = read_md(&paths, &kind, id)?.ok_or_else(|| not_found(&kind, id))?;
            doc.locked = locked;
            let file = if kind == "notes" {
                paths.note_file(id)
            } else {
                paths.essay_file(id)
            };
            files::write_atomic(&file, files::encode_md(&doc).as_bytes())?;
            db::upsert_doc(&s.conn, &paths, &kind, id, &doc.title, &doc.body)?;
        }
        "schedule" => {
            let mut items = read_schedule(&paths)?;
            let idx = find_schedule(&items, id).ok_or_else(|| not_found("schedule", id))?;
            items[idx]["locked"] = json!(locked);
            write_schedule(&paths, &items)?;
            index_schedule(s, &items[idx])?;
        }
        "conversation" => {
            let mut doc = read_conv(&paths, id)?.ok_or_else(|| not_found("conversation", id))?;
            doc["locked"] = json!(locked);
            write_conv(&paths, id, &doc)?;
        }
        other => return Err(invalid(other)),
    }
    Ok(ok_flag())
}

fn trash_put(
    paths: &Paths,
    kind: &str,
    id: i64,
    payload: &[u8],
    snapshot: Option<Value>,
) -> Result<(), AppError> {
    let payload_file = paths.trash_payload(kind, id);
    files::write_atomic(&payload_file, payload).map_err(|e| {
        AppError::new("TRASH_MOVE_FAILED", format!("write trash payload failed: {e}"))
    })?;
    let meta_payload = if kind == "schedule" {
        snapshot.unwrap_or(Value::Null)
    } else {
        Value::String(Paths::trash_rel(kind, id))
    };
    let meta = json!({
        "id": id,
        "kind": kind,
        "deletedAt": now_ms(),
        "payload": meta_payload
    });
    files::write_json(&paths.trash_meta(kind, id), &meta)
        .map_err(|e| AppError::new("TRASH_MOVE_FAILED", format!("write trash meta failed: {e}")))
}

fn trash_title(paths: &Paths, kind: &str, id: i64, meta: &Value) -> Option<String> {
    if kind == "schedule" {
        return meta
            .get("payload")
            .and_then(|p| p.get("title"))
            .and_then(Value::as_str)
            .map(str::to_string);
    }
    let bytes = files::read_text(&paths.trash_payload(kind, id)).ok()?;
    if kind == "conversations" {
        serde_json::from_str::<Value>(&bytes)
            .ok()?
            .get("title")
            .and_then(Value::as_str)
            .map(str::to_string)
    } else {
        files::decode_md(&bytes).ok().map(|d| d.title)
    }
}

fn read_trash_records(paths: &Paths) -> Vec<Value> {
    let mut out = Vec::new();
    for (_name, path) in files::list_files(&paths.trash_meta_dir(), ".json") {
        let Ok(Some(meta)) = files::read_json(&path) else {
            continue;
        };
        let Some(id) = meta.get("id").and_then(Value::as_i64) else {
            continue;
        };
        let Some(kind) = meta.get("kind").and_then(Value::as_str) else {
            continue;
        };
        if kind != "schedule" && !paths.trash_payload(kind, id).exists() {
            continue;
        }
        out.push(json!({
            "id": id,
            "kind": kind,
            "deletedAt": meta.get("deletedAt").and_then(Value::as_i64).unwrap_or(0),
            "title": trash_title(paths, kind, id, &meta)
        }));
    }
    out.sort_by(|a, b| {
        b.get("deletedAt")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            .cmp(&a.get("deletedAt").and_then(Value::as_i64).unwrap_or(0))
    });
    out
}

pub fn trash_list(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    Ok(json!({ "items": read_trash_records(&s.paths()) }))
}

pub fn trash_restore(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let kind = req_str(req, "kind")?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let meta_path = paths.trash_meta(&kind, id);
    let meta = files::read_json(&meta_path)?.ok_or_else(|| not_found("trash", id))?;

    if kind == "schedule" {
        let snapshot = meta
            .get("payload")
            .cloned()
            .ok_or_else(|| invalid("payload"))?;
        let mut items = read_schedule(&paths)?;
        if find_schedule(&items, id).is_some() {
            return Err(AppError::new(
                "INVALID_INPUT",
                "schedule item with same id already exists; refuse to overwrite",
            ));
        }
        items.push(snapshot.clone());
        write_schedule(&paths, &items)?;
        index_schedule(s, &snapshot)?;
        files::remove_file_if_exists(&paths.trash_payload(&kind, id))?;
    } else {
        let target = match kind.as_str() {
            "notes" => paths.note_file(id),
            "essays" => paths.essay_file(id),
            "conversations" => paths.conv_file(id),
            other => return Err(invalid(other)),
        };
        if target.exists() {
            return Err(AppError::new(
                "INVALID_INPUT",
                "source item with same id already exists; refuse to overwrite",
            ));
        }
        let payload = files::read_text(&paths.trash_payload(&kind, id))?;
        files::write_atomic(&target, payload.as_bytes())?;
        if kind == "notes" || kind == "essays" {
            let doc = files::decode_md(&payload)?;
            db::upsert_doc(&s.conn, &paths, &kind, id, &doc.title, &doc.body)?;
        }
        files::remove_file_if_exists(&paths.trash_payload(&kind, id))?;
    }
    files::remove_file_if_exists(&meta_path)?;
    db::set_source_count(&s.conn, &paths)?;
    Ok(ok_flag())
}

pub fn trash_purge(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let kind = req_str(req, "kind")?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    files::remove_file_if_exists(&paths.trash_payload(&kind, id))?;
    files::remove_file_if_exists(&paths.trash_meta(&kind, id))?;
    Ok(ok_flag())
}

pub fn trash_clear(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let paths = s.paths();
    let removed = read_trash_records(&paths).len();
    for kind in KINDS {
        let dir = paths.trash_dir().join(kind);
        for (_name, file) in files::list_files(&dir, "") {
            let _ = files::remove_file_if_exists(&file);
        }
    }
    for (_name, file) in files::list_files(&paths.trash_meta_dir(), ".json") {
        let _ = files::remove_file_if_exists(&file);
    }
    Ok(json!({ "removed": removed }))
}

fn read_conv(paths: &Paths, id: i64) -> Result<Option<Value>, AppError> {
    files::read_json(&paths.conv_file(id))
}
fn write_conv(paths: &Paths, id: i64, doc: &Value) -> Result<(), AppError> {
    files::write_json(&paths.conv_file(id), doc)
}

fn conv_meta(doc: &Value) -> Value {
    json!({
        "id": doc.get("id").and_then(Value::as_i64).unwrap_or(0),
        "title": doc.get("title").and_then(Value::as_str).unwrap_or(""),
        "updatedAt": doc.get("updatedAt").and_then(Value::as_i64).unwrap_or(0),
        "msgCount": doc.get("messages").and_then(Value::as_array).map(Vec::len).unwrap_or(0),
        "locked": doc.get("locked").and_then(Value::as_bool).unwrap_or(false)
    })
}

fn all_convs(paths: &Paths) -> Vec<Value> {
    let mut out = Vec::new();
    for (name, path) in files::list_files(&paths.conversations_dir(), ".json") {
        match files::read_json(&path) {
            Ok(Some(doc)) => out.push(doc),
            Ok(None) => {}
            Err(e) => tracing::warn!(file = %name, error = %e, "skip bad conversation"),
        }
    }
    out.sort_by(|a, b| {
        b.get("updatedAt")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            .cmp(&a.get("updatedAt").and_then(Value::as_i64).unwrap_or(0))
    });
    out
}

pub fn conv_list(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    let paths = s.paths();
    let conversations: Vec<Value> = all_convs(&paths).iter().map(conv_meta).collect();
    let profile = read_profile(&paths)?;
    let current = profile
        .get("currentConvId")
        .and_then(Value::as_i64);
    Ok(json!({ "conversations": conversations, "currentConvId": current }))
}

pub fn conv_create(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let paths = s.paths();
    let id = new_id(&paths);
    let now = now_ms();
    let doc = json!({
        "id": id, "title": "", "createdAt": now, "updatedAt": now, "messages": []
    });
    write_conv(&paths, id, &doc)?;
    let mut profile = read_profile(&paths)?;
    profile["currentConvId"] = json!(id);
    files::write_json(&paths.profile(), &profile)?;
    db::set_source_count(&s.conn, &paths)?;
    Ok(json!({ "id": id }))
}

pub fn conv_switch(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    if read_conv(&paths, id)?.is_none() {
        return Err(not_found("conversation", id));
    }
    let mut profile = read_profile(&paths)?;
    profile["currentConvId"] = json!(id);
    files::write_json(&paths.profile(), &profile)?;
    Ok(ok_flag())
}

pub fn conv_rename(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let title = req_str(req, "title")?.trim().to_string();
    if title.is_empty() || title.chars().count() > 40 {
        return Err(invalid("title"));
    }
    let paths = s.paths();
    let mut doc = read_conv(&paths, id)?.ok_or_else(|| not_found("conversation", id))?;
    doc["title"] = json!(title);
    doc["titleCustom"] = json!(true);
    write_conv(&paths, id, &doc)?;
    Ok(conv_meta(&doc))
}

pub fn conv_delete(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let doc = match read_conv(&paths, id)? {
        None => return Ok(json!({ "currentConvId": Value::Null })),
        Some(d) => d,
    };
    if doc.get("locked").and_then(Value::as_bool).unwrap_or(false) {
        return Err(locked_err("conversation", id));
    }
    let bytes = serde_json::to_string_pretty(&doc)
        .map_err(|e| AppError::new("FILE_WRITE_FAILED", format!("serialize conv: {e}")))?;
    let file = paths.conv_file(id);
    trash_put(&paths, "conversations", id, bytes.as_bytes(), None)?;
    files::remove_file_if_exists(&file)?;
    db::set_source_count(&s.conn, &paths)?;

    let mut profile = read_profile(&paths)?;
    let was_current = profile.get("currentConvId").and_then(Value::as_i64) == Some(id);
    if !was_current {
        let cur = profile.get("currentConvId").and_then(Value::as_i64);
        return Ok(json!({ "currentConvId": cur }));
    }
    let next = all_convs(&paths)
        .first()
        .and_then(|d| d.get("id").and_then(Value::as_i64));
    profile["currentConvId"] = next.map_or(Value::Null, |v| json!(v));
    files::write_json(&paths.profile(), &profile)?;
    Ok(json!({ "currentConvId": next }))
}

pub fn msg_list(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    let id = req_i64(req, "convId")?;
    let paths = s.paths();
    let doc = read_conv(&paths, id)?;
    let mut messages: Vec<Value> = Vec::new();
    if let Some(list) = doc
        .as_ref()
        .and_then(|d| d.get("messages"))
        .and_then(Value::as_array)
    {
        for m in list {
            let mut row = m.clone();
            if row.get("act").is_none() {
                row["act"] = Value::Null;
            }
            if row.get("reasoning").is_none() {
                row["reasoning"] = Value::Null;
            }
            if row.get("atts").is_none() {
                row["atts"] = Value::Null;
            }
            if row.get("web").is_none() {
                row["web"] = Value::Null;
            }
            messages.push(row);
        }
    }
    Ok(json!({ "messages": messages }))
}

fn default_profile() -> Value {
    json!({
        "name": "",
        "defaultModelId": Value::Null,
        "currentModelId": Value::Null,
        "currentConvId": Value::Null,
        "theme": "dark",
        "customThemes": [],
        "avatar": Value::Null,
        "lang": "zh-CN",
        "llmTimeout": 60
    })
}

pub fn read_profile(paths: &Paths) -> Result<Value, AppError> {
    let mut out = default_profile();
    if let Some(v) = files::read_json(&paths.profile())? {
        if let Some(obj) = v.as_object() {
            let merged = out.as_object_mut().unwrap();
            for (k, val) in obj {
                merged.insert(k.clone(), val.clone());
            }
        }
    }
    Ok(out)
}

pub fn profile_get(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    read_profile(&s.paths())
}

pub fn profile_save(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let p = req.get("profile").cloned().unwrap_or_else(|| req.clone());
    let mut merged = read_profile(&s.paths())?;
    if let Some(obj) = p.as_object() {
        let m = merged.as_object_mut().unwrap();
        for (k, v) in obj {
            m.insert(k.clone(), v.clone());
        }
    }
    files::write_json(&s.paths().profile(), &merged)?;
    Ok(merged)
}

fn mask_key(k: &str) -> String {
    let chars: Vec<char> = k.chars().collect();
    if chars.len() <= 8 || k.contains('•') {
        return "••••".to_string();
    }
    let head: String = chars[..4].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}••••{tail}")
}

fn read_models(paths: &Paths) -> Result<Vec<Value>, AppError> {
    Ok(files::read_json(&paths.models())?
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default())
}
fn write_models(paths: &Paths, items: &[Value]) -> Result<(), AppError> {
    files::write_json(&paths.models(), &json!(items))
}

fn model_row(m: &Value) -> Value {
    json!({
        "id": m.get("id").and_then(Value::as_i64).unwrap_or(0),
        "name": m.get("name").and_then(Value::as_str).unwrap_or(""),
        "url": m.get("url").and_then(Value::as_str).unwrap_or(""),
        "key": mask_key(m.get("key").and_then(Value::as_str).unwrap_or("")),
        "model": m.get("model").and_then(Value::as_str).unwrap_or(""),
        "protocol": m.get("protocol").and_then(Value::as_str).unwrap_or("chat"),
        "vision": m.get("vision").and_then(Value::as_bool).unwrap_or(false)
    })
}

pub fn model_list(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    let paths = s.paths();
    let models: Vec<Value> = read_models(&paths)?.iter().map(model_row).collect();
    let profile = read_profile(&paths)?;
    let current = profile.get("currentModelId").and_then(Value::as_i64);
    Ok(json!({ "models": models, "currentModelId": current }))
}

pub fn model_get(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    let id = req_i64(req, "id")?;
    let m = read_models(&s.paths())?
        .into_iter()
        .find(|m| m.get("id").and_then(Value::as_i64) == Some(id))
        .ok_or_else(|| not_found("model", id))?;
    Ok(json!({
        "id": id,
        "name": m.get("name").and_then(Value::as_str).unwrap_or(""),
        "url": m.get("url").and_then(Value::as_str).unwrap_or(""),
        "key": m.get("key").and_then(Value::as_str).unwrap_or(""),
        "model": m.get("model").and_then(Value::as_str).unwrap_or(""),
        "protocol": m.get("protocol").and_then(Value::as_str).unwrap_or("chat"),
        "vision": m.get("vision").and_then(Value::as_bool).unwrap_or(false)
    }))
}

pub fn model_save(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let paths = s.paths();
    let mut items = read_models(&paths)?;
    let id = req
        .get("id")
        .and_then(Value::as_i64)
        .unwrap_or_else(|| new_id(&paths));
    let pos = items
        .iter()
        .position(|m| m.get("id").and_then(Value::as_i64) == Some(id));
    let old_key = pos
        .and_then(|i| items[i].get("key").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_default();
    let input_key = opt_str(req, "key").unwrap_or_default();
    let key = if input_key.contains('•') { old_key } else { input_key };
    let mut entry = json!({
        "id": id,
        "name": opt_str(req, "name").unwrap_or_default(),
        "url": opt_str(req, "url").unwrap_or_default(),
        "key": key,
        "model": opt_str(req, "model").unwrap_or_default(),
        "protocol": opt_str(req, "protocol").unwrap_or_else(|| "chat".into()),
        "vision": opt_bool(req, "vision").unwrap_or(false),
        "createdAt": now_ms()
    });
    if let Some(i) = pos {
        entry["createdAt"] = items[i].get("createdAt").cloned().unwrap_or_else(|| json!(now_ms()));
        items[i] = entry;
    } else {
        items.push(entry);
    }
    write_models(&paths, &items)?;
    let mut profile = read_profile(&paths)?;
    if profile.get("currentModelId").and_then(Value::as_i64).is_none() {
        profile["currentModelId"] = json!(id);
        profile["defaultModelId"] = json!(id);
        files::write_json(&paths.profile(), &profile)?;
    }
    Ok(json!({ "id": id }))
}

pub fn model_delete(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let items: Vec<Value> = read_models(&paths)?
        .into_iter()
        .filter(|m| m.get("id").and_then(Value::as_i64) != Some(id))
        .collect();
    write_models(&paths, &items)?;
    let mut profile = read_profile(&paths)?;
    if profile.get("currentModelId").and_then(Value::as_i64) == Some(id) {
        let fallback = items.first().and_then(|m| m.get("id").and_then(Value::as_i64));
        profile["currentModelId"] = fallback.map_or(Value::Null, |v| json!(v));
        if fallback.is_some() {
            profile["defaultModelId"] = json!(fallback);
        }
        files::write_json(&paths.profile(), &profile)?;
    }
    Ok(ok_flag())
}

pub fn model_set_current(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    if !read_models(&paths)?
        .iter()
        .any(|m| m.get("id").and_then(Value::as_i64) == Some(id))
    {
        return Err(not_found("model", id));
    }
    let mut profile = read_profile(&paths)?;
    profile["currentModelId"] = json!(id);
    profile["defaultModelId"] = json!(id);
    files::write_json(&paths.profile(), &profile)?;
    Ok(ok_flag())
}

fn default_web() -> Value {
    json!({
        "items": [],
        "currentId": Value::Null,
        "confirmBeforeWeb": false,
        "maxRounds": 3
    })
}

fn read_web(paths: &Paths) -> Result<Value, AppError> {
    let mut out = default_web();
    if let Some(v) = files::read_json(&paths.web())? {
        if let Some(obj) = v.as_object() {
            if !obj.contains_key("items") {
                let entry = json!({
                    "id": now_ms(),
                    "provider": obj.get("provider").cloned().unwrap_or_else(|| json!("tavily")),
                    "key": obj.get("key").cloned().unwrap_or_else(|| json!("")),
                    "endpoint": obj.get("endpoint").cloned().unwrap_or_else(|| json!("")),
                    "enabled": obj.get("enabled").cloned().unwrap_or_else(|| json!(false))
                });
                out["items"] = json!([entry.clone()]);
                out["currentId"] = entry.get("id").cloned().unwrap_or(Value::Null);
                for k in ["confirmBeforeWeb", "maxRounds"] {
                    if let Some(x) = obj.get(k) {
                        out[k] = x.clone();
                    }
                }
                return Ok(out);
            }
            let merged = out.as_object_mut().unwrap();
            for (k, val) in obj {
                merged.insert(k.clone(), val.clone());
            }
        }
    }
    Ok(out)
}

fn web_view(v: &Value) -> Value {
    let empty: Vec<Value> = Vec::new();
    let items: Vec<Value> = v
        .get("items")
        .and_then(Value::as_array)
        .unwrap_or(&empty)
        .iter()
        .map(|e| {
            let mut row = e.clone();
            row["key"] = json!(mask_key(e.get("key").and_then(Value::as_str).unwrap_or("")));
            row
        })
        .collect();
    json!({
        "items": items,
        "currentId": v.get("currentId").cloned().unwrap_or(Value::Null),
        "confirmBeforeWeb": v.get("confirmBeforeWeb").and_then(Value::as_bool).unwrap_or(false),
        "maxRounds": v.get("maxRounds").and_then(Value::as_i64).unwrap_or(3).clamp(1, 6)
    })
}

pub fn web_config_get(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    Ok(web_view(&read_web(&s.paths())?))
}

pub fn web_entry_save(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let paths = s.paths();
    let mut web = read_web(&paths)?;
    if !web["items"].is_array() {
        web["items"] = json!([]);
    }
    let items = web["items"].as_array_mut().unwrap();
    let id = req
        .get("id")
        .and_then(Value::as_i64)
        .unwrap_or_else(|| new_id(&paths));
    let pos = items
        .iter()
        .position(|e| e.get("id").and_then(Value::as_i64) == Some(id));
    let old_key = pos
        .and_then(|i| items[i].get("key").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_default();
    let input_key = opt_str(req, "key").unwrap_or_default();
    let key = if input_key.contains('•') { old_key } else { input_key };
    let entry = json!({
        "id": id,
        "provider": opt_str(req, "provider").unwrap_or_else(|| "tavily".into()),
        "key": key,
        "endpoint": opt_str(req, "endpoint").unwrap_or_default(),
        "enabled": opt_bool(req, "enabled").unwrap_or(true)
    });
    if let Some(i) = pos {
        items[i] = entry;
    } else {
        items.push(entry);
    }
    if web.get("currentId").and_then(Value::as_i64).is_none() {
        web["currentId"] = json!(id);
    }
    files::write_json(&paths.web(), &web)?;
    Ok(web_view(&web))
}

pub fn web_entry_delete(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let mut web = read_web(&paths)?;
    let empty: Vec<Value> = Vec::new();
    let items: Vec<Value> = web["items"]
        .as_array()
        .unwrap_or(&empty)
        .iter()
        .filter(|e| e.get("id").and_then(Value::as_i64) != Some(id))
        .cloned()
        .collect();
    web["items"] = json!(items);
    if web.get("currentId").and_then(Value::as_i64) == Some(id) {
        web["currentId"] = items
            .first()
            .and_then(|e| e.get("id").cloned())
            .unwrap_or(Value::Null);
    }
    files::write_json(&paths.web(), &web)?;
    Ok(web_view(&web))
}

pub fn web_set_current(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let id = req_i64(req, "id")?;
    let paths = s.paths();
    let mut web = read_web(&paths)?;
    web["currentId"] = json!(id);
    files::write_json(&paths.web(), &web)?;
    Ok(web_view(&web))
}

pub fn web_global_save(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let paths = s.paths();
    let mut web = read_web(&paths)?;
    if let Some(v) = opt_bool(req, "confirmBeforeWeb") {
        web["confirmBeforeWeb"] = json!(v);
    }
    if let Some(v) = req.get("maxRounds").and_then(Value::as_i64) {
        web["maxRounds"] = json!(v.clamp(1, 6));
    }
    files::write_json(&paths.web(), &web)?;
    Ok(web_view(&web))
}

pub fn web_providers(_s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    Ok(json!({ "providers": crate::web::providers::providers_list() }))
}

pub fn search_dict_get(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    let words = files::read_json(&s.paths().search_dict())?
        .and_then(|v| v.get("words").cloned())
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    Ok(json!({ "words": words }))
}

pub fn search_dict_save(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let input = req
        .get("words")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut words: Vec<String> = Vec::new();
    for v in input {
        let w = v.as_str().unwrap_or("").trim();
        if w.is_empty() || words.iter().any(|x| x == w) {
            continue;
        }
        let short: String = w.chars().take(20).collect();
        if short.is_empty() {
            continue;
        }
        words.push(short);
    }
    let paths = s.paths();
    files::write_json(&paths.search_dict(), &json!({ "words": words }))?;
    crate::tokenizer::set_custom_words(&words);
    db::rebuild(&s.conn, &paths)?;
    Ok(json!({ "words": words }))
}

pub fn system_get(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    Ok(json!({
        "dataDir": s.data_dir.to_string_lossy(),
        "dbOpen": s.healthy,
        "readonly": s.readonly,
        "appVersion": env!("CARGO_PKG_VERSION"),
        "rebuilding": crate::db::sem_building(),
        "semReady": crate::sem::available()
    }))
}

pub fn current_model(s: &Store) -> Result<Option<Value>, AppError> {
    let paths = s.paths();
    let profile = read_profile(&paths)?;
    let current = profile.get("currentModelId").and_then(Value::as_i64);
    Ok(match current {
        Some(id) => read_models(&paths)?
            .into_iter()
            .find(|m| m.get("id").and_then(Value::as_i64) == Some(id)),
        None => None,
    })
}

pub fn web_config_full(s: &Store) -> Result<Value, AppError> {
    read_web(&s.paths())
}

fn web_diagnostics(paths: &Paths) -> Value {
    let empty = json!({
        "entries": 0,
        "currentProvider": Value::Null,
        "available": false,
        "confirmBeforeWeb": false,
        "maxRounds": 0
    });
    let Ok(web) = read_web(paths) else { return empty };
    let cur = crate::web::search::current_entry(&web);
    json!({
        "entries": web.get("items").and_then(Value::as_array).map(Vec::len).unwrap_or(0),
        "currentProvider": cur.as_ref().map(|e| json!(e.provider)).unwrap_or(Value::Null),
        "available": crate::web::search::web_enabled(&web),
        "confirmBeforeWeb": web.get("confirmBeforeWeb").and_then(Value::as_bool).unwrap_or(false),
        "maxRounds": web.get("maxRounds").and_then(Value::as_i64).unwrap_or(3)
    })
}

pub fn export_diagnostics(s: &mut Store, _req: &Value) -> Result<Value, AppError> {
    let paths = s.paths();
    let convs = all_convs(&paths);
    let messages: usize = convs
        .iter()
        .map(|d| d.get("messages").and_then(Value::as_array).map(Vec::len).unwrap_or(0))
        .sum();
    let schedule = read_schedule(&paths)?.len();
    let notes = files::list_files(&paths.notes_dir(), ".md").len();
    let essays = files::list_files(&paths.essays_dir(), ".md").len();
    let attachments = files::list_files(&paths.attachments_dir(), "").len();
    let models = read_models(&paths)?.len();
    let trash = read_trash_records(&paths).len();
    Ok(json!({
        "app": {
            "name": "Knote",
            "version": env!("CARGO_PKG_VERSION"),
            "electron": "—",
            "chrome": "—",
            "node": "—",
            "platform": std::env::consts::OS,
            "arch": std::env::consts::ARCH
        },
        "store": {
            "formatVersion": 2,
            "readonly": s.readonly,
            "sources": {
                "notes": notes, "essays": essays, "conversations": convs.len(),
                "messages": messages, "schedule": schedule
            },
            "index": { "exists": true, "lastIndexedAt": now_ms(), "dirty": false },
            "attachments": attachments,
            "models": models,
            "trash": trash,
            "migratedFrom": Value::Null
        },
        "web": web_diagnostics(&paths),
        "logs": "",
        "generatedAt": chrono_like_now()
    }))
}

fn chrono_like_now() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    (y + if m <= 2 { 1 } else { 0 }, m, d)
}

static MSG_SEQ: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

fn next_message_id() -> i64 {
    use std::sync::atomic::Ordering;
    let now = now_ms();
    let last = MSG_SEQ.load(Ordering::Relaxed);
    let id = now.max(last + 1);
    MSG_SEQ.store(id, Ordering::Relaxed);
    id
}

pub struct LlmSnapshot {
    pub schedule: Vec<Value>,
    pub notes: Vec<Value>,
    pub essays: Vec<Value>,
    pub messages: Vec<Value>,
    pub profile: Value,
    pub model: Option<Value>,
    pub web: Value,
    pub web_enabled: bool,
}

impl LlmSnapshot {
    #[cfg(test)]
    pub fn empty_for_test() -> Self {
        Self {
            schedule: Vec::new(),
            notes: Vec::new(),
            essays: Vec::new(),
            messages: Vec::new(),
            profile: default_profile(),
            model: None,
            web: default_web(),
            web_enabled: false,
        }
    }
}

fn items_of(v: Value) -> Vec<Value> {
    v.get("items")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

pub fn llm_snapshot(s: &Store, conv_id: i64) -> Result<LlmSnapshot, AppError> {
    let paths = s.paths();
    let messages = read_conv(&paths, conv_id)?
        .and_then(|d| d.get("messages").and_then(Value::as_array).cloned())
        .unwrap_or_default();
    let profile = read_profile(&paths)?;
    let current = profile.get("currentModelId").and_then(Value::as_i64);
    let model = match current {
        Some(id) => read_models(&paths)?
            .into_iter()
            .find(|m| m.get("id").and_then(Value::as_i64) == Some(id)),
        None => None,
    };
    let web = read_web(&paths)?;
    let web_enabled = crate::web::search::web_enabled(&web);
    Ok(LlmSnapshot {
        schedule: read_schedule(&paths)?,
        notes: items_of(list_md(s, "notes", "content")?),
        essays: items_of(list_md(s, "essays", "body")?),
        messages,
        profile,
        model,
        web,
        web_enabled,
    })
}

fn derive_conv_title(text: &str) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars: Vec<char> = flat.chars().collect();
    if chars.len() > 24 {
        format!("{}…", chars[..24].iter().collect::<String>())
    } else {
        flat
    }
}

pub fn append_message(
    s: &mut Store,
    conv_id: i64,
    role: &str,
    text: &str,
    atts: &Value,
) -> Result<i64, AppError> {
    s.assert_writable()?;
    let paths = s.paths();
    let now = now_ms();
    let atts = crate::attachments::persist_atts(s, atts)?;
    let id = next_message_id();
    let mut doc = read_conv(&paths, conv_id)?.unwrap_or_else(|| {
        json!({ "id": conv_id, "title": "", "createdAt": now, "updatedAt": now, "messages": [] })
    });
    if !doc.get("titleCustom").and_then(Value::as_bool).unwrap_or(false)
        && role == "user"
        && doc.get("title").and_then(Value::as_str).unwrap_or("").is_empty()
    {
        let derived = derive_conv_title(text);
        if !derived.is_empty() {
            doc["title"] = json!(derived);
        }
    }
    if !doc["messages"].is_array() {
        doc["messages"] = json!([]);
    }
    doc["messages"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "id": id, "role": role, "text": text, "act": Value::Null, "atts": atts, "ts": now }));
    doc["updatedAt"] = json!(now);
    write_conv(&paths, conv_id, &doc)?;
    Ok(id)
}

pub fn update_message(s: &mut Store, id: i64, patch: &Value) -> Result<(), AppError> {
    s.assert_writable()?;
    let paths = s.paths();
    let mut found: Option<(i64, Value)> = None;
    for (_name, path) in files::list_files(&paths.conversations_dir(), ".json") {
        if let Ok(Some(doc)) = files::read_json(&path) {
            let hit = doc
                .get("messages")
                .and_then(Value::as_array)
                .is_some_and(|a| a.iter().any(|m| m.get("id").and_then(Value::as_i64) == Some(id)));
            if hit {
                found = Some((doc.get("id").and_then(Value::as_i64).unwrap_or(0), doc));
                break;
            }
        }
    }
    let Some((conv_id, mut doc)) = found else {
        return Ok(());
    };
    if let Some(list) = doc["messages"].as_array_mut() {
        for m in list
            .iter_mut()
            .filter(|m| m.get("id").and_then(Value::as_i64) == Some(id))
        {
            for key in ["text", "act", "reasoning", "web"] {
                if let Some(v) = patch.get(key) {
                    m[key] = v.clone();
                }
            }
        }
    }
    doc["updatedAt"] = json!(now_ms());
    write_conv(&paths, conv_id, &doc)
}

pub fn set_current_conv(s: &mut Store, conv_id: i64) -> Result<(), AppError> {
    s.assert_writable()?;
    let paths = s.paths();
    let mut profile = read_profile(&paths)?;
    if profile.get("currentConvId").and_then(Value::as_i64) != Some(conv_id) {
        profile["currentConvId"] = json!(conv_id);
        files::write_json(&paths.profile(), &profile)?;
    }
    Ok(())
}

pub fn image_data_urls(s: &Store, atts: &Value) -> Vec<String> {
    let mut out = Vec::new();
    for a in atts.as_array().into_iter().flatten() {
        if a.get("kind").and_then(Value::as_str) != Some("image") {
            continue;
        }
        let direct = a.get("dataUrl").and_then(Value::as_str);
        let url = if let Some(d) = direct {
            Some(d.to_string())
        } else {
            a.get("ref")
                .and_then(Value::as_str)
                .and_then(|r| {
                    crate::attachments::data_url(s, r, a.get("mime").and_then(Value::as_str)).ok()
                })
        };
        if let Some(u) = url {
            out.push(u);
        } else {
            tracing::warn!(name = ?a.get("name"), "image attachment read failed, skipped");
        }
    }
    out
}
