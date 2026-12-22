//! Drillgram's own file (`readOwn` in `uml/xmiRead.ts`): the diagram it was written from, without
//! loss: the boxes and relationships the model's extension names, in their order, each read from
//! what UML says of it and what Drillgram kept beside; where its boxes stood.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value};

use super::elements::{ENTRY, Elements, uml_of};
use super::foreign::{NAMELESS, looked_up};
use super::interaction::{self, From, Gates, OWN_INTERACTION, referred_interaction};
use super::layout;
use super::report::{Notes, Report};
use super::tree::{C4_PROFILE_URI, Kept, Node, Tree, ids_of, some};
use super::{Xmi, validated};
use crate::import::pattern::give_up;
use crate::import::{Fields, Stop, is_element_id};
use crate::js::inherited;
use crate::uml_data::js_object;

/// `READ_AS`: what a concrete metaclass of the file is read as in Drillgram, where they differ.
fn read_as(of_type: &str) -> &str {
    looked_up(Some(of_type));
    match of_type {
        "OpaqueAction" => "Action",
        "CentralBufferNode" => "ObjectNode",
        "ElementImport" => "Metaclass",
        "InterfaceRealization" => "Realization",
        "Usage" | "Abstraction" => "Dependency",
        _ => of_type,
    }
}

/// `C4_KINDS`: the kind of a box by its stereotype of C4's.
fn c4_kind(stereotype: &str) -> &'static str {
    looked_up(Some(stereotype));
    match stereotype {
        "Person" => "person",
        "SoftwareSystem" => "softwareSystem",
        "Container" => "container",
        "Component" => "component",
        "Code" => "code",
        "InfrastructureNode" => "infrastructureNode",
        "DeploymentNode" => "deploymentNode",
        _ => "box",
    }
}

/// `OWN_ID`: the ends of a relationship, which its id says: `from.to.to`, a number after it perhaps.
fn ends_in(id: &str) -> Option<(&str, &str)> {
    let mut parts = id.split('.');
    let (from, to) = (parts.next()?, (parts.next()?, parts.next()?));
    let (number, rest) = (parts.next(), parts.next());
    let is_number = |said: &str| !said.is_empty() && said.bytes().all(|b| b.is_ascii_digit());
    let fits = is_element_id(from)
        && to.0 == "to"
        && is_element_id(to.1)
        && number.is_none_or(is_number)
        && rest.is_none();
    fits.then_some((from, to.1))
}

struct Reader<'t, 'd> {
    tree: &'t Tree<'d>,
    elements: Elements<'t, 'd>,
    /// The elements that are boxes: those the model names, and the frames around them.
    boxes: HashSet<Node>,
}

