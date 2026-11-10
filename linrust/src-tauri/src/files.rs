use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde_json::Value;

use crate::error::AppError;

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Debug)]
pub struct Paths {
    pub root: PathBuf,
}

impl Paths {
    pub fn of(root: &Path) -> Self {
        Self {
            root: root.to_path_buf(),
        }
    }

    pub fn manifest(&self) -> PathBuf {
        self.root.join("manifest.json")
    }
    pub fn profile(&self) -> PathBuf {
        self.root.join("profile.json")
    }
    pub fn models(&self) -> PathBuf {
        self.root.join("models.json")
    }
    pub fn web(&self) -> PathBuf {
        self.root.join("web.json")
    }
    pub fn search_dict(&self) -> PathBuf {
        self.root.join("search-dict.json")
    }
    pub fn schedule(&self) -> PathBuf {
        self.root.join("schedule.json")
    }
    pub fn notes_dir(&self) -> PathBuf {
        self.root.join("notes")
    }
    pub fn essays_dir(&self) -> PathBuf {
        self.root.join("essays")
    }
    pub fn conversations_dir(&self) -> PathBuf {
        self.root.join("conversations")
    }
    pub fn attachments_dir(&self) -> PathBuf {
        self.root.join("attachments")
    }
    pub fn trash_dir(&self) -> PathBuf {
        self.root.join("trash")
    }
    pub fn index_dir(&self) -> PathBuf {
        self.root.join(".index")
    }
    pub fn index_db(&self) -> PathBuf {
        self.index_dir().join("index.db")
    }

    pub fn note_file(&self, id: i64) -> PathBuf {
        self.notes_dir().join(format!("{id}.md"))
    }
    pub fn essay_file(&self, id: i64) -> PathBuf {
        self.essays_dir().join(format!("{id}.md"))
    }
    pub fn conv_file(&self, id: i64) -> PathBuf {
        self.conversations_dir().join(format!("{id}.json"))
    }

    pub fn trash_rel(kind: &str, id: i64) -> String {
        let ext = if kind == "conversations" || kind == "schedule" {
            "json"
        } else {
            "md"
        };
        format!("{kind}/{id}.{ext}")
    }
    pub fn trash_payload(&self, kind: &str, id: i64) -> PathBuf {
        self.trash_dir().join(Self::trash_rel(kind, id))
    }
    pub fn trash_meta(&self, kind: &str, id: i64) -> PathBuf {
        self.trash_dir()
            .join("meta")
            .join(format!("{kind}-{id}.json"))
    }
    pub fn trash_meta_dir(&self) -> PathBuf {
        self.trash_dir().join("meta")
    }

    pub fn ensure_dirs(&self) -> Result<(), AppError> {
        let dirs = [
            self.root.clone(),
            self.notes_dir(),
            self.essays_dir(),
            self.conversations_dir(),
            self.attachments_dir(),
            self.index_dir(),
            self.trash_dir(),
            self.trash_dir().join("notes"),
            self.trash_dir().join("essays"),
            self.trash_dir().join("conversations"),
            self.trash_dir().join("schedule"),
            self.trash_meta_dir(),
        ];
        for d in dirs {
            fs::create_dir_all(&d).map_err(|e| {
                AppError::new(
                    "FILE_WRITE_FAILED",
                    format!("cannot create dir {}: {e}", d.display()),
                )
            })?;
        }
        Ok(())
    }

