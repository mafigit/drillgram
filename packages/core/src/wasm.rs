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

#[derive(Deserialize)]
struct ReplayRequest {
    /// The workspace the history starts from; none: the empty one.
    base: Option<Workspace>,
    entries: Vec<Value>,
}

/// A history as the tests compare it: `{ base, log, cursor, comments, states, undoFloor }`,
/// every state.
fn whole(history: &mut History) -> Value {
    let states: Vec<Value> = (0..=history.log().len())
        .map(|i| serde_json::to_value(history.state(i)).expect("a workspace is JSON"))
        .collect();
    json!({
        "base": history.base(),
        "log": history.log(),
        "cursor": history.cursor(),
        "comments": history.comments(),
        "states": states,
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

#[derive(Deserialize)]
struct BoxShapeRequest {
    shape: String,
    width: f64,
    height: f64,
}

/// `{shape, width, height}` → the drawing of a box of that shape (`boxShape`, #116), `null` for a
/// shape the reference does not know, or `{error}`.
pub fn box_shape_json(input: &str) -> String {
    match serde_json::from_str::<BoxShapeRequest>(input) {
        Ok(request) => serde_json::to_string(&crate::scene::shapes::box_shape(
            &request.shape,
            request.width,
            request.height,
        ))
        .expect("a drawing is JSON"),
        Err(error) => {
            json!({ "error": format!("the request is no shape, width and height: {error}") })
                .to_string()
        }
    }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn box_shape(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, box_shape_json) }
}

#[derive(Deserialize)]
struct LinesRequest {
    workspace: Workspace,
    view: String,
    hidden: std::collections::HashSet<String>,
}

/// `{workspace, view, hidden}` → the lines the view shows (`linesOfView`, #116), the workspace with
/// the view opened, or `{error}`: also for a view that is not there, as the reference throws.
pub fn lines_of_view_json(input: &str) -> String {
    match serde_json::from_str::<LinesRequest>(input) {
        Ok(request) if crate::boxes::find_view(&request.workspace, &request.view).is_none() => {
            json!({ "error": format!("linesOfView: no view {}", request.view) }).to_string()
        }
        Ok(request) => serde_json::to_string(&crate::scene::lines::lines_of_view(
            &request.workspace,
            &request.view,
            &request.hidden,
        ))
        .expect("lines are JSON"),
        Err(error) => json!({ "error": format!("the request is no workspace, view and hidden boxes: {error}") })
            .to_string(),
    }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn lines_of_view(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, lines_of_view_json) }
}

/// What `scene_of_view` is asked with (#116): the workspace, the view, what a platform works out,
/// and how its labels are measured: as `input.labelMeasure` says, or by the core (`"core"`, with
/// the client's widths of runs no font of the core draws).
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SceneRequest {
    workspace: crate::model::Workspace,
    view: String,
    #[serde(default)]
    input: SceneRequestInput,
    #[serde(default)]
    measure: Option<ByCore>,
    #[serde(default)]
    widths: crate::text::ask::GivenWidths,
    #[serde(default)]
    forget: bool,
}

/// Text measured by the core itself (slice 6b of #116): `"core"`.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
enum ByCore {
    Core,
}

/// A line's route as the engine laid it.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RouteRequest {
    route: Vec<crate::model::Point>,
    #[serde(default)]
    label_at: Option<crate::model::Point>,
}

/// A label measured as the scene corpus measures it (`labelMeasure`): so wide a character (in
/// UTF-16 units), so high. A request with `measure: "core"` has the core measure its labels instead.
#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LabelMeasure {
    per_character: f64,
    height: f64,
}

#[derive(Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SceneRequestInput {
    #[serde(default)]
    hidden: Vec<String>,
    #[serde(default)]
    notes_hidden: bool,
    #[serde(default)]
    perspective: Option<crate::model::TagGroup>,
    #[serde(default)]
    label_measure: Option<LabelMeasure>,
    #[serde(default)]
    routes: indexmap::IndexMap<String, RouteRequest>,
    #[serde(default)]
    frame_routes: indexmap::IndexMap<String, RouteRequest>,
    #[serde(default)]
    icon_titles: std::collections::HashMap<String, String>,
    #[serde(default)]
    locked: bool,
}

pub(crate) fn routes_of(
    given: indexmap::IndexMap<String, RouteRequest>,
) -> crate::scene::frames::Routes {
    given
        .into_iter()
        .map(|(id, r)| {
            (
                id,
                crate::scene::frames::Route {
                    route: r.route,
                    label_at: r.label_at,
                },
            )
        })
        .collect()
}

/// How the labels of a scene are measured: so wide a character and so high, or by the core.
enum Labels<'m, 'c> {
    Given(LabelMeasure),
    Core(&'m crate::text::Measure<'c>),
}

