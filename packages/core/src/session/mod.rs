//! A session (#119, stage 2.6 of #105): a history, the view open in it and how the reader looks at
//! it, kept by handle as the histories are (`histories.rs`), and the agent's tools run on it as
//! apps/web's `runAgentTool` runs them on a `sessionEditor` (`session/editor.ts`, #114), in the
//! same words. Its derived state is the core's own: the workspace with the view opened
//! (`open_view`), the scene, the display list, measured by the core (`measure: "core"`), the runs
//! no font of it draws asked of the client in rounds, as `text_layout` asks.
//!
//! The layout engine is linked into the core: a session places, arranges and imports with it. What
//! only a client has stays the client's, given to the session (`session_set`): the routes it drew,
//! the titles and pictures of icons, the faces of its fonts. The core runs every tool of the
//! reference; a case that meets what is not ported answers `{unported: why}`.

mod about;
mod args;
mod arrange;
mod blocks;
#[cfg(feature = "full")]
mod box_menus;
mod bring;
mod bring_diagram;
#[cfg(feature = "full")]
mod bring_menus;
mod by_hand;
pub(crate) mod checks;
mod client;
#[cfg(feature = "full")]
mod column_menu;
#[cfg(feature = "full")]
mod compose_panel;
mod compose_tool;
mod connect;
mod constraints;
#[cfg(feature = "full")]
mod decision_menu;
pub(crate) mod diagram;
mod drag;
mod edit;
#[cfg(feature = "full")]
pub mod editor;
#[cfg(feature = "full")]
mod export_menu;
#[cfg(feature = "full")]
mod forms;
#[cfg(feature = "full")]
mod graph_file;
#[cfg(feature = "full")]
mod graph_view;
#[cfg(feature = "full")]
mod hint_menu;
#[cfg(feature = "full")]
mod icon_import;
#[cfg(feature = "full")]
mod icon_menu;
mod icon_tools;
mod import_diagram;
mod import_sysml;
mod item_drag;
mod landing;
#[cfg(feature = "full")]
mod lay;
pub(crate) mod lesson;
pub mod look;
#[cfg(feature = "full")]
mod model_views;
mod offers;
pub(crate) mod places;
#[cfg(feature = "full")]
mod quick_menu;
pub(crate) mod read;
mod schema;
#[cfg(feature = "full")]
mod shape_menus;
#[cfg(feature = "full")]
mod shape_table;
mod story;
pub mod svg;
mod typed;

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::HashMap;

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::event::NotApplied;
use crate::from_text::from_text;
use crate::history::{AGENT, History};
use crate::model::{View, Workspace};
use crate::scene::frames::Routes;
use crate::text::Measure;
use args::Args;
#[cfg(feature = "full")]
pub(crate) use arrange::route_with_clear_labels;
#[cfg(feature = "full")]
pub(crate) use blocks::{Card as EngineCard, Link as EngineLink};
use client::{FromClient, Given};

/// The Overview's id.
pub(crate) const ROOT_VIEW_ID: &str = "landscape";

/// Every tool of the reference (apps/web lib/agentTools.ts `agentTools`), in its order: the core
/// runs them all, and js/__tests__/session.spec.ts holds the list to the reference's.
pub const TOOLS: [&str; 110] = [
    "read_diagram",
    "read_workspace",
    "read_model_graph",
    "find_usages",
    "read_dependency_matrix",
    "read_requirements",
    "open_view",
    "add_box",
    "edit_box",
    "delete_boxes",
    "set_box_color",
    "resize_box",
    "attach_note",
    "detach_note",
    "add_port",
    "tag_box",
    "untag_box",
    "rename_tag",
    "delete_tag",
    "rename_tag_group",
    "delete_tag_group",
    "leave_off_view",
    "show_on_view_again",
    "remove_boxes_from_view",
    "place_box",
    "duplicate_boxes",
    "move_boxes",
    "drag_boxes",
    "where_box_lands",
    "pull_box",
    "search_icons",
    "set_box_icons",
    "import_icons",
    "remove_icon_set",
    "add_relationship",
    "edit_relationship",
    "set_relationship_color",
    "set_relationship_line",
    "delete_relationships",
    "group_boxes",
    "edit_group",
    "ungroup_boxes",
    "delete_group",
    "create_view",
    "create_flow",
    "add_flow_step",
    "edit_flow_step",
    "move_flow_step",
    "delete_flow_step",
    "set_key_meaning",
    "set_enclosing_boundary",
    "set_flow_style",
    "create_interaction",
    "add_message",
    "edit_message",
    "move_message",
    "delete_message",
    "add_fragment",
    "edit_fragment",
    "delete_fragment",
    "add_state_change",
    "edit_state_change",
    "delete_state_change",
    "add_time_constraint",
    "delete_time_constraint",
    "set_timeline",
    "set_view_notation",
    "rename_view",
    "delete_view",
    "arrange_diagram",
    "load_example",
    "import_diagram",
    "import_sysml",
    "gather_workspaces",
    "update_from_sources",
    "compare_with_compose",
    "export_diagram",
    "read_comments",
    "add_comment",
    "reply_to_comment",
    "resolve_comment",
    "delete_comment",
    "list_decisions",
    "read_decision",
    "add_decision",
    "edit_decision",
    "link_decision",
    "unlink_decision",
    "supersede_decision",
    "delete_decision",
    "check_diagram",
    "ignore_hint",
    "switch_hints",
    "read_history",
    "move_history",
    "add_region",
    "define_stereotype",
    "apply_stereotype",
    "add_constraint",
    "edit_constraint",
    "delete_constraint",
    "check_constraints",
    "move_box_into",
    "list_tutorials",
    "start_tutorial",
    "tutorial_status",
    "check_tutorial_step",
    "solve_tutorial_step",
    "load_tutorial_checkpoint",
    "change_box_kind",
];

