//! What a native editor asks of a session beside its canvas, and does on it that is no agent's
//! tool (#105), as the web's editor has it in its menus and panels: the notations "Notation" offers
//! and the connections "Add step" offers, what the panel of an interaction (J107) and the form of a
//! SysML view (J147) offer (apps/web `session/menus.ts`), what "Examples" and "From other workspaces"
//! say (`bring_menus.rs`), where "Move into…" can put a box and what "Add port" and "Add constraint" are
//! offered on (`box_menus.rs`), what "Add shape" and
//! "Change kind…" offer (`shape_menus.rs`), what the quick menu offers (J34, `quick_menu.rs`), what the icon picker of a card finds (`icon_menu.rs`),
//! what "Import icons…" says of files (`icon_import.rs`),
//! what the key asks where a meaning is written (J92, `shape_menus.rs`), the panel of decisions (J101,
//! `decision_menu.rs`), the columns of a table's form (J56, `column_menu.rs`),
//! what the form of a box asks (`forms/`) and saves (`edit.rs`), what "Export" offers (J5, `export_menu.rs`), what the layout
//! engine is asked to lay the lines of the open view for (`lay.rs`), "Model views" and what its dialogs
//! show (J98, `model_views.rs`, `graph_view.rs`), a box compared with a Docker Compose file (J100, `compose_panel.rs`),
//! what the lesson of a course shows (`lesson_panel.rs`), the comments of the open diagram with their pins' places (`session/commentsHere.ts`), a person's
//! comment, and "Restore this version" (J149). In the full build alone: the web app has these in its own code.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::edit::{box_placed, box_saved};
use super::story::{INTERACTION_OPERATORS, MESSAGE_KINDS, callable_operations};
use super::{
    Fault, Session, box_menus, bring_menus, client, column_menu, compose_panel, decision_menu,
    error, export_menu, forms, graph_file, graph_view, hint_menu, icon_import, icon_menu, lay,
    lesson, lesson_panel, model_views, quick_menu, shape_menus, with,
};
use crate::boxes::{VIEW_NOTATIONS, find_view, is_placed, object};
use crate::describe::notation_label;
use crate::event::truthy;
use crate::from_text::from_text;
use crate::imported_interactions::named_interactions;
use crate::interactions::{
    INTERACTION_NOTATIONS, interaction_of, lifeline_object, lifelines_of, shaped,
};
use crate::model::{Connection, ModelObject, View, Workspace};
use crate::opened::can_show;
use crate::overview::interaction_notation;
use crate::sysml::nearest_notation;
use crate::text::Measure;
use crate::text::ask::{GivenWidths, measured, needs_json};
use crate::{locale, sysml_views};

/// `connectionOffer`: a connection by its ends, its label and its technology.
pub(super) fn offer(ws: &Workspace, c: &Connection) -> Value {
    let name = |id: &str| object(ws, id).map_or_else(|| id.to_string(), |o| o.name.clone());
    let mut says = format!("{} to {}", name(&c.from), name(&c.to));
    if let Some(label) = c.label.as_deref().filter(|l| !l.is_empty()) {
        says.push_str(&format!(": {label}"));
    }
    if let Some(technology) = c.technology.as_deref().filter(|t| !t.is_empty()) {
        says.push_str(&format!(" [{technology}]"));
    }
    json!({ "id": c.id, "says": says })
}

/// `stepOffers`: the connections a step of the open flow is offered along (`flowAtHand`: those drawn
/// on a diagram of the same box, and those whose ends both stand on the flow), and the rest it can
/// go along (`flowSteppable`: both its ends can stand on the flow). None on a view that is no flow.
fn steps(ws: &Workspace, view: &View) -> Value {
    let (mut along, mut elsewhere) = (Vec::new(), Vec::new());
    if view.flow.is_some() {
        let drawn: HashSet<&str> = ws
            .views
            .iter()
            .filter(|v| v.scope == view.scope && v.flow.is_none())
            .flat_map(|v| v.connections.iter().map(String::as_str))
            .collect();
        // What an end answers is asked once: many lines end at one box.
        let mut shown: HashMap<&str, bool> = HashMap::new();
        let mut shows = |id| -> bool {
            *shown
                .entry(id)
                .or_insert_with(|| object(ws, id).is_some() && can_show(ws, view, id))
        };
        for c in ws.model.connections.iter() {
            if !(shows(&c.from) && shows(&c.to)) {
                continue;
            }
            let at_hand = drawn.contains(c.id.as_str())
                || (is_placed(view, &c.from) && is_placed(view, &c.to));
            let list = if at_hand { &mut along } else { &mut elsewhere };
            list.push(offer(ws, c));
        }
    }
    // By their ids, as the reference tells them apart.
    let ids: HashSet<Value> = along.iter().map(|o: &Value| o["id"].clone()).collect();
    elsewhere.retain(|o| !ids.contains(&o["id"]));
    json!({ "along": along, "elsewhere": elsewhere })
}

