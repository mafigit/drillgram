//! Architecture decisions (J101): `packages/model/src/diagram/decisions.ts`.

use std::borrow::Cow;
use std::collections::HashSet;

use serde_json::Value;

use crate::js;
use crate::model::{Decision, Workspace};

pub const MAX_DECISION_TEXT: usize = 20_000;
const MAX_TITLE: usize = 200;
const STATUSES: [&str; 4] = ["proposed", "accepted", "deprecated", "superseded"];

/// A day as ISO 8601 writes it: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.
pub(crate) fn is_day(text: &str) -> bool {
    let b = text.as_bytes();
    let digit = |i: usize| b[i].is_ascii_digit();
    if b.len() != 10
        || !(digit(0) && digit(1) && digit(2) && digit(3))
        || b[4] != b'-'
        || b[7] != b'-'
    {
        return false;
    }
    let month = matches!((b[5], b[6]), (b'0', b'1'..=b'9') | (b'1', b'0'..=b'2'));
    let day = matches!(
        (b[8], b[9]),
        (b'0', b'1'..=b'9') | (b'1' | b'2', b'0'..=b'9') | (b'3', b'0' | b'1')
    );
    month && day
}

fn title_of(said: Option<&Value>) -> String {
    match said {
        Some(Value::String(s)) => js::clip(&js::collapse_spaces(js::trim(s)), MAX_TITLE),
        _ => String::new(),
    }
}

fn section_of(said: Option<&Value>) -> String {
    match said {
        Some(Value::String(s)) => js::clip(js::trim(s), MAX_DECISION_TEXT),
        _ => String::new(),
    }
}

pub(crate) fn is_status(said: &str) -> bool {
    STATUSES.contains(&said)
}

/// A decision with no empty fields, as it is kept.
fn tidy(mut d: Decision) -> Decision {
    let filled = |s: Option<String>| s.filter(|s| !s.is_empty());
    d.context = filled(d.context);
    d.decision = filled(d.decision);
    d.consequences = filled(d.consequences);
    d.boxes = d.boxes.filter(|b| !b.is_empty());
    d.connections = d.connections.filter(|c| !c.is_empty());
    d
}

/// The workspace with these decisions, sorted by number; without the field when there are none.
fn with_decisions(mut ws: Workspace, mut decisions: Vec<Decision>) -> Workspace {
    js::sort_by(&mut decisions, |a, b| {
        a.number
            .partial_cmp(&b.number)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    ws.decisions = (!decisions.is_empty()).then_some(decisions);
    ws
}

fn decisions_of(ws: &Workspace) -> &[Decision] {
    ws.decisions.as_deref().unwrap_or(&[])
}

fn change<'a>(
    ws: &'a Workspace,
    number: f64,
    edit: impl FnOnce(&Decision) -> Option<Decision>,
) -> Cow<'a, Workspace> {
    let Some(at) = decisions_of(ws).iter().position(|d| d.number == number) else {
        return Cow::Borrowed(ws);
    };
    let decision = &decisions_of(ws)[at];
    let Some(edited) = edit(decision) else {
        return Cow::Borrowed(ws);
    };
    if tidy(edited.clone()) == tidy(decision.clone()) {
        return Cow::Borrowed(ws);
    }
    let mut all = decisions_of(ws).to_vec();
    all[at] = edited;
    Cow::Owned(with_decisions(ws.clone(), all))
}

/// The ids of the list that the model has, each once, after those already there.
fn joined(had: Option<&Vec<String>>, more: Option<&Value>, known: &HashSet<&str>) -> Vec<String> {
    let mut list: Vec<String> = had.cloned().unwrap_or_default();
    if let Some(Value::Array(more)) = more {
        for id in more {
            if let Value::String(id) = id
                && known.contains(id.as_str())
                && !list.contains(id)
            {
                list.push(id.clone());
            }
        }
    }
    list
}