impl<'d> Reader<'_, 'd> {
    /// The element of an id the model names.
    fn named(&self, id: &str) -> Result<Node, Stop> {
        self.tree
            .by_id(Some(id))
            .ok_or_else(|| Stop::whole(format!("This file names a box it does not have: {id}")))
    }

    fn element(&self, node: Node) -> Fields {
        let tree = self.tree;
        tree.grow(ENTRY);
        let keep = tree.kept(node);
        let read = self.elements.stereotypes_of(tree.id(node).unwrap_or(""));
        let c4 = |name: &str| tree.attr(read.c4?, name);
        let uml = (keep.attr("uml") != Some("none")).then(|| {
            let metaclass = keep
                .attr("metaclass")
                .unwrap_or_else(|| read_as(tree.type_of(node).unwrap_or("Class")));
            let is_box = |at: Node| self.boxes.contains(&at);
            let uml = uml_of(node, metaclass, tree, &is_box, keep);
            let uml = uml.maybe("stereotypes", some(read.names.clone()));
            if read.tagged.is_empty() {
                uml.done()
            } else {
                uml.set("taggedValues", read.tagged.clone()).done()
            }
        });
        let columns = tree.parts(keep, "column").map(|part| {
            tree.grow(ENTRY);
            Fields::default()
                .set("name", tree.said(tree.name(part).unwrap_or("")))
                .maybe("type", tree.put(tree.attr(part, "type")))
                .maybe("key", tree.put(tree.attr(part, "key")))
                .done()
        });
        let external = c4("external") == Some("true") || keep.attr("external") == Some("true");
        let name = keep.attr("name").or_else(|| tree.name(node));
        Fields::default()
            .maybe("id", tree.put(tree.id(node)))
            .set("kind", read.c4.map_or("box", |c4| c4_kind(tree.local(c4))))
            .set("name", tree.said(name.unwrap_or("")))
            .maybe("description", tree.put(self.elements.description_of(node)))
            .maybe("technology", tree.put(c4("technology")))
            .maybe("external", external.then_some(true))
            .maybe("shape", tree.put(keep.attr("shape")))
            .maybe("columns", some(columns.collect()))
            .maybe("inside", tree.put(keep.attr("inside")))
            .maybe("region", tree.put(keep.attr("region")))
            .maybe("attachedTo", tree.put(keep.attr("attachedTo")))
            .maybe("fill", tree.put(keep.attr("fill")))
            .maybe("instances", tree.put(c4("instances")))
            .maybe("uml", uml)
    }

    fn ids(&self, said: Option<&str>) -> Vec<Value> {
        ids_of(said)
            .map(|id| {
                self.tree.grow(ENTRY);
                self.tree.said(id).into()
            })
            .collect()
    }

    /// The boundary around the diagram's boxes, or the box around that.
    fn frame(&self, nodes: &[Node], role: &str) -> Option<Value> {
        let tree = self.tree;
        let node = nodes
            .iter()
            .find(|one| tree.kept(**one).attr("role") == Some(role))?;
        let mut read = self.element(*node).done();
        let mut take = |key: &str| read.as_object_mut()?.shift_remove(key);
        let (id, kind, name, uml) = (take("id"), take("kind"), take("name"), take("uml"));
        Some(
            Fields::default()
                .maybe("id", id)
                .maybe("kind", kind)
                .maybe("name", name)
                .set("members", self.ids(tree.kept(*node).attr("members")))
                .maybe("uml", uml)
                .done(),
        )
    }

    fn relationship(
        &self,
        id: &str,
        technologies: &HashMap<&str, Option<&'d str>>,
        constraints: Option<&Vec<Value>>,
    ) -> Result<Value, Stop> {
        let tree = self.tree;
        let node = self.named(id)?;
        let Some((from, to)) = ends_in(id) else {
            return Err(Stop::whole(format!(
                "This file has a relationship of no known ends: {id}"
            )));
        };
        tree.grow(ENTRY + constraints.map_or(0, |all| all.len() * ENTRY));
        let keep = tree.kept(node);
        let of_type = tree.type_of(node).unwrap_or("Dependency");
        let name = || tree.name(node).filter(|_| !NAMELESS.contains(&of_type));
        let uml = (keep.attr("uml") != Some("none")).then(|| {
            let metaclass = keep.attr("metaclass").unwrap_or_else(|| match of_type {
                "InstanceSpecification" => "Link",
                _ => read_as(of_type),
            });
            self.elements.connection_of(node, metaclass, true)
        });
        Ok(Fields::default()
            .set("from", from)
            .set("to", to)
            .maybe("label", tree.put(keep.attr("label").or_else(name)))
            .maybe(
                "technology",
                tree.put(technologies.get(id).copied().flatten()),
            )
            .maybe("colour", tree.put(keep.attr("colour")))
            .maybe("line", tree.put(keep.attr("line")))
            .maybe("uml", uml)
            .maybe("constraints", constraints.cloned())
            .done())
    }
}

fn text<'v>(of: &'v Value, key: &str) -> Option<&'v str> {
    of.get(key).and_then(Value::as_str)
}