/// How the reader looks at the tags of a workspace (J12, apps/web scene/reader.ts `TagLens`).
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct Lens {
    #[serde(default)]
    pub focus: Vec<String>,
    #[serde(default)]
    pub hidden: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub perspective: Option<String>,
}

/// A face of the page's fonts an SVG may carry (apps/web export/fonts.ts `PageFace`), with the
/// client's URL of its file.
#[derive(Clone, Debug, Deserialize)]
pub struct Face {
    pub family: String,
    pub name: String,
    pub weight: f64,
    pub range: String,
    pub url: String,
}

/// What only a client has (`Platform` of session.ts): what it gave last.
#[derive(Clone, Debug, Default)]
pub struct Platform {
    pub routes: Routes,
    pub frame_routes: Routes,
    pub icon_titles: HashMap<String, String>,
    pub icon_ratios: crate::wasm::IconRatios,
    /// The pictures of icons by name, as the client's URLs.
    pub icons: IndexMap<String, String>,
    pub faces: Vec<Face>,
}

/// A session: a history, the view asked for, the reader's lens, notes hidden, locked, and the
/// lesson of a course.
#[derive(Clone, Debug)]
pub struct Session {
    pub history: History,
    /// The log its history is of (`workspace_log.rs`), and how far that was when it was last looked
    /// at. What is done here is not in the log: it is noted, for the client to give it to the log.
    log: Option<(usize, Option<u64>)>,
    pub view: String,
    pub lens: Lens,
    pub notes_hidden: bool,
    pub locked: bool,
    /// Its changes are a person's (`session_set`'s `person`), not logged as an agent's.
    pub person: bool,
    /// It is a server's, and nobody measures for it: its tools guess the widths they lack (`text/guess.rs`),
    /// and a picture asks for the icons it shows (`svg.rs`).
    guesses: bool,
    /// It lays the lines of an SVG itself (`lay.rs`).
    #[cfg(feature = "full")]
    lays: bool,
    /// What the workspace is called, which only the client knows: its exports say it.
    #[cfg(feature = "full")]
    pub name: Option<String>,
    pub platform: Platform,
    pub(crate) look: look::Look,
    /// The lines that can be drawn from the card one is drawn from (`connect.rs`).
    lines: Option<connect::Lines>,
    /// The message or the state change the hand has (`item_drag.rs`).
    item: Option<item_drag::Dragged>,
    pub(crate) lesson: lesson::Lesson,
    /// The session as it was before the tool that runs, put back where the tool gives no answer.
    pub(crate) before: Option<Box<lesson::Before>>,
    /// What the client is to keep and show of the courses, for the answer of the tool that ran.
    pub(crate) told: Option<Value>,
}

/// Why a tool gave no answer: the words it threw, what the core does not run yet, or what it wants
/// of the client first (`client.rs`).
#[derive(Debug, PartialEq)]
pub enum Fault {
    Refused(String),
    Unported(String),
    Wants(Vec<Value>),
}

impl From<NotApplied> for Fault {
    fn from(not: NotApplied) -> Fault {
        match not {
            NotApplied::Unported(why) | NotApplied::Odd(why) => Fault::Unported(why),
        }
    }
}

/// A tool's answer, or why there is none.
pub type Answered = Result<Value, Fault>;

/// Throws, in the reference's words.
pub(crate) fn refused<T>(words: impl Into<String>) -> Result<T, Fault> {
    Err(Fault::Refused(words.into()))
}

/// The workspace with the session's view opened, and that view (`openedOf`).
pub(crate) struct Opened {
    pub workspace: Workspace,
    pub view_id: String,
}

impl Opened {
    pub(crate) fn view(&self) -> &View {
        self.workspace
            .views
            .iter()
            .find(|v| v.id == self.view_id)
            .expect("the opened view is there")
    }
}

impl Session {
    pub fn new(history: History) -> Session {
        Session {
            history,
            log: None,
            view: ROOT_VIEW_ID.to_string(),
            lens: Lens::default(),
            notes_hidden: false,
            locked: false,
            person: false,
            guesses: false,
            #[cfg(feature = "full")]
            lays: false,
            #[cfg(feature = "full")]
            name: None,
            platform: Platform::default(),
            look: look::Look::default(),
            lines: None,
            item: None,
            lesson: lesson::Lesson::default(),
            before: None,
            told: None,
        }
    }

    /// Of a log: what that shows now, a change made on it here and not given to it left out. `false`:
    /// the log is gone.
    fn catch_up(&mut self) -> bool {
        let Some((log, seen)) = self.log else {
            return true;
        };
        crate::workspace_log::lend(log, |history, turn| {
            if seen != Some(turn) {
                self.history.follow(history);
                self.log = Some((log, Some(turn)));
            }
        })
        .is_some()
    }

    /// `openedOf`: the view asked for, opened; one that is not there is the Overview.
    pub(crate) fn opened(&mut self) -> Result<Opened, Fault> {
        let asked = self.view.clone();
        let workspace = crate::boxes::open_view(self.history.now(), &asked)?.into_owned();
        let view_id = if workspace.views.iter().any(|v| v.id == asked) {
            asked
        } else {
            ROOT_VIEW_ID.to_string()
        };
        if !workspace.views.iter().any(|v| v.id == view_id) {
            return Err(Fault::Unported("a workspace without its Overview".into()));
        }
        Ok(Opened { workspace, view_id })
    }

    /// The workspace a change would make if it were made (`WorkspaceStore.tried`), none where it changes
    /// nothing: tried on the workspace the log has, not on the one `opened` makes of it, for that is
    /// where it is made. A view that was never saved places its cards as the change goes along.
    pub(crate) fn tried(&self, event: &Value) -> Result<Option<Workspace>, Fault> {
        let now = self.history.shared(self.history.cursor());
        Ok(match crate::events::apply_event(&now, event)? {
            Cow::Borrowed(_) => None,
            Cow::Owned(after) => Some(after),
        })
    }

