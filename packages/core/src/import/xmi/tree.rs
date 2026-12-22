//! An XMI file as its readers walk it (`treeOf` in `uml/xmiRead.ts`, and what `uml/xmiDom.ts` asks
//! of an element): its model, its elements by id, the metaclass of each, what Drillgram kept of it,
//! what a property refers to.
//!
//! An element is its place in the document, where the elements stand in the order they start in: a
//! walk over an element is a run of places. What a file makes grow is counted here: a text that many
//! elements refer to is copied for each, and a reader may look through the same children again for
//! each reference to them. Past what the reference itself could hold in memory or do in a reader's
//! patience, the reading is given up, and every question answers with nothing until it ends.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;

use serde_json::Value;

use crate::import::pattern::give_up;
use crate::import::xml::{Attributes, Document, Element, is_xmi_namespace};
use crate::import::{Fields, Stop};
use crate::js::{is_space, trim};

/// An element of the file, by its place in the document.
pub(super) type Node = usize;
/// Ids of the file, as many properties name them.
pub(super) type Ids<'d> = Rc<HashSet<&'d str>>;

/// The most text the readers copy out of a file, in bytes.
const MOST_TEXT: usize = 100_000_000;
/// The most children the readers look at, all their questions together: some seconds.
const MOST_STEPS: usize = 200_000_000;

/// The stereotypes of C4's kinds and of a relationship stand in this profile.
pub(super) const C4_PROFILE_URI: &str = "https://github.com/mafigit/drillgram/xmi/C4";

#[derive(Clone, Copy, Default)]
struct Space {
    is_xmi: bool,
    is_uml: bool,
}

/// `isUmlNamespace`: OMG's or Eclipse's, not of its diagram interchange.
fn is_uml_namespace(ns: &str) -> bool {
    (ns.contains("/UML/") || ns.ends_with("/UML")) && !ns.contains("UMLDI") && !ns.contains("/DD/")
}

/// The metaclass a property holds when it is not said (`PROPERTY_TYPES`).
fn property_type(local: &str) -> Option<&'static str> {
    Some(match local {
        "generalization" => "Generalization",
        "interfaceRealization" => "InterfaceRealization",
        "substitution" => "Substitution",
        "include" => "Include",
        "extend" => "Extend",
        "extensionPoint" => "ExtensionPoint",
        "transition" => "Transition",
        "region" => "Region",
        "connectionPoint" => "Pseudostate",
        "trigger" => "Trigger",
        "ownedConnector" => "Connector",
        "end" => "ConnectorEnd",
        "deployment" => "Deployment",
        "manifestation" => "Manifestation",
        "nestedNode" => "Node",
        "packageImport" => "PackageImport",
        "packageMerge" => "PackageMerge",
        "elementImport" => "ElementImport",
        "profileApplication" => "ProfileApplication",
        "ownedAttribute" | "ownedEnd" => "Property",
        "ownedOperation" => "Operation",
        "ownedParameter" => "Parameter",
        "ownedLiteral" => "EnumerationLiteral",
        "ownedReception" => "Reception",
        "ownedComment" => "Comment",
        "ownedRule" => "Constraint",
        "ownedUseCase" => "UseCase",
        "ownedStereotype" => "Stereotype",
        "slot" => "Slot",
        "lifeline" => "Lifeline",
        "message" => "Message",
        "operand" => "InteractionOperand",
        "formalGate" | "actualGate" | "cfragmentGate" => "Gate",
        "partition" | "subpartition" => "ActivityPartition",
        _ => return None,
    })
}

pub(super) struct Tree<'d> {
    document: &'d Document,
    /// The model, or the profile that is it.
    pub(super) model: Node,
    by_id: HashMap<&'d str, Node>,
    /// The stereotypes applied at the root of the file.
    pub(super) applications: Vec<Node>,
    spaces: Vec<Space>,
    /// Where the elements in each end.
    ends: Vec<Node>,
    types: Vec<Option<&'d str>>,
    /// The `drillgram` element of Drillgram's extension of an element.
    kept: HashMap<Node, Node>,
    /// The same as the reader of interactions asks for it: an extension of whatever namespace.
    extensions: HashMap<Node, Node>,
    /// The ids properties refer to that are asked for again and again.
    referred: RefCell<HashMap<(Node, &'static str), Ids<'d>>>,
    text: Cell<usize>,
    steps: Cell<usize>,
}

