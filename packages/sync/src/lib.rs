//! One WebAssembly module for the server (apps/server, Go through wazero): the rule that brings two logs of
//! a workspace together with the file they are kept in, from the core, and the git client. One module, since
//! the two share their memory and Rust's library, and the server has one thing to start.
//!
//! The git client's half is as its `src/wasm.rs` says: `start`, `room`, `incoming`, `signed`, `ask`, `poll`,
//! and the five functions the host gives. Here is the rule's: a request in JSON at a place `room` gave, which
//! the function frees, and an answer in JSON, its place in the upper and its length in the lower 32 bits,
//! which the host reads and gives back with `free`. None of them asks the host for anything.
#![cfg(target_arch = "wasm32")]
// Its functions are exported from here.
extern crate drillgram_git;

use drillgram_core::together;

/// # Safety
/// `at` and `len` are a place `room` gave with as many bytes, or an answer, and nobody uses it after.
unsafe fn given(at: *mut u8, len: usize) -> Box<[u8]> {
    unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(at, len)) }
}

/// # Safety
/// As `given`.
unsafe fn ask(at: *mut u8, len: usize, question: fn(&str) -> String) -> u64 {
    let answer = match std::str::from_utf8(&unsafe { given(at, len) }) {
        Ok(text) => question(text),
        Err(_) => r#"{"error":"the request is not UTF-8"}"#.into(),
    };
    let answer = answer.into_bytes().into_boxed_slice();
    let len = answer.len() as u64;
    ((Box::into_raw(answer).cast::<u8>() as u64) << 32) | len
}

/// Frees an answer.
///
/// # Safety
/// An answer of one of the functions below, once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn free(at: *mut u8, len: usize) {
    drop(unsafe { given(at, len) });
}

/// # Safety
/// As `given`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bring_together(at: *mut u8, len: usize) -> u64 {
    unsafe { ask(at, len, together::bring_together_json) }
}

/// # Safety
/// As `given`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn brought_notice(at: *mut u8, len: usize) -> u64 {
    unsafe { ask(at, len, together::brought_notice_json) }
}

/// # Safety
/// As `given`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_file(at: *mut u8, len: usize) -> u64 {
    unsafe { ask(at, len, together::log_file_json) }
}