    /// The store as an agent changes it (`agentStoreOf`): logged as the agent's (a person's where
    /// the session says so, `person`: a native editor's), and a change to
    /// what a SysML part has from its definition (`inheritedChangeProblem`, J152) refused, judged
    /// on the workspace with the session's view opened. Whether the change changed anything.
    pub(crate) fn commit(&mut self, event: &Value, at: &str) -> Result<bool, Fault> {
        let opened = self.opened()?;
        if let Some(problem) = crate::inherited::inherited_change_problem(&opened.workspace, event)
        {
            return refused(problem);
        }
        let by = (!self.person).then_some(AGENT);
        Ok(self.changing()?.record(event, at, by, None)?)
    }

    /// The history, to change it: **the one way a tool has to it**. While the width of a text is
    /// lacking nothing is changed (`Unported`, which nobody sees: the client is asked for the width
    /// first). The history as it was is kept before the first change of a tool, so that one that ends
    /// without an answer all the same leaves nothing behind (`tool_json`).
    pub(crate) fn changing(&mut self) -> crate::event::Applied<&mut History> {
        if crate::text::measure::lacking() {
            return Err(NotApplied::Unported(
                "a change made of a text whose width is not known yet".into(),
            ));
        }
        if let Some(before) = &mut self.before {
            before.hold(&self.history);
        }
        Ok(&mut self.history)
    }

    /// `travel`: to a place in the history, and to the view of the change undone or applied.
    fn travel(&mut self, position: f64) -> Result<(), Fault> {
        let from = self.history.cursor();
        self.changing()?.go_to(position);
        let open = self.opened()?.view_id;
        if let Some(target) = self.view_after_travel(from, &open)? {
            self.view = target;
        }
        Ok(())
    }

    /// `viewAfterTravel`: that of the change undone going back, of the change applied going
    /// forward; none where it stays or the view is no more.
    fn view_after_travel(&mut self, from: usize, open: &str) -> Result<Option<String>, Fault> {
        let now = self.history.cursor();
        if now == from {
            return Ok(None);
        }
        let entry = &self.history.log()[if now < from { now } else { now - 1 }];
        // A view that is no text is no view of the workspace (`openView` finds none).
        let Some(Value::String(target)) = entry
            .get("event")
            .and_then(|event| event.get("view"))
            .cloned()
        else {
            return Ok(None);
        };
        if target == open {
            return Ok(None);
        }
        let ws = self.history.now();
        let opened = crate::boxes::open_view(ws, &target)?;
        Ok(opened
            .views
            .iter()
            .any(|v| v.id == target)
            .then_some(target))
    }
}

/// Runs a tool on a session, as `runAgentTool(parseAgentTool({name, args}), sessionEditor(…))`:
/// at the moment `given.at` of the day `given.day` (the client's own date), with fresh ids the
/// client made (`crypto.randomUUID()`), taken in the order the reference asks for them, and what
/// else only the client has.
pub(crate) fn run_tool(
    session: &mut Session,
    name: &str,
    args: Option<&Value>,
    given: &Given,
    measure: &Measure,
) -> Answered {
    let Some(&tool) = TOOLS.iter().find(|one| **one == name) else {
        return refused(format!("Tool {name} not found"));
    };
    let at = given.at;
    if let Some(ran) = edit::run(session, tool, args, at, measure) {
        return ran;
    }
    if let Some(ran) = story::run(session, tool, args, at) {
        return ran;
    }
    if let Some(ran) = constraints::run(session, tool, args, at) {
        return ran;
    }
    if tool == "import_sysml" {
        return import_sysml::import_sysml(session, measure, args, at);
    }
    if tool == "import_diagram" {
        return import_diagram::import_diagram(session, measure, args, at);
    }
    if landing::TOOLS.contains(&tool) {
        return landing::run(session, tool, args, at, measure);
    }
    if tool == "arrange_diagram" {
        return arrange::arrange_diagram(session, args, at, given.client, measure);
    }
    if let Some(ran) = about::run(session, tool, args, given, measure) {
        return ran;
    }
    if let Some(ran) = bring::run(session, tool, args, given) {
        return ran;
    }
    if let Some(ran) = checks::run(session, tool, args, at) {
        return ran;
    }
    if let Some(ran) = compose_tool::run(session, tool, args) {
        return ran;
    }
    if let Some(ran) = icon_tools::run(session, tool, args, given) {
        return ran;
    }
    if let Some(ran) = lesson::run(session, tool, args, given, measure) {
        return ran;
    }
    let mut checked = Args::of(tool, args);
    match tool {
        "read_diagram" => {
            checked.done()?;
            read::read_diagram(session, measure)
        }
        "read_workspace" => {
            checked.done()?;
            read::read_workspace(session)
        }
        "open_view" => {
            let view_id = checked.id("view_id", true)?;
            let inside = checked.id("inside_box_id", true)?;
            let one = view_id.as_deref().is_some_and(|id| !id.is_empty())
                != inside.as_deref().is_some_and(|id| !id.is_empty());
            checked.refine(one, "Supply either a view ID or a box ID.");
            checked.done()?;
            open_view(session, view_id, inside, at)
        }
        "export_diagram" => {
            let formats = [
                "mermaid", "d2", "plantuml", "svg", "png", "xmi", "sysml", "markdown",
            ];
            let format = checked.option("format", &formats);
            checked.done()?;
            match format {
                #[cfg(feature = "full")]
                Some("svg") if session.lays => lay::svg(session, measure, given.client),
                Some("svg") => svg::export_svg(session, measure, given.client),
                #[cfg(feature = "full")]
                Some("markdown") => export_menu::markdown(session),
                #[cfg(feature = "full")]
                Some("mermaid") => {
                    export_menu::written(session, "mermaid", "mmd", crate::export::as_mermaid)
                }
                #[cfg(feature = "full")]
                Some("d2") => export_menu::written(session, "d2", "d2", crate::export::as_d2),
                #[cfg(feature = "full")]
                Some("plantuml") => {
                    export_menu::written(session, "plantuml", "puml", crate::export::as_plantuml)
                }
                #[cfg(feature = "full")]
                Some("sysml") => {
                    export_menu::written(session, "sysml", "sysml", crate::export::as_sysml)
                }
                #[cfg(feature = "full")]
                Some("xmi") => export_menu::xmi(session, measure),
                Some(other) => Err(Fault::Unported(format!("export_diagram as {other}"))),
                None => unreachable!("a format that is none is refused"),
            }
        }
        "read_history" => {
            let after = checked.int("after", 0.0, None, Some(0.0));
            let limit = checked.int("limit", 1.0, Some(100.0), Some(50.0));
            checked.done()?;
            read_history(session, after.unwrap_or(0.0), limit.unwrap_or(50.0))
        }
        "move_history" => {
            let action = checked.option("action", &["undo", "redo", "go_to"]);
            let position = checked.int("position", 0.0, None, None);
            let present = checked_present(args, "position");
            checked.refine(
                if action == Some("go_to") {
                    present
                } else {
                    !present
                },
                "Supply a position only for go_to.",
            );
            checked.done()?;
            move_history(session, action.expect("an action"), position)
        }
        _ => unreachable!("every tool is run"),
    }
}

