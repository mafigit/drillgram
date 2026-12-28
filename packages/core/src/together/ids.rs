//! Where an event names things by their ids: `together/ids.ts` of the model.

use serde_json::{Value, json};

use super::facts::{Kind, Shot, hint_with, inside_of, key_of, list, text};

type Fields = &'static [(&'static str, Kind)];

/// `CHANGES`: the fields of each kind of change that hold ids, and of what; none for a kind this
/// version does not know.
fn of_change(kind: &str) -> Option<Fields> {
    Some(match kind {
        "objectAdded" => &[
            ("view", "view"),
            ("details.uml.interaction", "interaction"),
            ("details.uml.connection", "connection"),
            ("details.sysml.origin.source", "source"),
            ("details.sysml.inherited", "object"),
        ],
        "objectsCopied" => &[("view", "view"), ("copies[].object", "object")],
        "viewAdded" => &[
            ("view", "view"),
            ("interaction", "interaction"),
            ("expose[]", "object"),
            ("sysml.within", "view"),
            ("sysml.origin.source", "source"),
            ("sysml.undecided[].box", "object"),
        ],
        "viewRenamed" | "viewRemoved" | "flowAdded" | "flowStyleSet" | "viewNotationSet"
        | "viewEnclosingSet" | "exampleAdded" | "diagramImported" | "workspacesGathered" => {
            &[("view", "view")]
        }
        "viewSysmlSet" => &[
            ("view", "view"),
            ("filtered.shown[]", "object"),
            ("filtered.undecided[].box", "object"),
        ],
        "viewMoved" => &[("view", "view"), ("into", "object")],
        "flowStepAdded" => &[("view", "view"), ("connection", "connection")],
        "flowStepEdited" | "flowStepMoved" | "flowStepRemoved" => {
            &[("view", "view"), ("step", "step")]
        }
        "cardsGrouped" | "cardsUngrouped" | "cardsRemoved" | "cardsLeftOff" => {
            &[("view", "view"), ("objects[]", "object")]
        }
        "groupEdited" => &[("view", "view"), ("group", "frame"), ("parent", "frame")],
        "groupRemoved" => &[("view", "view"), ("group", "frame")],
        "objectPlaced" | "cardResized" | "cardShownAgain" | "lifelineMoved" => {
            &[("view", "view"), ("object", "object")]
        }
        "objectsMoved" => &[("view", "view"), ("moves[].object", "object")],
        "noteAttached" => &[("view", "view"), ("note", "object"), ("object", "object")],
        "objectFilled" | "objectRenamed" | "objectIconsSet" | "contextViewAdded"
        | "objectTagged" | "objectKindChanged" => &[("object", "object")],
        "noteDetached" => &[("view", "view"), ("note", "object")],
        "portAdded" => &[
            ("view", "view"),
            ("object", "object"),
            ("uml.interaction", "interaction"),
            ("uml.connection", "connection"),
        ],
        "objectEdited" => &[
            ("object", "object"),
            ("card.view", "view"),
            ("details.uml.interaction", "interaction"),
            ("details.uml.connection", "connection"),
            ("details.sysml.origin.source", "source"),
            ("details.sysml.inherited", "object"),
        ],
        "iconsImported" | "iconSetRemoved" | "exampleLoaded" | "workspaceBrought"
        | "hintsSwitched" | "hintIgnored" | "keyMeaningSet" | "stereotypeDefined"
        | "changesApplied" | "checkpointLoaded" => &[],
        "objectsRemoved" => &[("objects[]", "object")],
        "connected" => &[
            ("view", "view"),
            ("from", "object"),
            ("to", "object"),
            ("sysml.inherited", "connection"),
        ],
        "connectionLabelled" | "connectionColoured" | "connectionLined" => {
            &[("connection", "connection")]
        }
        "connectionTyped" => &[
            ("connection", "connection"),
            ("sysml.inherited", "connection"),
        ],
        "connectionsRemoved" => &[("connections[]", "connection")],
        "viewArranged" => &[("view", "view"), ("cards[].object", "object")],
        "objectUntagged" => &[("object", "object"), ("tag", "tag")],
        "tagRenamed" | "tagRemoved" => &[("tag", "tag")],
        "tagGroupRenamed" | "tagGroupRemoved" => &[("group", "tagGroup")],
        "objectMovedInto" => &[("object", "object"), ("into", "object")],
        "decisionAdded" | "decisionEdited" | "decisionLinked" | "decisionUnlinked"
        | "decisionRemoved" => &[
            ("number", "decision"),
            ("boxes[]", "object"),
            ("connections[]", "connection"),
        ],
        "decisionStatusSet" => &[("number", "decision"), ("by", "decision")],
        "interactionAdded" => &[("view", "view"), ("lifelines[]", "object")],
        "messageAdded" => &[
            ("view", "view"),
            ("from", "object"),
            ("to", "object"),
            ("connection", "connection"),
            ("fragment", "fragment"),
        ],
        "messageEdited" => &[
            ("view", "view"),
            ("message", "message"),
            ("from", "object"),
            ("to", "object"),
            ("connection", "connection"),
        ],
        "messageMoved" | "messageRemoved" => &[("view", "view"), ("message", "message")],
        "fragmentAdded" => &[
            ("view", "view"),
            ("operands[].messages[]", "message"),
            ("covers[]", "object"),
            ("interaction", "interaction"),
        ],
        "fragmentEdited" => &[
            ("view", "view"),
            ("fragment", "fragment"),
            ("covers[]", "object"),
            ("interaction", "interaction"),
        ],
        "fragmentRemoved" => &[("view", "view"), ("fragment", "fragment")],
        "interactionOpened" => &[
            ("view", "view"),
            ("object", "object"),
            ("interaction", "interaction"),
        ],
        "stateChangeAdded" | "timeConstraintAdded" | "timelineStyled" => {
            &[("view", "view"), ("lifeline", "object")]
        }
        "stateChangeEdited" | "stateChangeRemoved" => {
            &[("view", "view"), ("change", "stateChange")]
        }
        "timeConstraintRemoved" => &[("view", "view"), ("constraint", "timeConstraint")],
        "constraintAdded" => &[
            ("view", "view"),
            ("object", "object"),
            ("connection", "connection"),
        ],
        _ => return None,
    })
}

