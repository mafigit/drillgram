//! The workspace's settings of hints (J87): the rule sets switched off and the hints ignored.
//! `packages/model/src/diagram/hints.ts`; the rules themselves are not ported yet.

use std::borrow::Cow;

use crate::model::{HintSettings, Workspace};

/// The workspace with these settings; without the field when they say nothing.
fn with_settings(ws: &Workspace, settings: &HintSettings) -> Workspace {
    let off = settings.off.clone().unwrap_or_default();
    let ignored = settings.ignored.clone().unwrap_or_default();
    let mut out = ws.clone();
    out.hints = if off.is_empty() && ignored.is_empty() {
        None
    } else {
        Some(HintSettings {
            off: (!off.is_empty()).then_some(off),
            ignored: (!ignored.is_empty()).then_some(ignored),
        })
    };
    out
}

/// Switch a rule set on or off for the workspace.
pub fn switch_rule_set<'a>(ws: &'a Workspace, rule_set: &str, on: bool) -> Cow<'a, Workspace> {
    let off = ws
        .hints
        .as_ref()
        .and_then(|h| h.off.clone())
        .unwrap_or_default();
    if off.iter().any(|id| id == rule_set) != on {
        return Cow::Borrowed(ws);
    }
    let mut settings = ws.hints.clone().unwrap_or_default();
    settings.off = Some(if on {
        off.into_iter().filter(|id| id != rule_set).collect()
    } else {
        [off, vec![rule_set.to_string()]].concat()
    });
    Cow::Owned(with_settings(ws, &settings))
}

/// Ignore a hint, by its key: where it is, for good.
pub fn ignore_hint<'a>(ws: &'a Workspace, key: &str) -> Cow<'a, Workspace> {
    let ignored = ws
        .hints
        .as_ref()
        .and_then(|h| h.ignored.clone())
        .unwrap_or_default();
    if crate::js::trim(key).is_empty() || ignored.iter().any(|k| k == key) {
        return Cow::Borrowed(ws);
    }
    let mut settings = ws.hints.clone().unwrap_or_default();
    settings.ignored = Some([ignored, vec![key.to_string()]].concat());
    Cow::Owned(with_settings(ws, &settings))
}

/// What an ignored hint's key is about: `rule:object:id@view` names an object or a connection.
pub(crate) fn key_element(key: &str) -> Option<(&str, &str)> {
    // /^[^:]+:(object|connection):([^@]+)/
    let colon = key.find(':')?;
    if colon == 0 {
        return None;
    }
    let rest = &key[colon + 1..];
    let (kind, after) = if let Some(after) = rest.strip_prefix("object:") {
        ("object", after)
    } else {
        let after = rest.strip_prefix("connection:")?;
        ("connection", after)
    };
    let id = after.split('@').next().unwrap_or("");
    if id.is_empty() {
        None
    } else {
        Some((kind, id))
    }
}

/// The settings of hints after any other change: the ones it had, without the hints ignored on
/// an element that is gone.
pub fn kept_hint_settings<'a>(before: &Workspace, after: Cow<'a, Workspace>) -> Cow<'a, Workspace> {
    let from_after = after.hints.is_some();
    let Some(settings) = after.hints.clone().or_else(|| before.hints.clone()) else {
        return after;
    };
    let there = |key: &String| match key_element(key) {
        None => true,
        Some(("object", id)) => after.model.objects.iter().any(|o| o.id == id),
        Some((_, id)) => after.model.connections.iter().any(|c| c.id == id),
    };
    let ignored: Option<Vec<String>> = settings
        .ignored
        .as_ref()
        .map(|all| all.iter().filter(|k| there(k)).cloned().collect());
    let unchanged = ignored.as_ref().map(Vec::len) == settings.ignored.as_ref().map(Vec::len);
    if unchanged && from_after {
        return after;
    }
    let kept = if unchanged {
        settings
    } else {
        HintSettings {
            ignored,
            ..settings
        }
    };
    Cow::Owned(with_settings(&after, &kept))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_a_key_names() {
        assert_eq!(
            key_element("c4.label:connection:c1@view-2"),
            Some(("connection", "c1"))
        );
        assert_eq!(
            key_element("c4.label:object:Shop"),
            Some(("object", "Shop"))
        );
        assert_eq!(key_element(":object:Shop"), None);
        assert_eq!(key_element("rule:view:x"), None);
    }
}