fn is_uml(notation: &str) -> bool {
    notation.starts_with("uml")
}

fn is_sysml(notation: &str) -> bool {
    notation.starts_with("sysml")
}

/// `usesUml`, `usesSysml`: whether the workspace has a view, a box or a line of the language.
pub(super) fn uses(ws: &Workspace, uml: bool) -> bool {
    let of = if uml { is_uml } else { is_sysml };
    ws.views
        .iter()
        .any(|v| v.notation.as_deref().is_some_and(of) || (uml && v.interaction.is_some()))
        || (ws.model.objects.iter()).any(|o| (if uml { &o.uml } else { &o.sysml }).is_some())
        || (ws.model.connections.iter()).any(|c| (if uml { &c.uml } else { &c.sysml }).is_some())
}

/// `notationMenu`: what "Notation" offers (J89): any shapes or as the view around it is drawn, C4,
/// then UML's and SysML's in groups (J117, J140), unfolded where the workspace uses the language.
/// `null` on a flow, a sequence and a communication diagram.
fn notations(ws: &Workspace, view: &View) -> Value {
    let drawing = interaction_notation(view);
    if view.flow.is_some() || matches!(drawing, Some("umlSequence" | "umlCommunication")) {
        return Value::Null;
    }
    let own = view.notation.as_deref();
    let drawn_in = nearest_notation(ws, view);
    let bare = own.map(|_| {
        let mut bare = ws.clone();
        for one in bare.views.iter_mut().filter(|v| v.id == view.id) {
            let mut without = (**one).clone();
            without.notation = None;
            *one = without.into();
        }
        bare
    });
    let around = match &bare {
        None => drawn_in,
        Some(bare) => find_view(bare, &view.id).and_then(|v| nearest_notation(bare, v)),
    };
    let choice = |notation: &str| json!({ "notation": notation, "label": notation_label(notation), "picked": own == Some(notation) });
    let group = |title: &str, uml: bool, sequence: Value| {
        let of = |n: &&&str| {
            if uml {
                is_uml(n) && !INTERACTION_NOTATIONS.contains(*n)
            } else {
                is_sysml(n) && **n != "sysmlSequence"
            }
        };
        let choices: Vec<Value> = (VIEW_NOTATIONS.iter().filter(of).map(|n| choice(n))).collect();
        json!({ "title": title, "used": uses(ws, uml), "choices": choices, "sequence": sequence })
    };
    let mut menu = Map::new();
    if let Some(own) = own {
        menu.insert("own".into(), json!(own));
    }
    if let Some(drawn_in) = drawn_in {
        menu.insert("drawnIn".into(), json!(drawn_in));
    }
    let none = around.map_or_else(
        || "Any shapes".to_string(),
        |n| format!("As around it: {}", notation_label(n)),
    );
    menu.insert(
        "choices".into(),
        json!([{ "label": none, "picked": own.is_none() }, choice("c4")]),
    );
    menu.insert(
        "groups".into(),
        json!([
            group(
                "UML",
                true,
                json!({ "notation": "umlSequence", "label": "New sequence diagram…" })
            ),
            group(
                "SysML",
                false,
                json!({ "notation": "sysmlSequence", "label": "New SysML sequence view…" })
            ),
        ]),
    );
    Value::Object(menu)
}

/// `MESSAGE_KIND_LABEL`.
fn message_kind_label(kind: &str) -> &'static str {
    match kind {
        "sync" => "Synchronous call",
        "async" => "Asynchronous message",
        "reply" => "Reply",
        "create" => "Create",
        "destroy" => "Destroy",
        _ => "undefined",
    }
}

/// `OPERATOR`: what an operator says, and what "Add fragment" asks for with it.
fn operator_says(operator: &str) -> (&'static str, &'static str) {
    match operator {
        "alt" => (
            "alt: one of its operands happens, the one whose guard holds",
            "operands",
        ),
        "opt" => ("opt: happens only when its guard holds", "operand"),
        "loop" => ("loop: happens again while its guard holds", "operand"),
        "par" => ("par: its operands happen at the same time", "operands"),
        "break" => (
            "break: happens instead of the rest, when its guard holds",
            "operand",
        ),
        "critical" => ("critical: happens without anything in between", "operands"),
        "ref" => ("ref: another interaction happens here", "interaction"),
        _ => ("undefined", "undefined"),
    }
}

