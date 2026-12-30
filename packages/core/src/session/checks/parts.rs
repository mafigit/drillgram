//! What the rules say alike (`uml/hintParts.ts`, `sysml/hintParts.ts`): a hint, the boxes and lines
//! of a notation with their data, how a list of names is written, what a box specializes.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::js;
use crate::model::{Connection, ModelObject, Workspace};
use crate::session::Fault;

/// What a hint is about: a box of the model, or a connection.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum About {
    Object,
    Connection,
}

/// What a rule says about one element (`RuleHint`).
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Hint {
    pub rule: &'static str,
    /// Something that stands where it should not; else something missing (`info`).
    pub warning: bool,
    pub about: About,
    pub id: String,
    /// The view it is about, when it is about a place.
    pub view: Option<String>,
    pub message: String,
}

impl Hint {
    pub(crate) fn on_box(rule: &'static str, id: &str, message: String) -> Hint {
        Hint {
            rule,
            warning: true,
            about: About::Object,
            id: id.to_string(),
            view: None,
            message,
        }
    }

    pub(crate) fn on_line(rule: &'static str, id: &str, message: String) -> Hint {
        Hint {
            about: About::Connection,
            ..Hint::on_box(rule, id, message)
        }
    }

    pub(crate) fn info(self) -> Hint {
        Hint {
            warning: false,
            ..self
        }
    }

    pub(crate) fn at(self, view: &str) -> Hint {
        Hint {
            view: Some(view.to_string()),
            ..self
        }
    }

    /// How it is named when it is ignored.
    pub(crate) fn key(&self) -> String {
        hint_key(self.rule, self.about, &self.id, self.view.as_deref())
    }
}

/// `hintKey`: a rule, the element it speaks of and, of a hint about a place, the view.
pub(crate) fn hint_key(rule: &str, about: About, id: &str, view: Option<&str>) -> String {
    let kind = match about {
        About::Object => "object",
        About::Connection => "connection",
    };
    let view = view.map(|view| format!("@{view}")).unwrap_or_default();
    format!("{rule}:{kind}:{id}{view}")
}

/// A box with a notation's data (`UmlObject`, `SysmlObject`).
#[derive(Clone, Copy)]
pub(crate) struct Element<'w> {
    pub object: &'w ModelObject,
    pub data: &'w Value,
    pub metaclass: &'w str,
}

impl<'w> Element<'w> {
    pub(crate) fn id(&self) -> &'w str {
        &self.object.id
    }
    pub(crate) fn name(&self) -> &'w str {
        &self.object.name
    }
    pub(crate) fn parent(&self) -> Option<&'w str> {
        self.object.parent.as_deref()
    }
}

/// A connection with a notation's data between two boxes that have it too (`SysmlLink`).
#[derive(Clone, Copy)]
pub(crate) struct Line<'w> {
    pub line: &'w Connection,
    pub data: &'w Value,
    pub metaclass: &'w str,
    pub from: Element<'w>,
    pub to: Element<'w>,
}

impl Line<'_> {
    /// `Association 'Order' to 'Line'`.
    pub(crate) fn called(&self) -> String {
        format!(
            "{} '{}' to '{}'",
            self.metaclass,
            self.from.name(),
            self.to.name()
        )
    }
}

/// The boxes of a notation and the connections between two of them (`umlOf`, `sysmlOf`).
pub(crate) struct Layer<'w> {
    pub ws: &'w Workspace,
    pub objects: Vec<Element<'w>>,
    pub lines: Vec<Line<'w>>,
    /// Every box of the workspace, by its id.
    pub by_id: HashMap<&'w str, &'w ModelObject>,
}

/// The metaclass of data; the reference looks a name up in plain objects, where one of
/// `Object.prototype`'s names is something else.
fn metaclass_of(data: &Value) -> Result<&str, Fault> {
    text(data, "metaclass")
        .filter(|name| !js::inherited(name))
        .ok_or_else(|| Fault::Unported("a box whose metaclass the hints cannot name".into()))
}

impl<'w> Layer<'w> {
    pub(crate) fn of(
        ws: &'w Workspace,
        of_object: fn(&ModelObject) -> Option<&Value>,
        of_line: fn(&Connection) -> Option<&Value>,
    ) -> Result<Layer<'w>, Fault> {
        let mut objects = Vec::new();
        for object in &ws.model.objects {
            if let Some(data) = of_object(object) {
                let metaclass = metaclass_of(data)?;
                objects.push(Element {
                    object,
                    data,
                    metaclass,
                });
            }
        }
        let own: HashMap<&str, Element> = objects.iter().map(|o| (o.id(), *o)).collect();
        let mut lines = Vec::new();
        for line in &ws.model.connections {
            if let (Some(data), Some(from), Some(to)) = (
                of_line(line),
                own.get(line.from.as_str()),
                own.get(line.to.as_str()),
            ) {
                lines.push(Line {
                    line,
                    data,
                    metaclass: metaclass_of(data)?,
                    from: *from,
                    to: *to,
                });
            }
        }
        let by_id = ws.model.objects.iter().map(|o| (o.id.as_str(), &**o));
        Ok(Layer {
            ws,
            objects,
            lines,
            by_id: by_id.collect(),
        })
    }

    /// The lines of these metaclasses, each from its specific end to its general one.
    pub(crate) fn along(&self, metaclasses: &[&str]) -> Up<'w> {
        let mut up = Up::new();
        for one in &self.lines {
            if metaclasses.contains(&one.metaclass) {
                up.entry(&one.line.from).or_default().push(&one.line.to);
            }
        }
        up
    }
}