/// `readOwn`; `model`: what Drillgram kept of the model.
pub(super) fn read(tree: &Tree, model: Kept) -> Result<Xmi, Stop> {
    // A frame may be written in a profile (a metaclass, a stereotype): anywhere in the file.
    let is_frame = |at: &Node| {
        let role = tree.kept(*at).attr("role");
        matches!(role, Some("boundary" | "enclosing"))
    };
    let frame_nodes: Vec<Node> = tree.walk(0).filter(is_frame).collect();
    let mut reader = Reader {
        tree,
        elements: Elements::of(tree),
        boxes: HashSet::new(),
    };
    let nodes = ids_of(model.attr("elements"))
        .map(|id| reader.named(id))
        .collect::<Result<Vec<Node>, Stop>>()?;
    reader.boxes = nodes.iter().chain(&frame_nodes).copied().collect();
    let elements: Vec<Value> = nodes
        .iter()
        .map(|node| reader.element(*node).done())
        .collect();

    // The constraints on each relationship: the boxes that are constraints of it, in their order.
    let mut constraints: HashMap<&str, Vec<Value>> = HashMap::new();
    for (node, element) in nodes.iter().zip(&elements) {
        let uml = element.get("uml");
        if uml.and_then(|uml| text(uml, "metaclass")) != Some("Constraint") {
            continue;
        }
        for id in tree.referred(*node, "constrainedElement").iter() {
            tree.grow(ENTRY);
            let on = constraints.entry(id).or_default();
            on.push(tree.put(tree.id(*node)).unwrap_or_default());
        }
    }
    let mut technologies = HashMap::new();
    for application in &tree.applications {
        if tree.ns(*application) == C4_PROFILE_URI
            && let Some(base) = tree.attr(*application, "base_Element")
        {
            let technology = || tree.attr(*application, "technology");
            technologies.entry(base).or_insert_with(technology);
        }
    }
    let relationships = ids_of(model.attr("relationships"))
        .map(|id| reader.relationship(id, &technologies, constraints.get(id)))
        .collect::<Result<Vec<Value>, Stop>>()?;

    let frames = tree.parts(model, "frame").map(|part| {
        tree.grow(ENTRY);
        Fields::default()
            .set("id", tree.said(tree.attr(part, "id").unwrap_or("")))
            .set("name", tree.said(tree.name(part).unwrap_or("")))
            .maybe("style", tree.put(tree.attr(part, "style")))
            .maybe("parent", tree.put(tree.attr(part, "parent")))
            .set("members", reader.ids(tree.attr(part, "members")))
            .done()
    });
    let frames = some(frames.collect());

    // The diagram's interaction; and those it names, whole: written with lifelines or fragments,
    // not by their names only.
    let gates = Gates::of(tree);
    let is_interaction = |at: &Node| tree.type_of(*at) == Some("Interaction");
    let interactions: Vec<Node> = tree.walk(tree.model).filter(is_interaction).collect();
    let mut referred = Vec::new();
    for node in &interactions {
        let Some(id) = referred_interaction(tree.id(*node)) else {
            continue;
        };
        let mut parts = tree
            .children(*node, "lifeline")
            .chain(tree.children(*node, "fragment"));
        if parts.next().is_none() {
            continue;
        }
        let prefix = tree.id(*node).unwrap_or("");
        let read = interaction::read(*node, &gates, From::Own(prefix));
        let whole = Fields::default()
            .set("name", tree.said(tree.name(*node).unwrap_or("")))
            .set("boxes", read.boxes)
            .set("interaction", read.interaction);
        // A key an object of JavaScript's does not take.
        if id != "__proto__" {
            referred.push((id.to_owned(), whole.done()));
        }
    }
    let referred = js_object(referred);
    let interaction = interactions
        .iter()
        .find(|at| tree.id(**at) == Some(OWN_INTERACTION))
        .map(|at| interaction::read(*at, &gates, From::Own(OWN_INTERACTION)).interaction);
    let counts = (elements.len(), relationships.len());
    let level = model.attr("level").unwrap_or("context");
    let diagram = Fields::default()
        .set("level", tree.said(level))
        .maybe("title", tree.put(tree.name(tree.model)))
        .set("elements", elements)
        .set("relationships", relationships)
        .maybe("boundary", reader.frame(&frame_nodes, "boundary"))
        .maybe("enclosing", reader.frame(&frame_nodes, "enclosing"))
        .maybe("notation", tree.put(model.attr("notation")))
        .maybe("interaction", interaction)
        .maybe("frames", frames)
        .maybe(
            "referred",
            (!referred.is_empty()).then_some(Value::Object(referred)),
        )
        .done();
    validated(&diagram)?;

    // Where its boxes stood, when the file has its layout: those on the diagram, not those inside another.
    let laid_out = layout::read_own(tree);
    let mut places = Map::new();
    let elements = diagram.get("elements").and_then(Value::as_array);
    for element in elements.into_iter().flatten() {
        let Some(id) = text(element, "id").filter(|_| element.get("inside").is_none()) else {
            continue;
        };
        if inherited(id) {
            give_up("a box whose place is what every object of JavaScript has");
        }
        if let Some(place) = laid_out.get(id) {
            places.insert(id.to_owned(), place.value());
        }
    }
    let layout = if places.is_empty() { "none" } else { "umldi" };
    Ok(Xmi {
        diagram,
        places,
        inside: Map::new(),
        report: Report {
            flavour: "Drillgram".into(),
            elements: counts.0,
            relationships: counts.1,
            messages: None,
            layout,
            notes: Notes::default(),
        },
    })
}
