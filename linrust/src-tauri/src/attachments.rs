use base64::Engine;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::db;
use crate::error::AppError;
use crate::files;
use crate::state::Store;

const HASH_LEN: usize = 16;
const DEFAULT_MIME: &str = "application/octet-stream";

fn invalid(msg: &str) -> AppError {
    AppError::new("ATTACHMENT_INVALID", msg)
}

fn hex(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        b'A'..=b'F' => Some(c - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let (Some(hi), Some(lo)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push(hi * 16 + lo);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    out
}

fn decode_base64(s: &str) -> Result<Vec<u8>, AppError> {
    let mut cleaned: String = s.chars().filter(|c| !c.is_ascii_whitespace()).collect();
    let rem = cleaned.len() % 4;
    if rem != 0 {
        cleaned.push_str(&"=".repeat(4 - rem));
    }
    base64::engine::general_purpose::STANDARD
        .decode(cleaned.as_bytes())
        .map_err(|e| invalid(&format!("base64 decode failed: {e}")))
}

fn decode_data_url(s: &str) -> Result<(String, Vec<u8>), AppError> {
    let rest = s
        .strip_prefix("data:")
        .ok_or_else(|| invalid("not a dataUrl"))?;
    let comma = rest.find(',').ok_or_else(|| invalid("dataUrl has no comma"))?;
    let header = &rest[..comma];
    let payload = &rest[comma + 1..];
    let mut segments = header.split(';');
    let raw_mime = segments.next().unwrap_or("").trim();
    let is_b64 = segments.any(|p| p.eq_ignore_ascii_case("base64"));
    let mime = if raw_mime.is_empty() {
        DEFAULT_MIME.to_string()
    } else {
        raw_mime.to_string()
    };
    let bytes = if is_b64 {
        decode_base64(payload)?
    } else {
        percent_decode(payload)
    };
    Ok((mime, bytes))
}

fn req_str<'a>(req: &'a Value, key: &str) -> Result<&'a str, AppError> {
    req.get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| invalid(&format!("missing {key}")))
}

pub fn att_write(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    s.assert_writable()?;
    let (mime, bytes) = decode_data_url(req_str(req, "dataUrl")?)?;
    let digest = Sha256::digest(&bytes);
    let full = digest.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let reference = full[..HASH_LEN].to_string();
    let paths = s.paths();
    let target = paths.attachments_dir().join(&reference);
    if !target.exists() {
        files::write_atomic(&target, &bytes)?;
        db::set_source_count(&s.conn, &paths)?;
    }
    Ok(json!({ "ref": reference, "mime": mime, "size": bytes.len() }))
}

pub fn data_url(s: &Store, reference: &str, mime: Option<&str>) -> Result<String, AppError> {
    if reference.len() != HASH_LEN
        || !reference
            .bytes()
            .all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'))
    {
        return Err(invalid("invalid attachment ref"));
    }
    let path = s.paths().attachments_dir().join(reference);
    if !path.exists() {
        return Err(
            AppError::new("ATTACHMENT_MISSING", format!("attachment not found: {reference}"))
                .with_param("ref", reference.to_string()),
        );
    }
    let bytes = std::fs::read(&path).map_err(|e| {
        AppError::new("FILE_READ_FAILED", format!("read attachment failed: {e}"))
    })?;
    let m = mime.map(str::trim).filter(|m| !m.is_empty()).unwrap_or(DEFAULT_MIME);
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{m};base64,{b64}"))
}

pub fn att_read(s: &mut Store, req: &Value) -> Result<Value, AppError> {
    let reference = req_str(req, "ref")?;
    let mime = req.get("mime").and_then(Value::as_str);
    Ok(json!({ "dataUrl": data_url(s, reference, mime)? }))
}

pub fn persist_atts(s: &mut Store, atts: &Value) -> Result<Value, AppError> {
    let Some(list) = atts.as_array() else {
        return Ok(Value::Null);
    };
    let mut out: Vec<Value> = Vec::new();
    for a in list {
        let mut row = a.clone();
        let has_ref = row.get("ref").and_then(Value::as_str).is_some();
        if !has_ref {
            if let Some(url) = a.get("dataUrl").and_then(Value::as_str) {
                let saved = att_write(s, &json!({ "dataUrl": url }))?;
                row["ref"] = saved.get("ref").cloned().unwrap_or(Value::Null);
                row["mime"] = saved.get("mime").cloned().unwrap_or(Value::Null);
                row["size"] = saved.get("size").cloned().unwrap_or(Value::Null);
            }
        }
        row.as_object_mut().map(|o| o.remove("dataUrl"));
        out.push(row);
    }
    Ok(json!(out))
}
