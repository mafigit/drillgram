//! The rule for two logs, its notice and the file such a log is kept in, through the boundary: in the full
//! build and, with nothing else, in the one a page loads once a workspace is kept in a repository.

use crate::crossing::ask;

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bring_together(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::together::bring_together_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn brought_notice(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::together::brought_notice_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn log_file(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::together::log_file_json) }
}