impl<'d> Tree<'d> {
    /// `treeOf`, of a document read.
    pub(super) fn of(document: &'d Document) -> Result<Tree<'d>, Stop> {
        let elements = &document.elements;
        let spaces = {
            let mut known: HashMap<&str, Space> = HashMap::new();
            let mut of = |ns: &'d str| {
                *known.entry(ns).or_insert_with(|| Space {
                    is_xmi: is_xmi_namespace(ns),
                    is_uml: is_uml_namespace(ns),
                })
            };
            elements.iter().map(|one| of(&one.ns)).collect::<Vec<_>>()
        };
        let root = &elements[0];
        let alone = [0];
        let top: &[Node] = if spaces[0].is_xmi && root.local == "XMI" {
            &root.children
        } else {
            &alone
        };
        let uml_root = |locals: &[&str]| {
            let found =
                |at: &&Node| spaces[**at].is_uml && locals.contains(&elements[**at].local.as_str());
            top.iter().find(found).copied()
        };
        let Some(model) = uml_root(&["Model", "Package"]).or_else(|| uml_root(&["Profile"])) else {
            // XMI 1.x says its version at a root of no namespace, or in a root of its own.
            let version = std::iter::once(root)
                .chain(document.children(root))
                .filter(|one| one.local == "XMI" && one.ns.is_empty())
                .find_map(|one| one.attr("xmi.version"));
            return Err(Stop::whole(match version {
                Some(version) => format!(
                    "This is XMI {version}, of UML 1.x, which Drillgram does not read: export the model as XMI 2.1 or later."
                ),
                None => {
                    "This file has no UML model: XMI with a uml:Model in it was expected.".into()
                }
            }));
        };
        let mut by_id = HashMap::new();
        for (at, element) in elements.iter().enumerate() {
            if let Some(id) = element.id() {
                by_id.entry(id).or_insert(at);
            }
        }
        let applications = top
            .iter()
            .copied()
            .filter(|at| {
                !spaces[*at].is_xmi
                    && !spaces[*at].is_uml
                    && elements[*at]
                        .attributes
                        .keys()
                        .any(|name| name.starts_with("base_"))
            })
            .collect();
        // Elements stand after the one they are in, and before what stands after it.
        let mut ends: Vec<Node> = (1..=elements.len()).collect();
        for at in (1..elements.len()).rev() {
            if let Some(parent) = elements[at].parent {
                ends[parent] = ends[parent].max(ends[at]);
            }
        }
        let types = elements
            .iter()
            .zip(&spaces)
            .map(|(element, space)| type_of(element, *space))
            .collect();
        // An element's first extension of ours, and the first `drillgram` in that.
        let drillgram = |wanted: &dyn Fn(Node) -> bool| {
            let mut first: HashMap<Node, Node> = HashMap::new();
            for (at, element) in elements.iter().enumerate() {
                if element.local == "Extension"
                    && element.attr("extender") == Some("Drillgram")
                    && wanted(at)
                    && let Some(parent) = element.parent
                {
                    first.entry(parent).or_insert(at);
                }
            }
            let inside = |extension: Node| {
                let mut inside = elements[extension].children.iter().copied();
                inside.find(|child| elements[*child].local == "drillgram")
            };
            first
                .into_iter()
                .filter_map(|(of, extension)| Some((of, inside(extension)?)))
                .collect::<HashMap<_, _>>()
        };
        Ok(Tree {
            kept: drillgram(&|at| spaces[at].is_xmi),
            extensions: drillgram(&|_| true),
            document,
            model,
            by_id,
            applications,
            spaces,
            ends,
            types,
            referred: RefCell::default(),
            text: Cell::new(0),
            steps: Cell::new(0),
        })
    }

