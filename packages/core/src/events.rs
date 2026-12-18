//! The reducer: the workspace after an event, as `applyEvent` of `diagram/events.ts` gives it.
//! Never mutates; an event that cannot apply or changes nothing gives its input back
//! (`Cow::Borrowed`), as the reference gives back the same object.

use std::borrow::Cow;

use serde_json::Value;

use crate::event::{self, Applied, NotApplied};
use crate::model::Workspace;
use crate::{decisions, hints, icons, key, tags};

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
];

/// The workspace after an event.
pub fn apply_event<'a>(ws: &'a Workspace, event: &Value) -> Applied<Cow<'a, Workspace>> {
    let kind = event::kind(event)?;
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
            key::mean_key_entry(ws, text("entry")?, meaning)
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
