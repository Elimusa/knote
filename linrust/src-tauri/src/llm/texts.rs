use std::sync::OnceLock;

use serde_json::Value;

static TABLES: OnceLock<Value> = OnceLock::new();

fn tables() -> &'static Value {
    TABLES.get_or_init(|| {
        serde_json::from_str(include_str!("../../assets/texts.json"))
            .expect("assets/texts.json must be valid JSON")
    })
}

fn table_for(locale: &str) -> &'static str {
    let l = locale.to_lowercase();
    if l.starts_with("zh") {
        "ZH"
    } else if l.starts_with("fr") {
        "FR"
    } else if l.starts_with("ru") {
        "RU"
    } else {
        "EN"
    }
}

pub fn body_text(key: &str, locale: &str, params: Option<&Value>) -> String {
    let mut s = tables()[table_for(locale)][key]
        .as_str()
        .unwrap_or("")
        .to_string();
    if let Some(Value::Object(map)) = params {
        for (k, v) in map {
            let value = match v {
                Value::String(x) => x.clone(),
                other => other.to_string(),
            };
            s = s.replace(&format!("{{{k}}}"), &value);
        }
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn four_locales_and_interpolation() {
        assert!(body_text("noModel", "zh-CN", None).contains("尚未配置模型"));
        assert!(body_text("noModel", "en-US", None).contains("no model"));
        assert!(body_text("noModel", "fr-FR", None).contains("aucun modèle"));
        assert!(body_text("noModel", "ru-RU", None).contains("модель"));
        let s = body_text("modelFailed", "zh-CN", Some(&json!({ "message": "超时" })));
        assert!(s.contains("超时"));
        assert!(!s.contains("{message}"));
    }
}