    pub(super) fn element(&self, at: Node) -> &'d Element {
        &self.document.elements[at]
    }

    pub(super) fn attr(&self, at: Node, name: &str) -> Option<&'d str> {
        self.element(at).attr(name)
    }

    pub(super) fn name(&self, at: Node) -> Option<&'d str> {
        self.attr(at, "name")
    }

    pub(super) fn id(&self, at: Node) -> Option<&'d str> {
        self.element(at).id()
    }

    pub(super) fn local(&self, at: Node) -> &'d str {
        &self.element(at).local
    }

    pub(super) fn ns(&self, at: Node) -> &'d str {
        &self.element(at).ns
    }

    pub(super) fn parent(&self, at: Node) -> Option<Node> {
        self.element(at).parent
    }

    pub(super) fn is_xmi(&self, at: Node) -> bool {
        self.spaces[at].is_xmi
    }

    pub(super) fn is_uml(&self, at: Node) -> bool {
        self.spaces[at].is_uml
    }

    /// `xmiTypeOf`: the metaclass of an element of the model.
    pub(super) fn type_of(&self, at: Node) -> Option<&'d str> {
        self.types[at]
    }

    /// `xmiWalk`: an element and every one in it, in order.
    pub(super) fn walk(&self, at: Node) -> Range<Node> {
        at..self.ends[at]
    }

    /// The first element of an id: a reference that is not there refers to what has an empty id, as
    /// the reference looks it up.
    pub(super) fn by_id(&self, id: Option<&str>) -> Option<Node> {
        self.by_id.get(id.unwrap_or("")).copied()
    }

    /// Counts looking at so many children; whether the reading may go on.
    pub(super) fn step(&self, steps: usize) -> bool {
        let taken = self.steps.get().saturating_add(steps);
        self.steps.set(taken);
        if taken > MOST_STEPS {
            give_up("a file whose references are looked through again and again");
            return false;
        }
        true
    }

    /// Counts text that is copied, or what an entry of the answer takes; whether the reading may go on.
    pub(super) fn grow(&self, bytes: usize) -> bool {
        let made = self.text.get().saturating_add(bytes);
        self.text.set(made);
        if made > MOST_TEXT {
            give_up("a file that makes more text of itself than the memory holds");
            return false;
        }
        true
    }

    /// A text of the file as the answer has it.
    pub(super) fn said(&self, text: &str) -> String {
        if self.grow(text.len()) {
            text.to_owned()
        } else {
            String::new()
        }
    }

    pub(super) fn put(&self, text: Option<&str>) -> Option<Value> {
        text.map(|text| Value::String(self.said(text)))
    }

    /// The elements in one, in order.
    pub(super) fn inside(&self, at: Node) -> &'d [Node] {
        let children = &self.element(at).children;
        if self.step(children.len() + 1) {
            children
        } else {
            &[]
        }
    }

    /// The first element of this local name in one, of any namespace.
    pub(super) fn child(&self, of: Node, local: &str) -> Option<Node> {
        let mut inside = self.inside(of).iter().copied();
        inside.find(|child| self.local(*child) == local)
    }

    /// `xmiChildren`: the elements of a property.
    pub(super) fn children(&self, of: Node, property: &'static str) -> impl Iterator<Item = Node> {
        let children = self.inside(of).iter().copied();
        children.filter(move |child| self.local(*child) == property && self.ns(*child).is_empty())
    }

    /// `xmiRefs`: the ids a property refers to, in its attribute and in children of its name.
    pub(super) fn refs(&self, of: Node, property: &str) -> impl Iterator<Item = &'d str> {
        let written = self
            .attr(of, property)
            .into_iter()
            .flat_map(|said| said.split(is_space).filter(|id| !id.is_empty()));
        let nested = self.inside(of).iter().filter_map(move |child| {
            let child = self.element(*child);
            child.idref().filter(|_| child.local == property)
        });
        written.chain(nested)
    }

    /// `xmiRef`: the first id a property refers to.
    pub(super) fn reference(&self, of: Node, property: &str) -> Option<&'d str> {
        self.refs(of, property).next()
    }

    /// What a property refers to first, when the file has it.
    pub(super) fn target(&self, of: Node, property: &str) -> Option<Node> {
        self.by_id(self.reference(of, property))
    }

    /// `new Set(xmiRefs(…))`, worked out once for each element and property.
    pub(super) fn referred(&self, of: Node, property: &'static str) -> Ids<'d> {
        let mut known = self.referred.borrow_mut();
        let ids = known.entry((of, property));
        ids.or_insert_with(|| Rc::new(self.refs(of, property).collect()))
            .clone()
    }

    /// `xmiHref`: what a property refers to outside the file, after its `#`.
    pub(super) fn href(&self, of: Node, property: &str) -> Option<&'d str> {
        let mut inside = self.inside(of).iter();
        let href = inside.find_map(|child| {
            let child = self.element(*child);
            child.attr("href").filter(|_| child.local == property)
        })?;
        Some(href.split_once('#').map_or(href, |(_, name)| name))
    }

    /// What Drillgram kept of an element.
    pub(super) fn kept(&self, at: Node) -> Kept<'d> {
        self.keeping(self.kept.get(&at).copied())
    }

    /// The same as the reader of interactions reads it.
    pub(super) fn extension(&self, at: Node) -> Kept<'d> {
        self.keeping(self.extensions.get(&at).copied())
    }

    fn keeping(&self, at: Option<Node>) -> Kept<'d> {
        match at {
            None => Kept::NONE,
            Some(at) => Kept {
                attributes: Some(&self.element(at).attributes),
                parts: &self.element(at).children,
            },
        }
    }

    /// The parts of what Drillgram kept that have this local name.
    pub(super) fn parts(&self, kept: Kept<'_>, local: &'static str) -> impl Iterator<Item = Node> {
        let parts = kept.parts.iter().copied();
        parts.filter(move |part| self.local(*part) == local)
    }

    // What UML's elements are in Drillgram, read alike from any file.

    /// `valueText`: the text of a value.
    pub(super) fn value_text(&self, value: Option<Node>) -> Option<&'d str> {
        let value = value?;
        let kind = self.type_of(value).unwrap_or("");
        let body = || {
            self.child(value, "body")
                .map(|body| self.element(body).text.as_str())
                .or_else(|| self.attr(value, "body"))
        };
        let said = || self.attr(value, "value");
        match kind {
            "OpaqueExpression" | "OpaqueBehavior" | "Comment" => body(),
            "LiteralNull" => Some("null"),
            "InstanceValue" => self.name(self.target(value, "instance")?),
            "LiteralString" => said().or(Some("")),
            "LiteralBoolean" => said().or(Some("false")),
            _ if kind.starts_with("Literal") => said().or(Some("0")),
            _ => body().or_else(said),
        }
    }

    /// `referredName`: the name of what a property refers to.
    pub(super) fn referred_name(&self, of: Node, property: &str) -> Option<&'d str> {
        let Some(id) = self.reference(of, property) else {
            return self.href(of, property);
        };
        match self.by_id(Some(id)) {
            Some(found) => self.kept(found).attr("name").or_else(|| self.name(found)),
            None => Some(name_of_unknown(id)),
        }
    }
}

