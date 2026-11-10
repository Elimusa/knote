use std::collections::HashMap;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Mutex;

use serde_json::json;
use tauri::{AppHandle, Emitter};
use tokio::sync::{oneshot, watch};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChatStatus {
    Online,
    Offline,
    Misconfigured,
    Limited,
}

impl ChatStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Online => "online",
            Self::Offline => "offline",
            Self::Misconfigured => "misconfigured",
            Self::Limited => "limited",
        }
    }

    pub fn from_code(code: &str) -> Option<Self> {
        let c = code.strip_prefix("MEGALITH_").unwrap_or(code);
        match c {
            "MODEL_REQUEST_FAILED" | "MODEL_TIMEOUT" => Some(Self::Offline),
            "MODEL_AUTH_FAILED" | "MODEL_NOT_FOUND" => Some(Self::Misconfigured),
            "MODEL_RATE_LIMITED" | "MODEL_SERVER_ERROR" => Some(Self::Limited),
            _ => None,
        }
    }
}

pub struct ChatState {
    status: Mutex<ChatStatus>,
    inflight: Mutex<HashMap<i64, watch::Sender<bool>>>,
    confirms: Mutex<HashMap<i64, oneshot::Sender<bool>>>,
    seq: AtomicI64,
}

impl ChatState {
    pub fn new(initial: ChatStatus) -> Self {
        Self {
            status: Mutex::new(initial),
            inflight: Mutex::new(HashMap::new()),
            confirms: Mutex::new(HashMap::new()),
            seq: AtomicI64::new(0),
        }
    }

    pub fn status(&self) -> ChatStatus {
        *self.status.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub fn set_status(&self, app: &AppHandle, s: ChatStatus) {
        {
            let mut cur = self.status.lock().unwrap_or_else(|p| p.into_inner());
            if *cur == s {
                return;
            }
            *cur = s;
        }
        let _ = app.emit("chat:status", json!({ "status": s.as_str() }));
    }

    pub fn on_success(&self, app: &AppHandle) {
        self.set_status(app, ChatStatus::Online);
    }

    pub fn on_error_code(&self, app: &AppHandle, code: &str) {
        if let Some(s) = ChatStatus::from_code(code) {
            self.set_status(app, s);
        }
    }

    pub fn begin(&self, conv_id: i64) -> watch::Receiver<bool> {
        let (tx, rx) = watch::channel(false);
        let mut map = self.inflight.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(old) = map.remove(&conv_id) {
            let _ = old.send(true);
        }
        map.insert(conv_id, tx);
        rx
    }

    pub fn end(&self, conv_id: i64) {
        let _ = self
            .inflight
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(&conv_id);
    }

    pub fn stop(&self, conv_id: i64) {
        if let Some(tx) = self
            .inflight
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(&conv_id)
        {
            let _ = tx.send(true);
        }
    }

    pub fn new_confirm(&self) -> (i64, oneshot::Receiver<bool>) {
        let id = self.seq.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, rx) = oneshot::channel();
        self.confirms
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .insert(id, tx);
        (id, rx)
    }

    pub fn reply_confirm(&self, id: i64, allowed: bool) {
        if let Some(tx) = self
            .confirms
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(&id)
        {
            let _ = tx.send(allowed);
        }
    }

    pub fn drop_confirm(&self, id: i64) {
        let _ = self
            .confirms
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(&id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn web_codes_do_not_change_ai_status() {
        assert_eq!(ChatStatus::from_code("MEGALITH_WEB_SEARCH_FAILED"), None);
        assert_eq!(ChatStatus::from_code("MEGALITH_MODEL_BAD_RESPONSE"), None);
        assert_eq!(ChatStatus::from_code("MODEL_TIMEOUT"), Some(ChatStatus::Offline));
        assert_eq!(ChatStatus::from_code("MEGALITH_MODEL_AUTH_FAILED"), Some(ChatStatus::Misconfigured));
        assert_eq!(ChatStatus::from_code("MODEL_RATE_LIMITED"), Some(ChatStatus::Limited));
    }
}