/// What each box specializes, by its id.
pub(crate) type Up<'w> = HashMap<&'w str, Vec<&'w str>>;

/// `ancestry`: a box and every box it specializes, however far up, nearest first, each once.
pub(crate) fn ancestry<'w>(up: &Up<'w>, id: &'w str) -> Vec<&'w str> {
    let mut seen = HashSet::new();
    let mut found = Vec::new();
    let mut level = vec![id];
    while !level.is_empty() {
        let mut next = Vec::new();
        for at in level {
            if seen.insert(at) {
                found.push(at);
                next.extend(up.get(at).into_iter().flatten().copied());
            }
        }
        level = next;
    }
    found
}

/// The shortest way from a box along what it specializes back to it: the boxes between, none for
/// one that specializes itself; `None` where no way leads back.
pub(crate) fn ring<'w>(up: &Up<'w>, start: &'w str) -> Option<Vec<&'w str>> {
    let mut came: HashMap<&str, &'w str> = HashMap::new();
    let mut at = vec![start];
    while !at.is_empty() {
        let mut next = Vec::new();
        for id in at {
            for &above in up.get(id).into_iter().flatten() {
                if above == start {
                    let mut way = Vec::new();
                    let mut back = Some(id);
                    while let Some(here) = back.filter(|here| *here != start) {
                        way.push(here);
                        back = came.get(here).copied();
                    }
                    way.reverse();
                    return Some(way);
                }
                if !came.contains_key(above) {
                    came.insert(above, id);
                    next.push(above);
                }
            }
        }
        at = next;
    }
    None
}

/// `, through 'B' and 'C'`: the way round a cycle in a hint; nothing for a box of itself.
pub(crate) fn through(layer: &Layer, ring: &[&str]) -> String {
    if ring.is_empty() {
        return String::new();
    }
    let between = ring
        .iter()
        .filter_map(|id| Some(layer.by_id.get(id)?.name.as_str()));
    format!(", through {}", names(between))
}

/// A text of a box's or a line's data, where it says one.
pub(crate) fn text<'v>(data: &'v Value, key: &str) -> Option<&'v str> {
    data.get(key).and_then(Value::as_str)
}

/// A list of the data; empty where it says none.
pub(crate) fn list<'v>(data: &'v Value, key: &str) -> &'v [Value] {
    data.get(key).and_then(Value::as_array).map_or(&[], |v| v)
}

/// The texts of a list of the data.
pub(crate) fn texts<'v>(data: &'v Value, key: &str) -> Vec<&'v str> {
    list(data, key).iter().filter_map(Value::as_str).collect()
}

/// Whether the data says yes to something.
pub(crate) fn says(data: &Value, key: &str) -> bool {
    crate::event::truthy(data.get(key))
}

/// The name a feature, an operation or a row says.
pub(crate) fn name_of(data: &Value) -> &str {
    text(data, "name").unwrap_or("undefined")
}

/// `listed`: `A`, `A and B`, `A, B and C`.
pub(crate) fn listed<S: AsRef<str>>(list: &[S]) -> String {
    let list: Vec<&str> = list.iter().map(AsRef::as_ref).collect();
    match list.as_slice() {
        [] => String::new(),
        [one] => one.to_string(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// `names`: `'A'`, `'A' and 'B'`, `'A', 'B' and 'C'`.
pub(crate) fn names<S: AsRef<str>>(list: impl IntoIterator<Item = S>) -> String {
    let quoted: Vec<String> = list
        .into_iter()
        .map(|name| format!("'{}'", name.as_ref()))
        .collect();
    listed(&quoted)
}

/// `Object.keys` of a record: keys that are array indices first, in their order.
pub(crate) fn keys_in_order<T>(record: &crate::model::Record<T>) -> Vec<&str> {
    let mut keys: Vec<&str> = record.keys().map(String::as_str).collect();
    let place = |key: &str| crate::uml_data::array_index(key).map_or(u64::MAX, u64::from);
    crate::js::sort_by(&mut keys, |a, b| place(a).cmp(&place(b)));
    keys
}

/// The metaclass' name with its words apart, `/([a-z])([A-Z])/g` → `$1 $2`.
pub(crate) fn words_apart(metaclass: &str) -> String {
    let mut out = String::new();
    let mut last = ' ';
    for c in metaclass.chars() {
        if c.is_ascii_uppercase() && last.is_ascii_lowercase() {
            out.push(' ');
        }
        out.push(c);
        last = c;
    }
    out
}