/// `xmiTypeOf`: what an element says it is, or its tag when that is UML's, or what its property holds.
fn type_of(element: &Element, space: Space) -> Option<&str> {
    if let Some(said) = element.said_type() {
        return Some(said);
    }
    if !element.ns.is_empty() {
        return space.is_uml.then_some(&*element.local);
    }
    if element.parent.is_none() || element.idref().is_some() || element.attr("href").is_some() {
        return None;
    }
    if element.local == "subvertex" {
        return Some(match element.attr("kind") {
            None => "State",
            Some(_) => "Pseudostate",
        });
    }
    property_type(&element.local)
}

/// `nameOfUnknown`: Enterprise Architect's `EAJava_String` is `String`.
fn name_of_unknown(id: &str) -> &str {
    let after = id.strip_prefix("EA").and_then(|rest| {
        ["Java", "none", "CSharp", "C++", "VB", ""]
            .iter()
            .find_map(|tool| rest.strip_prefix(tool)?.strip_prefix('_'))
    });
    after.unwrap_or(id)
}

/// What Drillgram kept of an element: the attributes and the parts of its extension.
#[derive(Clone, Copy)]
pub(super) struct Kept<'d> {
    attributes: Option<&'d Attributes>,
    parts: &'d [Node],
}

impl<'d> Kept<'d> {
    pub(super) const NONE: Kept<'static> = Kept {
        attributes: None,
        parts: &[],
    };

    pub(super) fn attr(&self, name: &str) -> Option<&'d str> {
        self.attributes?.get(name).map(String::as_str)
    }
}

/// `ids` of a text: split at each space; none of an empty one.
pub(super) fn ids_of(said: Option<&str>) -> impl Iterator<Item = &str> {
    let said = said.filter(|said| !said.is_empty());
    said.into_iter().flat_map(|said| said.split(' '))
}

/// A list as the diagram has it: absent when it is empty.
pub(super) fn some(list: Vec<Value>) -> Option<Value> {
    (!list.is_empty()).then_some(Value::Array(list))
}

/// `timeOf`: a time as Drillgram writes it; none for what is no number.
pub(super) fn time_of(said: Option<&str>) -> Option<f64> {
    let said = said.filter(|said| !trim(said).is_empty())?;
    Some(crate::ocl::number_of(said)).filter(|time| time.is_finite())
}

/// The flags of an element that are `true`, in this order.
pub(super) fn flags(of: Fields, tree: &Tree, at: Node, names: &[&str]) -> Fields {
    let set = names
        .iter()
        .filter(|name| tree.attr(at, name) == Some("true"));
    set.fold(of, |of, name| of.set(name, true))
}