/// Whether an argument is there (not undefined): what a refinement sees of a field.
fn checked_present(args: Option<&Value>, key: &str) -> bool {
    args.and_then(|a| a.get(key)).is_some()
}

/// `open_view`: a view by its id, or the view inside a box; a node of an interaction overview
/// (J116) onto its interaction's sequence diagram, made the first time as the agent's change.
fn open_view(
    session: &mut Session,
    view_id: Option<String>,
    inside: Option<String>,
    at: &str,
) -> Answered {
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let box_named = |id: &str| -> Result<&crate::model::ModelObject, Fault> {
        crate::boxes::object(ws, id).ok_or_else(|| Fault::Refused(format!("Unknown box: {id}.")))
    };
    if let Some(inside) = &inside {
        let object = box_named(inside)?;
        if crate::overview::opens_onto_interaction(object.uml.as_ref())
            && crate::overview::interaction_view_of(ws, inside).is_none()
        {
            let name = object.name.clone();
            let event = json!({ "type": "interactionOpened", "view": opened.view_id, "object": inside, "name": name });
            session.commit(&event, at)?;
            let made = crate::overview::interaction_view_of(&session.opened()?.workspace, inside);
            let Some(made) = made else {
                return refused(format!(
                    "{name} could not be opened onto a sequence diagram."
                ));
            };
            session.view = made;
            return navigated(session);
        }
    }
    let id = match view_id {
        Some(id) => Some(id),
        None => {
            let inside = inside.expect("a box when no view");
            crate::navigate::drill_down(ws, &opened.view_id, &inside)?.map(|(_, id)| id)
        }
    };
    let Some(id) = id else {
        return refused("That view or box is not in this workspace.");
    };
    if !crate::boxes::open_view(ws, &id)?
        .views
        .iter()
        .any(|v| v.id == id)
    {
        return refused("That view or box is not in this workspace.");
    }
    session.view = id;
    navigated(session)
}

/// `{ view: viewSummary(editor.view()) }`.
fn navigated(session: &mut Session) -> Answered {
    let opened = session.opened()?;
    Ok(json!({ "view": read::view_summary(&opened.workspace, opened.view())? }))
}

/// `read_history`: where the history is, how long, and the entries asked for in words.
fn read_history(session: &mut Session, after: f64, limit: f64) -> Answered {
    let total = session.history.log().len();
    let cursor = session.history.cursor();
    let start = (after as usize).min(total);
    let end = (after + limit).min(total as f64) as usize;
    let mut entries = Vec::new();
    for before in start..end.max(start) {
        let entry = session.history.log()[before].clone();
        let event = entry.get("event").cloned().unwrap_or(Value::Null);
        let text = crate::describe::describe_event(session.history.state(before), &event)?;
        let mut said = serde_json::Map::new();
        said.insert("position".into(), json!(before + 1));
        if let Some(at) = entry.get("at") {
            said.insert("at".into(), at.clone());
        }
        said.insert("text".into(), json!(text));
        if let Some(who) = entry
            .get("who")
            .filter(|who| crate::event::truthy(Some(who)))
        {
            said.insert("by".into(), who.clone());
        }
        entries.push(Value::Object(said));
    }
    Ok(json!({ "position": cursor, "total": total, "entries": entries }))
}

/// `move_history`: undo, redo or a place; the view of the change goes along.
fn move_history(session: &mut Session, action: &str, position: Option<f64>) -> Answered {
    let cursor = session.history.cursor() as f64;
    let total = session.history.log().len();
    let to = match action {
        "undo" => Some(cursor - 1.0),
        "redo" => Some(cursor + 1.0),
        _ => position,
    };
    let Some(to) = to.filter(|to| *to >= 0.0 && *to <= total as f64) else {
        return refused("No history entry at that position.");
    };
    if to != cursor {
        session.travel(to)?;
    }
    Ok(json!({ "position": to as u64, "total": total }))
}

thread_local! {
    /// The sessions by handle; a freed handle's place is empty and taken again.
    static SESSIONS: RefCell<Vec<Option<Session>>> = const { RefCell::new(Vec::new()) };
}

fn keep(session: Session) -> usize {
    SESSIONS.with_borrow_mut(|all| match all.iter().position(Option::is_none) {
        Some(free) => {
            all[free] = Some(session);
            free
        }
        None => {
            all.push(Some(session));
            all.len() - 1
        }
    })
}

