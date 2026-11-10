use serde::Serialize;
use std::collections::BTreeMap;

pub type ParamValue = serde_json::Value;
pub type ErrParams = BTreeMap<String, ParamValue>;

#[derive(Debug, Clone, Serialize)]
pub struct ErrorDto {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<ErrParams>,
}

#[derive(Debug, Clone)]
pub struct AppError {
    code: String,
    message: String,
    params: Option<ErrParams>,
}

impl AppError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: format!("MEGALITH_{code}"),
            message: message.into(),
            params: None,
        }
    }

    pub fn with_param(mut self, key: impl Into<String>, value: impl Into<ParamValue>) -> Self {
        self.params
            .get_or_insert_with(BTreeMap::new)
            .insert(key.into(), value.into());
        self
    }

    pub fn code(&self) -> &str {
        &self.code
    }

    pub fn message(&self) -> &str {
        &self.message
    }

    pub fn params(&self) -> Option<&ErrParams> {
        self.params.as_ref()
    }

    #[cfg(test)]
    pub fn short_code(&self) -> &str {
        self.code.strip_prefix("MEGALITH_").unwrap_or(&self.code)
    }

    pub fn dto(&self) -> ErrorDto {
        ErrorDto {
            code: self.code.clone(),
            message: self.message.clone(),
            params: self.params.clone(),
        }
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

impl From<rusqlite::Error> for AppError {
    fn from(e: rusqlite::Error) -> Self {
        tracing::error!(error = %e, "database error");
        AppError::new("DB_QUERY_FAILED", format!("database error: {e}"))
    }
}