/// The scene a request asks for, the view opened first; the answer to send where there is none.
fn scene_of_request(
    workspace: &crate::model::Workspace,
    view: &str,
    given: SceneRequestInput,
    labels: Labels,
) -> Result<crate::scene::Scene, String> {
    let label_size = move |text: &str| match &labels {
        Labels::Given(measure) => crate::model::Size {
            width: measure.per_character * crate::js::length(text) as f64,
            height: measure.height,
        },
        // A run the client has not measured yet is asked for, and the scene is not given: until
        // then it counts as nothing wide, so that nothing is laid out at an infinite width.
        Labels::Core(measure) => {
            let width = measure.width(crate::text::Role::Label, text);
            crate::scene::label_box(if width.is_finite() { width } else { 0.0 })
        }
    };
    let titles = given.icon_titles;
    let icon_title = move |name: &str| {
        titles
            .get(name)
            .cloned()
            .unwrap_or_else(|| name.to_string())
    };
    let scene_input = crate::scene::SceneInput {
        reader: crate::scene::cards::Reader {
            hidden: given.hidden.into_iter().collect(),
            notes_hidden: given.notes_hidden,
            perspective: given.perspective,
        },
        label_size: &label_size,
        routes: routes_of(given.routes),
        frame_routes: routes_of(given.frame_routes),
        icon_title: &icon_title,
        locked: given.locked,
    };
    let opened = crate::boxes::open_view(workspace, view).map_err(not_applied)?;
    crate::scene::scene_of_view(&opened, view, &scene_input).map_err(not_applied)
}

/// The label measure the scene corpus is recorded with, where a request says none.
const CORPUS_LABELS: LabelMeasure = LabelMeasure {
    per_character: 7.0,
    height: 16.0,
};

/// What a request the core measures may not say as well.
fn no_label_measure(given: &SceneRequestInput) -> Result<(), String> {
    match given.label_measure {
        Some(_) => Err(json!({ "error": "a request the core measures (measure: \"core\") takes no labelMeasure" }).to_string()),
        None => Ok(()),
    }
}

/// An answer drawn with the core's measure: `{needs}` where it lacked widths of the client's runs,
/// else what `drawn` gave.
fn measured_answer(
    widths: &[(String, String, f64)],
    forget: bool,
    drawn: impl FnOnce(&crate::text::Measure) -> String,
) -> String {
    match crate::text::ask::measured(widths, forget, drawn) {
        Err(error) => json!({ "error": error }).to_string(),
        Ok((answer, needs)) if needs.is_empty() => answer,
        Ok((_, needs)) => crate::text::ask::needs_json(needs),
    }
}

/// `{workspace, view, input, measure?, widths?, forget?}` → the scene of the view
/// (`sceneOfView`), the view opened first; `{needs}` where the core measures and lacks the width of
/// a run no font of it draws; `{unported: why}` for a view the core does not draw yet, `{error}` for
/// a request it cannot read.
pub fn scene_of_view_json(input: &str) -> String {
    let request = match serde_json::from_str::<SceneRequest>(input) {
        Ok(request) => request,
        Err(error) => {
            return json!({ "error": format!("the request is no workspace and view: {error}") })
                .to_string();
        }
    };
    let SceneRequest {
        workspace,
        view,
        input,
        measure,
        widths,
        forget,
    } = request;
    let Some(ByCore::Core) = measure else {
        let labels = Labels::Given(input.label_measure.unwrap_or(CORPUS_LABELS));
        return match scene_of_request(&workspace, &view, input, labels) {
            Ok(scene) => serde_json::to_string(&scene).expect("a scene is JSON"),
            Err(answer) => answer,
        };
    };
    if let Err(answer) = no_label_measure(&input) {
        return answer;
    }
    measured_answer(&widths, forget, |measure| {
        match scene_of_request(&workspace, &view, input, Labels::Core(measure)) {
            Ok(scene) => serde_json::to_string(&scene).expect("a scene is JSON"),
            Err(answer) => answer,
        }
    })
}

/// What `display_list` is asked with (#116, slice 6): a scene's request, how text is measured (so
/// wide a UTF-16 unit of a font's size, as the scene corpus, or by the core), the icons the reader
/// has pictures of, and the client's widths where the core measures.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct DisplayRequest {
    workspace: crate::model::Workspace,
    view: String,
    #[serde(default)]
    input: SceneRequestInput,
    #[serde(default)]
    measure: Option<TextMeasure>,
    #[serde(default)]
    icons: Vec<String>,
    #[serde(default)]
    widths: crate::text::ask::GivenWidths,
    #[serde(default)]
    forget: bool,
}