/// None where there is no such session, or the log it is of was let go of.
pub(crate) fn with<T>(handle: usize, act: impl FnOnce(&mut Session) -> T) -> Option<T> {
    SESSIONS.with_borrow_mut(|all| {
        let session = all.get_mut(handle)?.as_mut()?;
        session.catch_up().then(|| act(session))
    })
}

fn error(text: impl std::fmt::Display) -> String {
    json!({ "error": text.to_string() }).to_string()
}

#[derive(Deserialize)]
struct Adopted {
    base: Workspace,
    log: Vec<Value>,
    cursor: usize,
    #[serde(default)]
    comments: Vec<Value>,
}

#[derive(Deserialize)]
struct Opening {
    #[serde(default)]
    base: Option<Workspace>,
    #[serde(default)]
    history: Option<Adopted>,
    /// The entries of a log, as a workspace's file has them.
    #[serde(default)]
    entries: Option<Vec<Value>>,
    /// An open log of this core.
    #[serde(default)]
    log: Option<usize>,
    /// Keep the entries of the log its changes make, for `session_noted`.
    #[serde(default)]
    notes: bool,
    /// Guess the widths its tools lack instead of asking for them: for the server alone, which has no
    /// client to measure (J201).
    #[serde(default)]
    guess: bool,
    /// Lay the lines of a diagram exported as SVG: for a client with no layout engine and no canvas (J201).
    #[cfg(feature = "full")]
    #[serde(default)]
    lines: bool,
}

/// `{base?}`, `{history: {base, log, cursor, comments}, notes?}`, `{entries, notes?}` or `{log}` →
/// `{handle}`, `{unported}` or `{odd}`: a session on the history, the Overview open, no tags or notes
/// hidden. `entries`: those of a workspace's file, played into the history here, so that what the log
/// has no room for (`MAX_LOG`) is part of its base. `notes`: it
/// keeps the entries of the log that what is done on it makes (`session_noted`), for a client
/// that writes them where the history came from, a workspace's file. One of an open log shows what
/// the log does, whenever it is asked; what is done on it is noted, and is there for good once the
/// client gave it to the log. `guess`, beside any of them: its tools ask for no widths. `lines`, beside any
/// of them, in the full build: it lays the lines of an SVG itself (`lay.rs`).
pub fn open_json(input: &str) -> String {
    let opening: Opening = match from_text(input) {
        Ok(opening) => opening,
        Err(why) => return error(format!("no session to open: {why}")),
    };
    let begun = match (opening.history, opening.entries) {
        (
            Some(Adopted {
                base,
                log,
                cursor,
                comments,
            }),
            _,
        ) => History::adopted(base, log, cursor, comments),
        (None, Some(entries)) => {
            let mut played = History::empty();
            played.replay(&entries).map(|()| played)
        }
        (None, None) => Ok(opening.base.map_or_else(History::empty, History::start)),
    };
    let mut history = match begun {
        Ok(history) => history,
        Err(NotApplied::Unported(why)) => return json!({ "unported": why }).to_string(),
        Err(NotApplied::Odd(why)) => return json!({ "odd": why }).to_string(),
    };
    if opening.notes || opening.log.is_some() {
        history.keep_notes();
    }
    let mut session = Session::new(history);
    session.log = opening.log.map(|log| (log, None));
    session.guesses = opening.guess;
    #[cfg(feature = "full")]
    {
        session.lays = opening.lines;
    }
    if !session.catch_up() {
        return error("no log to open a session on");
    }
    json!({ "handle": keep(session) }).to_string()
}

#[derive(Deserialize)]
struct Handle {
    handle: usize,
}

/// `{handle}` → `{}`: the session is let go of.
pub fn free_json(input: &str) -> String {
    let Ok(Handle { handle }) = from_text(input) else {
        return error("no handle");
    };
    SESSIONS.with_borrow_mut(|all| {
        if let Some(place) = all.get_mut(handle) {
            *place = None;
        }
    });
    "{}".to_string()
}

#[derive(Deserialize)]
struct NotedAsked {
    handle: usize,
    #[serde(default)]
    ids: Vec<String>,
}

/// `{handle, ids}` → `{entries, left}`: the entries of the log that what was done on a session
/// opened with `notes` made since it was last asked, the oldest first and as many as there are
/// ids, each with one of them; `left`, how many are still to be asked for.
pub fn noted_json(input: &str) -> String {
    let Ok(NotedAsked { handle, ids }) = from_text(input) else {
        return error("no handle");
    };
    with(handle, |session| {
        let (entries, left) = session.history.noted(&ids);
        // They are the client's to give to the log: what that made of them counts.
        session.log = session.log.map(|(log, _)| (log, None));
        json!({ "entries": entries, "left": left }).to_string()
    })
    .unwrap_or_else(|| error(format!("no session {handle}")))
}

/// How many sessions are kept.
pub fn kept_json(_input: &str) -> String {
    let count = SESSIONS.with_borrow(|all| all.iter().filter(|s| s.is_some()).count());
    json!({ "kept": count }).to_string()
}

