//! The WebAssembly boundary: text in, text out, through the module's memory, as the layout
//! engine's (`packages/layout/src/wasm.rs`). `js/index.ts` is the other side.
//!
//! Here is the crossing itself and what every build answers: events applied, histories, a
//! workspace's log, its files and the way between its views (`loadSmallCore`). What the full build
//! answers beside is in `wasm.rs`.
//!
//! To call a function: `alloc` room for the UTF-8 request, write it, call the function with the
//! pointer and length. It returns the answer's pointer in the upper and its length in the lower
//! 32 bits. Read the answer, then `dealloc` both request and answer.

use std::alloc::{Layout, alloc as allocate, dealloc as deallocate};
use std::borrow::Cow;

use serde::Deserialize;
use serde_json::{Value, json};

use crate::event::NotApplied;
use crate::events::{PORTED, apply_event};
use crate::history::{History, Unread};
use crate::model::Workspace;

fn layout(len: usize) -> Layout {
    Layout::from_size_align(len.max(1), 1).expect("a byte buffer has a valid layout")
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    unsafe { allocate(layout(len)) }
}

/// # Safety
/// `ptr` and `len` must come from [`alloc`] or from an answer of this module.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    unsafe { deallocate(ptr, layout(len)) }
}

pub(crate) fn answer(text: String) -> u64 {
    let bytes = text.into_bytes().into_boxed_slice();
    let len = bytes.len();
    let ptr = if len == 0 {
        alloc(0)
    } else {
        Box::into_raw(bytes) as *mut u8
    };
    ((ptr as u64) << 32) | len as u64
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
pub(crate) unsafe fn ask(ptr: *const u8, len: usize, question: fn(&str) -> String) -> u64 {
    let input = unsafe { std::slice::from_raw_parts(ptr, len) };
    answer(match std::str::from_utf8(input) {
        Ok(text) => question(text),
        Err(_) => r#"{"error":"the request is not UTF-8"}"#.to_string(),
    })
}

#[derive(Deserialize)]
struct ApplyRequest {
    workspace: Workspace,
    event: Value,
}

/// `{workspace, event}` → `{workspace}`, `{same: true}`, `{unported: kind}`, `{odd: why}` or `{error}`.
pub fn apply_json(input: &str) -> String {
    let request: ApplyRequest = match serde_json::from_str(input) {
        Ok(request) => request,
        Err(error) => {
            return json!({ "error": format!("the request is no workspace and event: {error}") })
                .to_string();
        }
    };
    match apply_event(&request.workspace, &request.event) {
        Ok(Cow::Borrowed(_)) => json!({ "same": true }).to_string(),
        Ok(Cow::Owned(ws)) => {
            serde_json::to_string(&json!({ "workspace": ws })).expect("a workspace is JSON")
        }
        Err(NotApplied::Unported(kind)) => json!({ "unported": kind }).to_string(),
        Err(NotApplied::Odd(why)) => json!({ "odd": why }).to_string(),
    }
}

/// A workspace read and written again: what the core keeps of it.
pub fn roundtrip_json(input: &str) -> String {
    match serde_json::from_str::<Workspace>(input) {
        Ok(ws) => serde_json::to_string(&ws).expect("a workspace is JSON"),
        Err(error) => json!({ "error": format!("no workspace: {error}") }).to_string(),
    }
}

#[derive(Deserialize)]
struct ReplayRequest {
    /// The workspace the history starts from; none: the empty one.
    base: Option<Workspace>,
    entries: Vec<Value>,
}

/// A history: `{ base, log, cursor, comments, workspace, undoFloor }`, the workspace where the cursor
/// is. Never every state between the changes: a thousand of a large workspace are more than the
/// module's memory holds. Who needs another goes there in a history kept here (`histories.rs`).
fn whole(history: &mut History) -> Value {
    json!({
        "workspace": history.now(),
        "base": history.base(),
        "log": history.log(),
        "cursor": history.cursor(),
        "comments": history.comments(),
        "undoFloor": history.undo_floor(),
    })
}

/// `{base?, entries}` → `{history}` (what `replay` adds the entries up to, from the history
/// started at the base), `{unported: why}` or `{error}`.
pub fn replay_json(input: &str) -> String {
    let request: ReplayRequest = match serde_json::from_str(input) {
        Ok(request) => request,
        Err(error) => {
            return json!({ "error": format!("the request is no base and entries: {error}") })
                .to_string();
        }
    };
    let mut history = request.base.map_or_else(History::empty, History::start);
    match history.replay(&request.entries) {
        Ok(()) => json!({ "history": whole(&mut history) }).to_string(),
        Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => {
            json!({ "unported": why }).to_string()
        }
    }
}

#[derive(Deserialize)]
struct LandscapeRequest {
    /// The workspace the log starts from; none: the empty one.
    base: Option<Workspace>,
    entries: Vec<Value>,
    workspace: String,
    name: String,
}

/// `{base?, entries, workspace, name}` → `{source}` (`landscapeOf` of what the log of that other
/// workspace adds up to now, J99), `{unported: why}` or `{error}`.
pub fn landscape_of_json(input: &str) -> String {
    let request: LandscapeRequest = match serde_json::from_str(input) {
        Ok(request) => request,
        Err(error) => {
            return json!({ "error": format!("the request is no log of a named workspace: {error}") })
                .to_string();
        }
    };
    let mut history = request.base.map_or_else(History::empty, History::start);
    match history.replay(&request.entries) {
        Ok(()) => {
            let source =
                crate::gather::landscape_of(history.now(), &request.workspace, &request.name);
            let said = serde_json::to_string(&source).expect("a landscape is JSON");
            format!(r#"{{"source":{said}}}"#)
        }
        Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => {
            json!({ "unported": why }).to_string()
        }
    }
}

/// A saved history's text → `{history}`, `{refused: why}` (`parseHistory` throws) or `{unported}`.
pub fn parse_history_json(input: &str) -> String {
    match History::parse(input) {
        Ok(mut history) => json!({ "history": whole(&mut history) }).to_string(),
        Err(Unread::Refused(why)) => json!({ "refused": why }).to_string(),
        Err(Unread::Unported(why)) => json!({ "unported": why }).to_string(),
    }
}

#[derive(Deserialize)]
struct DrillRequest {
    workspace: Workspace,
    view: String,
    #[serde(rename = "box")]
    object: String,
}

/// `{workspace, view, box}` → `{workspace, viewId}` (`drillDown`), `{none: true}`, `{unported}` or `{error}`.
pub fn drill_down_json(input: &str) -> String {
    let request: DrillRequest = match serde_json::from_str(input) {
        Ok(request) => request,
        Err(error) => return json!({ "error": format!("the request is no workspace, view and box: {error}") }).to_string(),
    };
    match crate::navigate::drill_down(&request.workspace, &request.view, &request.object) {
        Ok(Some((ws, view_id))) => {
            serde_json::to_string(&json!({ "workspace": ws, "viewId": view_id }))
                .expect("a workspace is JSON")
        }
        Ok(None) => json!({ "none": true }).to_string(),
        Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => {
            json!({ "unported": why }).to_string()
        }
    }
}

#[derive(Deserialize)]
struct ViewRequest {
    workspace: Workspace,
    view: String,
}

/// `{workspace, view}` → `[{viewId, label}]` (`breadcrumb`) or `{error}`.
pub fn breadcrumb_json(input: &str) -> String {
    match serde_json::from_str::<ViewRequest>(input) {
        Ok(request) => serde_json::to_string(&crate::navigate::breadcrumb(
            &request.workspace,
            &request.view,
        ))
        .expect("a breadcrumb is JSON"),
        Err(error) => {
            json!({ "error": format!("the request is no workspace and view: {error}") }).to_string()
        }
    }
}

/// A workspace's file as text → `{name, entries}` (`readWorkspaceFile`), `{refused: why}` or `{unported: why}`.
pub fn read_workspace_file_json(input: &str) -> String {
    match crate::workspace_file::read_workspace_file(input) {
        Ok(file) => serde_json::to_string(&file).expect("a file's entries are JSON"),
        Err(crate::workspace_file::Unread::Refused(why)) => json!({ "refused": why }).to_string(),
        Err(crate::workspace_file::Unread::Unported(why)) => json!({ "unported": why }).to_string(),
    }
}

/// The kinds of event the core applies.
pub fn ported_json(_input: &str) -> String {
    json!(PORTED).to_string()
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn apply(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, apply_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn roundtrip(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, roundtrip_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ported(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, ported_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn replay(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, replay_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn landscape_of(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, landscape_of_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn parse_history(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, parse_history_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn drill_down(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, drill_down_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn breadcrumb(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, breadcrumb_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_workspace_file(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, read_workspace_file_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn history_open(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::histories::open_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn history_adopt(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::histories::adopt_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn history_fork(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::histories::fork_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn history_free(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::histories::free_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn history_do(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::histories::do_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn history_view(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::histories::view_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn history_kept(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::histories::kept_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_open(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::workspace_log::open_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_give(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::workspace_log::give_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_state(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::workspace_log::state_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_free(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::workspace_log::free_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_kept(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::workspace_log::kept_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn words(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::describe::words_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_words(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::workspace_log::words_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_try(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::workspace_log::try_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_opened(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::workspace_log::opened_json) }
}
