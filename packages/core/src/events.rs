//! The reducer: the workspace after an event, as `applyEvent` of `diagram/events.ts` gives it.
//! Never mutates; an event that cannot apply or changes nothing gives its input back
//! (`Cow::Borrowed`), as the reference gives back the same object.

use std::borrow::Cow;

use serde_json::Value;

use crate::boxes::{self, point_arg, size_arg};
use crate::event::{self, Applied, NotApplied};
use crate::model::Workspace;
use crate::{
    constraint, decisions, examples, frames, gather, hints, icons, imported, imported_interactions,
    inherited, interactions, js, key, loaded, nesting, opened, overview, profile, sysml_views,
    tags, timing, uml,
};

/// The kinds of event the core applies as the reference does. The rest is listed by the ratchet
/// (`packages/core/js/__tests__/notPorted.json`), which may only shrink.
pub const PORTED: &[&str] = &[
    "hintsSwitched",
    "hintIgnored",
    "keyMeaningSet",
    "objectTagged",
    "objectUntagged",
    "tagRenamed",
    "tagRemoved",
    "tagGroupRenamed",
    "tagGroupRemoved",
    "decisionAdded",
    "decisionEdited",
    "decisionStatusSet",
    "decisionLinked",
    "decisionUnlinked",
    "decisionRemoved",
    "iconsImported",
    "iconSetRemoved",
    "changesApplied",
    // Boxes, connections and cards, on views of no box and without UML or SysML (`plain`).
    "objectAdded",
    "objectPlaced",
    "objectsMoved",
    "noteAttached",
    "noteDetached",
    "objectFilled",
    "cardResized",
    "objectRenamed",
    "objectEdited",
    "objectIconsSet",
    "objectsRemoved",
    "cardsRemoved",
    "connectionLabelled",
    "connectionColoured",
    "connectionLined",
    "connectionsRemoved",
    "viewRenamed",
    "viewRemoved",
    "cardsLeftOff",
    "cardShownAgain",
    "connected",
    "viewAdded",
    "flowAdded",
    "flowStepAdded",
    "flowStepEdited",
    "flowStepMoved",
    "flowStepRemoved",
    "flowStyleSet",
    // Frames of groups, on views of no box.
    "cardsGrouped",
    "cardsUngrouped",
    "groupEdited",
    "groupRemoved",
    // Views inside a box, System Context views and copies.
    "contextViewAdded",
    "viewEnclosingSet",
    "objectsCopied",
    // A box moved into another, made another kind of no UML or SysML; a view laid out.
    "objectMovedInto",
    "objectKindChanged",
    // UML (J105 to J116): a line typed, a port added to a box.
    "connectionTyped",
    "portAdded",
    "constraintAdded",
    // A stereotype defined in a profile (UML 15/15), a node of an interaction overview opened (J116).
    "stereotypeDefined",
    "interactionOpened",
    "viewArranged",
    // A view drawn in C4 or in no notation (J93).
    "viewNotationSet",
    // A workspace whole: a checkpoint, or the diagrams of this browser in an empty one.
    "checkpointLoaded",
    "workspaceBrought",
    // An example of the catalogue (J90): loaded into an empty workspace, or added to a view.
    "exampleLoaded",
    "exampleAdded",
    // People and software systems of other workspaces gathered onto the Overview (J99).
    "workspacesGathered",
    // A diagram written as text (Mermaid, D2) or drawn, brought onto a view.
    "diagramImported",
    // A SysML view moved to another box: in a plain workspace there is none to move.
    "viewMoved",
    "viewSysmlSet",
    // Sequence diagrams (J107): an interaction added, its lifelines, messages and fragments.
    "interactionAdded",
    "lifelineMoved",
    "messageAdded",
    "messageEdited",
    "messageMoved",
    "messageRemoved",
    "fragmentAdded",
    "fragmentEdited",
    "fragmentRemoved",
    // What a timing diagram adds (J115).
    "stateChangeAdded",
    "stateChangeEdited",
    "stateChangeRemoved",
    "timeConstraintAdded",
    "timeConstraintRemoved",
    "timelineStyled",
];

/// The changes that bring views as they were saved: what their frames came over stays (`LOADS`).
const LOADS: &[&str] = &[
    "exampleLoaded",
    "exampleAdded",
    "workspaceBrought",
    "diagramImported",
    "workspacesGathered",
];