/// The tools the core runs.
pub fn tools_json(_input: &str) -> String {
    json!(TOOLS.to_vec()).to_string()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlatformGiven {
    #[serde(default)]
    routes: Option<IndexMap<String, crate::wasm::RouteRequest>>,
    #[serde(default)]
    frame_routes: Option<IndexMap<String, crate::wasm::RouteRequest>>,
    #[serde(default)]
    icon_titles: Option<HashMap<String, String>>,
    #[serde(default)]
    icon_ratios: Option<crate::wasm::IconRatios>,
    #[serde(default)]
    icons: Option<IndexMap<String, String>>,
    #[serde(default)]
    faces: Option<Vec<Face>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    handle: usize,
    #[serde(default)]
    view: Option<String>,
    #[serde(default)]
    lens: Option<Lens>,
    #[serde(default)]
    notes_hidden: Option<bool>,
    #[serde(default)]
    locked: Option<bool>,
    /// The changes are a person's, not an agent's: a native editor's.
    #[serde(default)]
    person: Option<bool>,
    #[cfg(feature = "full")]
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    platform: Option<PlatformGiven>,
}

/// `{handle, view?, lens?, notesHidden?, locked?, person?, name?, platform?}` → `{}`: what is given is set, what
/// is left out stays.
pub fn set_json(input: &str) -> String {
    let settings: Settings = match from_text(input) {
        Ok(settings) => settings,
        Err(why) => return error(format!("no settings: {why}")),
    };
    let handle = settings.handle;
    with(handle, |session| {
        session.lines = None;
        session.item = None;
        if let Some(view) = settings.view {
            session.view = view;
        }
        if let Some(lens) = settings.lens {
            session.lens = lens;
        }
        if let Some(hidden) = settings.notes_hidden {
            session.notes_hidden = hidden;
        }
        if let Some(locked) = settings.locked {
            session.locked = locked;
        }
        if let Some(person) = settings.person {
            session.person = person;
        }
        #[cfg(feature = "full")]
        if let Some(name) = settings.name {
            session.name = Some(name);
        }
        if let Some(given) = settings.platform {
            let platform = &mut session.platform;
            if let Some(routes) = given.routes {
                platform.routes = crate::wasm::routes_of(routes);
            }
            if let Some(routes) = given.frame_routes {
                platform.frame_routes = crate::wasm::routes_of(routes);
            }
            if let Some(titles) = given.icon_titles {
                platform.icon_titles = titles;
            }
            if let Some(ratios) = given.icon_ratios {
                platform.icon_ratios = ratios;
            }
            if let Some(icons) = given.icons {
                platform.icons = icons;
            }
            if let Some(faces) = given.faces {
                platform.faces = faces;
            }
        }
        session.settle();
        "{}".to_string()
    })
    .unwrap_or_else(|| error(format!("no session {handle}")))
}

#[derive(Deserialize)]
struct StateAsked {
    handle: usize,
    #[serde(default)]
    from: usize,
}

/// `{handle, from?}` → `{view, cursor, length, log, comments, undoFloor, workspace}`: what it holds
/// now, the log from the entry `from` on, the workspace where the history is.
pub fn state_json(input: &str) -> String {
    let Ok(StateAsked { handle, from }) = from_text(input) else {
        return error("no handle");
    };
    with(handle, |session| {
        let history = &mut session.history;
        let (cursor, floor) = (history.cursor(), history.undo_floor());
        let workspace = serde_json::to_value(history.now()).expect("a workspace is JSON");
        let log = history.log();
        json!({
            "view": session.view,
            "cursor": cursor,
            "length": log.len(),
            "log": &log[from.min(log.len())..],
            "comments": history.comments(),
            "undoFloor": floor,
            "workspace": workspace,
        })
        .to_string()
    })
    .unwrap_or_else(|| error(format!("no session {handle}")))
}

/// `{handle}` → `{workspace, view, title, name, breadcrumb, lens, notesHidden, locked, hidden,
/// camera, left, selection}`:
/// what a client shows around the open view, in one answer: the workspace with the view opened and
/// that view (`openedOf`: one that is not there is the Overview), its titles (`diagramTitle`,
/// `viewTitle`), the way down to it, how the reader looks at it, and the boxes their tags leave out
/// (`hiddenOf`), in the workspace's order; the camera and the selection (`look.rs`). `{unported}` where the core does not open the view.
pub fn shown_json(input: &str) -> String {
    let Ok(Handle { handle }) = from_text(input) else {
        return error("no handle");
    };
    with(handle, |session| {
        session.settle();
        let opened = match session.opened() {
            Ok(opened) => opened,
            Err(Fault::Unported(why)) => return json!({ "unported": why }).to_string(),
            Err(fault) => return error(format!("{fault:?}")),
        };
        let (ws, view) = (&opened.workspace, opened.view());
        let left_out = read::hidden_of(ws, &session.lens);
        let hidden: Vec<&str> = ws
            .model
            .objects
            .iter()
            .map(|object| object.id.as_str())
            .filter(|id| left_out.contains(*id))
            .collect();
        let mut shown = json!({
            "workspace": ws,
            "view": opened.view_id,
            "title": crate::scene::diagram_title(ws, view),
            "name": crate::sysml_layout::view_title(ws, view),
            "breadcrumb": crate::navigate::breadcrumb(ws, &opened.view_id),
            "lens": session.lens,
            "notesHidden": session.notes_hidden,
            "locked": session.locked,
            "hidden": hidden,
        });
        session.look.say(&mut shown);
        shown.to_string()
    })
    .unwrap_or_else(|| error(format!("no session {handle}")))
}

#[derive(Deserialize)]
struct EventAsked {
    handle: usize,
    event: Value,
    /// The client's clock.
    at: String,
}

/// `{handle, event, at}` → `{changed}`, `{refused: words}` or `{unported}`: an event of the editor's
/// own, as the web's DiagramEditor.vue dispatches it on the view open (#105: `cardsRemoved` for its
/// Delete), recorded as the session records a tool's change (`commit`: a person's where the session
/// says so). What the reducer makes nothing of is `{changed: false}`, nothing logged.
pub fn event_json(input: &str) -> String {
    let asked: EventAsked = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("no event to apply: {why}")),
    };
    let handle = asked.handle;
    with(handle, |session| {
        match session.commit(&asked.event, &asked.at) {
            Ok(changed) => json!({ "changed": changed }).to_string(),
            Err(Fault::Refused(words)) => json!({ "refused": words }).to_string(),
            Err(Fault::Unported(why)) => json!({ "unported": why }).to_string(),
            Err(fault) => error(format!("{fault:?}")),
        }
    })
    .unwrap_or_else(|| error(format!("no session {handle}")))
}