/// `interactionMenu`: what the panel of an interaction offers for its messages and fragments (J107,
/// J112, J115). `null` on a view of none.
fn interaction(ws: &Workspace, view: &View) -> Result<Value, Fault> {
    let (Some(own), Some(drawing)) = (&view.interaction, interaction_notation(view)) else {
        return Ok(Value::Null);
    };
    let mut operations = Map::new();
    if let Some(shown) = interaction_of(ws, own) {
        shaped(shown)?;
        for id in lifelines_of(shown).iter().filter_map(lifeline_object) {
            operations.insert(id.into(), json!(callable_operations(ws, id)?));
        }
    }
    let kinds: Vec<Value> = (MESSAGE_KINDS.iter())
        .map(|kind| json!({ "kind": kind, "label": message_kind_label(kind) }))
        .collect();
    let operators: Vec<Value> = (INTERACTION_OPERATORS.iter())
        .map(|operator| {
            let (help, asks) = operator_says(operator);
            json!({ "operator": operator, "help": help, "asks": asks })
        })
        .collect();
    let interactions: Vec<Value> = named_interactions(ws)
        .filter(|(id, _)| id != own)
        .map(|(id, name)| json!({ "id": id, "name": name }))
        .collect();
    Ok(json!({
        "kinds": kinds,
        "operations": operations,
        "operators": operators,
        "interactions": interactions,
        "timed": drawing == "umlTiming",
    }))
}

/// `sysmlViewMenu`: what the form of a SysML view offers (J147): what it "Is a", each with why it
/// waits, and what it is "A view of", the Overview first, then the boxes by name. `null` on a view of
/// no SysML data.
fn sysml_view(ws: &Workspace, view: &View) -> Value {
    let Some(sysml) = &view.sysml else {
        return Value::Null;
    };
    let metaclasses: Vec<Value> = (sysml_views::SYSML_VIEW_METACLASSES.iter())
        .map(|metaclass| {
            let label = if *metaclass == "ViewDefinition" {
                "view def"
            } else {
                "view"
            };
            let picked = sysml["metaclass"].as_str() == Some(metaclass);
            let mut choice = json!({ "metaclass": metaclass, "label": label, "picked": picked });
            if let Some(problem) = sysml_views::metaclass_problem(view, &json!(metaclass)) {
                choice["problem"] = json!(problem);
            }
            choice
        })
        .collect();
    let scope = view.scope.as_deref();
    let moves = sysml_views::moves(view);
    let mut boxes: Vec<&ModelObject> = (ws.model.objects.iter())
        .map(|o| &**o)
        .filter(|o| scope == Some(o.id.as_str()) || (moves && sysml_views::holds_views(o)))
        .collect();
    boxes.sort_by_cached_key(|o| locale::order(&o.name));
    let mut homes = vec![json!({ "name": "The Overview", "picked": scope.is_none() })];
    homes.extend(
        boxes
            .iter()
            .map(|o| json!({ "id": o.id, "name": o.name, "picked": scope == Some(o.id.as_str()) })),
    );
    json!({ "metaclasses": metaclasses, "homes": homes })
}

/// `threadPlace`: where a thread's pin is: on its card, where that card is now; else where it was placed.
fn place(ws: &Workspace, thread: &Value) -> Value {
    let on = thread.get("card").and_then(|card| {
        let view = find_view(ws, thread.get("view")?.as_str()?)?;
        let at = view.positions.get(card.get("object")?.as_str()?)?;
        let offset = |axis: &str| card["offset"][axis].as_f64();
        Some(json!({ "x": at.x + offset("x")?, "y": at.y + offset("y")? }))
    });
    on.unwrap_or_else(|| thread["at"].clone())
}

/// `commentsHere`: the open threads of the view, each with its pin's `place`, and the resolved.
fn comments(threads: &[Value], ws: &Workspace, view: &View) -> Value {
    let here = |t: &&Value| t.get("view").and_then(Value::as_str) == Some(&view.id);
    let (resolved, open): (Vec<&Value>, Vec<&Value>) =
        (threads.iter().filter(here)).partition(|t| truthy(t.get("resolved")));
    let pins: Vec<Value> = open
        .into_iter()
        .map(|thread| {
            let mut pin = thread.clone();
            pin["place"] = place(ws, thread);
            pin
        })
        .collect();
    json!({ "pins": pins, "resolved": resolved })
}