fn object_ids(ws: &Workspace) -> HashSet<&str> {
    ws.model.objects.iter().map(|o| o.id.as_str()).collect()
}

fn connection_ids(ws: &Workspace) -> HashSet<&str> {
    ws.model.connections.iter().map(|c| c.id.as_str()).collect()
}

/// The number the next decision gets: after the highest ever given.
pub fn next_decision_number(ws: &Workspace) -> f64 {
    decisions_of(ws)
        .iter()
        .fold(ws.last_decision.unwrap_or(0.0), |highest, d| {
            highest.max(d.number)
        })
        + 1.0
}

/// A new decision (`decisionAdded`): the event is its text and what it is about.
pub fn add_decision<'a>(ws: &'a Workspace, event: &Value) -> Cow<'a, Workspace> {
    let title = title_of(event.get("title"));
    let date = event.get("date").and_then(Value::as_str);
    // `status` defaults to proposed only when it is absent; `null` is no status.
    let status = match event.get("status") {
        None => Some("proposed"),
        Some(Value::String(s)) => Some(s.as_str()),
        Some(_) => None,
    };
    let (Some(date), Some(status)) = (date, status) else {
        return Cow::Borrowed(ws);
    };
    if title.is_empty() || !is_day(date) || !is_status(status) || status == "superseded" {
        return Cow::Borrowed(ws);
    }
    let number = next_decision_number(ws);
    let decision = tidy(Decision {
        number,
        title,
        status: status.to_string(),
        superseded_by: None,
        date: date.to_string(),
        context: Some(section_of(event.get("context"))),
        decision: Some(section_of(event.get("decision"))),
        consequences: Some(section_of(event.get("consequences"))),
        boxes: Some(joined(None, event.get("boxes"), &object_ids(ws))),
        connections: Some(joined(None, event.get("connections"), &connection_ids(ws))),
    });
    let mut all = decisions_of(ws).to_vec();
    all.push(decision);
    let mut out = with_decisions(ws.clone(), all);
    out.last_decision = Some(number);
    Cow::Owned(out)
}

/// A decision's title, day and sections; what is left out stays.
pub fn edit_decision<'a>(ws: &'a Workspace, number: f64, event: &Value) -> Cow<'a, Workspace> {
    change(ws, number, |d| {
        let title = match event.get("title") {
            None => d.title.clone(),
            said => title_of(said),
        };
        let date = event.get("date");
        if title.is_empty() || date.is_some_and(|date| !date.as_str().is_some_and(is_day)) {
            return None;
        }
        let section = |field: &str, had: &Option<String>| match event.get(field) {
            None => had.clone(),
            said => Some(section_of(said)),
        };
        Some(tidy(Decision {
            title,
            date: match date {
                Some(Value::String(s)) => s.clone(),
                _ => d.date.clone(),
            },
            context: section("context", &d.context),
            decision: section("decision", &d.decision),
            consequences: section("consequences", &d.consequences),
            ..d.clone()
        }))
    })
}

/// A decision's status. Superseded needs `by`, another decision that is there.
pub fn set_decision_status<'a>(
    ws: &'a Workspace,
    number: f64,
    status: &str,
    by: Option<f64>,
) -> Cow<'a, Workspace> {
    if !is_status(status) {
        return Cow::Borrowed(ws);
    }
    if status == "superseded"
        && (by == Some(number) || !decisions_of(ws).iter().any(|d| Some(d.number) == by))
    {
        return Cow::Borrowed(ws);
    }
    change(ws, number, |d| {
        Some(tidy(Decision {
            status: status.to_string(),
            superseded_by: if status == "superseded" { by } else { None },
            ..d.clone()
        }))
    })
}