#[derive(Deserialize)]
struct ToolAsked {
    handle: usize,
    name: String,
    #[serde(default)]
    arguments: Option<Value>,
    /// The client's clock, for a change the tool makes.
    #[serde(default)]
    at: String,
    /// The client's day (`dayOf(new Date())`); the day of `at` where none is given.
    #[serde(default)]
    day: Option<String>,
    /// Fresh ids the client made, for what a tool makes (a comment's thread and its first comment).
    #[serde(default)]
    ids: Vec<String>,
    /// What a tool said it wants of the client (`client.rs`).
    #[serde(flatten)]
    client: FromClient,
    #[serde(default)]
    widths: crate::text::ask::GivenWidths,
    #[serde(default)]
    forget: bool,
}

/// `{handle, name, arguments?, at, day?, ids?, workspaces?, …, widths?, forget?}` → `{answer}`,
/// `{refused: words}` (the tool threw), `{unported: why}`, `{needs}` (widths of runs no font of the
/// core draws) or `{wants}` (what only the client has, `client.rs`): ask again with them, the
/// session is as it was; or `{error}`. A tool of the tutorials says beside `answer` or `refused`
/// what the client is to keep and show (`tutorials`, `lesson.rs`).
pub fn tool_json(input: &str) -> String {
    let mut asked: ToolAsked = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("no tool to run: {why}")),
    };
    asked.client.keep_app_icons();
    if let Err(why) = asked.client.keep_courses() {
        return error(why);
    }
    let handle = asked.handle;
    let day = asked
        .day
        .clone()
        .unwrap_or_else(|| asked.at.chars().take(10).collect());
    let given = Given {
        at: &asked.at,
        day: &day,
        ids: &asked.ids,
        client: &asked.client,
    };
    with(handle, |session| {
        session.told = None;
        session.before = Some(Box::new(lesson::Before::of(session)));
        let ran = crate::text::ask::measured(&asked.widths, asked.forget, |measure| {
            // Not in a picture (SVG): it is finished, and no browser lays its lines out again.
            if session.guesses && asked.name != "export_diagram" {
                measure.guesses(crate::text::guess::about);
            }
            run_tool(
                session,
                &asked.name,
                asked.arguments.as_ref(),
                &given,
                measure,
            )
        });
        let done = matches!(&ran, Ok((Ok(_) | Err(Fault::Refused(_)), needs)) if needs.is_empty());
        if let Some(as_it_was) = session.before.take()
            && !done
        {
            as_it_was.restore(session);
        }
        session.settle();
        let told = session.told.take();
        let said = |what: &str, said: Value| {
            let mut said = json!({ what: said });
            if let Some(told) = told {
                said["tutorials"] = told;
            }
            said.to_string()
        };
        match ran {
            Err(why) => error(why),
            // Asked again, it does what it does once: the session is as it was.
            Ok((_, needs)) if !needs.is_empty() => crate::text::ask::needs_json(needs),
            Ok((Ok(answer), _)) => said("answer", answer),
            Ok((Err(Fault::Refused(words)), _)) => said("refused", json!(words)),
            Ok((Err(Fault::Unported(why)), _)) => json!({ "unported": why }).to_string(),
            Ok((Err(Fault::Wants(wants)), _)) => json!({ "wants": wants }).to_string(),
        }
    })
    .unwrap_or_else(|| error(format!("no session {handle}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn handle(answer: &str) -> usize {
        let value: Value = serde_json::from_str(answer).expect("JSON");
        value["handle"].as_u64().expect("a handle") as usize
    }

    fn tool(handle: usize, name: &str, arguments: Value) -> Value {
        let asked = json!({ "handle": handle, "name": name, "arguments": arguments, "at": "t" });
        serde_json::from_str(&tool_json(&asked.to_string())).expect("JSON")
    }

    #[test]
    fn a_tool_that_is_none_is_refused() {
        let it = handle(&open_json("{}"));
        assert_eq!(
            tool(it, "nope", json!({}))["refused"],
            "Tool nope not found"
        );
        free_json(&json!({ "handle": it }).to_string());
    }

    /// A workspace's file opens as its entries say, however many: of more changes than the log keeps
    /// the oldest are part of where it starts. With 1,040 boxes added the app showed 40 too few.
    #[test]
    fn a_session_opens_on_a_files_entries_with_more_changes_than_the_log_keeps() {
        let many = crate::history::MAX_LOG + 40;
        let entries: Vec<Value> = (0..many)
            .map(|i| {
                json!({ "id": format!("e{i}"), "type": "change", "at": "t",
                    "event": { "type": "objectAdded", "view": "landscape", "kind": "box", "name": format!("Box {i}") } })
            })
            .chain([
                json!({ "id": "c", "type": "comment", "at": "t",
                    "event": { "type": "started", "thread": "t1", "comment": "c1", "view": "landscape",
                        "at": { "x": 1.0, "y": 2.0 }, "author": "Ann", "text": "Why?" } }),
                json!({ "id": "u", "type": "wentTo", "position": crate::history::MAX_LOG - 1 }),
            ])
            .collect();
        let it = handle(&open_json(
            &json!({ "entries": entries, "notes": true }).to_string(),
        ));
        let state: Value =
            serde_json::from_str(&state_json(&json!({ "handle": it }).to_string())).expect("JSON");
        let boxes = state["workspace"]["model"]["objects"]
            .as_array()
            .expect("boxes");
        assert_eq!(boxes.len(), many - 1, "the last one is undone");
        assert_eq!(boxes[0]["name"], "Box 0");
        assert_eq!(state["length"], crate::history::MAX_LOG);
        assert_eq!(state["cursor"], crate::history::MAX_LOG - 1);
        // As a history they were played into says, and nothing of the file is noted as new.
        let mut history = History::empty();
        history.replay(&entries).expect("plays");
        assert_eq!(state["workspace"], json!(history.now()));
        assert_eq!(state["comments"], json!(history.comments()));
        assert_eq!(state["comments"][0]["comments"][0]["text"], "Why?");
        let noted: Value =
            serde_json::from_str(&noted_json(&json!({ "handle": it }).to_string())).expect("JSON");
        assert_eq!(noted["left"], 0);
        free_json(&json!({ "handle": it }).to_string());
    }

    /// A session opened with `notes` says the entries of the log its tools made, which played
    /// from where it began make its history; a person's changes are logged as nobody's.
    #[test]
    fn a_session_notes_the_entries_its_tools_make() {
        let it = handle(&open_json(r#"{"notes":true}"#));
        set_json(&json!({ "handle": it, "person": true }).to_string());
        let added = tool(it, "add_box", json!({ "name": "Shop" }));
        assert!(
            added.get("answer").and_then(|a| a.get("id")).is_some(),
            "{added}"
        );
        assert!(
            tool(it, "add_box", json!({ "name": "Billing" }))["answer"]
                .get("id")
                .is_some()
        );
        tool(
            it,
            "add_relationship",
            json!({ "from": "Shop", "to": "Billing" }),
        );
        tool(it, "move_history", json!({ "action": "undo" }));
        tool(
            it,
            "edit_box",
            json!({ "box_id": "Shop", "name": "Web Shop" }),
        );
        tool(it, "move_history", json!({ "action": "undo" }));
        let asked = |ids: Value| -> Value {
            serde_json::from_str(&noted_json(
                &json!({ "handle": it, "ids": ids }).to_string(),
            ))
            .expect("JSON")
        };
        let first = asked(json!(["a"]));
        assert_eq!(first["left"], 5);
        assert_eq!(first["entries"][0]["id"], "a");
        assert_eq!(first["entries"][0]["type"], "change");
        assert!(first["entries"][0].get("by").is_none(), "a person's change");
        let ids: Vec<String> = (0..9).map(|i| format!("e{i}")).collect();
        let rest = asked(json!(ids));
        assert_eq!(rest["left"], 0);
        let mut entries = first["entries"].as_array().expect("entries").clone();
        entries.extend(rest["entries"].as_array().expect("entries").iter().cloned());
        assert_eq!(entries.len(), 6);
        let mut again = History::empty();
        again.replay(&entries).expect("plays");
        let state: Value =
            serde_json::from_str(&state_json(&json!({ "handle": it }).to_string())).expect("JSON");
        assert_eq!(json!(again.log()), state["log"]);
        assert_eq!(json!(again.cursor()), state["cursor"]);
        assert_eq!(
            serde_json::to_value(again.now()).expect("JSON"),
            state["workspace"]
        );
        free_json(&json!({ "handle": it }).to_string());
    }

    #[test]
    fn a_session_opened_without_notes_says_none() {
        let it = handle(&open_json("{}"));
        tool(it, "add_box", json!({ "name": "Shop" }));
        let said: Value = serde_json::from_str(&noted_json(
            &json!({ "handle": it, "ids": ["a"] }).to_string(),
        ))
        .expect("JSON");
        assert_eq!(said, json!({ "entries": [], "left": 0 }));
        assert!(
            serde_json::from_str::<Value>(&state_json(&json!({ "handle": it }).to_string()))
                .expect("JSON")["log"][0]["by"]
                == "agent",
            "an agent's, as ever"
        );
        free_json(&json!({ "handle": it }).to_string());
    }

    /// What `run_tool` asks one after the other, each tool of the reference by one of them.
    #[test]
    fn every_tool_is_run_by_one_module() {
        let here: &[&str] = &[
            "read_diagram",
            "read_workspace",
            "open_view",
            "export_diagram",
            "read_history",
            "move_history",
            "import_sysml",
            "import_diagram",
            "arrange_diagram",
        ];
        let mut run = [
            here,
            &edit::TOOLS,
            &story::TOOLS,
            &constraints::TOOLS,
            &about::TOOLS,
            &bring::TOOLS,
            &checks::TOOLS,
            &compose_tool::TOOLS,
            &icon_tools::TOOLS,
            &lesson::TOOLS,
            &landing::TOOLS,
        ]
        .concat();
        let mut tools = TOOLS.to_vec();
        run.sort_unstable();
        tools.sort_unstable();
        assert_eq!(run, tools);
    }

    #[test]
    fn arguments_are_refused_in_zods_words() {
        let it = handle(&open_json("{}"));
        assert_eq!(
            tool(it, "read_history", json!({ "after": -1, "limit": 1.5 }))["refused"],
            "Input validation error: Invalid arguments for tool read_history: after: Too small: expected number to be >=0, limit: Invalid input: expected int, received number"
        );
        assert_eq!(
            tool(it, "open_view", json!({ "view_id": "" }))["refused"],
            "Input validation error: Invalid arguments for tool open_view: view_id: Too small: expected string to have >=1 characters, Supply either a view ID or a box ID."
        );
        free_json(&json!({ "handle": it }).to_string());
    }

    #[test]
    fn going_back_past_the_start_is_refused() {
        let it = handle(&open_json("{}"));
        assert_eq!(
            tool(it, "move_history", json!({ "action": "undo" }))["refused"],
            "No history entry at that position."
        );
        assert_eq!(
            tool(
                it,
                "move_history",
                json!({ "action": "go_to", "position": 0 })
            )["answer"],
            json!({ "position": 0, "total": 0 })
        );
        free_json(&json!({ "handle": it }).to_string());
    }
}