/// How text is measured: as the scene corpus measures it (`CORPUS_MEASURE`: each UTF-16 unit so
/// many ems of its font's size wide), or by the core (`"core"`).
#[derive(serde::Deserialize)]
#[serde(untagged)]
enum TextMeasure {
    PerEm {
        #[serde(rename = "perEm")]
        per_em: f64,
    },
    By(ByCore),
}

/// The display list of a scene, or the answer to send where there is none.
fn drawn(
    scene: &crate::scene::Scene,
    measure: crate::display::Measure,
    icons: &std::collections::HashSet<String>,
) -> String {
    let drawing = crate::display::Drawing::new(measure, icons);
    match crate::display::display_list_of(scene, &drawing) {
        Ok(list) => serde_json::to_string(&list).expect("a display list is JSON"),
        Err(not) => not_applied(not),
    }
}

/// `{workspace, view, input, measure, icons, widths?, forget?}` → the display list of the view
/// (`displayListOf`): its scene drawn; `{needs}` where the core measures and lacks the width of a
/// run no font of it draws (the scene's first: its labels are laid out before anything is drawn);
/// `{unported: why}` where the core does not draw it yet, `{error}` for a request it cannot read.
pub fn display_list_json(input: &str) -> String {
    let request = match serde_json::from_str::<DisplayRequest>(input) {
        Ok(request) => request,
        Err(error) => {
            return json!({ "error": format!("the request is no workspace and view: {error}") })
                .to_string();
        }
    };
    let DisplayRequest {
        workspace,
        view,
        input,
        measure,
        icons,
        widths,
        forget,
    } = request;
    let icons: std::collections::HashSet<String> = icons.into_iter().collect();
    let per_em = match measure {
        None => 0.6,
        Some(TextMeasure::PerEm { per_em }) => per_em,
        Some(TextMeasure::By(ByCore::Core)) => {
            if let Err(answer) = no_label_measure(&input) {
                return answer;
            }
            return measured_answer(&widths, forget, |measure| {
                let scene = match scene_of_request(&workspace, &view, input, Labels::Core(measure))
                {
                    Ok(scene) => scene,
                    Err(answer) => return answer,
                };
                // The labels' runs first: the scene is laid out with their widths before it is drawn.
                if !measure.needs().is_empty() {
                    return String::new();
                }
                let width = |text: &str, role: crate::text::Role| measure.width(role, text);
                drawn(&scene, &width, &icons)
            });
        }
    };
    let labels = Labels::Given(input.label_measure.unwrap_or(CORPUS_LABELS));
    let scene = match scene_of_request(&workspace, &view, input, labels) {
        Ok(scene) => scene,
        Err(answer) => return answer,
    };
    let measure = move |text: &str, role: crate::text::roles::Role| {
        crate::js::length(text) as f64 * role.font().size * per_em
    };
    drawn(&scene, &measure, &icons)
}

/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn display_list(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, display_list_json) }
}

/// `{text}` → the plain lines of a card's Markdown (`plainLines`), `{unported: why}` for a text
/// the core does not read as the reference does yet.
pub fn plain_lines_json(input: &str) -> String {
    #[derive(serde::Deserialize)]
    struct Asked {
        text: String,
    }
    match serde_json::from_str::<Asked>(input) {
        Ok(asked) => match crate::display::markdown::plain_lines(&asked.text) {
            Ok(lines) => serde_json::to_string(&lines).expect("lines are JSON"),
            Err(why) => json!({ "unported": why }).to_string(),
        },
        Err(error) => json!({ "error": format!("the request is no text: {error}") }).to_string(),
    }
}

/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn plain_lines(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, plain_lines_json) }
}

fn not_applied(not: crate::event::NotApplied) -> String {
    match not {
        crate::event::NotApplied::Unported(why) => json!({ "unported": why }).to_string(),
        crate::event::NotApplied::Odd(why) => json!({ "unported": why }).to_string(),
    }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn scene_of_view(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, scene_of_view_json) }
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

/// The roles of text and their fonts.
///
/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn text_roles(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::text::ask::roles_json) }
}

/// A step of the camera or the selection of a session's open view, or what the selection says.
///
/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_look(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::look::look_json) }
}

/// A pure rule of the canvas by its name.
///
/// # Safety
/// As [`apply`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn canvas_rule(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::canvas::rule_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_open(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::open_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_free(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::free_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_set(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::set_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_state(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::state_json) }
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
pub unsafe extern "C" fn session_tool(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::tool_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_tools(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::tools_json) }
}

/// # Safety
/// `ptr` and `len` must describe a buffer from [`alloc`] holding the request.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn session_kept(ptr: *const u8, len: usize) -> u64 {
    unsafe { ask(ptr, len, crate::session::kept_json) }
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
