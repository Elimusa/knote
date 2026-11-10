use std::path::PathBuf;

use serde_json::{json, Value};

use crate::{attachments, db, files, repos, state};

fn temp_dir(tag: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("knote-test-{tag}-{}", files::now_ms()));
    let _ = std::fs::remove_dir_all(&p);
    p
}

fn id_of(v: &Value) -> i64 {
    v.get("id").and_then(Value::as_i64).expect("row.id")
}

fn items(v: &Value) -> &Vec<Value> {
    v.get("items")
        .and_then(Value::as_array)
        .expect("items array")
}

#[test]
fn md_front_matter_round_trip() {
    let doc = files::MdDoc {
        id: 1700000000123,
        title: "含:冒号 \"引号\"\n与换行".to_string(),
        updated: 1700000000456,
        body: "# 标题\n\n正文 **加粗**\n".to_string(),
        locked: true,
    };
    let text = files::encode_md(&doc);
    assert!(text.starts_with("---\n"), "front matter missing: {text}");
    assert!(text.contains("locked: true"));
    let back = files::decode_md(&text).expect("decode md");
    assert_eq!(back.id, doc.id);
    assert_eq!(back.updated, doc.updated);
    assert_eq!(back.title, doc.title);
    assert_eq!(back.body, doc.body);
    assert!(back.locked);
}

