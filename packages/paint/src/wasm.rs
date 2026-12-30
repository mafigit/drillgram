//! What the server calls of the module (apps/server/internal/paint), and what the module calls of the server.

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};

#[link(wasm_import_module = "host")]
unsafe extern "C" {
    /// Takes the pixels of the next band.
    fn band(at: *const u8, len: usize);
    /// Is asked now and then, and ends the call where nobody waits for it any more.
    fn on();
    /// Is told the signs that no font here has, a line each.
    fn without(at: *const u8, len: usize);
    /// Is told what broke here, before the call ends.
    fn broke(at: *const u8, len: usize);
}

/// The system's allocator, which asks the host now and then whether to go on. Reading and painting allocate all
/// the time, so this comes often, and it costs nothing: the runtime's own way to stop a call makes it four times as slow.
struct Asking;

const EVERY: u32 = 4096;
static ALLOCATED: AtomicU32 = AtomicU32::new(0);

unsafe impl GlobalAlloc for Asking {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if ALLOCATED.fetch_add(1, Relaxed) % EVERY == EVERY - 1 {
            unsafe { on() }
        }
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, at: *mut u8, layout: Layout) {
        unsafe { System.dealloc(at, layout) }
    }
    unsafe fn realloc(&self, at: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        unsafe { System.realloc(at, layout, size) }
    }
}

#[global_allocator]
static ALLOCATOR: Asking = Asking;

/// Room for the SVG, which the host writes there. It is asked first.
#[unsafe(no_mangle)]
pub extern "C" fn room(len: usize) -> *mut u8 {
    std::panic::set_hook(Box::new(|why| {
        let why = why.to_string();
        unsafe { broke(why.as_ptr(), why.len()) }
    }));
    Box::into_raw(vec![0_u8; len].into_boxed_slice()).cast()
}

/// Paints the SVG in the room of `len` bytes at `at`, and gives its bands to the host. 0: it is no SVG.
///
/// # Safety
/// `at` and `len` are those of one `room`, and are good for one call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn paint(at: *mut u8, len: usize, width: u32, height: u32, rows: u32) -> u32 {
    let svg = unsafe { Vec::from_raw_parts(at, len, len) };
    let give = |pixels: &[u8]| unsafe { band(pixels.as_ptr(), pixels.len()) };
    let painted = crate::read(svg).and_then(|mut drawing| {
        let signs = drawing.without().join("\n");
        if !signs.is_empty() {
            unsafe { without(signs.as_ptr(), signs.len()) }
        }
        drawing.paint(width, height, rows, give)
    });
    u32::from(painted.is_some())
}

/// How wide texts are drawn (`crate::widths`). In the room of `len` bytes at `at` they stand one after the other: whether
/// it is of the family of code in a byte, its weight in two, its length in four, then what it says. The widths are left where it says,
/// four bytes each; 0 where that is no text.
///
/// # Safety
/// `at` and `len` are those of one `room`, and are good for one call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn widths(at: *mut u8, len: usize) -> *const f32 {
    let asked = unsafe { Vec::from_raw_parts(at, len, len) };
    let mut rest = asked.as_slice();
    let mut texts = Vec::new();
    while let [mono, w0, w1, l0, l1, l2, l3, tail @ ..] = rest {
        let length = u32::from_le_bytes([*l0, *l1, *l2, *l3]) as usize;
        let Some((said, after)) = tail.split_at_checked(length) else {
            return std::ptr::null();
        };
        let Ok(said) = str::from_utf8(said) else {
            return std::ptr::null();
        };
        texts.push((*mono == 1, u16::from_le_bytes([*w0, *w1]), said));
        rest = after;
    }
    crate::widths(texts).leak().as_ptr()
}