/// `COMMENTS`.
fn of_comment(kind: &str) -> Option<Fields> {
    Some(match kind {
        "started" => &[("view", "view"), ("card.object", "object")],
        "replied" | "resolved" | "reopened" | "deleted" => &[("thread", "thread")],
        _ => return None,
    })
}

/// `isKnownChange`: whether this version knows a change, and those in it.
pub fn is_known_change(event: &Value) -> bool {
    let Some(kind) = text(event, "type") else {
        return false;
    };
    of_change(kind).is_some()
        && (kind != "changesApplied"
            || event
                .get("events")
                .and_then(Value::as_array)
                .is_some_and(|events| events.iter().all(is_known_change)))
}

pub fn is_known_comment(event: &Value) -> bool {
    text(event, "type").is_some_and(|kind| of_comment(kind).is_some())
}

/// `idThere`: the id the same thing has in another workspace. An id of nothing here stays as it is,
/// and so does that of a thing that is not there, whose origin `lost` is told.
fn id_there(
    kind: Kind,
    id: &str,
    within: &str,
    here: &Shot,
    there: &Shot,
    lost: &mut Vec<String>,
) -> String {
    let inside = inside_of(id).filter(|_| kind == "view");
    if let Some(origin) = here.origins.get(&key_of(kind, id, within)) {
        if let Some(found) = there.id_of(kind, origin) {
            return found.to_string();
        }
        // The view inside a box is there as soon as somebody looks.
        if inside.is_none() {
            lost.push(origin.clone());
            return id.to_string();
        }
    }
    match inside {
        Some(object) => format!(
            "inside-{}",
            id_there("object", object, "", here, there, lost)
        ),
        None => id.to_string(),
    }
}

/// What is at a path, said another way.
fn with_at(value: &mut Value, path: &str, change: &mut dyn FnMut(&Value) -> Option<Value>) {
    let (step, rest) = path.split_once('.').unwrap_or((path, ""));
    let (field, many) = match step.strip_suffix("[]") {
        Some(field) => (field, true),
        None => (step, false),
    };
    let Some(found) = value.as_object_mut().and_then(|all| all.get_mut(field)) else {
        return;
    };
    let mut on = |one: &mut Value| {
        if rest.is_empty() {
            if let Some(now) = change(one) {
                *one = now;
            }
        } else {
            with_at(one, rest, change);
        }
    };
    if !many {
        on(found);
    } else if let Some(items) = found.as_array_mut() {
        items.iter_mut().for_each(on);
    }
}

/// `renamed`: an event with the ids of the workspace it was made in (`here`) said as those the same
/// things have in another (`there`).
pub fn renamed(event: &Value, here: &Shot, there: &Shot, lost: &mut Vec<String>) -> Value {
    let kind = text(event, "type").unwrap_or_default();
    let fields = of_change(kind).or_else(|| of_comment(kind)).unwrap_or(&[]);
    let view = text(event, "view").unwrap_or_default();
    let interaction = list(here.json(), "views")
        .iter()
        .find(|one| text(one, "id") == Some(view))
        .and_then(|one| text(one, "interaction"))
        .unwrap_or_default();
    let mut changed = event.clone();
    for (path, kind) in fields {
        let within = match *kind {
            "frame" | "step" => view,
            "message" | "fragment" | "stateChange" | "timeConstraint" => interaction,
            _ => "",
        };
        with_at(&mut changed, path, &mut |id| {
            // A decision is named by its number; an empty id takes a reference away.
            if *kind == "decision" {
                let id = crate::js::number_string(id.as_f64()?);
                let now = id_there(kind, &id, "", here, there, lost);
                return now.parse::<u64>().ok().map(|now| json!(now));
            }
            let id = id.as_str().filter(|id| !id.is_empty())?;
            Some(json!(id_there(kind, id, within, here, there, lost)))
        });
    }
    if kind == "hintIgnored"
        && let Some(hint) = text(event, "hint")
    {
        let hint = hint_with(hint, |kind, id| id_there(kind, id, "", here, there, lost));
        changed["hint"] = json!(hint);
    }
    changed
}

/// `placedBy`: the boxes a change puts on a view, or gives a place or a size there, itself.
pub fn placed_by(event: &Value) -> Vec<&str> {
    let one = |field: &str| text(event, field).into_iter().collect();
    let each = |field: &str| {
        let items = list(event, field).iter();
        items.filter_map(|item| text(item, "object")).collect()
    };
    let has = |field: &str| event.get(field).is_some_and(|value| !value.is_null());
    match text(event, "type").unwrap_or_default() {
        "objectsMoved" => each("moves"),
        "viewArranged" => each("cards"),
        "objectsCopied" => each("copies"),
        "cardResized" | "objectPlaced" | "cardShownAgain" => one("object"),
        "objectEdited" if has("card") => one("object"),
        "noteAttached" | "noteDetached" if has("to") => one("note"),
        "changesApplied" => list(event, "events").iter().flat_map(placed_by).collect(),
        _ => Vec::new(),
    }
}
