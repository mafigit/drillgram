//! What a mapping is given besides its part of the diagram (`XmiContext`): the ids of the lines, what each box is
//! written as, the types features name.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::Value;

use super::Mapper;
use super::node::{Id, Node, Nodes, element, node};
use super::parts::{STRUCTURED, TYPES, multiplicity_bounds, printed};
use crate::export::words::{id, list, metaclass, text};

pub(super) const UML: &str = "http://www.omg.org/spec/UML/20161101";
const PRIMITIVES: &[&str] = &["Boolean", "Integer", "Real", "String", "UnlimitedNatural"];

/// A box, or a line, by its place among the diagram's.
pub(super) type BoxAt = usize;
pub(super) type LineAt = usize;

/// How a typed element refers to its type: by id as an attribute, or by `href` as a child.
#[derive(Default)]
pub(super) struct TypeRef {
    pub attribute: Option<String>,
    pub child: Option<Id>,
}

pub(super) struct Context<'d> {
    pub diagram: &'d Value,
    /// The diagram's elements and after them its frames, the opened box and the one around it.
    pub boxes: &'d [Value],
    pub elements: usize,
    pub lines: &'d [Value],
    pub line_ids: Vec<String>,
    pub nodes: Nodes,
    by_id: HashMap<&'d str, BoxAt>,
    by_name: HashMap<&'d str, Vec<BoxAt>>,
    owners: HashMap<&'d str, &'d str>,
    /// The boxes a line that joins classifiers only touches.
    touched: HashSet<&'d str>,
    pub mapper_of: RefCell<Vec<Option<Mapper>>>,
    /// The boxes the profiles write.
    pub claimed: RefCell<HashSet<String>>,
    pub made_types: RefCell<IndexMap<String, String>>,
    pub made_classes: RefCell<HashSet<String>>,
    pub part_types: RefCell<IndexMap<String, String>>,
}

/// What joins classifiers only.
pub(super) const CLASSIFIERS_ONLY: [&str; 3] = ["Association", "Generalization", "Realization"];

