use super::*;
use serde_json::{Value, json};

const EMPTY: &str = r#"{"model":{"objects":[],"connections":[]},"views":[{"id":"landscape","positions":{},"connections":[]}]}"#;

fn example() -> String {
    json!({ "workspace": serde_json::from_str::<Value>(EMPTY).unwrap(), "event": { "type": "exampleLoaded", "edition": 2 } }).to_string()
}

#[test]
fn apply_loads_an_example_as_the_web_does() {
    let answer = ask("apply", &example());
    assert_eq!(answer, drillgram_core::wasm::apply_json(&example()));
    let objects = serde_json::from_str::<Value>(&answer).unwrap()["workspace"]["model"]["objects"].as_array().map_or(0, Vec::len);
    assert!(objects > 3, "the example has its boxes: {answer:.200}");
}

#[test]
fn every_function_of_the_web_is_there() {
    for name in ["apply", "roundtrip", "replay", "parse_history", "ported", "history_open", "history_adopt", "history_fork", "history_free", "history_do", "history_view", "history_kept", "drill_down", "breadcrumb", "read_workspace_file", "scene_of_view", "lines_of_view", "box_shape", "text_layout", "text_roles", "display_list", "plain_lines", "session_open", "session_set", "session_state", "session_shown", "session_look", "session_tool", "session_tools", "session_kept", "session_free", "canvas_rule", "session_noted", "keep_rule", "tutorial_step", "kind_details", "graph_layout", "lines_laid", "deletion_impact", "impact_text", "session_event", "session_editor", "picture_keep", "picture_pieces", "picture_hit", "picture_held", "picture_free", "picture_kept", "import_rule", "example_rule", "keep_ask", "home_ask", "work_give", "work_free", "landscape_of"] {
        let answer: Value = serde_json::from_str(&ask(name, "{}")).unwrap_or(Value::Null);
        assert!(answer.is_object() || answer.is_array(), "{name} answers JSON");
        assert_ne!(answer.get("error").and_then(Value::as_str), Some(&*format!("no function {name}")), "{name} is known");
    }
}

#[test]
fn text_is_laid_out_in_two_steps_the_app_measuring_what_no_font_of_the_core_draws() {
    let asks = json!([{ "op": "wrap", "role": "description", "text": "Ships \u{1f69a} today", "width": 60 }]);
    let first: Value = serde_json::from_str(&ask("text_layout", &json!({ "asks": asks }).to_string())).unwrap();
    assert_eq!(first, json!({ "needs": [["description", "\u{1f69a}"]] }));
    let second: Value = serde_json::from_str(&ask("text_layout", &json!({ "asks": asks, "widths": [["description", "\u{1f69a}", 14.0]] }).to_string())).unwrap();
    assert_eq!(second, json!({ "answers": [["Ships \u{1f69a}", "today"]] }), "{second}");
    // The core's roles as it says them, every one with its font (the app's `Core.Role`).
    let roles = ask("text_roles", "{}");
    assert_eq!(roles, drillgram_core::text::ask::roles_json("{}"));
    let roles: Value = serde_json::from_str(&roles).unwrap();
    let whole = |role: &Value| ["role", "family", "weight", "size"].iter().all(|key| role.get(key).is_some());
    assert!(roles.as_array().is_some_and(|all| all.len() > 1 && all.iter().all(whole)), "{roles}");
}

