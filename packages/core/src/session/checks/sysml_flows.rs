//! `sysml.flow-item` (`sysml/interconnectionHints.ts`): what a flow carries and the flow def it is
//! typed by, kept as written, checked against the model: a name nothing has, a type that is no flow
//! def, and an item that fits none of the items the port at an end declares, where that can be told.

use std::collections::HashMap;

use super::parts::{Element, Hint, Up, ancestry, list, names, says, text};
use super::sysml::{called, connection_called};
use super::sysml_names::{INHERITING, Names, Resolved};
use crate::inherited::segments_of;
use crate::js;

/// What a flow says of its item and type, and its ends at the line's boxes, each where its chain
/// stops at the box (`FlowSaid`).
struct Flow<'a, 'w> {
    /// `Flow 'fuelOut' to 'inlet'`, `Flow 2 on Connection 'fuelOut' to 'fuelIn'`.
    subject: String,
    /// A message is checked only for its names.
    message: bool,
    item: Option<&'a str>,
    named: Option<&'a str>,
    ends: Vec<Element<'w>>,
}

/// The rest of a text after a name, `'…'` or a word of `[\w$]+`.
fn name_at(said: &str) -> Option<&str> {
    if let Some(rest) = said.strip_prefix('\'') {
        let mut escaped = false;
        for (at, c) in rest.char_indices() {
            match c {
                // `\\.` takes no end of a line.
                '\n' | '\r' | '\u{2028}' | '\u{2029}' if escaped => return None,
                _ if escaped => escaped = false,
                '\\' => escaped = true,
                '\'' => return Some(&rest[at + 1..]),
                _ => {}
            }
        }
        return None;
    }
    let rest = said.trim_start_matches(|c: char| c.is_ascii_alphanumeric() || c == '_' || c == '$');
    (rest.len() < said.len()).then_some(rest)
}

fn skipped(said: &str) -> &str {
    said.trim_start_matches(js::is_space)
}

/// `itemType`: the name of the type of an item as written, `Fuel`, `fuel : Fuel`, `fuel : Fuel[1]`;
/// none where it says more.
fn item_type(item: &str) -> Option<&str> {
    let start = skipped(item);
    let after = skipped(name_at(start)?);
    // `fuel :`, a name of its own before the type.
    let named = after.strip_prefix(':').filter(|r| !r.starts_with(':'));
    let start = named.map_or(start, skipped);
    let mut end = name_at(start)?;
    while let Some(rest) = skipped(end).strip_prefix("::") {
        end = name_at(skipped(rest))?;
    }
    let mut left = skipped(end);
    if let Some(rest) = left.strip_prefix('[') {
        left = skipped(&rest[rest.find(']')? + 1..]);
    }
    left.is_empty().then(|| &start[..start.len() - end.len()])
}

pub(super) fn flow_item(names: &Names) -> Vec<Hint> {
    let layer = names.layer;
    let up = layer.along(&INHERITING);
    let mut inside: HashMap<&str, Vec<&Element>> = HashMap::new();
    for object in &layer.objects {
        if let Some(parent) = object.parent() {
            inside.entry(parent).or_default().push(object);
        }
    }
    let checked = Items { names, up, inside };
    let stops = |chain: Option<&str>, end: &Element| {
        let last = |chain: &str| segments_of(chain.rsplit('.').next().unwrap_or_default()).pop();
        chain.is_none_or(|chain| last(chain).as_deref() == Some(end.name()))
    };
    let mut hints = Vec::new();
    for l in &layer.lines {
        let mut check = |flow: Flow| {
            let said = checked.problems(&flow).into_iter();
            hints.extend(said.map(|said| {
                let said = format!("{} {said}", flow.subject);
                Hint::on_line("sysml.flow-item", &l.line.id, said)
            }));
        };
        if matches!(l.metaclass, "FlowUsage" | "SuccessionFlowUsage") {
            let ends = [("sourceChain", l.from), ("targetChain", l.to)].into_iter();
            check(Flow {
                subject: connection_called(l),
                message: false,
                item: text(l.data, "item"),
                named: text(l.data, "type"),
                ends: ends
                    .filter(|(key, end)| stops(text(l.data, key), end))
                    .map(|(_, end)| end)
                    .collect(),
            });
            continue;
        }
        for (index, carried) in list(l.data, "flows").iter().enumerate() {
            let message = text(carried, "kind") != Some("flow");
            let kind = if message { "Message" } else { "Flow" };
            check(Flow {
                subject: format!("{kind} {} on {}", index + 1, connection_called(l)),
                message,
                item: text(carried, "item"),
                named: text(carried, "type"),
                ends: vec![l.from, l.to],
            });
        }
    }
    hints
}