/// The workspace after an event.
pub fn apply_event<'a>(ws: &'a Workspace, event: &Value) -> Applied<Cow<'a, Workspace>> {
    // An event without a type the reference's switch passes over, as one of a kind it does not know.
    let Ok(kind) = event::kind(event) else {
        return Ok(Cow::Borrowed(ws));
    };
    let text = |field: &str| event::text(event, field);
    Ok(match kind {
        "hintsSwitched" => {
            let on = event
                .get("on")
                .and_then(Value::as_bool)
                .ok_or_else(|| NotApplied::Odd("on is no boolean".into()))?;
            hints::switch_rule_set(ws, text("ruleSet")?, on)
        }
        "hintIgnored" => hints::ignore_hint(ws, text("hint")?),
        "keyMeaningSet" => {
            let meaning = match event.get("meaning") {
                None | Some(Value::Null) => None,
                Some(Value::String(m)) => Some(m.as_str()),
                Some(_) => return Err(NotApplied::Odd("meaning is no text".into())),
            };
            let entry = text("entry")?;
            // `meanings[entry]` finds what every object has (`toString`), and `__proto__` is no key.
            if js::inherited(entry) {
                return Err(NotApplied::Unported(
                    "a meaning of an entry named as what every object has".into(),
                ));
            }
            key::mean_key_entry(ws, entry, meaning)
        }
        // The changes of tags make the groups of tags themselves: none to keep from before.
        "objectTagged" => tagged(
            ws,
            tags::tag_object(ws, text("object")?, text("group")?, text("tag")?),
        ),
        "objectUntagged" => tagged(ws, tags::untag_object(ws, text("object")?, text("tag")?)),
        "tagRenamed" => tagged(ws, tags::rename_tag(ws, text("tag")?, text("name")?)),
        "tagRemoved" => tagged(ws, tags::remove_tag(ws, text("tag")?)),
        "tagGroupRenamed" => tagged(
            ws,
            tags::rename_tag_group(ws, text("group")?, text("name")?),
        ),
        "tagGroupRemoved" => tagged(ws, tags::remove_tag_group(ws, text("group")?)),
        "decisionAdded" => decisions::add_decision(ws, event),
        "decisionEdited" => decisions::edit_decision(ws, event::number(event, "number")?, event),
        "decisionStatusSet" => {
            let by = match event.get("by") {
                None | Some(Value::Null) => None,
                Some(by) => Some(
                    by.as_f64()
                        .ok_or_else(|| NotApplied::Odd("by is no number".into()))?,
                ),
            };
            decisions::set_decision_status(ws, event::number(event, "number")?, text("status")?, by)
        }
        "decisionLinked" => decisions::link_decision(ws, event::number(event, "number")?, event),
        "decisionUnlinked" => {
            decisions::unlink_decision(ws, event::number(event, "number")?, event)
        }
        "decisionRemoved" => decisions::remove_decision(ws, event::number(event, "number")?),
        "iconsImported" => icons::import_icons(
            ws,
            event.get("set").unwrap_or(&Value::Null),
            event.get("icons").unwrap_or(&Value::Null),
        ),
        "iconSetRemoved" => icons::remove_icon_set(ws, text("prefix")?),
        // Each event of these goes through all that follows itself, as it would alone.
        "changesApplied" => applied_together(ws, event.get("events"))?,
        "checkpointLoaded" => loaded::load_checkpoint(ws, event.get("workspace"))?,
        other if PORTED.contains(&other) => after_change(ws, event, other)?,
        // Every kind of the model is ported (the ratchet's list is empty and may only shrink): one
        // the core does not know, the reference does not know either, and changes nothing.
        _ => Cow::Borrowed(ws),
    })
}

/// Whether a workspace holds only what the ported part of the reducer knows: UML and SysML on
/// boxes and lines, interactions and views of them, SysML's views (`View.sysml`, `sysml_views.rs`)
/// and interconnection views with their parts in their owners' cards (`nesting.rs`).
pub(crate) fn plain(ws: &Workspace) -> bool {
    ws.model
        .connections
        .iter()
        .all(|c| c.messages.is_none() && c.constraints.is_none())
        && ws.views.iter().all(|v| {
            // C4 is a hint only the hints read (J93); a System Context view (J95) starts in it.
            // UML's notations too, and a drawing of an interaction says which in its notation
            // (J107, J112, J115); SysML's general, action flow and state transition views are read
            // by nothing the core does, an interconnection view by the nesting, a SysML sequence
            // view is drawn as UML's sequence diagram is.
            v.notation.as_deref().is_none_or(|n| {
                n == "c4"
                    || n.starts_with("uml")
                    || matches!(
                        n,
                        "sysmlGeneral"
                            | "sysmlActionFlow"
                            | "sysmlStateTransition"
                            | "sysmlInterconnection"
                            | "sysmlSequence"
                    )
            })
        })
}

