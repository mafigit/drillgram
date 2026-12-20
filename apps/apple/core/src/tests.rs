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
    for name in ["apply", "roundtrip", "replay", "parse_history", "ported", "history_open", "history_adopt", "history_fork", "history_free", "history_do", "history_view", "history_kept"] {
        let answer: Value = serde_json::from_str(&ask(name, "{}")).unwrap_or(Value::Null);
        assert!(answer.is_object() || answer.is_array(), "{name} answers JSON");
        assert_ne!(answer.get("error").and_then(Value::as_str), Some(&*format!("no function {name}")), "{name} is known");
    }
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
