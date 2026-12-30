//! The core for the Apple apps: `packages/core` linked in as a static library.
//!
//! `dg_ask`: a function of the core by name and its request as UTF-8 JSON in, its answer as UTF-8
//! JSON out, as the web asks the WebAssembly module (`packages/core/js/index.ts`). `dg_ask_bytes`:
//! the same with bytes in, for a file that need not be text (a `.drawio.png`). The answer is the
//! caller's to give back with `dg_free`. Pointers here are 64 bits wide, so the
//! module's own `apply` and friends, which pack a pointer and a length into one `u64`, are not used.

use drillgram_core::{boundary, canvas, catalogue, deleting, display, force_layout, histories, import, keeping, lines_laid, session, steps, text, tutorial, wasm};
use serde_json::json;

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
        "session_look" => session::look::look_json,
        "session_shown" => session::shown_json,
        "session_tool" => session::tool_json,
        "session_tools" => session::tools_json,
        "session_kept" => session::kept_json,
        "session_free" => session::free_json,
        "canvas_rule" => canvas::rule_json,
        "session_noted" => session::noted_json,
        "keep_rule" => keeping::rule_json,
        // Workspaces kept in a folder of the device, a step at a time (the folder server, J132).
        "keep_ask" => keeping::ask_json,
        "home_ask" => keeping::home_json,
        "work_give" => steps::give_json,
        "work_free" => steps::free_json,
        // What another workspace gives a landscape gathered from it (J99).
        "landscape_of" => boundary::landscape_of_json,
        "tutorial_step" => tutorial::ask::step_json,
        "session_event" => session::event_json,
        "session_editor" => session::editor::editor_json,
        "kind_details" => deleting::kind_details_json,
        // The model's graph laid out (J98), which asks no session: long for a large model.
        "graph_layout" => force_layout::graph_layout_json,
        // The lines of a view laid (#112), of what `linesAsked` of a session says: seconds for a large diagram.
        "lines_laid" => lines_laid::lines_laid_json,
        "deletion_impact" => deleting::deletion_impact_json,
        "impact_text" => deleting::impact_text_json,
        // A view's picture kept for a live canvas, as the web's `core.pictures` (js/pictures.ts).
        "picture_keep" => display::kept::keep_json,
        "picture_pieces" => display::kept::pieces_json,
        "picture_hit" => display::kept::hit_json,
        "picture_held" => display::kept::held_json,
        "picture_free" => display::kept::free_json,
        "picture_kept" => display::kept::kept_json,
        "import_rule" => import::menu::rule_json,
        "example_rule" => catalogue::rule_json,
        _ => return json!({ "error": format!("no function {name}") }).to_string(),
    };
    function(request)
}

/// The answer to `bytes` from the function of the core called `name`, for what is no text.
pub fn ask_bytes(name: &str, bytes: &[u8]) -> String {
    match name {
        "drawio_file" => drawio_file(bytes),
        _ => json!({ "error": format!("no function {name}") }).to_string(),
    }
}

/// A file opened for draw.io (the web's `drawioFileText`, J182): the diagram a PNG carries
/// (`drawioOfPng`), else the file's text, `{read: text}`.
fn drawio_file(bytes: &[u8]) -> String {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return import::drawio_of_png_json(bytes);
    }
    json!({ "read": String::from_utf8_lossy(bytes) }).to_string()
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

/// Asks the core with bytes: as [`dg_ask`], `request` any `len` bytes.
///
/// # Safety
/// `name` is a C string, `request` points to `len` readable bytes, `answer_len` to a `usize`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dg_ask_bytes(name: *const std::ffi::c_char, request: *const u8, len: usize, answer_len: *mut usize) -> *mut u8 {
    let name = unsafe { std::ffi::CStr::from_ptr(name) }.to_string_lossy();
    let bytes = if len == 0 { &[][..] } else { unsafe { std::slice::from_raw_parts(request, len) } };
    let mut answer = ask_bytes(&name, bytes).into_bytes().into_boxed_slice();
    unsafe { *answer_len = answer.len() };
    let ptr = answer.as_mut_ptr();
    std::mem::forget(answer);
    ptr
}

/// Gives an answer of [`dg_ask`] or [`dg_ask_bytes`] back.
///
/// # Safety
/// `answer` and `len` come from one call of [`dg_ask`], and are given back once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dg_free(answer: *mut u8, len: usize) {
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(answer, len)) });
}

#[cfg(test)]
mod tests;