struct Items<'l, 'w> {
    names: &'l Names<'l, 'w>,
    up: Up<'w>,
    inside: HashMap<&'w str, Vec<&'l Element<'w>>>,
}

const NOT_FOUND: &str = "which is not found: nothing in the workspace has that name";

impl<'w> Items<'_, 'w> {
    /// The items a port's def declares with their types, its supertypes' too; none where its type
    /// is no port def of the workspace.
    fn declared(&self, port: &Element<'w>) -> Vec<(&Element<'w>, &'w str)> {
        let named = text(port.data, "type").filter(|_| port.metaclass == "PortUsage");
        let Some(named) = named else {
            return Vec::new();
        };
        let named = named.strip_prefix('~').unwrap_or(named);
        let mut above: Vec<&str> = Vec::new();
        for def in self.names.boxes(named).unwrap_or_default() {
            if def.metaclass == "PortDefinition" {
                for id in ancestry(&self.up, def.id()) {
                    if !above.contains(&id) {
                        above.push(id);
                    }
                }
            }
        }
        let items = above.iter().filter_map(|id| self.inside.get(id)).flatten();
        items
            .filter(|one| matches!(one.metaclass, "ItemUsage" | "PartUsage"))
            .filter_map(|one| Some((*one, text(one.data, "type")?)))
            .collect()
    }

    /// Whether one is the other, or specializes it, however far up.
    fn related(&self, a: &'w str, b: &'w str) -> bool {
        ancestry(&self.up, a).contains(&b) || ancestry(&self.up, b).contains(&a)
    }

    fn problems(&self, flow: &Flow<'_, 'w>) -> Vec<String> {
        let mut said = Vec::new();
        if let Some(named) = flow.named {
            match self.names.resolve(named) {
                Resolved::Missing => said.push(format!("is typed by '{named}', {NOT_FOUND}")),
                Resolved::Boxes(found)
                    if !found.iter().any(|one| one.metaclass == "FlowDefinition") =>
                {
                    said.push(format!(
                        "is typed by {}, which is no flow def: a flow is typed by a flow def",
                        called(found[0])
                    ));
                }
                _ => {}
            }
        }
        let Some(kind) = flow.item.and_then(item_type) else {
            return said;
        };
        let found = match self.names.resolve(kind) {
            Resolved::Missing => {
                said.push(format!("carries '{kind}', {NOT_FOUND}"));
                return said;
            }
            Resolved::Boxes(found) if !flow.message => found,
            _ => return said,
        };
        for end in &flow.ends {
            let items = self.declared(end);
            let fits = |(_, named): &(&Element, &str)| {
                let boxes = self.names.boxes(named).unwrap_or_default();
                boxes
                    .iter()
                    .any(|one| found.iter().any(|item| self.related(item.id(), one.id())))
            };
            if items.is_empty() || items.iter().any(fits) {
                continue;
            }
            let conjugated = if says(end.data, "isConjugated") {
                "~"
            } else {
                ""
            };
            said.push(format!(
                "carries '{kind}', which fits no item of {} : {conjugated}{}, which declares {}",
                called(end),
                text(end.data, "type").unwrap_or("undefined"),
                names(
                    items
                        .iter()
                        .map(|(one, named)| format!("{} : {named}", one.name()))
                )
            ));
        }
        said
    }
}