/// Whether an event brings UML, SysML or a notation with it, which `plain` keeps out.
fn brings_more(event: &Value) -> bool {
    // A view's notation: `viewNotationSet` itself tells C4 from the others.
    let kind = event.get("type").and_then(Value::as_str);
    if kind == Some("viewNotationSet") {
        return false;
    }
    // What an interaction's events say of their own: the interaction a new drawing draws and its
    // notation (J112, J115), a sequence diagram's notation (SysML's is refused when it comes),
    // the interaction a ref names (J116).
    let own: &[&str] = match kind {
        // What a drawing of an interaction is drawn in; SysML's data and what it exposes it leaves alone.
        Some("viewAdded") if event.get("interaction").is_some_and(Value::is_string) => {
            &["interaction", "notation", "sysml", "expose"]
        }
        // A SysML view (SysML 8/10): its data and the boxes it exposes; a notation, said of no
        // interaction, the model leaves alone.
        Some("viewAdded") => &["sysml", "expose", "notation"],
        Some("viewSysmlSet") => &["sysml"],
        Some("interactionAdded") => &["notation"],
        Some("fragmentAdded" | "fragmentEdited" | "interactionOpened") => &["interaction"],
        // What a box or a line is in SysML (SysML 1/10).
        Some(
            "objectAdded" | "objectEdited" | "objectKindChanged" | "connected" | "connectionTyped",
        ) => &["sysml"],
        _ => &[],
    };
    const MORE: &[&str] = &["sysml", "notation", "interaction", "expose"];
    let has = |v: Option<&Value>| {
        v.and_then(Value::as_object)
            .is_some_and(|m| MORE.iter().any(|k| !own.contains(k) && m.contains_key(*k)))
    };
    has(Some(event)) || has(event.get("details"))
}

/// A change made by the model's functions, then what every such change keeps (`applyEvent`'s chain).
fn after_change<'a>(ws: &'a Workspace, event: &Value, kind: &str) -> Applied<Cow<'a, Workspace>> {
    if !plain(ws) || brings_more(event) {
        return Err(NotApplied::Unported(format!(
            "{kind} with UML, SysML or interactions"
        )));
    }
    let after = applied(ws, event, kind)?;
    if matches!(after, Cow::Borrowed(_)) {
        return Ok(Cow::Borrowed(ws));
    }
    let kept = tags::kept_tags(
        ws,
        decisions::kept_decisions(
            ws,
            icons::kept_icon_sets(ws, key::kept_key(ws, hints::kept_hint_settings(ws, after))),
        ),
    );
    // The SysML texts imported go along (`keptSysmlSources`), and a part usage has what its
    // definition says (J152).
    let kept = kept_sysml_sources(ws, kept);
    let kept = Cow::Owned(inherited::kept_inherited_features(ws, kept.into_owned())?);
    let kept = boxes::kept_left_off(kept);
    // The interactions go along, and every view of one keeps to its lifelines (J107, J112).
    let kept = interactions::kept_interactions_after(ws, kept)?;
    // A frame that grew over a card has it moved out, but where the change brings views as they
    // were saved (`LOADS`).
    let kept = if LOADS.contains(&kind) {
        kept
    } else {
        frames::kept_clear_of_frames(ws, kept)?
    };
    // Then, last, ports stay on their boxes' borders (J109), wherever the change put their cards.
    let kept = uml::kept_ports(kept.into_owned())?;
    // An interconnection view's parts go into their owners' cards (SysML 4/10), their ports with
    // them; then the ports of a container that grew follow its border.
    let arranged = (kind == "viewArranged").then(|| nesting::Arranged {
        view: event["view"].as_str().unwrap_or_default(),
        cards: (event["cards"].as_array().into_iter().flatten())
            .filter_map(|card| card["object"].as_str())
            .collect(),
    });
    let kept: Cow<Workspace> = match nesting::kept_nested_parts(ws, &kept, arranged.as_ref()) {
        Some(nested) => Cow::Owned(uml::kept_ports(nested)?),
        None => Cow::Owned(kept),
    };
    // An imported text keeps what its export writes now, so it comes back as it was read.
    let kept = if kind == "diagramImported" {
        Cow::Owned(crate::sysml_layout::with_layouts_captured(
            ws,
            kept.into_owned(),
        ))
    } else {
        kept
    };
    // A change that brought UML or SysML in brings what the keepers after it look at.
    if !plain(&kept) {
        return Err(NotApplied::Unported(format!(
            "{kind} that brought UML or SysML"
        )));
    }
    Ok(Cow::Owned(kept.into_owned()))
}

