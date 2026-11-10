use std::sync::OnceLock;

use chrono::{Datelike, Local};
use serde_json::{json, Value};

use crate::repos::LlmSnapshot;

use super::types::message;

const SUMMARY_PER_KIND: usize = 20;
const TITLE_CLIP: usize = 40;
const HISTORY_MAX: usize = 20;

static BOUNDARY: OnceLock<Value> = OnceLock::new();

fn boundary() -> &'static Value {
    BOUNDARY.get_or_init(|| {
        serde_json::from_str(include_str!("../../assets/web-boundary.json"))
            .expect("assets/web-boundary.json must be valid JSON")
    })
}

fn lang(locale: &str) -> &'static str {
    let l = locale.to_lowercase();
    if l.starts_with("zh") {
        "zh"
    } else if l.starts_with("fr") {
        "fr"
    } else if l.starts_with("ru") {
        "ru"
    } else {
        "en"
    }
}

fn weekday_name(idx: usize, locale: &str) -> &'static str {
    const ZH: [&str; 7] = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
    const EN: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const FR: [&str; 7] = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
    const RU: [&str; 7] = [
        "воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота",
    ];
    match lang(locale) {
        "zh" => ZH[idx],
        "fr" => FR[idx],
        "ru" => RU[idx],
        _ => EN[idx],
    }
}

fn now_text(locale: &str) -> String {
    let now = Local::now();
    let day = now.format("%Y-%m-%d").to_string();
    let time = now.format("%H:%M").to_string();
    let wd = weekday_name(now.weekday().num_days_from_sunday() as usize, locale);
    let mins = now.offset().local_minus_utc() / 60;
    let tz = format!(
        "UTC{}{:02}:{:02}",
        if mins < 0 { "-" } else { "+" },
        mins.abs() / 60,
        mins.abs() % 60
    );
    match lang(locale) {
        "zh" => format!("今天是 {day}，{wd}，现在 {time}（时区 {tz}）。"),
        "fr" => format!("Nous sommes le {day}, {wd}, il est {time} (fuseau {tz})."),
        "ru" => format!("Сегодня {day}, {wd}, сейчас {time} (часовой пояс {tz})."),
        _ => format!("Today is {day}, {wd}, current time {time} (timezone {tz})."),
    }
}

fn clip(s: &str, n: usize) -> String {
    let t: String = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars: Vec<char> = t.chars().collect();
    if chars.len() > n {
        format!("{}…", chars[..n].iter().collect::<String>())
    } else {
        t
    }
}

fn lock_mark(v: &Value) -> &'static str {
    if v.get("locked").and_then(Value::as_bool).unwrap_or(false) {
        " 🔒"
    } else {
        ""
    }
}