/// More boxes and connections a decision is about.
pub fn link_decision<'a>(ws: &'a Workspace, number: f64, event: &Value) -> Cow<'a, Workspace> {
    let (objects, connections) = (object_ids(ws), connection_ids(ws));
    change(ws, number, |d| {
        Some(tidy(Decision {
            boxes: Some(joined(d.boxes.as_ref(), event.get("boxes"), &objects)),
            connections: Some(joined(
                d.connections.as_ref(),
                event.get("connections"),
                &connections,
            )),
            ..d.clone()
        }))
    })
}

/// Boxes and connections a decision is no longer about.
pub fn unlink_decision<'a>(ws: &'a Workspace, number: f64, event: &Value) -> Cow<'a, Workspace> {
    let listed = |field: &str| -> HashSet<String> {
        match event.get(field) {
            Some(Value::Array(ids)) => ids
                .iter()
                .filter_map(|id| id.as_str().map(str::to_string))
                .collect(),
            _ => HashSet::new(),
        }
    };
    let (boxes, connections) = (listed("boxes"), listed("connections"));
    change(ws, number, |d| {
        Some(tidy(Decision {
            boxes: d.boxes.as_ref().map(|b| {
                b.iter()
                    .filter(|id| !boxes.contains(*id))
                    .cloned()
                    .collect()
            }),
            connections: d.connections.as_ref().map(|c| {
                c.iter()
                    .filter(|id| !connections.contains(*id))
                    .cloned()
                    .collect()
            }),
            ..d.clone()
        }))
    })
}

/// A decision deleted. Those it superseded stay superseded, by none that is there any more.
pub fn remove_decision<'a>(ws: &'a Workspace, number: f64) -> Cow<'a, Workspace> {
    if !decisions_of(ws).iter().any(|d| d.number == number) {
        return Cow::Borrowed(ws);
    }
    let left = decisions_of(ws)
        .iter()
        .filter(|d| d.number != number)
        .map(|d| {
            let mut d = d.clone();
            if d.superseded_by == Some(number) {
                d.superseded_by = None;
                d
            } else {
                tidy(d)
            }
        })
        .collect();
    Cow::Owned(with_decisions(ws.clone(), left))
}

/// The decisions after any other change: without the boxes and connections that are gone.
pub fn kept_decisions<'a>(before: &Workspace, after: Cow<'a, Workspace>) -> Cow<'a, Workspace> {
    let mut after = after;
    if after.last_decision.is_none()
        && let Some(last) = before.last_decision
    {
        let highest = decisions_of(&after)
            .iter()
            .fold(last, |highest, d| highest.max(d.number));
        let mut out = after.into_owned();
        out.last_decision = Some(highest);
        after = Cow::Owned(out);
    }
    let from_after = after.decisions.is_some();
    let Some(had) = after.decisions.clone().or_else(|| before.decisions.clone()) else {
        return after;
    };
    let (objects, connections) = (object_ids(&after), connection_ids(&after));
    let mut touched = false;
    let kept: Vec<Decision> = had
        .iter()
        .map(|d| {
            let boxes: Option<Vec<String>> = d.boxes.as_ref().map(|b| {
                b.iter()
                    .filter(|id| objects.contains(id.as_str()))
                    .cloned()
                    .collect()
            });
            let lines: Option<Vec<String>> = d.connections.as_ref().map(|c| {
                c.iter()
                    .filter(|id| connections.contains(id.as_str()))
                    .cloned()
                    .collect()
            });
            if boxes.as_ref().map(Vec::len) == d.boxes.as_ref().map(Vec::len)
                && lines.as_ref().map(Vec::len) == d.connections.as_ref().map(Vec::len)
            {
                d.clone()
            } else {
                touched = true;
                tidy(Decision {
                    boxes,
                    connections: lines,
                    ..d.clone()
                })
            }
        })
        .collect();
    if from_after && !touched {
        return after;
    }
    Cow::Owned(with_decisions(after.into_owned(), kept))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_a_day() {
        assert!(is_day("2026-01-31"));
        assert!(!is_day("2026-13-01"));
        assert!(!is_day("2026-02-32"));
        assert!(!is_day("2026-1-01"));
    }
}