/// `keptSysmlSources`: the SysML v2 texts imported go along with every change that does not set them.
fn kept_sysml_sources<'a>(before: &Workspace, after: Cow<'a, Workspace>) -> Cow<'a, Workspace> {
    if after.sysml_sources.is_some() || before.sysml_sources.is_none() {
        return after;
    }
    let mut kept = after.into_owned();
    kept.sysml_sources = before.sysml_sources.clone();
    Cow::Owned(kept)
}

/// A change on a view, after it was opened (`onView`): when the change itself does nothing, the
/// The id of an example an event names (`id ?? 'bookshop'`): none for what is no text, which no
/// example's id is.
fn example_named(said: Option<&Value>) -> Option<&str> {
    match said {
        None | Some(Value::Null) => Some("bookshop"),
        Some(Value::String(id)) => Some(id),
        Some(_) => None,
    }
}

/// workspace as it was, not as opening it made it.
fn on_view<'a>(
    ws: &'a Workspace,
    view: &str,
    edit: impl for<'b> FnOnce(&'b Workspace) -> Applied<Cow<'b, Workspace>>,
) -> Applied<Cow<'a, Workspace>> {
    let opened = boxes::open_view(ws, view)?;
    match edit(&opened)? {
        Cow::Borrowed(_) => Ok(Cow::Borrowed(ws)),
        Cow::Owned(edited) => Ok(Cow::Owned(edited)),
    }
}

