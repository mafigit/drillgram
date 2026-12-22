//! The core for the Apple apps: `packages/core` linked in as a static library.
//!
//! One C function, `dg_ask`: a function of the core by name and its request as UTF-8 JSON in, its
//! answer as UTF-8 JSON out, as the web asks the WebAssembly module (`packages/core/js/index.ts`).
//! The answer is the caller's to give back with `dg_free`. Pointers here are 64 bits wide, so the
//! module's own `apply` and friends, which pack a pointer and a length into one `u64`, are not used.

use drillgram_core::{boxes, histories, session, text, tutorial, wasm};
use serde_json::{Value, json};

/// The answer to `request` from the function of the core called `name`.
pub fn ask(name: &str, request: &str) -> String {
    let function: fn(&str) -> String = match name {
        "apply" => wasm::apply_json,
        "roundtrip" => wasm::roundtrip_json,
        "replay" => wasm::replay_json,
        "parse_history" => wasm::parse_history_json,
        "ported" => wasm::ported_json,
        "drill_down" => wasm::drill_down_json,
        "breadcrumb" => wasm::breadcrumb_json,
        "read_workspace_file" => wasm::read_workspace_file_json,
        "scene_of_view" => wasm::scene_of_view_json,
        "lines_of_view" => wasm::lines_of_view_json,
        "box_shape" => wasm::box_shape_json,
        "display_list" => wasm::display_list_json,
        "plain_lines" => wasm::plain_lines_json,
        "text_layout" => text::ask::layout_json,
        "text_roles" => text::ask::roles_json,
        "history_open" => histories::open_json,
        "history_adopt" => histories::adopt_json,
        "history_fork" => histories::fork_json,
        "history_free" => histories::free_json,
        "history_do" => histories::do_json,
        "history_view" => histories::view_json,
        "history_kept" => histories::kept_json,
        "session_open" => session::open_json,
        "session_set" => session::set_json,
        "session_state" => session::state_json,
        "session_shown" => session::shown_json,
        "session_tool" => session::tool_json,
        "session_tools" => session::tools_json,
        "session_kept" => session::kept_json,
        "session_free" => session::free_json,
        "open_view" => open_view_json,
        "tutorial_step" => tutorial::ask::step_json,
        _ => return json!({ "error": format!("no function {name}") }).to_string(),
    };
    function(request)
}

/// `{workspace, view}` → `{workspace, viewId}`: the view opened in the workspace as a session
/// opens the view it was asked for (`Session::opened` in packages/core/src/session/mod.rs): a view
/// inside a box made with the views around it, one that is not there the Overview. A session gives
/// the history's workspace and the view (`session_state`), not that view opened in it.
fn open_view_json(request: &str) -> String {
    let asked: Value = match serde_json::from_str(request) {
        Ok(asked) => asked,
        Err(why) => return json!({ "error": format!("no workspace and view: {why}") }).to_string(),
    };
    let (Some(workspace), Some(view)) = (asked.get("workspace").cloned(), asked["view"].as_str()) else {
        return json!({ "error": "no workspace and view" }).to_string();
    };
    let workspace: drillgram_core::model::Workspace = match serde_json::from_value(workspace) {
        Ok(workspace) => workspace,
        Err(why) => return json!({ "error": format!("no workspace: {why}") }).to_string(),
    };
    match boxes::open_view(&workspace, view) {
        Ok(opened) => {
            let id = if opened.views.iter().any(|v| v.id == view) { view } else { "landscape" };
            json!({ "workspace": opened.as_ref(), "viewId": id }).to_string()
        }
        Err(drillgram_core::event::NotApplied::Unported(why)) => json!({ "unported": why }).to_string(),
        Err(drillgram_core::event::NotApplied::Odd(why)) => json!({ "odd": why }).to_string(),
    }
}

/// Asks the core: `name` a C string, `request` `len` bytes of UTF-8 JSON. Writes the answer's
/// length to `answer_len` and returns the answer, never null, to give back with [`dg_free`].
///
/// # Safety
/// `name` is a C string, `request` points to `len` readable bytes, `answer_len` to a `usize`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dg_ask(name: *const std::ffi::c_char, request: *const u8, len: usize, answer_len: *mut usize) -> *mut u8 {
    let name = unsafe { std::ffi::CStr::from_ptr(name) }.to_string_lossy();
    let bytes = if len == 0 { &[][..] } else { unsafe { std::slice::from_raw_parts(request, len) } };
    let answer = match std::str::from_utf8(bytes) {
        Ok(text) => ask(&name, text),
        Err(_) => r#"{"error":"the request is not UTF-8"}"#.to_string(),
    };
    let mut answer = answer.into_bytes().into_boxed_slice();
    unsafe { *answer_len = answer.len() };
    let ptr = answer.as_mut_ptr();
    std::mem::forget(answer);
    ptr
}

/// Gives an answer of [`dg_ask`] back.
///
/// # Safety
/// `answer` and `len` come from one call of [`dg_ask`], and are given back once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dg_free(answer: *mut u8, len: usize) {
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(answer, len)) });
}

#[cfg(test)]
mod tests;
