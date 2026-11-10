use serde::Serialize;

use crate::error::{AppError, ErrorDto};

#[derive(Debug, Serialize)]
pub struct IpcResult<T: Serialize> {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<ErrorDto>,
}

impl<T: Serialize> IpcResult<T> {
    pub fn ok(data: T) -> Self {
        Self {
            ok: true,
            data: Some(data),
            error: None,
        }
    }
}

impl<T: Serialize> From<Result<T, AppError>> for IpcResult<T> {
    fn from(r: Result<T, AppError>) -> Self {
        match r {
            Ok(data) => IpcResult::ok(data),
            Err(e) => {
                tracing::warn!(code = %e, "ipc error");
                Self {
                    ok: false,
                    data: None,
                    error: Some(e.dto()),
                }
            }
        }
    }
}