/// The change itself, as `applied` in events.ts makes it.
fn applied<'a>(ws: &'a Workspace, event: &Value, kind: &str) -> Applied<Cow<'a, Workspace>> {
    let text = |field: &str| event::text(event, field);
    let get = |field: &str| event.get(field);
    Ok(match kind {
        "objectAdded" => {
            let view = text("view")?;
            on_view(ws, view, |w| {
                boxes::add_object(
                    w,
                    view,
                    get("kind"),
                    get("name"),
                    get("details"),
                    point_arg(get("at")),
                    size_arg(get("size")),
                )
            })?
        }
        "objectPlaced" => {
            let (view, object) = (text("view")?, text("object")?);
            on_view(ws, view, |w| {
                boxes::place_object(w, view, object, point_arg(get("at")))
            })?
        }
        "objectsMoved" => {
            let view = text("view")?;
            on_view(ws, view, |w| boxes::move_objects(w, view, get("moves")))?
        }
        "noteAttached" => {
            let (view, note, object) = (text("view")?, text("note")?, text("object")?);
            on_view(ws, view, |w| {
                boxes::attach_note(w, view, note, object, point_arg(get("to")))
            })?
        }
        "noteDetached" => {
            let (view, note) = (text("view")?, text("note")?);
            on_view(ws, view, |w| boxes::detach_note(w, view, note, get("to")))?
        }
        // An OCL constraint (UML 10/15) on a box of a view, or on a line it shows (#42).
        "constraintAdded" => {
            let view = text("view")?;
            on_view(ws, view, |w| match get("connection") {
                Some(connection) => constraint::add_connection_constraint(
                    w,
                    view,
                    connection,
                    get("specification"),
                    get("name"),
                    get("at"),
                ),
                None => constraint::add_constraint(
                    w,
                    view,
                    get("object"),
                    get("specification"),
                    get("name"),
                    get("at"),
                ),
            })?
        }
        "stereotypeDefined" => profile::define_stereotype(ws, event)?,
        "interactionOpened" => overview::open_interaction(ws, event)?,
        "portAdded" => {
            let (view, object) = (text("view")?, text("object")?);
            on_view(ws, view, |w| {
                uml::add_port(
                    w,
                    view,
                    object,
                    get("name"),
                    get("uml"),
                    point_arg(get("at")),
                )
            })?
        }
        "objectFilled" => boxes::fill_object(ws, text("object")?, get("colour")),
        "cardResized" => {
            let (view, object) = (text("view")?, text("object")?);
            on_view(ws, view, |w| {
                boxes::resize_card(w, view, object, get("size"), point_arg(get("to")))
            })?
        }
        "objectEdited" => {
            let object = text("object")?;
            let edited = boxes::edit_object(ws, object, get("name"), get("details"))?;
            let card = get("card");
            if !event::truthy(card) {
                edited
            } else {
                let card = card.unwrap_or(&Value::Null);
                let view = card
                    .get("view")
                    .and_then(Value::as_str)
                    .ok_or_else(|| NotApplied::Odd("the card's view is no text".into()))?;
                let (size, to) = (card.get("size"), point_arg(card.get("to")));
                match on_view(&edited, view, |w| {
                    boxes::resize_card(w, view, object, size, to)
                })? {
                    Cow::Borrowed(_) => edited,
                    Cow::Owned(resized) => Cow::Owned(resized),
                }
            }
        }
        "objectIconsSet" => boxes::set_object_icons(ws, text("object")?, get("icons")),
        "objectRenamed" => boxes::rename_object(ws, text("object")?, text("name")?),
        "objectsRemoved" => boxes::remove_objects(ws, &boxes::ids(get("objects"))?),
        "cardsRemoved" => {
            let (view, objects) = (text("view")?, boxes::ids(get("objects"))?);
            on_view(ws, view, |w| boxes::remove_cards(w, view, &objects))?
        }
        "connectionLabelled" => {
            boxes::set_connection_label(ws, text("connection")?, get("label"), get("technology"))?
        }
        "connectionColoured" => {
            boxes::set_connection_look(ws, text("connection")?, get("colour"), false)
        }
        "connectionLined" => boxes::set_connection_look(ws, text("connection")?, get("line"), true),
        // What a line is in SysML v2 (SysML 1/10), `null` for nothing; else what it is in UML.
        "connectionTyped" if get("sysml").is_some() => {
            boxes::set_connection_sysml(ws, text("connection")?, get("sysml"))
        }
        "connectionTyped" => boxes::set_connection_uml(ws, text("connection")?, get("uml")),
        "connectionsRemoved" => boxes::remove_connections(ws, &boxes::ids(get("connections"))?),
        "viewRenamed" => boxes::rename_view(ws, text("view")?, text("name")?),
        "viewRemoved" => boxes::remove_view(ws, text("view")?),
        "cardsLeftOff" => {
            let (view, objects) = (text("view")?, boxes::ids(get("objects"))?);
            on_view(ws, view, |w| boxes::leave_off(w, view, &objects))?
        }
        "cardShownAgain" => {
            let (view, object) = (text("view")?, text("object")?);
            on_view(ws, view, |w| boxes::show_again(w, view, object))?
        }
        "connected" => {
            let (view, from, to) = (text("view")?, text("from")?, text("to")?);
            on_view(ws, view, |w| {
                let drawn =
                    boxes::connect(w, view, from, to, get("label"), get("uml"), get("sysml"))?;
                let Cow::Owned(made) = drawn else {
                    return Ok(drawn);
                };
                let Some(technology) = get("technology") else {
                    return Ok(Cow::Owned(made));
                };
                // `setConnectionLabel(drawn, id, event.label ?? '', event.technology)`.
                let id = made
                    .model
                    .connections
                    .last()
                    .map(|c| c.id.clone())
                    .unwrap_or_default();
                let empty = Value::String(String::new());
                let label = get("label").filter(|l| !l.is_null()).unwrap_or(&empty);
                Ok(
                    match boxes::set_connection_label(&made, &id, Some(label), Some(technology))? {
                        Cow::Borrowed(_) => Cow::Owned(made),
                        Cow::Owned(labelled) => Cow::Owned(labelled),
                    },
                )
            })?
        }
        // A communication diagram (J112) or a timing diagram (J115): a view of an interaction that is there.
        "viewAdded" if get("interaction").is_some_and(Value::is_string) => {
            let view = text("view")?;
            let interaction = get("interaction")
                .and_then(Value::as_str)
                .unwrap_or_default();
            on_view(ws, view, |w| {
                interactions::show_interaction(w, view, get("name"), interaction, get("notation"))
            })?
        }
        // A SysML view (SysML 8/10): its data and the boxes it exposes.
        "viewAdded" if get("sysml").is_some() || get("expose").is_some() => {
            let (view, name) = (text("view")?, text("name")?);
            let copy = event::truthy(get("copy"));
            on_view(ws, view, |w| match boxes::add_view(w, view, name, copy)? {
                Cow::Borrowed(_) => Ok(Cow::Borrowed(w)),
                Cow::Owned(added) => {
                    let id = added.views.last().expect("a view was added").id.clone();
                    let data =
                        sysml_views::with_view_data(&added, &id, get("sysml"), get("expose"))?;
                    Ok(Cow::Owned(data.into_owned()))
                }
            })?
        }
        "viewAdded" => {
            let (view, name) = (text("view")?, text("name")?);
            let copy = event::truthy(get("copy"));
            on_view(ws, view, |w| boxes::add_view(w, view, name, copy))?
        }
        "viewSysmlSet" => sysml_views::set_view(ws, get("view"), get("sysml"), get("filtered"))?,
        "flowAdded" => {
            let (view, name) = (text("view")?, text("name")?);
            on_view(ws, view, |w| boxes::add_flow(w, view, name))?
        }
        "flowStepAdded" => {
            let (view, connection, words) = (text("view")?, text("connection")?, text("text")?);
            on_view(ws, view, |w| {
                boxes::add_flow_step(
                    w,
                    view,
                    connection,
                    words,
                    get("technology"),
                    get("reverse"),
                    get("position"),
                )
            })?
        }
        "flowStepEdited" => boxes::edit_flow_step(
            ws,
            text("view")?,
            text("step")?,
            text("text")?,
            get("technology"),
            get("reverse"),
        )?,
        "flowStepMoved" => boxes::move_flow_step(ws, text("view")?, text("step")?, get("position")),
        "flowStepRemoved" => boxes::remove_flow_step(ws, text("view")?, text("step")?)?,
        "flowStyleSet" => boxes::set_flow_style(ws, text("view")?, get("style")),
        "cardsGrouped" => {
            let (view, name) = (text("view")?, text("name")?);
            on_view(ws, view, |w| {
                frames::group_cards(
                    w,
                    view,
                    get("objects"),
                    name,
                    get("what"),
                    get("style"),
                    get("colour"),
                    get("opacity"),
                )
            })?
        }
        "cardsUngrouped" => {
            let view = text("view")?;
            on_view(ws, view, |w| frames::ungroup_cards(w, view, get("objects")))?
        }
        "groupEdited" => {
            let (view, group, name) = (text("view")?, text("group")?, text("name")?);
            on_view(ws, view, |w| {
                frames::edit_group(
                    w,
                    view,
                    group,
                    name,
                    get("what"),
                    get("style"),
                    get("parent"),
                    get("colour"),
                    get("opacity"),
                )
            })?
        }
        "contextViewAdded" => match opened::add_context_view(ws, text("object")?)? {
            Some(made) => Cow::Owned(made),
            None => Cow::Borrowed(ws),
        },
        "viewEnclosingSet" => {
            let view = text("view")?;
            // `shown` as the view keeps it: a value of another kind would be kept as it is.
            let shown = match get("shown") {
                None => None,
                Some(Value::Bool(shown)) => Some(*shown),
                Some(_) => {
                    return Err(NotApplied::Unported(
                        "a boundary shown by what is no boolean".into(),
                    ));
                }
            };
            on_view(ws, view, |w| {
                let Some(found) = boxes::find_view(w, view) else {
                    return Ok(Cow::Borrowed(w));
                };
                Ok(match opened::set_view_enclosing(w, found, shown) {
                    Some(set) => Cow::Owned(opened::with_view(w, &set)),
                    None => Cow::Borrowed(w),
                })
            })?
        }
        "objectsCopied" => {
            let view = text("view")?;
            let Some(Value::Array(copies)) = get("copies") else {
                return Err(NotApplied::Odd("copies are no list".into()));
            };
            on_view(ws, view, |w| {
                let mut made = Cow::Borrowed(w);
                for copy in copies {
                    if copy.is_null() {
                        return Err(NotApplied::Odd("a copy that is null".into()));
                    }
                    let Some(object) = copy.get("object").and_then(Value::as_str) else {
                        continue;
                    };
                    if let Cow::Owned(next) =
                        boxes::copy_object(&made, view, object, point_arg(copy.get("at")))?
                    {
                        made = Cow::Owned(next);
                    }
                }
                Ok(made)
            })?
        }
        "objectMovedInto" => {
            // `into` as `canMoveInto` compares it: what is no text is no box.
            let into = match get("into") {
                None => None,
                Some(Value::String(into)) => Some(into.as_str()),
                Some(_) => return Ok(Cow::Borrowed(ws)),
            };
            boxes::move_into(ws, text("object")?, into)?
        }
        "objectKindChanged" => boxes::change_kind(
            ws,
            text("object")?,
            &boxes::BoxKind {
                kind: get("kind"),
                shape: get("shape"),
                pseudostate: get("pseudostate"),
                technology: get("technology"),
                icon: get("icon"),
                uml: get("uml"),
                sysml: get("sysml"),
            },
        )?,
        "workspaceBrought" if ws.model.objects.is_empty() => {
            match loaded::brought(get("workspace"))? {
                Some(brought) => Cow::Owned(brought),
                None => Cow::Borrowed(ws),
            }
        }
        "workspaceBrought" => Cow::Borrowed(ws),
        "exampleLoaded" if ws.model.objects.is_empty() => {
            // `event.edition ?? 1`, then `edition < 2` in the bookshop.
            let edition = match get("edition") {
                None | Some(Value::Null) => 1.0,
                Some(Value::Number(n)) => n.as_f64().unwrap_or(1.0),
                Some(_) => return Err(boxes::unported("an edition that is no number")),
            };
            match example_named(get("example")) {
                Some(id) => match examples::example_workspace(id, Some(edition))? {
                    Some(example) => Cow::Owned(example),
                    None => Cow::Borrowed(ws),
                },
                None => Cow::Borrowed(ws),
            }
        }
        "exampleLoaded" => Cow::Borrowed(ws),
        "exampleAdded" => {
            let view = text("view")?;
            // `edition ?? example.edition`.
            let edition = match get("edition") {
                None | Some(Value::Null) => None,
                Some(Value::Number(n)) => n.as_f64(),
                Some(_) => return Err(boxes::unported("an edition that is no number")),
            };
            match example_named(get("example")) {
                Some(id) => on_view(ws, view, |w| examples::add_example(w, view, id, edition))?,
                None => Cow::Borrowed(ws),
            }
        }
        "viewNotationSet" => {
            let view = text("view")?;
            on_view(ws, view, |w| {
                boxes::set_view_notation(w, view, get("notation"))
            })?
        }
        "viewMoved" => sysml_views::move_view(ws, get("view"), get("into"))?,
        "diagramImported" => {
            let view = text("view")?;
            let as_drawn = get("asDrawn") == Some(&Value::Bool(true));
            // A sequence diagram goes into the one that is open, else into one of its own (#42).
            if imported_interactions::brings_interaction(get("diagram")) {
                return on_view(ws, view, |w| {
                    imported_interactions::import_interaction_anywhere(w, view, get("diagram"))
                });
            }
            on_view(ws, view, |w| {
                imported::import_diagram(
                    w,
                    view,
                    get("diagram"),
                    get("places"),
                    get("inside"),
                    as_drawn,
                )
            })?
        }
        "workspacesGathered" => match get("sources") {
            Some(Value::Array(sources)) => {
                let view = text("view")?;
                on_view(ws, view, |w| gather::gather_sources(w, sources))?
            }
            _ => Cow::Borrowed(ws),
        },
        "viewArranged" => {
            let view = text("view")?;
            on_view(ws, view, |w| boxes::arrange_view(w, view, get("cards")))?
        }
        "groupRemoved" => {
            let (view, group) = (text("view")?, text("group")?);
            on_view(ws, view, |w| Ok(frames::remove_group(w, view, group)))?
        }
        kind if INTERACTION_EVENTS.contains(&kind) => interaction_event(ws, event, kind)?,
        other => return Err(NotApplied::Unported(other.to_string())),
    })
}