impl<'d> Context<'d> {
    pub(super) fn of(diagram: &'d Value, boxes: &'d [Value]) -> Context<'d> {
        let lines = list(diagram, "relationships");
        let elements = list(diagram, "elements").len();
        let mut by_id = HashMap::new();
        let mut by_name: HashMap<&str, Vec<BoxAt>> = HashMap::new();
        for (at, one) in boxes.iter().enumerate() {
            by_id.entry(id(one)).or_insert(at);
            if at < elements {
                by_name.entry(name(one)).or_default().push(at);
            }
        }
        let mut seen: HashMap<String, usize> = HashMap::new();
        let mut touched = HashSet::new();
        let mut line_ids = Vec::with_capacity(lines.len());
        for line in lines {
            let (from, to) = ends(line);
            let base = format!("{from}.to.{to}");
            let count = seen.entry(base.clone()).or_default();
            *count += 1;
            line_ids.push(match *count {
                1 => base,
                count => format!("{base}.{count}"),
            });
            if metaclass(line).is_some_and(|m| CLASSIFIERS_ONLY.contains(&m)) {
                touched.extend([from, to]);
            }
        }
        let mut owners = HashMap::new();
        let frames = &boxes[elements..];
        if let [boundary, enclosing] = frames {
            owners.insert(id(boundary), id(enclosing));
        }
        for frame in ["boundary", "enclosing"] {
            let Some(frame) = diagram.get(frame) else {
                continue;
            };
            for member in list(frame, "members").iter().filter_map(Value::as_str) {
                owners.insert(member, id(frame));
            }
        }
        for one in &boxes[..elements] {
            if let Some(inside) = text(one, "inside") {
                owners.insert(id(one), inside);
            }
        }
        Context {
            diagram,
            boxes,
            elements,
            lines,
            line_ids,
            nodes: Nodes::default(),
            by_id,
            by_name,
            owners,
            touched,
            mapper_of: RefCell::new(vec![None; boxes.len()]),
            claimed: RefCell::default(),
            made_types: RefCell::default(),
            made_classes: RefCell::default(),
            part_types: RefCell::default(),
        }
    }

    pub(super) fn box_of(&self, id: &str) -> Option<&'d Value> {
        self.by_id.get(id).map(|at| &self.boxes[*at])
    }

    /// Whether the id is one of the diagram's elements, no frame.
    pub(super) fn is_element(&self, id: &str) -> bool {
        self.by_id.get(id).is_some_and(|at| *at < self.elements)
    }

    /// The box a box stands in: its own word, else the frame it is a member of.
    pub(super) fn owner_of(&self, id: &str) -> Option<&'d str> {
        self.owners.get(id).copied()
    }

    /// Whether a line that joins classifiers only touches the box.
    pub(super) fn is_joined_as_classifier(&self, id: &str) -> bool {
        self.touched.contains(id)
    }

    /// The metaclass the box with this id is written as, by whichever mapping writes it.
    pub(super) fn metaclass_of(&self, id: &str) -> Option<&'d str> {
        let at = *self.by_id.get(id)?;
        let one = &self.boxes[at];
        if self.claimed.borrow().contains(id) {
            return metaclass(one).map(|m| if m == "Metaclass" { "ElementImport" } else { m });
        }
        self.mapper_of.borrow()[at].map(|mapper| mapper.metaclass(one))
    }

    pub(super) fn is_a(&self, id: &str, metaclasses: &[&str]) -> bool {
        (self.metaclass_of(id)).is_some_and(|m| metaclasses.contains(&m))
    }

    /// The first element of that name written as one of these.
    pub(super) fn named(&self, name: &str, metaclasses: &[&str]) -> Option<&'d Value> {
        let all = self.by_name.get(name)?.iter().map(|at| &self.boxes[*at]);
        all.into_iter().find(|one| self.is_a(id(one), metaclasses))
    }

    /// `typeOf`: the type a feature names: the classifier of the diagram of that name, else UML's primitive type,
    /// else a type of the file's own.
    pub(super) fn type_of(&self, name: Option<&str>) -> TypeRef {
        let Some(name) = name else {
            return TypeRef::default();
        };
        let by_id = |attribute: String| TypeRef {
            attribute: Some(attribute),
            child: None,
        };
        if let Some(found) = self.named(name, TYPES) {
            return by_id(id(found).to_string());
        }
        if PRIMITIVES.contains(&name) {
            return TypeRef {
                attribute: None,
                child: Some(self.primitive(name)),
            };
        }
        let mut made = self.made_types.borrow_mut();
        let next = made.len() + 1;
        let made = made
            .entry(name.to_string())
            .or_insert_with(|| format!("drillgram-type-{next}"));
        by_id(made.clone())
    }

    /// The type of a property that is a primitive type of UML.
    pub(super) fn primitive(&self, name: &str) -> Id {
        let href = format!("{UML}/PrimitiveTypes.xmi#{name}");
        self.nodes.add(node("type").with("href", href))
    }

    /// `classifierOf`: the classifier of that name as a type that owns ports.
    pub(super) fn classifier_of(&self, name: &str) -> Option<String> {
        let id = self.type_of(Some(name)).attribute?;
        if self.by_id.contains_key(id.as_str()) {
            return self.is_a(&id, STRUCTURED).then_some(id);
        }
        self.made_classes.borrow_mut().insert(name.to_string());
        Some(id)
    }

    /// `partTypeOf`: the class of the file's own that types a part of no type whose ports are written.
    pub(super) fn part_type_of(&self, part: &str, make: bool) -> Option<String> {
        let mut types = self.part_types.borrow_mut();
        if make && !types.contains_key(part) {
            types.insert(part.to_string(), format!("drillgram-part-type-{part}"));
        }
        types.get(part).cloned()
    }

    /// `metaclassHref`: a reference to a metaclass of UML.
    pub(super) fn metaclass_href(&self, tag: &str, metaclass: &str) -> Id {
        let href = format!("{UML}/UML.xmi#{metaclass}");
        self.nodes
            .add(node(tag).with("xmi:type", "uml:Class").with("href", href))
    }

    /// `xmiMultiplicity`: the bounds of a multiplicity as UML keeps them on the element `owner`, and the text as
    /// written where the bounds print otherwise.
    pub(super) fn multiplicity(
        &self,
        written: Option<&str>,
        owner: &str,
    ) -> (Vec<Id>, Option<String>) {
        let Some(written) = written else {
            return (Vec::new(), None);
        };
        let Some((lower, upper)) = multiplicity_bounds(written) else {
            return (Vec::new(), Some(written.to_string()));
        };
        let bound = |tag: &str, literal: &str, end: &str, value: String| {
            let id = format!("{owner}.{end}");
            self.nodes
                .add(element(tag, literal, &id).with("value", value))
        };
        let most = upper.map_or("*".to_string(), |n| n.to_string());
        let children = vec![
            bound("lowerValue", "LiteralInteger", "lower", lower.to_string()),
            bound("upperValue", "LiteralUnlimitedNatural", "upper", most),
        ];
        let otherwise = printed(lower, upper) != written;
        (children, otherwise.then(|| written.to_string()))
    }

    /// `optional`: the lower bound 0 of a property of a stereotype or its extension.
    pub(super) fn optional(&self, owner: &str) -> Id {
        let id = format!("{owner}-lower");
        self.nodes
            .add(element("lowerValue", "LiteralInteger", &id).with("value", "0"))
    }

    pub(super) fn add(&self, node: Node) -> Id {
        self.nodes.add(node)
    }

    pub(super) fn title(&self) -> Option<&'d str> {
        text(self.diagram, "title")
    }
}

pub(super) fn name(of: &Value) -> &str {
    text(of, "name").unwrap_or_default()
}

/// The ids of the two boxes a line joins.
pub(super) fn ends(line: &Value) -> (&str, &str) {
    let end = |key: &str| text(line, key).unwrap_or_default();
    (end("from"), end("to"))
}

/// A part of what an element or a line is in UML.
pub(super) fn uml<'v>(of: &'v Value, part: &str) -> Option<&'v str> {
    text(of.get("uml")?, part)
}

pub(super) fn uml_list<'v>(of: &'v Value, part: &str) -> &'v [Value] {
    of.get("uml").map_or(&[], |uml| list(uml, part))
}

pub(super) fn uml_is(of: &Value, part: &str) -> bool {
    of.get("uml")
        .is_some_and(|uml| crate::export::words::is(uml, part))
}