/// A comment event as useComments.ts makes it of what a person did: a thread is started on the
/// open view, `card` (the box's id) with where on it the place is; a card not on the view is none.
fn placed(view: &View, event: &Value) -> Value {
    let Some(asked) = event.as_object() else {
        return event.clone();
    };
    if event.get("type").and_then(Value::as_str) != Some("started") {
        return event.clone();
    }
    let on = asked.get("card").and_then(Value::as_str).and_then(|card| {
        let (at, stands) = (&event["at"], view.positions.get(card)?);
        let offset =
            json!({ "x": at["x"].as_f64()? - stands.x, "y": at["y"].as_f64()? - stands.y });
        Some(json!({ "object": card, "offset": offset }))
    });
    let mut made = Map::new();
    for (key, said) in asked {
        match key.as_str() {
            "card" | "view" => {}
            _ => {
                made.insert(key.clone(), said.clone());
            }
        }
    }
    made.insert("view".into(), json!(view.id));
    if let Some(on) = on {
        made.insert("card".into(), on);
    }
    Value::Object(made)
}

/// An answer that measures text with the `widths` given, or `{needs}`, the runs it lacks a width of.
fn measuring(
    asked: &Value,
    answer: impl FnOnce(&Measure) -> Result<Value, Fault>,
) -> Result<Value, Fault> {
    let widths: GivenWidths = asked
        .get("widths")
        .and_then(|widths| serde_json::from_value(widths.clone()).ok())
        .unwrap_or_default();
    let (answer, needs) = measured(&widths, false, answer).map_err(Fault::Refused)?;
    if needs.is_empty() {
        return answer;
    }
    Ok(serde_json::from_str(&needs_json(needs)).expect("it is written as JSON"))
}

fn answered(session: &mut Session, asked: &Value) -> Result<Value, Fault> {
    // Asked at every key pressed: a box's icons hang on no view, so none is opened for it.
    if asked["do"] == "icons" {
        return icon_menu::icons(session.history.now(), asked);
    }
    // So does what comes into the workspace of files.
    if asked["do"] == "importIcons" {
        return icon_import::import(session.history.now(), asked);
    }
    // The same words on every view.
    if asked["do"] == "key" {
        return Ok(shape_menus::key());
    }
    // Nor does a form's row hang on a view.
    if asked["do"] == "columns" {
        return column_menu::columns(asked);
    }
    if asked["do"] == "columnsPasted" {
        return column_menu::pasted(asked);
    }
    if asked["do"] == "rowsPasted" {
        return forms::rows_pasted(asked);
    }
    // A form's card is as large as its text needs: where a width is lacking it is asked for.
    if asked["do"] == "boxSaved" {
        return measuring(asked, |measure| {
            if asked.get("form").is_some() {
                return forms::saved(session, asked, measure);
            }
            box_saved(session, asked, measure)
        });
    }
    // Every hint of the workspace, on any view.
    if asked["do"] == "hints" {
        return hint_menu::hints(session);
    }
    // The whole model, on no view.
    if asked["do"] == "modelGraph" {
        let ws = session.history.now();
        return measuring(asked, |measure| Ok(graph_view::drawn(ws, measure)));
    }
    // A lesson checks its step, whose key may need the widths of names.
    if asked["do"] == "lesson" {
        return measuring(asked, |measure| {
            lesson_panel::shown(session, asked, measure)
        });
    }
    if asked["do"] == "lessonPressed" {
        return measuring(asked, |measure| {
            lesson::pressed::pressed(session, asked, measure)
        });
    }
    if asked["do"] == "quizPressed" {
        return lesson_panel::quiz_pressed(asked);
    }
    if asked["do"] == "graphFile" {
        return measuring(asked, |measure| graph_file::file(session, asked, measure));
    }
    let opened = session.opened()?;
    if asked["do"] == "linesAsked" {
        return measuring(asked, |measure| {
            Ok(json!(lay::asked(session, &opened, measure)?))
        });
    }
    let (ws, view) = (&opened.workspace, opened.view());
    if let Some(answer) = decision_menu::answered(session, ws, view, asked) {
        return answer;
    }
    Ok(match asked["do"].as_str() {
        Some("notations") => notations(ws, view),
        Some("steps") => steps(ws, view),
        Some("interaction") => interaction(ws, view)?,
        Some("sysmlView") => sysml_view(ws, view),
        Some("examples") => bring_menus::examples(ws, view),
        Some("gather") => bring_menus::gather(ws, view, asked)?,
        Some("gatherSaid") => bring_menus::gather_said(asked)?,
        Some("moveInto") => box_menus::move_into(ws, asked)?,
        Some("adds") => box_menus::adds(session, &opened, asked)?,
        Some("shapes") => shape_menus::shapes(ws, view, asked)?,
        Some("boxPlaced") => box_placed(&opened, asked)?,
        Some("quickMenu") => quick_menu::quick_menu(session, &opened, asked)?,
        Some("shapesFound") => shape_menus::shapes_found(asked)?,
        Some("kinds") => shape_menus::kinds(ws, view, asked)?,
        Some("boxForm") => forms::form(ws, view, asked)?,
        Some("lineForm") => forms::line_form(ws, view, asked, session.locked)?,
        Some("lineSaved") => forms::line_saved(ws, view, asked, session.locked)?,
        Some("composeCompared") => compose_panel::compared(ws, asked, session.locked)?,
        Some("modelViews") => model_views::menu(session, ws, asked),
        Some("modelTree") => model_views::tree(ws, asked),
        Some("dependencyMatrix") => model_views::matrix(&opened, asked),
        Some("requirements") => model_views::requirements(ws)?,
        Some("boxShownAt") => model_views::shown_at(ws, asked)?,
        Some("exports") => export_menu::exports(session, ws, view)?,
        Some("viewerFile") => export_menu::viewer_file(session, ws, view, asked)?,
        Some("comments") => comments(session.history.comments(), ws, view),
        // Also while the workspace is locked, as on the web: it is looked at, and talked about.
        Some("comment") => {
            let Some(at) = asked["at"].as_str() else {
                return Err(Fault::Refused("A comment needs its time.".into()));
            };
            let event = placed(view, &asked["event"]);
            json!({ "changed": session.history.comment(&event, at) })
        }
        // What comes after the change viewed is dropped for good: only where something does.
        Some("restore") => {
            let cursor = session.history.cursor();
            let changed = !session.locked
                && cursor < session.history.log().len()
                && session.history.restore(cursor as f64);
            session.settle();
            json!({ "changed": changed })
        }
        _ => {
            return Err(Fault::Refused(format!(
                "An editor does no {}.",
                asked["do"]
            )));
        }
    })
}