/// The events of interactions and timing diagrams (`interactionEvents.ts`, `timingEvents.ts`).
const INTERACTION_EVENTS: &[&str] = &[
    "interactionAdded",
    "lifelineMoved",
    "messageAdded",
    "messageEdited",
    "messageMoved",
    "messageRemoved",
    "fragmentAdded",
    "fragmentEdited",
    "fragmentRemoved",
    "stateChangeAdded",
    "stateChangeEdited",
    "stateChangeRemoved",
    "timeConstraintAdded",
    "timeConstraintRemoved",
    "timelineStyled",
];

/// `applyInteractionEvent` and `applyTimingEvent`: a change of a sequence diagram or of a timing
/// diagram; the same workspace when it cannot apply.
fn interaction_event<'a>(
    ws: &'a Workspace,
    event: &Value,
    kind: &str,
) -> Applied<Cow<'a, Workspace>> {
    use interactions as i;
    let get = |field: &str| event.get(field);
    let view = get("view");
    let message = || i::MessageInput {
        kind: get("kind"),
        from: get("from"),
        to: get("to"),
        text: get("text"),
        operation: get("operation"),
        connection: get("connection"),
        at: get("at"),
    };
    Ok(match kind {
        "interactionAdded" => {
            // `openView` finds a view by what JavaScript makes a text of: only a text here.
            let Some(view) = view.and_then(Value::as_str) else {
                return Err(boxes::unported(
                    "a sequence diagram beside a view named by no text",
                ));
            };
            let name = event::text(event, "name")?;
            // UML's sequence diagram, or SysML's sequence view (SysML 7/10), drawn the same.
            let notation = match get("notation").and_then(Value::as_str) {
                Some("sysmlSequence") => "sysmlSequence",
                _ => "umlSequence",
            };
            let lifelines = get("lifelines")
                .and_then(Value::as_array)
                .map_or(&[][..], Vec::as_slice);
            // Opened first, as the editor shows the view a sequence diagram is added beside.
            let opened = boxes::open_view(ws, view)?;
            match i::add_interaction(&opened, view, name, lifelines, notation)? {
                Cow::Borrowed(_) => Cow::Borrowed(ws),
                Cow::Owned(added) => Cow::Owned(added),
            }
        }
        "lifelineMoved" => i::on_interaction(ws, view, |it| {
            i::move_lifeline(it, get("object"), get("position"))
        })?,
        "messageAdded" => i::add_interaction_message(
            ws,
            view,
            message(),
            i::MessagePlace {
                position: get("position"),
                fragment: get("fragment"),
                operand: get("operand"),
            },
        )?,
        "messageEdited" => i::on_interaction(ws, view, |it| {
            i::edit_message(it, get("message"), message())
        })?,
        "messageMoved" => i::on_interaction(ws, view, |it| {
            i::move_message(it, get("message"), get("position"))
        })?,
        "messageRemoved" => {
            i::on_interaction(ws, view, |it| i::remove_message(it, get("message")))?
        }
        "fragmentAdded" => {
            // Operands that are no list, or one without a list of messages, change nothing.
            let Some(operands) = get("operands").and_then(Value::as_array) else {
                return Ok(Cow::Borrowed(ws));
            };
            if !operands
                .iter()
                .all(|o| o.get("messages").is_some_and(Value::is_array))
            {
                return Ok(Cow::Borrowed(ws));
            }
            let details = i::FragmentDetails {
                text: get("text"),
                covers: get("covers"),
                interaction: get("interaction"),
            };
            i::on_interaction(ws, view, |it| {
                i::add_fragment(it, get("operator"), operands, details)
            })?
        }
        "fragmentEdited" => {
            let changes = i::FragmentChanges {
                operator: get("operator"),
                guards: get("guards"),
                text: get("text"),
                covers: get("covers"),
                interaction: get("interaction"),
            };
            i::on_interaction(ws, view, |it| {
                i::edit_fragment(it, get("fragment"), changes)
            })?
        }
        "fragmentRemoved" => {
            i::on_interaction(ws, view, |it| i::remove_fragment(it, get("fragment")))?
        }
        "stateChangeAdded" => i::on_interaction(ws, view, |it| {
            timing::add_state_change(it, get("lifeline"), get("at"), get("state"))
        })?,
        "stateChangeEdited" => i::on_interaction(ws, view, |it| {
            timing::edit_state_change(it, get("change"), get("at"), get("state"))
        })?,
        "stateChangeRemoved" => i::on_interaction(ws, view, |it| {
            timing::remove_state_change(it, get("change"))
        })?,
        "timeConstraintAdded" => i::on_interaction(ws, view, |it| {
            timing::add_time_constraint(it, get("lifeline"), get("from"), get("to"), get("text"))
        })?,
        "timeConstraintRemoved" => i::on_interaction(ws, view, |it| {
            timing::remove_time_constraint(it, get("constraint"))
        })?,
        "timelineStyled" => i::on_interaction(ws, view, |it| {
            timing::set_timeline_style(it, get("lifeline"), get("style"))
        })?,
        other => return Err(NotApplied::Unported(other.to_string())),
    })
}

/// A change of tags keeps the key's meanings and the settings of hints.
fn tagged<'a>(ws: &Workspace, after: Cow<'a, Workspace>) -> Cow<'a, Workspace> {
    key::kept_key(ws, hints::kept_hint_settings(ws, after))
}

/// The workspace after several events, each applied as it would be alone; what is no event is passed over.
fn applied_together<'a>(ws: &'a Workspace, events: Option<&Value>) -> Applied<Cow<'a, Workspace>> {
    let Some(Value::Array(events)) = events else {
        return Ok(Cow::Borrowed(ws));
    };
    let mut after = Cow::Borrowed(ws);
    for event in events {
        if !event.get("type").is_some_and(Value::is_string) {
            continue;
        }
        after = match apply_event(&after, event)? {
            Cow::Borrowed(_) => after,
            Cow::Owned(changed) => Cow::Owned(changed),
        };
    }
    Ok(after)
}
