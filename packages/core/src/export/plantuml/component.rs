//! `uml/plantumlComponent.ts` of the model: a component or a composite structure diagram (J109). A port stands
//! in its box's block, an interface provided is a lollipop, one required a socket to the same.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::super::words::{id, list, metaclass, text};
use super::boxes::{name, named, note, parted};
use super::class::{label, relationship};
use crate::display::notation::typed_name;
use crate::js::is_letter_or_number;
use crate::sysml_data::is_pin;

fn is_port(e: &Value) -> bool {
    let sysml = e.get("sysml");
    let usage = sysml.is_some_and(|sysml| text(sysml, "metaclass") == Some("PortUsage"));
    metaclass(e) == Some("Port") || usage || is_pin(sysml)
}

/// A box's name with its type and multiplicity, for a part and a port.
fn typed(e: &Value) -> String {
    let name = text(e, "name").unwrap_or_default();
    named(id(e), &typed_name(name, e.get("uml")))
}

/// The interfaces provided and required, a lollipop each: the box of that name, else one of its own.
struct Lollipops<'v> {
    /// The first interface of each name on the view.
    boxes: HashMap<&'v str, &'v str>,
    taken: HashSet<String>,
    ids: HashMap<&'v str, String>,
    own: Vec<String>,
}

impl<'v> Lollipops<'v> {
    fn of(elements: &'v [Value]) -> Self {
        let mut boxes = HashMap::new();
        for e in elements {
            if metaclass(e) == Some("Interface") {
                boxes
                    .entry(text(e, "name").unwrap_or_default())
                    .or_insert(id(e));
            }
        }
        Lollipops {
            boxes,
            taken: elements.iter().map(|e| id(e).to_string()).collect(),
            ids: HashMap::new(),
            own: Vec::new(),
        }
    }

    fn id(&mut self, name: &'v str) -> String {
        if let Some(known) = self.ids.get(name) {
            return known.clone();
        }
        let id = match self.boxes.get(name) {
            Some(id) => id.to_string(),
            None => {
                let word = |c: &char| is_letter_or_number(*c) || *c == '_';
                let mut base: String = name.chars().filter(word).collect();
                if base.is_empty() {
                    base = "Interface".into();
                }
                let numbered = (2..).map(|n| format!("{base}{n}"));
                let mut free = std::iter::once(base.clone()).chain(numbered);
                let id = free.find(|id| !self.taken.contains(id)).unwrap_or(base);
                self.taken.insert(id.clone());
                self.own.push(format!("() {}", named(&id, name)));
                id
            }
        };
        self.ids.insert(name, id.clone());
        id
    }
}

/// A connector as UML draws it, an assembly a ball and socket from the box that provides to the one that
/// requires; any other relationship as the class diagram writes it.
fn connector(r: &Value) -> String {
    if metaclass(r) != Some("Connector") {
        return relationship(r);
    }
    let [from, to] = ["from", "to"].map(|end| text(r, end).unwrap_or_default());
    let line = match text(&r["uml"], "kind") {
        Some("assembly") => format!("{to} -0)- {from}"),
        Some("delegation") => format!("{from} --> {to}"),
        _ => format!("{from} -- {to}"),
    };
    line + &label(r)
}

pub(super) fn diagram(diagram: &Value) -> Vec<String> {
    let elements = list(diagram, "elements");
    let stuck = |e: &Value| is_port(e) && e.get("attachedTo").is_some();
    let mut ports: HashMap<&str, Vec<&Value>> = HashMap::new();
    for port in elements.iter().filter(|e| stuck(e)) {
        let on = text(port, "attachedTo").unwrap_or_default();
        ports.entry(on).or_default().push(port);
    }
    let declare = |e: &Value, indent: &str| -> Vec<String> {
        if is_port(e) {
            // A port of no box on the view, outside a frame: PlantUML has no port on its own.
            return vec![if indent.is_empty() {
                format!("rectangle {} <<port>>", typed(e))
            } else {
                format!("{indent}port {}", typed(e))
            }];
        }
        let keyword = match metaclass(e) {
            Some("Component") => "component",
            Some("Interface") => "interface",
            _ => "rectangle",
        };
        let head = format!("{indent}{keyword} {}", typed(e));
        let Some(ports) = ports.get(id(e)) else {
            return vec![head];
        };
        let mut lines = vec![format!("{head} {{")];
        lines.extend(ports.iter().map(|p| format!("{indent}  port {}", typed(p))));
        lines.push(format!("{indent}}}"));
        lines
    };
    let (outside, inside) = parted(diagram);
    let free = |of: Vec<&Value>, indent: &str| -> Vec<String> {
        let free = of.into_iter().filter(|e| !stuck(e));
        free.flat_map(|e| declare(e, indent)).collect()
    };
    let mut lines = free(outside, "");
    if let Some(boundary) = diagram.get("boundary") {
        lines.push(format!("component {} {{", name(boundary)));
        lines.extend(free(inside, "  "));
        lines.push("}".into());
    }
    let mut lollipops = Lollipops::of(elements);
    let (mut joined, mut seen) = (Vec::new(), HashSet::new());
    for e in elements {
        let Some(uml) = e.get("uml") else { continue };
        for (key, line) in [("provided", "--"), ("required", "--(")] {
            for name in list(uml, key).iter().filter_map(Value::as_str) {
                let line = format!("{} {line} {}", id(e), lollipops.id(name));
                if seen.insert(line.clone()) {
                    joined.push(line);
                }
            }
        }
    }
    lines.extend(lollipops.own);
    lines.extend(elements.iter().filter_map(note));
    lines.extend(joined);
    lines.extend(list(diagram, "relationships").iter().map(connector));
    lines
}
