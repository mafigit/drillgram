//! What the full build answers through the boundary beside what the canvas build does (`wasm.rs`):
//! workspaces kept without a server, working together, scenes and display lists on their own, an
//! agent's tools, courses, OCL, SysML's text, imports, the layout engine, and of a canvas what no page
//! asks: text laid out, what is shown around a view, what lies at a point.

use super::*;
use crate::crossing::answer;

/// `{handle, at, zoom?, finger?}` → what of a kept picture lies at a point (src/display/hit.rs).
///
/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn picture_hit(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::display::kept::hit_json) }
}

/// `{asks, widths?, forget?}` → `{answers}` or `{needs}`: text measured, broken, cut and the room
/// of cards (src/text/ask.rs says the rounds).
///
/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn text_layout(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::text::ask::layout_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_shown(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::shown_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn keep_ask(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::keeping::ask_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn keep_rule(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::keeping::rule_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn keep_copy(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::keeping::copy_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn home_ask(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::keeping::home_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn work_give(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::steps::give_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn work_free(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::steps::free_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn work_kept(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::steps::kept_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn room_open(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::room::open_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn room_give(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::room::give_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn room_ways(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::room::ways_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn room_free(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::room::free_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn room_kept(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::room::kept_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn room_rule(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::room::rule_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn room_heard(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::room::heard_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn box_shape(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, box_shape_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn lines_of_view(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, lines_of_view_json) }
}

/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn display_list(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, display_list_json) }
}

/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn picture(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, picture_json) }
}

/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn text_blocks(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, text_blocks_json) }
}

/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn plain_lines(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, plain_lines_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn scene_of_view(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, scene_of_view_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_tool(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::tool_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kind_details(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::deleting::kind_details_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn graph_layout(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::force_layout::graph_layout_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn lines_laid(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::lines_laid::lines_laid_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn deletion_impact(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::deleting::deletion_impact_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn impact_text(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::deleting::impact_text_json) }
}

/// What a native editor asks of a session beside its canvas: its menus, its comments, "Restore this version".
///
/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_editor(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::editor::editor_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_tools(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::tools_json) }
}

/// What a step of a course says of a workspace: its checks, its solution, where it goes, its quiz.
///
/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn tutorial_step(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::tutorial::ask::step_json) }
}

/// A question of OCL: a text read, an expression worked out, a workspace's constraints checked.
///
/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ocl(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::ocl::ask::ocl_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sysml_read(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::sysml_text::read_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sysml_judge(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::sysml_text::judge_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sysml_view_edit(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::sysml_text::view_edit_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sysml_diagram(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::sysml_text::diagram_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn import_read(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::import::read_json) }
}

/// What a client's import asks beside its readers: the formats of its menu, what a text is, what it says.
///
/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn import_rule(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::import::menu::rule_json) }
}

/// The catalogue of examples with their pictures, and the small picture of any workspace.
///
/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn example_rule(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::catalogue::rule_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn import_xmi(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::import::xmi_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn layout_snap(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::layout::snap_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn layout_route(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::layout::route_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn layout_arrange(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::layout::arrange_json) }
}

/// The text of an XML document itself → the document.
///
/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn import_xml(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::import::xml_json) }
}

/// The bytes of a PNG themselves → the text of the draw.io diagram it carries.
///
/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the PNG.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn import_drawio_png(ptr: *const u8, len: usize) -> u64 {
    let png = unsafe { std::slice::from_raw_parts(ptr, len) };
    answer(crate::import::drawio_of_png_json(png))
}