#[test]
fn source_files_are_readable_as_a_megalith_style_data_dir() {
    let dir = temp_dir("compat");
    let paths = files::Paths::of(&dir);
    paths.ensure_dirs().expect("dirs");
    files::write_json(&paths.manifest(), &json!({ "formatVersion": 2 })).unwrap();
    let doc = files::MdDoc {
        id: 111,
        title: "旧版记事".into(),
        updated: 1700000000000,
        body: "跨版本正文".into(),
        locked: false,
    };
    files::write_atomic(&paths.note_file(111), files::encode_md(&doc).as_bytes()).unwrap();
    files::write_json(
        &paths.schedule(),
        &json!({ "items": [{ "id": 222, "day": "2026-01-02", "time": "09:30",
                             "title": "旧版日程", "detail": "", "done": false }] }),
    )
    .unwrap();

    let mut s = state::open_store(&dir).expect("open existing user dir");
    let notes = items(&repos::notes_list(&mut s, &json!({})).unwrap()).clone();
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0]["title"], "旧版记事");
    assert_eq!(notes[0]["content"], "跨版本正文");
    let sch = items(&repos::schedule_list(&mut s, &json!({})).unwrap()).clone();
    assert_eq!(sch.len(), 1);
    assert_eq!(sch[0]["day"], "2026-01-02");
    let hits = db::search_rich(&s.conn, &s.paths(), "跨版本", &[]).unwrap()["hits"]
        .as_array()
        .unwrap()
        .len();
    assert_eq!(hits, 1, "rebuild must index pre-existing source files");
    drop(s);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn local_crud_lock_trash_restore_and_search() {
    let dir = temp_dir("crud");
    let mut s = state::open_store(&dir).expect("open store");
    let empty = &json!({});

    let note = repos::note_create(&mut s, &json!({ "title": "会议记录", "content": "明天开会讨论预算" })).unwrap();
    let nid = id_of(&note);
    assert_eq!(note["title"], "会议记录");
    assert_eq!(items(&repos::notes_list(&mut s, empty).unwrap()).len(), 1);
    assert!(repos::note_create(&mut s, &json!({ "title": "  ", "content": "x" })).is_err());

    let updated = repos::note_update(&mut s, &json!({ "id": nid, "content": "明天开会讨论预算与人力" })).unwrap();
    assert_eq!(updated["content"], "明天开会讨论预算与人力");

    repos::item_set_lock(&mut s, &json!({ "kind": "notes", "id": nid, "locked": true })).unwrap();
    assert!(repos::note_update(&mut s, &json!({ "id": nid, "title": "x" })).is_err());
    assert!(repos::note_delete(&mut s, &json!({ "id": nid })).is_err());
    repos::item_set_lock(&mut s, &json!({ "kind": "notes", "id": nid, "locked": false })).unwrap();

    repos::note_delete(&mut s, &json!({ "id": nid })).unwrap();
    assert_eq!(items(&repos::notes_list(&mut s, empty).unwrap()).len(), 0);
    let trash = items(&repos::trash_list(&mut s, empty).unwrap()).clone();
    assert_eq!(trash.len(), 1);
    assert_eq!(trash[0]["kind"], "notes");
    repos::trash_restore(&mut s, &json!({ "kind": "notes", "id": nid })).unwrap();
    let restored = items(&repos::notes_list(&mut s, empty).unwrap()).clone();
    assert_eq!(restored.len(), 1);
    assert_eq!(restored[0]["title"], "会议记录");

    let hits = db::search_rich(&s.conn, &s.paths(), "会议", &[]).unwrap()["hits"]
        .as_array()
        .unwrap()
        .clone();
    assert_eq!(hits.len(), 1, "中文两字词 '会议' 应命中：{hits:?}");
    assert_eq!(hits[0]["id"], json!(nid));

    let sch = repos::schedule_create(
        &mut s,
        &json!({ "day": "2026-03-01", "time": "09:00", "title": "周会", "detail": "汇报进度" }),
    )
    .unwrap();
    let sid = id_of(&sch);
    assert!(repos::schedule_create(&mut s, &json!({ "day": "2026/03/01", "time": "9:00", "title": "x" })).is_err());
    repos::schedule_toggle(&mut s, &json!({ "id": sid })).unwrap();
    let row = items(&repos::schedule_list(&mut s, empty).unwrap())[0].clone();
    assert_eq!(row["done"], true);
    repos::schedule_delete(&mut s, &json!({ "id": sid })).unwrap();
    assert_eq!(items(&repos::schedule_list(&mut s, empty).unwrap()).len(), 0);
    repos::trash_restore(&mut s, &json!({ "kind": "schedule", "id": sid })).unwrap();
    assert_eq!(items(&repos::schedule_list(&mut s, empty).unwrap()).len(), 1);

    let essay = repos::essay_create(&mut s, &json!({ "title": "随笔", "body": "随便写点" })).unwrap();
    assert_eq!(items(&repos::essays_list(&mut s, empty).unwrap()).len(), 1);
    repos::essay_delete(&mut s, &json!({ "id": id_of(&essay) })).unwrap();
    assert_eq!(items(&repos::essays_list(&mut s, empty).unwrap()).len(), 0);

    let c1 = repos::conv_create(&mut s, empty).unwrap();
    let c1id = id_of(&c1);
    let c2 = repos::conv_create(&mut s, empty).unwrap();
    let c2id = id_of(&c2);
    let list = repos::conv_list(&mut s, empty).unwrap();
    assert_eq!(list["currentConvId"], json!(c2id));
    assert_eq!(list["conversations"].as_array().unwrap().len(), 2);
    assert!(repos::conv_rename(&mut s, &json!({ "id": c1id, "title": "" })).is_err());
    repos::conv_rename(&mut s, &json!({ "id": c1id, "title": "  项目讨论  " })).unwrap();
    repos::conv_switch(&mut s, &json!({ "id": c1id })).unwrap();
    let after = repos::conv_delete(&mut s, &json!({ "id": c2id })).unwrap();
    assert_eq!(after["currentConvId"], json!(c1id));
    let msgs = repos::msg_list(&mut s, &json!({ "convId": c1id })).unwrap();
    assert_eq!(msgs["messages"].as_array().unwrap().len(), 0);

    let p = repos::profile_get(&mut s, empty).unwrap();
    repos::profile_save(&mut s, &json!({ "profile": { "lang": "en", "theme": "light", "llmTimeout": 30 } })).unwrap();
    let p2 = repos::profile_get(&mut s, empty).unwrap();
    assert_eq!(p2["lang"], "en");
    assert_eq!(p2["theme"], "light");
    assert_eq!(p2["llmTimeout"], 30);
    assert_eq!(p2["currentConvId"], p["currentConvId"], "局部保存不能丢其它字段");

    let m = repos::model_save(&mut s, &json!({ "name": "本地模型", "url": "http://localhost:11434",
        "key": "sk-secret-123456", "model": "qwen", "protocol": "chat", "vision": false })).unwrap();
    let mid = id_of(&m);
    let ml = repos::model_list(&mut s, empty).unwrap();
    assert_eq!(ml["currentModelId"], json!(mid), "第一个模型应自动成为当前模型");
    assert!(ml["models"][0]["key"].as_str().unwrap().contains('•'), "key 必须掩码");
    assert_eq!(repos::model_get(&mut s, &json!({ "id": mid })).unwrap()["key"], "sk-secret-123456");
    repos::model_save(&mut s, &json!({ "id": mid, "name": "改名", "key": "sk••••3456" })).unwrap();
    assert_eq!(repos::model_get(&mut s, &json!({ "id": mid })).unwrap()["key"], "sk-secret-123456");

    let web = repos::web_entry_save(&mut s, &json!({ "provider": "bocha", "key": "abcd1234efgh",
        "endpoint": "", "enabled": true })).unwrap();
    assert!(web["items"][0]["key"].as_str().unwrap().contains('•'));
    let web2 = repos::web_global_save(&mut s, &json!({ "confirmBeforeWeb": true, "maxRounds": 9 })).unwrap();
    assert_eq!(web2["maxRounds"], 6, "maxRounds 硬上限 6");
    assert_eq!(web2["confirmBeforeWeb"], true);

    let dict = repos::search_dict_save(&mut s, &json!({ "words": ["预算", "预算", "  ", "人力"] })).unwrap();
    assert_eq!(dict["words"], json!(["预算", "人力"]));
    assert_eq!(repos::search_dict_get(&mut s, empty).unwrap()["words"], json!(["预算", "人力"]));

    let data_url = "data:text/plain;base64,aGVsbG8=";
    let a = attachments::att_write(&mut s, &json!({ "dataUrl": data_url, "name": "a.txt", "kind": "file" })).unwrap();
    assert_eq!(a["size"], 5);
    assert_eq!(a["ref"].as_str().unwrap().len(), 16);
    let b = attachments::att_write(&mut s, &json!({ "dataUrl": data_url, "name": "b.txt", "kind": "file" })).unwrap();
    assert_eq!(a["ref"], b["ref"], "同内容必须去重");
    let read = attachments::att_read(&mut s, &json!({ "ref": a["ref"], "mime": "text/plain" })).unwrap();
    assert_eq!(read["dataUrl"], data_url);
    assert!(attachments::att_read(&mut s, &json!({ "ref": "../../profile.json" })).is_err());
    assert_eq!(files::list_files(&s.paths().attachments_dir(), "").len(), 1);

    let diag = repos::export_diagnostics(&mut s, empty).unwrap();
    assert_eq!(diag["store"]["sources"]["notes"], 1);
    assert_eq!(diag["store"]["formatVersion"], 2);
    assert_eq!(diag["app"]["name"], "Knote");

    drop(s);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn readonly_guard_blocks_writes_but_allows_reads() {
    let dir = temp_dir("readonly");
    let paths = files::Paths::of(&dir);
    paths.ensure_dirs().unwrap();
    files::write_json(&paths.manifest(), &json!({ "formatVersion": 99 })).unwrap();
    let mut s = state::open_store(&dir).unwrap();
    assert!(s.readonly);
    assert!(repos::notes_list(&mut s, &json!({})).is_ok());
    assert!(repos::note_create(&mut s, &json!({ "title": "x", "content": "y" })).is_err());
    drop(s);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn chat_persistence_snapshot_and_message_patch() {
    let dir = temp_dir("chat");
    let mut s = state::open_store(&dir).expect("open store");
    let empty = &json!({});
    let cid = id_of(&repos::conv_create(&mut s, empty).unwrap());

    let snap0 = repos::llm_snapshot(&s, cid).unwrap();
    assert!(snap0.messages.is_empty());
    assert!(snap0.model.is_none(), "没配模型时快照里必须是 None");
    assert!(!snap0.web_enabled);
    assert_eq!(snap0.profile["lang"], "zh-CN");

    let mut p = repos::profile_get(&mut s, empty).unwrap();
    p["currentModelId"] = Value::Null;
    p["defaultModelId"] = json!(4242);
    repos::profile_save(&mut s, &json!({ "profile": p })).unwrap();
    assert!(repos::current_model(&s).unwrap().is_none());
    assert_eq!(repos::model_list(&mut s, empty).unwrap()["currentModelId"], Value::Null);

    let atts = json!([{ "name": "a.txt", "size": 5, "kind": "file",
                       "dataUrl": "data:text/plain;base64,aGVsbG8=" }]);
    let user_id = repos::append_message(&mut s, cid, "user", "帮我记一下明天的周会", &atts).unwrap();
    let ai_id = repos::append_message(&mut s, cid, "ai", "", &Value::Null).unwrap();
    assert_ne!(user_id, ai_id, "同一毫秒连发两条也不能撞 id");
    repos::set_current_conv(&mut s, cid).unwrap();

    let conv = repos::conv_list(&mut s, empty).unwrap();
    assert_eq!(conv["currentConvId"], json!(cid));
    let msgs = repos::msg_list(&mut s, &json!({ "convId": cid })).unwrap()["messages"]
        .as_array()
        .unwrap()
        .clone();
    assert_eq!(msgs.len(), 2);
    assert_eq!(msgs[0]["role"], "user");
    assert_eq!(msgs[0]["atts"][0]["ref"].as_str().unwrap().len(), 16);
    assert!(msgs[0]["atts"][0].get("dataUrl").is_none(), "dataUrl 不应重复落盘");
    assert_eq!(msgs[1]["text"], "");

    let with_image = json!([
        { "name": "p.png", "size": 3, "kind": "image", "dataUrl": "data:image/png;base64,AAAA" },
        { "name": "a.txt", "size": 5, "kind": "file", "dataUrl": "data:text/plain;base64,aGVsbG8=" }
    ]);
    assert_eq!(repos::image_data_urls(&s, &with_image).len(), 1);

    repos::update_message(
        &mut s,
        ai_id,
        &json!({ "text": "已记录", "act": [{ "v": 2, "key": "act.noteAdded" }],
                 "reasoning": "想过", "web": { "sources": [] } }),
    )
    .unwrap();
    let after = repos::msg_list(&mut s, &json!({ "convId": cid })).unwrap()["messages"]
        .as_array()
        .unwrap()
        .clone();
    assert_eq!(after[1]["text"], "已记录");
    assert_eq!(after[1]["act"][0]["key"], "act.noteAdded");
    assert_eq!(after[1]["reasoning"], "想过");
    assert!(after[1]["web"].is_object());
    assert_eq!(after[1]["role"], "ai", "回填不得改角色");
    assert_eq!(after[1]["ts"], msgs[1]["ts"], "回填不得改时间戳");

    let snap1 = repos::llm_snapshot(&s, cid).unwrap();
    assert_eq!(snap1.messages.len(), 2);
    assert_eq!(snap1.messages[1]["text"], "已记录");

    repos::web_entry_save(
        &mut s,
        &json!({ "provider": "bocha", "key": "secret-key", "endpoint": "", "enabled": true }),
    )
    .unwrap();
    repos::web_global_save(&mut s, &json!({ "confirmBeforeWeb": true, "maxRounds": 4 })).unwrap();
    let diag = repos::export_diagnostics(&mut s, empty).unwrap();
    assert_eq!(diag["web"]["entries"], 1);
    assert_eq!(diag["web"]["available"], true);
    assert_eq!(diag["web"]["confirmBeforeWeb"], true);
    assert_eq!(diag["web"]["maxRounds"], 4);
    assert!(!diag.to_string().contains("secret-key"), "诊断包不能含 API Key");

    drop(s);
    let _ = std::fs::remove_dir_all(&dir);
}
