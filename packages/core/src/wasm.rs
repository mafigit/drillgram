//! The WebAssembly boundary: text in, text out, through the module's memory, as the layout
//! engine's (`packages/layout/src/wasm.rs`). `js/index.ts` is the other side.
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

fn answer(text: String) -> u64 {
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
unsafe fn ask(ptr: *const u8, len: usize, question: fn(&str) -> String) -> u64 {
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