    pub fn assert_reachable(&self) -> Result<(), AppError> {
        if !self.root.exists() {
            return Err(AppError::new(
                "DATA_DIR_UNREACHABLE",
                format!("data dir not found: {}", self.root.display()),
            )
            .with_param("dir", self.root.display().to_string())
            .with_param("reason", "missing"));
        }
        if !self.root.is_dir() {
            return Err(AppError::new(
                "DATA_DIR_UNREACHABLE",
                format!("data dir is not a directory: {}", self.root.display()),
            )
            .with_param("dir", self.root.display().to_string())
            .with_param("reason", "notdir"));
        }
        Ok(())
    }
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn write_atomic(path: &Path, data: &[u8]) -> Result<(), AppError> {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(dir).map_err(|e| {
        AppError::new(
            "FILE_WRITE_FAILED",
            format!("cannot create dir {}: {e}", dir.display()),
        )
    })?;
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".into());
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = dir.join(format!(
        ".{name}.tmp-{}-{seq:x}",
        std::process::id()
    ));

    let write = (|| -> std::io::Result<()> {
        let mut f = File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
        Ok(())
    })();
    if let Err(e) = write {
        let _ = fs::remove_file(&tmp);
        return Err(AppError::new(
            "FILE_WRITE_FAILED",
            format!("write {} failed: {e}", path.display()),
        ));
    }

    let renamed = fs::rename(&tmp, path);
    let result = match renamed {
        Ok(()) => Ok(()),
        Err(first) => {
            if path.exists() {
                let _ = fs::remove_file(path);
                fs::rename(&tmp, path).map_err(|e| format!("{first}; retry: {e}"))
            } else {
                Err(format!("{first}"))
            }
        }
    };
    if let Err(e) = result {
        let _ = fs::remove_file(&tmp);
        return Err(AppError::new(
            "FILE_WRITE_FAILED",
            format!("rename into {} failed: {e}", path.display()),
        ));
    }
    Ok(())
}

pub fn read_text(path: &Path) -> Result<String, AppError> {
    fs::read_to_string(path).map_err(|e| {
        AppError::new(
            "FILE_READ_FAILED",
            format!("read {} failed: {e}", path.display()),
        )
    })
}

pub fn read_json(path: &Path) -> Result<Option<Value>, AppError> {
    if !path.exists() {
        return Ok(None);
    }
    let raw = read_text(path)?;
    if raw.trim().is_empty() {
        return Ok(None);
    }
    serde_json::from_str::<Value>(&raw).map(Some).map_err(|e| {
        AppError::new(
            "FILE_PARSE_FAILED",
            format!("invalid JSON in {}: {e}", path.display()),
        )
    })
}

pub fn write_json(path: &Path, value: &Value) -> Result<(), AppError> {
    let mut text = serde_json::to_string_pretty(value)
        .map_err(|e| AppError::new("FILE_WRITE_FAILED", format!("serialize failed: {e}")))?;
    text.push('\n');
    write_atomic(path, text.as_bytes())
}

pub fn remove_file_if_exists(path: &Path) -> Result<(), AppError> {
    if path.exists() {
        fs::remove_file(path).map_err(|e| {
            AppError::new(
                "FILE_WRITE_FAILED",
                format!("delete {} failed: {e}", path.display()),
            )
        })?;
    }
    Ok(())
}

pub fn list_files(dir: &Path, ext: &str) -> Vec<(String, PathBuf)> {
    let mut out = Vec::new();
    let Ok(rd) = fs::read_dir(dir) else {
        return out;
    };
    for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.ends_with(ext) && !name.starts_with('.') {
            out.push((name, entry.path()));
        }
    }
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

#[derive(Debug, Clone)]
pub struct MdDoc {
    pub id: i64,
    pub title: String,
    pub updated: i64,
    pub body: String,
    pub locked: bool,
}

fn encode_yaml_str(s: &str) -> String {
    let needs_quote = s.is_empty()
        || s.trim() != s
        || s.chars().any(|c| matches!(c, '\n' | '\r' | '"' | ':' | '#'));
    if !needs_quote {
        return s.to_string();
    }
    let escaped = s
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
        .replace('\r', "\\r");
    format!("\"{escaped}\"")
}

fn decode_yaml_str(s: &str) -> String {
    if s.len() >= 2 && s.starts_with('"') && s.ends_with('"') {
        let inner = &s[1..s.len() - 1];
        inner
            .replace("\\n", "\n")
            .replace("\\r", "\r")
            .replace("\\\"", "\"")
            .replace("\\\\", "\\")
    } else {
        s.to_string()
    }
}

pub fn encode_md(doc: &MdDoc) -> String {
    let mut lines = vec![
        "---".to_string(),
        format!("id: {}", doc.id),
        format!("title: {}", encode_yaml_str(&doc.title)),
        format!("updated: {}", doc.updated),
    ];
    if doc.locked {
        lines.push("locked: true".to_string());
    }
    lines.push("---".to_string());
    format!("{}\n\n{}", lines.join("\n"), doc.body)
}

pub fn decode_md(text: &str) -> Result<MdDoc, AppError> {
    let parse_err = || {
        AppError::new(
            "FILE_PARSE_FAILED",
            "markdown front matter is missing or malformed",
        )
    };
    let after_open = text
        .strip_prefix("---")
        .and_then(|s| s.strip_prefix("\r\n").or_else(|| s.strip_prefix("\n")))
        .ok_or_else(parse_err)?;
    let close = after_open.find("\n---").ok_or_else(parse_err)?;
    let block = &after_open[..close];
    let mut rest = &after_open[close + 4..];

    for _ in 0..2 {
        if let Some(r) = rest.strip_prefix("\r\n").or_else(|| rest.strip_prefix('\n')) {
            rest = r;
        } else {
            break;
        }
    }

    let mut kv = std::collections::BTreeMap::<String, String>::new();
    for line in block.lines() {
        let line = line.trim_end_matches('\r');
        if line.trim().is_empty() {
            continue;
        }
        if let Some(i) = line.find(':') {
            let key = line[..i].trim();
            if !key.is_empty() {
                kv.insert(key.to_string(), line[i + 1..].trim().to_string());
            }
        }
    }
    let id = kv
        .get("id")
        .and_then(|s| s.parse::<i64>().ok())
        .ok_or_else(parse_err)?;
    let updated = kv
        .get("updated")
        .and_then(|s| s.parse::<i64>().ok())
        .ok_or_else(parse_err)?;
    let title = kv.get("title").ok_or_else(parse_err)?;
    Ok(MdDoc {
        id,
        title: decode_yaml_str(title),
        updated,
        body: rest.to_string(),
        locked: kv.get("locked").map(|s| s == "true").unwrap_or(false),
    })
}