/// `{handle, do: "notations" | "steps" | "interaction" | "sysmlView" | "examples" | "gather" |
/// "gatherSaid" | "moveInto" | "adds" | "shapes" | "quickMenu" | "boxPlaced" | "shapesFound" | "kinds" | "icons" | "importIcons" | "key" | "hints" | "columns" | "columnsPasted" | "rowsPasted" | "boxForm" | "boxSaved" | "lineForm" | "lineSaved" | "decisions" |
/// "decision" | "decisionForm" | "decisionSaved" | "decisionBadges" | "decisionsFile" | "exports" | "viewerFile" |
/// "composeCompared" | "modelViews" | "modelTree" | "dependencyMatrix" | "requirements" | "boxShownAt" | "modelGraph" | "graphFile" | "lesson" | "lessonPressed" | "quizPressed" | "linesAsked" | "comments" | "comment" | "restore", …}` →
/// what it offers, shows or changed. `comment`: `{event, at}`, an event of a comment as the web's `CommentEvent`,
/// `view` the open one and `card` the id of the box it is placed on; `{changed}`. `{refused}` in
/// words, `{unported}` where the core does not open the view, `{wants}` where it needs the app's icons:
/// they are given as `appIcons` with any question, once.
pub fn editor_json(input: &str) -> String {
    let mut asked: Value = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("nothing an editor asks: {why}")),
    };
    let Some(handle) = asked["handle"].as_u64() else {
        return error("no handle");
    };
    let icons = asked.as_object_mut().and_then(|a| a.remove("appIcons"));
    if let Some(Err(why)) = icons.as_ref().map(client::give_app_icons) {
        return error(why);
    }
    with(handle as usize, |session| match answered(session, &asked) {
        Ok(answer) => answer.to_string(),
        Err(Fault::Refused(words)) => json!({ "refused": words }).to_string(),
        Err(Fault::Unported(why)) => json!({ "unported": why }).to_string(),
        Err(Fault::Wants(wants)) => json!({ "wants": wants }).to_string(),
    })
    .unwrap_or_else(|| error(format!("no session {handle}")))
}