fn data_summary(locale: &str, snap: &LlmSnapshot) -> String {
    let tail = |v: &Vec<Value>| -> Vec<Value> {
        let n = v.len().min(SUMMARY_PER_KIND);
        v[v.len() - n..].to_vec()
    };
    let sch = tail(&snap.schedule);
    let notes = tail(&snap.notes);
    let essays = tail(&snap.essays);
    let empty = match lang(locale) {
        "zh" => "（空）",
        "fr" => "(vide)",
        "ru" => "(пусто)",
        _ => "(empty)",
    };
    let sch_lines = if sch.is_empty() {
        empty.to_string()
    } else {
        sch.iter()
            .map(|s| {
                format!(
                    "#{} {} {} {}{}",
                    s.get("id").and_then(Value::as_i64).unwrap_or(0),
                    s.get("day").and_then(Value::as_str).unwrap_or(""),
                    s.get("time").and_then(Value::as_str).unwrap_or(""),
                    clip(s.get("title").and_then(Value::as_str).unwrap_or(""), TITLE_CLIP),
                    lock_mark(s)
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
    };
    let lines = |v: &Vec<Value>| -> String {
        if v.is_empty() {
            empty.to_string()
        } else {
            v.iter()
                .map(|r| {
                    format!(
                        "#{} {}{}",
                        r.get("id").and_then(Value::as_i64).unwrap_or(0),
                        clip(r.get("title").and_then(Value::as_str).unwrap_or(""), TITLE_CLIP),
                        lock_mark(r)
                    )
                })
                .collect::<Vec<_>>()
                .join("\n")
        }
    };
    match lang(locale) {
        "zh" => format!(
            "日程（{} 条）：\n{}\n记事（{} 条）：\n{}\n随笔（{} 条）：\n{}",
            sch.len(), sch_lines, notes.len(), lines(&notes), essays.len(), lines(&essays)
        ),
        "fr" => format!(
            "Agenda ({} éléments) :\n{}\nNotes ({} éléments) :\n{}\nTextes ({} éléments) :\n{}",
            sch.len(), sch_lines, notes.len(), lines(&notes), essays.len(), lines(&essays)
        ),
        "ru" => format!(
            "Расписание ({} эл.):\n{}\nЗаметки ({} эл.):\n{}\nЭссе ({} эл.):\n{}",
            sch.len(), sch_lines, notes.len(), lines(&notes), essays.len(), lines(&essays)
        ),
        _ => format!(
            "Schedule ({} items):\n{}\nNotes ({} items):\n{}\nEssays ({} items):\n{}",
            sch.len(), sch_lines, notes.len(), lines(&notes), essays.len(), lines(&essays)
        ),
    }
}

fn template_for(locale: &str) -> &'static str {
    match lang(locale) {
        "zh" => include_str!("../../assets/prompt.zh.txt"),
        "fr" => include_str!("../../assets/prompt.fr.txt"),
        "ru" => include_str!("../../assets/prompt.ru.txt"),
        _ => include_str!("../../assets/prompt.en.txt"),
    }
}

fn web_boundary(locale: &str, web_on: bool) -> String {
    boundary()[lang(locale)][if web_on { "on" } else { "off" }]
        .as_str()
        .unwrap_or("")
        .to_string()
}

pub fn build_system_prompt(locale: &str, web_on: bool, snap: &LlmSnapshot) -> String {
    let mut s = template_for(locale)
        .replace("{{now}}", &now_text(locale))
        .replace("{{web}}", &web_boundary(locale, web_on))
        .replace("{{summary}}", &data_summary(locale, snap))
        .replace("{{per}}", &SUMMARY_PER_KIND.to_string());
    if s.chars().count() > 6000 {
        s = s.chars().take(6000).collect();
    }
    s
}

pub fn build_messages(
    user_text: &str,
    locale: &str,
    web_on: bool,
    images: &[String],
    snap: &LlmSnapshot,
) -> Vec<Value> {
    let system = build_system_prompt(locale, web_on, snap);
    let mut out = vec![message("system", &system)];
    let history = &snap.messages;
    let tail_len = history.len().min(HISTORY_MAX);
    let start = history.len() - tail_len;
    for m in &history[start..] {
        let role = m.get("role").and_then(Value::as_str).unwrap_or("user");
        let text = m.get("text").and_then(Value::as_str).unwrap_or("");
        out.push(message(if role == "user" { "user" } else { "assistant" }, text));
    }
    let mut user = message("user", user_text);
    if !images.is_empty() {
        user["images"] = json!(images);
    }
    out.push(user);
    out
}

pub fn is_iso_day(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

pub fn is_hhmm(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 5 || b[2] != b':' || !b[0..2].iter().all(u8::is_ascii_digit) || !b[3..5].iter().all(u8::is_ascii_digit) {
        return false;
    }
    let h: u32 = s[0..2].parse().unwrap_or(99);
    let m: u32 = s[3..5].parse().unwrap_or(99);
    h <= 23 && m <= 59
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validators_match_shared_datetime() {
        assert!(is_iso_day("2026-11-06"));
        assert!(!is_iso_day("2026-1-6"));
        assert!(!is_iso_day("明天"));
        assert!(is_hhmm("15:30"));
        assert!(is_hhmm("00:00"));
        assert!(!is_hhmm("24:00"));
        assert!(!is_hhmm("12:60"));
        assert!(!is_hhmm("9:00"));
    }

    #[test]
    fn prompt_substitutes_all_placeholders() {
        let snap = crate::repos::LlmSnapshot::empty_for_test();
        let p = build_system_prompt("zh-CN", false, &snap);
        assert!(!p.contains("{{now}}"));
        assert!(!p.contains("{{web}}"));
        assert!(!p.contains("{{summary}}"));
        assert!(!p.contains("{{per}}"));
        assert!(p.contains("不能联网搜索"));
        let p2 = build_system_prompt("en-US", true, &snap);
        assert!(p2.contains("web_search"));
    }
}