#[test]
fn a_name_the_core_does_not_have_is_an_error() {
    assert_eq!(ask("format_disk", "{}"), r#"{"error":"no function format_disk"}"#);
}

#[test]
fn the_c_function_answers_and_gives_back() {
    let name = std::ffi::CString::new("apply").unwrap();
    let request = example();
    let mut len = 0usize;
    let answer = unsafe { dg_ask(name.as_ptr(), request.as_ptr(), request.len(), &mut len) };
    let text = unsafe { std::str::from_utf8(std::slice::from_raw_parts(answer, len)).unwrap().to_string() };
    unsafe { dg_free(answer, len) };
    assert_eq!(text, ask("apply", &request));
}

#[test]
fn a_request_that_is_not_utf8_is_an_error() {
    let name = std::ffi::CString::new("apply").unwrap();
    let request = [0xffu8, 0xfe];
    let mut len = 0usize;
    let answer = unsafe { dg_ask(name.as_ptr(), request.as_ptr(), request.len(), &mut len) };
    let text = unsafe { std::str::from_utf8(std::slice::from_raw_parts(answer, len)).unwrap().to_string() };
    unsafe { dg_free(answer, len) };
    assert_eq!(text, r#"{"error":"the request is not UTF-8"}"#);
}

fn example_workspace() -> Value {
    serde_json::from_str::<Value>(&ask("apply", &example())).unwrap()["workspace"].clone()
}

#[test]
fn drill_down_opens_the_view_inside_a_box_as_the_web_does() {
    let request = json!({ "workspace": example_workspace(), "view": "landscape", "box": "WebShop" }).to_string();
    let answer = ask("drill_down", &request);
    assert_eq!(answer, drillgram_core::wasm::drill_down_json(&request));
    let said: Value = serde_json::from_str(&answer).unwrap();
    assert_eq!(said["viewId"], "inside-WebShop", "{answer:.200}");
    assert!(said["workspace"]["views"].is_array());
}

#[test]
fn drill_down_from_a_view_that_is_not_there_opens_none() {
    let request = json!({ "workspace": example_workspace(), "view": "gone", "box": "WebShop" }).to_string();
    assert_eq!(ask("drill_down", &request), r#"{"none":true}"#);
}

#[test]
fn breadcrumb_leads_from_the_overview_down_as_the_web_does() {
    let request = json!({ "workspace": example_workspace(), "view": "inside-WebShop" }).to_string();
    let answer = ask("breadcrumb", &request);
    assert_eq!(answer, drillgram_core::wasm::breadcrumb_json(&request));
    let ids: Vec<Value> = serde_json::from_str::<Value>(&answer).unwrap().as_array().unwrap().iter().map(|crumb| crumb["viewId"].clone()).collect();
    assert_eq!(ids, [json!("landscape"), json!("inside-WebShop")], "{answer}");
}

#[test]
fn read_workspace_file_reads_a_file_and_refuses_one_that_is_none() {
    let refused: Value = serde_json::from_str(&ask("read_workspace_file", "not a workspace")).unwrap();
    assert!(refused["refused"].is_string(), "{refused}");
    assert_eq!(ask("read_workspace_file", "[]"), drillgram_core::wasm::read_workspace_file_json("[]"));
    let file = json!({ "format": "drillgram-workspace", "version": 1, "name": " Shop ", "entries": [
        { "type": "cleared" },
        { "id": "e1", "type": "change", "at": "2026-12-21T10:00:00.000Z", "event": { "type": "exampleLoaded", "edition": 2 } },
    ] }).to_string();
    let read: Value = serde_json::from_str(&ask("read_workspace_file", &file)).unwrap();
    assert_eq!(read["name"], "Shop");
    assert_eq!(read["entries"].as_array().map(Vec::len), Some(1), "{read}");
}

#[test]
fn the_scene_of_a_view_is_the_cores_as_the_web_asks_for_it() {
    let request = json!({ "workspace": example_workspace(), "view": "landscape", "input": { "labelMeasure": { "perCharacter": 7, "height": 16 } } }).to_string();
    let answer = ask("scene_of_view", &request);
    assert_eq!(answer, drillgram_core::wasm::scene_of_view_json(&request));
    let cards = serde_json::from_str::<Value>(&answer).unwrap()["cards"].as_array().map_or(0, Vec::len);
    assert!(cards > 3, "the example's boxes are cards: {answer:.200}");
}

#[test]
fn the_lines_of_a_view_are_the_cores_as_the_web_asks_for_them() {
    let request = json!({ "workspace": example_workspace(), "view": "landscape", "hidden": [] }).to_string();
    let answer = ask("lines_of_view", &request);
    assert_eq!(answer, drillgram_core::wasm::lines_of_view_json(&request));
    let lines = serde_json::from_str::<Value>(&answer).unwrap().as_array().map_or(0, Vec::len);
    assert!(lines > 0, "the example's view has lines: {answer:.200}");
}

#[test]
fn a_box_shape_is_drawn_by_the_core_as_the_web_asks_for_it() {
    let request = json!({ "shape": "cylinder", "width": 120, "height": 80 }).to_string();
    let answer: Value = serde_json::from_str(&ask("box_shape", &request)).unwrap();
    assert!(answer["outline"].as_str().is_some_and(|outline| !outline.is_empty()), "{answer}");
    assert!(answer["lines"].as_array().is_some_and(|lines| !lines.is_empty()), "a cylinder has its rim: {answer}");
}

fn drawn(items: &Value) -> Vec<Value> {
    items.as_array().into_iter().flatten().flat_map(|item| std::iter::once(item.clone()).chain(drawn(&item["items"]))).collect()
}

#[test]
fn the_display_list_of_a_view_is_the_cores_as_the_web_asks_for_it() {
    let workspace = json!({ "model": { "objects": [{ "id": "Shop", "kind": "system", "name": "Shop" }], "connections": [] }, "views": [{ "id": "landscape", "positions": { "Shop": { "x": 40, "y": 40 } }, "connections": [] }] });
    let request = json!({ "workspace": workspace, "view": "landscape", "input": { "labelMeasure": { "perCharacter": 7, "height": 16 } }, "measure": { "perEm": 0.6 }, "icons": [] }).to_string();
    let answer = ask("display_list", &request);
    assert_eq!(answer, drillgram_core::wasm::display_list_json(&request));
    let items = drawn(&serde_json::from_str::<Value>(&answer).unwrap()["items"]);
    assert!(items.iter().any(|item| item["type"] == "text" && item["text"] == "Shop"), "the card's name is drawn: {answer:.400}");
    assert!(items.iter().any(|item| item["type"] == "rect" && item["fill"]["token"] == "card"), "the card's box is drawn: {answer:.400}");
}

#[test]
fn the_plain_lines_of_a_cards_markdown_are_the_cores() {
    let answer: Value = serde_json::from_str(&ask("plain_lines", &json!({ "text": "# Title\n\n- [x] done" }).to_string())).unwrap();
    assert_eq!(answer, json!(["Title", "\u{2611} done"]));
}

fn asked(name: &str, request: Value) -> Value {
    serde_json::from_str(&ask(name, &request.to_string())).unwrap()
}

#[test]
fn a_session_runs_the_agents_tools_and_is_let_go_of_as_the_web_asks() {
    let kept = asked("session_kept", json!({}))["kept"].as_u64().unwrap();
    let handle = asked("session_open", json!({ "base": example_workspace() }))["handle"].clone();
    assert!(handle.is_u64(), "a handle: {handle}");
    assert_eq!(asked("session_kept", json!({}))["kept"].as_u64(), Some(kept + 1));
    let tools = asked("session_tools", json!({}));
    assert!(tools.as_array().unwrap().iter().any(|tool| tool == "open_view"), "{tools}");
    assert_eq!(asked("session_set", json!({ "handle": handle, "locked": false })), json!({}));
    let read = asked("session_tool", json!({ "handle": handle, "name": "read_diagram", "at": "2026-12-21T10:00:00.000Z" }));
    assert!(read["answer"].is_object(), "{read:.300}");
    let opened = asked("session_tool", json!({ "handle": handle, "name": "open_view", "arguments": { "inside_box_id": "WebShop" }, "at": "2026-12-21T10:00:00.000Z" }));
    assert!(opened["answer"].is_object(), "{opened:.300}");
    let state = asked("session_state", json!({ "handle": handle }));
    assert_eq!(state["view"], "inside-WebShop", "{state:.300}");
    assert!(state["workspace"]["views"].is_array());
    assert_eq!(asked("session_free", json!({ "handle": handle })), json!({}));
    assert_eq!(asked("session_kept", json!({}))["kept"].as_u64(), Some(kept));
    let gone = asked("session_tool", json!({ "handle": handle, "name": "read_diagram", "at": "t" }));
    assert_eq!(gone["error"], format!("no session {handle}"));
    assert_eq!(asked("session_state", json!({ "handle": handle }))["error"], format!("no session {handle}"));
}

/// What stands around a view is the session's (`session_shown`): the wrapper opens no view of its own.
#[test]
fn the_wrapper_opens_no_view_of_its_own() {
    assert_eq!(ask("open_view", "{}"), r#"{"error":"no function open_view"}"#);
}

#[test]
fn a_session_says_how_its_view_is_looked_at() {
    let said = |name: &str, request: Value| serde_json::from_str::<Value>(&ask(name, &request.to_string())).unwrap();
    let handle = said("session_open", json!({ "base": example_workspace() }))["handle"].clone();
    let shown = said("session_shown", json!({ "handle": handle }));
    assert_eq!((&shown["camera"], &shown["selection"]), (&Value::Null, &json!({ "cards": [] })), "{shown:.200}");
    let canvas = json!({ "width": 390, "height": 760 });
    let fitted = said("session_look", json!({ "handle": handle, "do": "fit", "canvas": canvas }));
    assert!(fitted["camera"]["zoom"].as_f64().is_some_and(|zoom| zoom > 0.0), "{fitted}");
    let pressed = said("session_look", json!({ "handle": handle, "do": "press", "card": "WebShop" }));
    assert_eq!(pressed["selection"], json!({ "cards": ["WebShop"] }), "{pressed}");
    assert_eq!(pressed["camera"], fitted["camera"]);
    let sizes = said("canvas_rule", json!({ "op": "sizes", "zoom": 0.5 }));
    assert_eq!(sizes["label"], 20.0, "{sizes}");
}

/// A session opened with notes says the entries of its changes, and a workspace's file takes them:
/// the file played again is the session's history (#105, stage 4.4).
#[test]
fn a_sessions_entries_are_kept_in_its_file() {
    let file = r#"{"format":"drillgram-workspace","version":1,"name":"Shop","entries":[]}"#;
    let opened: Value = serde_json::from_str(&ask("session_open", r#"{"notes":true}"#)).unwrap();
    let handle = opened["handle"].clone();
    ask("session_set", &json!({ "handle": handle, "person": true }).to_string());
    let added: Value = serde_json::from_str(&ask("session_tool", &json!({ "handle": handle, "name": "add_box", "arguments": { "name": "Shop" }, "at": "2026-12-22T10:00:00.000Z" }).to_string())).unwrap();
    assert!(added["answer"]["id"].is_string(), "{added}");
    let noted: Value = serde_json::from_str(&ask("session_noted", &json!({ "handle": handle, "ids": ["e1"] }).to_string())).unwrap();
    assert_eq!(noted["left"], 0);
    let kept: Value = serde_json::from_str(&ask("keep_rule", &json!({ "op": "append", "text": file, "entries": noted["entries"], "at": "2026-12-22T10:00:01.000Z" }).to_string())).unwrap();
    let text = kept["text"].as_str().expect("the file's text");
    let read: Value = serde_json::from_str(&ask("read_workspace_file", text)).unwrap();
    assert_eq!(read["entries"][0]["id"], "e1");
    assert!(read["entries"][0].get("by").is_none(), "a person's change");
    ask("session_free", &json!({ "handle": handle }).to_string());
}

/// What the editor asks beside its canvas (#105): its menus, a person's comment, "Restore this version".
#[test]
fn a_sessions_menus_comments_and_restored_version_are_the_cores() {
    let handle = asked("session_open", json!({ "base": example_workspace(), "notes": true }))["handle"].clone();
    asked("session_set", json!({ "handle": handle, "person": true, "view": "view-1" }));
    let editor = |request: Value| {
        let mut request = request;
        request["handle"] = handle.clone();
        asked("session_editor", request)
    };
    assert_eq!(editor(json!({ "do": "notations" })), Value::Null, "a flow has none");
    let steps = editor(json!({ "do": "steps" }));
    assert!(steps["along"][0]["says"].as_str().is_some_and(|says| says.contains(" to ")), "{steps:.300}");
    asked("session_set", json!({ "handle": handle, "view": "landscape" }));
    assert!(editor(json!({ "do": "notations" }))["groups"][0]["choices"].is_array());
    assert_eq!(editor(json!({ "do": "interaction" })), Value::Null, "no interaction");
    assert_eq!(editor(json!({ "do": "sysmlView" })), Value::Null, "no SysML view");
    asked("session_tool", json!({ "handle": handle, "name": "create_interaction", "arguments": { "name": "Checkout", "lifeline_box_ids": ["Customer", "WebShop"] }, "at": "2026-12-26T09:59:00.000Z" }));
    let panel = editor(json!({ "do": "interaction" }));
    assert_eq!((&panel["kinds"][0], &panel["operators"][6]["asks"], &panel["timed"]), (&json!({ "kind": "sync", "label": "Synchronous call" }), &json!("interaction"), &json!(false)), "{panel}");
    assert_eq!(panel["operations"], json!({ "Customer": [], "WebShop": [] }));
    asked("session_set", json!({ "handle": handle, "view": "landscape" }));
    let started = json!({ "type": "started", "thread": "t1", "comment": "c1", "at": { "x": 5, "y": 6 }, "card": "WebShop", "author": "Ada", "text": "Why?" });
    assert_eq!(editor(json!({ "do": "comment", "event": started, "at": "2026-12-26T10:00:00.000Z" })), json!({ "changed": true }));
    let pins = editor(json!({ "do": "comments" }));
    assert_eq!((&pins["pins"][0]["comments"][0]["author"], &pins["pins"][0]["card"]["object"]), (&json!("Ada"), &json!("WebShop")), "{pins}");
    assert_eq!(editor(json!({ "do": "restore" })), json!({ "changed": false }), "nothing comes after");
    assert!(editor(json!({ "do": "dance" }))["refused"].is_string());
    asked("session_free", json!({ "handle": handle }));
}

#[test]
fn what_a_delete_takes_with_it_and_the_details_of_a_kind_are_the_cores() {
    let request = json!({ "workspace": example_workspace(), "view": "landscape", "objects": ["Customer"] });
    let said = asked("deletion_impact", request);
    assert_eq!(said["text"], "Deletes 3 connections, and takes it off 1 view.");
    assert_eq!(asked("kind_details", json!({ "kind": "person" }))["external"], true);
}

#[test]
fn a_session_takes_an_event_of_the_editors_own() {
    let handle = asked("session_open", json!({ "base": example_workspace() }))["handle"].clone();
    let event = json!({ "type": "cardsRemoved", "view": "landscape", "objects": ["AdNetwork"] });
    let done = asked("session_event", json!({ "handle": handle, "event": event, "at": "2026-12-22T10:00:00.000Z" }));
    assert_eq!(done, json!({ "changed": true }));
    asked("session_free", json!({ "handle": handle }));
}

/// A picture the core keeps for a live canvas (src/display/kept.rs): kept, its pieces, what lies at
/// a point, and freed again, so that `picture_kept` says none is left.
#[test]
fn a_kept_picture_is_painted_from_its_pieces_and_freed() {
    let kept = |answer: String| serde_json::from_str::<Value>(&answer).unwrap()["kept"].as_u64().unwrap();
    let before = kept(ask("picture_kept", "{}"));
    let workspace: Value = serde_json::from_str(&ask("apply", &example())).unwrap();
    let request = json!({ "workspace": workspace["workspace"], "view": "landscape", "measure": "core" });
    let answer: Value = serde_json::from_str(&ask("picture_keep", &request.to_string())).unwrap();
    let handle = answer["handle"].as_u64().unwrap_or_else(|| panic!("a handle: {answer:.300}"));
    assert!(answer["put"].as_array().is_some_and(|put| put.len() > 3), "every piece is new: {answer:.300}");
    assert_eq!(kept(ask("picture_kept", "{}")), before + 1);
    let pieces: Value = serde_json::from_str(&ask("picture_pieces", &json!({ "handle": handle }).to_string())).unwrap();
    let customer = pieces["pieces"].as_array().unwrap().iter().find(|p| p["thing"] == "Customer").expect("Customer's card");
    assert!(customer["items"].as_array().is_some_and(|items| !items.is_empty()));
    let room = &customer["rect"];
    let middle = json!({ "x": room["x"].as_f64().unwrap() + room["width"].as_f64().unwrap() / 2.0, "y": room["y"].as_f64().unwrap() + room["height"].as_f64().unwrap() / 2.0 });
    let hit: Value = serde_json::from_str(&ask("picture_hit", &json!({ "handle": handle, "at": middle, "finger": true }).to_string())).unwrap();
    assert_eq!(hit["hit"]["thing"], "Customer", "{hit}");
    assert_eq!(ask("picture_free", &json!({ "handle": handle }).to_string()), "{}");
    assert_eq!(kept(ask("picture_kept", "{}")), before, "none left");
}

/// A PNG of our own: its signature, the chunks given and its end; no check is read.
fn png(chunks: &[(&[u8; 4], &[u8])]) -> Vec<u8> {
    let mut bytes = b"\x89PNG\r\n\x1a\n".to_vec();
    for (kind, data) in chunks.iter().chain([&(b"IEND", &b""[..])]) {
        bytes.extend_from_slice(&(data.len() as u32).to_be_bytes());
        bytes.extend_from_slice(*kind);
        bytes.extend_from_slice(data);
        bytes.extend_from_slice(&[0; 4]);
    }
    bytes
}

#[test]
fn a_drawio_file_is_its_text_and_a_png_the_diagram_it_carries() {
    let carried = png(&[(b"tEXt", b"mxfile\0%3Cmxfile%3E%3C%2Fmxfile%3E")]);
    assert_eq!(ask_bytes("drawio_file", &carried), drillgram_core::import::drawio_of_png_json(&carried));
    let read: Value = serde_json::from_str(&ask_bytes("drawio_file", &carried)).unwrap();
    assert_eq!(read, json!({ "read": "<mxfile></mxfile>" }));
    let empty: Value = serde_json::from_str(&ask_bytes("drawio_file", &png(&[]))).unwrap();
    assert!(empty.get("refused").and_then(Value::as_str).is_some_and(|words| words.starts_with("This PNG holds no draw.io diagram.")), "{empty}");
    let text: Value = serde_json::from_str(&ask_bytes("drawio_file", "<mxfile></mxfile>".as_bytes())).unwrap();
    assert_eq!(text, json!({ "read": "<mxfile></mxfile>" }), "a file that is no PNG is its text");
    let none: Value = serde_json::from_str(&ask_bytes("nothing", b"")).unwrap();
    assert_eq!(none, json!({ "error": "no function nothing" }));
}

#[test]
fn import_rule_answers_as_the_core_does() {
    for asked in [r#"{"do":"formats"}"#, r#"{"do":"sysmlFiles","names":["g/b.sysml","g/a.sysml","g/README.md"],"folder":true}"#, r#"{"do":"readAs","format":"mermaid","text":"<mxfile/>"}"#] {
        assert_eq!(ask("import_rule", asked), drillgram_core::import::menu::rule_json(asked), "{asked}");
    }
}

#[test]
fn example_rule_answers_as_the_core_does() {
    for asked in [r#"{"do":"catalogue"}"#, r#"{"do":"nothing"}"#] {
        assert_eq!(ask("example_rule", asked), drillgram_core::catalogue::rule_json(asked), "{asked}");
    }
}

#[test]
fn a_folder_s_request_goes_step_by_step_on_this_thread() {
    let first: Value = serde_json::from_str(&ask("keep_ask", r#"{"in":"folder","method":"GET","path":"/workspaces","id":"x"}"#)).unwrap();
    assert_eq!(first["do"], "begin", "{first}");
    let work = first["work"].clone();
    let files: Value = serde_json::from_str(&ask("work_give", &json!({ "work": work, "given": { "now": 0 } }).to_string())).unwrap();
    assert!(files.get("work").is_some(), "{files}");
    assert_eq!(ask("work_free", &json!({ "work": work }).to_string()), "{}");
}
