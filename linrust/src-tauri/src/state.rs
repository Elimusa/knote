use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::Connection;

use crate::error::AppError;
use crate::files::{self, Paths};

pub struct Store {
    pub data_dir: PathBuf,
    pub conn: Connection,
    pub readonly: bool,
    pub healthy: bool,
}

pub struct AppState {
    pub fixed_dir: PathBuf,
    pub store: Mutex<Store>,
}

impl AppState {
    pub fn system_file(&self) -> PathBuf {
        self.fixed_dir.join("system.json")
    }

    pub fn set_data_dir_pointer(&self, dir: &Path) -> Result<(), AppError> {
        files::write_json(
            &self.system_file(),
            &serde_json::json!({ "dataDir": dir.to_string_lossy() }),
        )
    }

    pub fn with<T>(
        &self,
        f: impl FnOnce(&mut Store) -> Result<T, AppError>,
    ) -> Result<T, AppError> {
        let mut guard = self
            .store
            .lock()
            .map_err(|_| AppError::new("DB_NOT_OPEN", "store mutex poisoned"))?;
        f(&mut guard)
    }

    pub fn reopen(&self, dir: &Path) -> Result<(), AppError> {
        let opened = open_store(dir)?;
        let mut guard = self
            .store
            .lock()
            .map_err(|_| AppError::new("DB_NOT_OPEN", "store mutex poisoned"))?;
        *guard = opened;
        Ok(())
    }
}

impl Store {
    pub fn paths(&self) -> Paths {
        Paths::of(&self.data_dir)
    }

    pub fn assert_writable(&self) -> Result<(), AppError> {
        if !self.healthy {
            return Err(AppError::new("DB_NOT_OPEN", "user store is not open"));
        }
        if self.readonly {
            return Err(AppError::new(
                "STORE_READONLY",
                "data format is newer than this app; writes are disabled",
            ));
        }
        Ok(())
    }
}

pub fn data_dir_pointer(fixed_dir: &Path) -> Result<String, AppError> {
    let v = files::read_json(&fixed_dir.join("system.json"))?;
    Ok(v.and_then(|j| j.get("dataDir").and_then(|s| s.as_str()).map(str::to_string))
        .unwrap_or_default())
}

pub fn open_store(dir: &Path) -> Result<Store, AppError> {
    let paths = Paths::of(dir);
    paths.ensure_dirs()?;

    let readonly = ensure_manifest(&paths)?;
    let conn = crate::db::open_index(&paths.index_db())?;
    crate::tokenizer::set_custom_words(&crate::db::load_custom_words(&paths));
    if let Err(e) = crate::db::rebuild_if_needed(&conn, &paths) {
        tracing::warn!(error = %e, "index rebuild failed; search may be stale");
    }
    Ok(Store {
        data_dir: dir.to_path_buf(),
        conn,
        readonly,
        healthy: true,
    })
}

pub fn fallback_store(dir: &Path, cause: &AppError) -> Store {
    let conn = crate::db::open_index_in_memory().unwrap_or_else(|_| {
        Connection::open_in_memory().expect("in-memory sqlite must be available")
    });
    tracing::error!(error = %cause, dir = %dir.display(), "user store open failed");
    Store {
        data_dir: dir.to_path_buf(),
        conn,
        readonly: true,
        healthy: false,
    }
}

pub fn first_run_store() -> Store {
    let conn = crate::db::open_index_in_memory().unwrap_or_else(|_| {
        Connection::open_in_memory().expect("in-memory sqlite must be available")
    });
    Store {
        data_dir: PathBuf::new(),
        conn,
        readonly: true,
        healthy: false,
    }
}

fn ensure_manifest(paths: &Paths) -> Result<bool, AppError> {
    const CURRENT_FORMAT_VERSION: i64 = 2;
    let now = files::now_ms();
    match files::read_json(&paths.manifest())? {
        None => {
            files::write_json(
                &paths.manifest(),
                &serde_json::json!({
                    "formatVersion": CURRENT_FORMAT_VERSION,
                    "createdAt": now,
                    "updatedAt": now,
                    "app": { "lastWrittenBy": env!("CARGO_PKG_VERSION") }
                }),
            )?;
            Ok(false)
        }
        Some(v) => {
            let version = v
                .get("formatVersion")
                .and_then(serde_json::Value::as_i64)
                .ok_or_else(|| AppError::new("MANIFEST_INVALID", "manifest.formatVersion invalid"))?;
            if version > CURRENT_FORMAT_VERSION {
                tracing::warn!(version, "store opened READONLY (data newer than app)");
                return Ok(true);
            }
            if version < CURRENT_FORMAT_VERSION {
                let mut next = v.clone();
                next["formatVersion"] = serde_json::json!(CURRENT_FORMAT_VERSION);
                next["updatedAt"] = serde_json::json!(now);
                files::write_json(&paths.manifest(), &next)?;
            }
            Ok(false)
        }
    }
}
