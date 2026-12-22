//! What UML's elements are in Drillgram (`uml/xmiRead.ts`), read alike from any file: a box's UML
//! data with its features, parts and stereotypes, and a connection's.

use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::{Map, Value};

use super::tree::{C4_PROFILE_URI, Kept, Node, Tree, flags, some};
use crate::import::Fields;
use crate::js::number_string;
use crate::ocl::number_of;
use crate::uml_data::js_object;

/// `boundsOf`: the multiplicity of an element from its bounds; none when it states neither.
fn bounds_of(at: Node, tree: &Tree) -> Option<String> {
    let bound = |name| Some(tree.attr(tree.child(at, name)?, "value").unwrap_or("0"));
    let (lower, upper) = (bound("lowerValue"), bound("upperValue"));
    if lower.is_none() && upper.is_none() {
        return None;
    }
    let whole = |said: &str| {
        let n = number_of(said);
        // Minus nothing is nothing, as it is written.
        (n.is_finite() && n.fract() == 0.0).then_some(n + 0.0)
    };
    let low = whole(lower.unwrap_or("1"))?;
    let high = upper.unwrap_or("1");
    if matches!(high, "*" | "-1") {
        return Some(if low == 0.0 {
            "*".into()
        } else {
            format!("{}..*", number_string(low))
        });
    }
    let high = whole(high)?;
    Some(if low == high {
        number_string(low)
    } else {
        format!("{}..{}", number_string(low), number_string(high))
    })
}

/// What an attribute and a parameter say alike, `between` its type and its multiplicity.
fn typed(at: Node, tree: &Tree, between: &str) -> Fields {
    let multiplicity = tree
        .kept(at)
        .attr("multiplicity")
        .map(|said| tree.said(said));
    Fields::default()
        .set("name", tree.said(tree.name(at).unwrap_or("")))
        .maybe("type", tree.put(tree.referred_name(at, "type")))
        .maybe(between, tree.put(tree.attr(at, between)))
        .maybe("multiplicity", multiplicity.or_else(|| bounds_of(at, tree)))
        .maybe(
            "defaultValue",
            tree.put(tree.value_text(tree.child(at, "defaultValue"))),
        )
}

fn attribute(at: Node, tree: &Tree) -> Value {
    tree.grow(ENTRY);
    let said = typed(at, tree, "visibility");
    flags(said, tree, at, &["isStatic", "isReadOnly", "isDerived"]).done()
}

/// What an entry of a list of the answer takes in memory, more or less.
pub(super) const ENTRY: usize = 200;

pub(super) fn operation(at: Node, tree: &Tree) -> Value {
    tree.grow(ENTRY);
    let parameters: Vec<Node> = tree.children(at, "ownedParameter").collect();
    let is_return = |one: &Node| tree.attr(*one, "direction") == Some("return");
    let returned = parameters.iter().copied().find(is_return);
    let given = parameters
        .into_iter()
        .filter(|one| Some(*one) != returned)
        .map(|one| {
            tree.grow(ENTRY);
            typed(one, tree, "direction").done()
        })
        .collect();
    let returned = returned.and_then(|returned| tree.referred_name(returned, "type"));
    let said = Fields::default()
        .set("name", tree.said(tree.name(at).unwrap_or("")))
        .maybe("parameters", some(given))
        .maybe("returnType", tree.put(returned))
        .maybe("visibility", tree.put(tree.attr(at, "visibility")));
    flags(said, tree, at, &["isStatic", "isAbstract", "isQuery"]).done()
}

/// `umlOf`: a box's UML data, from its element and what Drillgram kept of it: its features, parts
/// and stereotypes. `is_box`: what stands as a box of its own is no feature of it.
pub(super) fn uml_of(
    at: Node,
    metaclass: &str,
    tree: &Tree,
    is_box: &dyn Fn(Node) -> bool,
    keep: Kept,
) -> Fields {
    let own = |name| tree.children(at, name).filter(|child| !is_box(*child));
    let name = |one: Node| Value::from(tree.said(tree.name(one).unwrap_or("")));
    let literals = own("ownedLiteral")
        .chain(tree.parts(keep, "literal"))
        .map(name)
        .collect();
    // Drillgram's kept in its extension; Enterprise Architect's its component's `provided` and
    // `required`, each by its name or the interface it refers to.
    let interfaces = |way: &'static str| {
        let listed = tree.children(at, way).filter_map(|one| {
            let name = tree
                .name(one)
                .or_else(|| tree.name(tree.by_id(tree.element(one).idref())?))?;
            (!name.is_empty()).then(|| Value::from(tree.said(name)))
        });
        let kept = tree
            .parts(keep, "interface")
            .filter(|part| tree.attr(*part, "way") == Some(way))
            .map(name);
        some(listed.chain(kept).collect())
    };
    let slot = |feature: Option<&str>, value: Option<&str>| {
        tree.grow(ENTRY);
        Fields::default()
            .set("feature", tree.said(feature.unwrap_or("")))
            .maybe("value", tree.put(value))
            .done()
    };
    let slots = own("slot")
        .map(|one| {
            let feature = tree.target(one, "definingFeature");
            slot(
                feature.and_then(|feature| tree.name(feature)),
                tree.value_text(tree.child(one, "value")),
            )
        })
        .chain(
            tree.parts(keep, "slot")
                .map(|part| slot(tree.attr(part, "feature"), tree.attr(part, "value"))),
        )
        .collect();
    let typed = matches!(metaclass, "Port" | "Property");
    // A part of no type with ports is typed by a class of the file's own that says so: no type of it.
    let own_part_type = || {
        tree.target(at, "type")
            .is_some_and(|of| tree.kept(of).attr("role") == Some("partType"))
    };
    let attributes = own("ownedAttribute")
        .filter(|one| {
            tree.type_of(*one) != Some("Port") && tree.reference(*one, "association").is_none()
        })
        .map(|one| attribute(one, tree))
        .collect();
    let kind = || (metaclass == "Pseudostate").then(|| tree.attr(at, "kind").unwrap_or("initial"));
    let classifier = || {
        (metaclass == "InstanceSpecification")
            .then(|| tree.referred_name(at, "classifier"))
            .flatten()
    };
    let of_type = || {
        (typed && !own_part_type())
            .then(|| tree.referred_name(at, "type"))
            .flatten()
    };
    let multiplicity = match keep.attr("multiplicity") {
        Some(said) => Some(tree.said(said)),
        None => typed.then(|| bounds_of(at, tree)).flatten(),
    };
    // A constraint has its OCL, the body of its specification (an empty one is none), or what
    // Drillgram kept when it was written as a class.
    let specification = || {
        (metaclass == "Constraint")
            .then(|| tree.value_text(tree.child(at, "specification")))
            .flatten()
            .filter(|said| !said.is_empty())
    };
    let is_abstract =
        tree.attr(at, "isAbstract") == Some("true") || keep.attr("isAbstract") == Some("true");
    let applied = keep.attr("applied") == Some("true");
    Fields::default()
        .set("metaclass", tree.said(metaclass))
        .maybe("kind", tree.put(keep.attr("kind").or_else(kind)))
        .maybe("visibility", tree.put(tree.attr(at, "visibility")))
        .maybe("isAbstract", is_abstract.then_some(true))
        .maybe("attributes", some(attributes))
        .maybe(
            "operations",
            some(
                own("ownedOperation")
                    .map(|one| operation(one, tree))
                    .collect(),
            ),
        )
        .maybe("literals", some(literals))
        .maybe(
            "classifier",
            tree.put(keep.attr("classifier").or_else(classifier)),
        )
        .maybe("slots", some(slots))
        .maybe("applied", applied.then_some(true))
        .maybe("type", tree.put(keep.attr("type").or_else(of_type)))
        .maybe("multiplicity", multiplicity)
        .maybe("provided", interfaces("provided"))
        .maybe("required", interfaces("required"))
        .maybe("interaction", tree.put(keep.attr("interaction")))
        .maybe(
            "specification",
            tree.put(keep.attr("specification").or_else(specification)),
        )
}

/// The stereotypes applied to an element, in their order, with their tagged values.
pub(super) struct Stereotypes {
    pub(super) names: Vec<Value>,
    pub(super) tagged: Map<String, Value>,
    /// The stereotype of C4's profile.
    pub(super) c4: Option<Node>,
}

/// What is found once a file, not once a box.
pub(super) struct Elements<'t, 'd> {
    pub(super) tree: &'t Tree<'d>,
    /// The stereotypes applied at the root of the file by the elements they apply to (`base_…`).
    on: HashMap<&'d str, Vec<Node>>,
    /// The stereotypes of the file's profiles by the profile's URI and their names.
    stereotypes: HashMap<&'d str, HashMap<&'d str, Node>>,
    /// The edges that interrupt a region of an activity.
    interrupting: OnceCell<HashSet<&'d str>>,
}

/// `/\.stereotype\.(\d+)$/`: Drillgram's stereotypes are numbered, others stand as they come.
fn number_in(id: &str) -> f64 {
    let before = id.trim_end_matches(|c: char| c.is_ascii_digit());
    if before.len() == id.len() || !before.ends_with(".stereotype.") {
        return 0.0;
    }
    number_of(&id[before.len()..])
}

impl<'t, 'd> Elements<'t, 'd> {
    pub(super) fn of(tree: &'t Tree<'d>) -> Self {
        let mut on: HashMap<&str, Vec<Node>> = HashMap::new();
        for application in &tree.applications {
            let mut bases = HashSet::new();
            for (name, base) in &tree.element(*application).attributes {
                if name.starts_with("base_") && bases.insert(base.as_str()) {
                    on.entry(base).or_default().push(*application);
                }
            }
        }
        let mut stereotypes = HashMap::new();
        for profile in tree.element(0).children.iter().copied() {
            if !tree.is_uml(profile) || tree.local(profile) != "Profile" {
                continue;
            }
            let Some(uri) = tree.attr(profile, "URI") else {
                continue;
            };
            stereotypes.entry(uri).or_insert_with(|| {
                let mut named = HashMap::new();
                for one in tree.walk(profile) {
                    if tree.type_of(one) == Some("Stereotype")
                        && let Some(name) = tree.name(one)
                    {
                        named.entry(name).or_insert(one);
                    }
                }
                named
            });
        }
        Elements {
            tree,
            on,
            stereotypes,
            interrupting: OnceCell::new(),
        }
    }

    /// `stereotypesOf`.
    pub(super) fn stereotypes_of(&self, id: &str) -> Stereotypes {
        let tree = self.tree;
        let mut names = Vec::new();
        let mut c4 = None;
        let mut tagged: IndexMap<String, Vec<(String, Value)>> = IndexMap::new();
        let mut on = self.on.get(id).cloned().unwrap_or_default();
        tree.step(on.len());
        on.sort_by(|a, b| {
            let at = |one: &Node| number_in(tree.id(*one).unwrap_or(""));
            at(a).total_cmp(&at(b))
        });
        for application in on {
            if !tree.grow(ENTRY) {
                break;
            }
            let (ns, local) = (tree.ns(application), tree.local(application));
            if ns == C4_PROFILE_URI {
                c4 = Some(application);
                continue;
            }
            // The name as given, when the file made it an XML name: the stereotype's in its profile says it.
            let stereotype = self.stereotypes.get(ns).and_then(|named| named.get(local));
            let given = stereotype.and_then(|one| tree.kept(*one).attr("name"));
            let name = tree.said(given.unwrap_or(local));
            names.push(Value::from(name.clone()));
            let entry = |tag: &str, value: &str| {
                tree.grow(ENTRY);
                (tree.said(tag), Value::from(tree.said(value)))
            };
            let written = tree
                .element(application)
                .attributes
                .iter()
                .filter(|(tag, _)| {
                    !tag.contains(':') && !tag.starts_with("base_") && !tag.starts_with("xmlns")
                })
                .map(|(tag, value)| entry(tag, value));
            let kept = tree.parts(tree.kept(application), "tag").map(|part| {
                entry(
                    tree.name(part).unwrap_or(""),
                    tree.attr(part, "value").unwrap_or(""),
                )
            });
            let mut values = written.chain(kept).peekable();
            if values.peek().is_some() {
                tagged.entry(name).or_default().extend(values);
            }
        }
        let tagged = tagged
            .into_iter()
            .map(|(name, values)| (name, Value::Object(js_object(values))));
        Stereotypes {
            names,
            tagged: js_object(tagged),
            c4,
        }
    }

    /// `descriptionOf`: the body of the first comment an element owns.
    pub(super) fn description_of(&self, at: Node) -> Option<&'d str> {
        let comment = self.tree.children(at, "ownedComment").next();
        self.tree.value_text(comment)
    }

    fn interrupts(&self, id: &str) -> bool {
        let tree = self.tree;
        let edges = self.interrupting.get_or_init(|| {
            tree.walk(tree.model)
                .filter(|one| tree.type_of(*one) == Some("InterruptibleActivityRegion"))
                .flat_map(|one| tree.refs(one, "interruptingEdge"))
                .collect()
        });
        edges.contains(id)
    }

    /// `connectionOf`: a connection's UML data, from its element; what Drillgram kept, when it is
    /// its own file.
    pub(super) fn connection_of(&self, at: Node, metaclass: &str, own: bool) -> Value {
        let tree = self.tree;
        tree.grow(ENTRY);
        let keep = if own { tree.kept(at) } else { Kept::NONE };
        let of_type = tree.type_of(at).unwrap_or("");
        let mut said = Fields::default().set("metaclass", tree.said(metaclass));
        if matches!(of_type, "Association" | "CommunicationPath") {
            let [source, target] = self.association_ends(at, own);
            said = said.maybe("source", source).maybe("target", target);
        } else {
            for part in tree.parts(keep, "end") {
                let end = if tree.attr(part, "at") == Some("source") {
                    "source"
                } else {
                    "target"
                };
                let navigable = tree.attr(part, "navigable").map(|said| said == "true");
                let end_said = Fields::default()
                    .maybe("multiplicity", tree.put(tree.attr(part, "multiplicity")))
                    .maybe("role", tree.put(tree.attr(part, "role")))
                    .maybe("navigable", navigable)
                    .maybe("aggregation", tree.put(tree.attr(part, "aggregation")));
                said = said.set(end, end_said.done());
            }
        }
        let guard = || {
            tree.value_text(if of_type == "Transition" {
                tree.child(tree.target(at, "guard")?, "specification")
            } else {
                tree.child(at, "guard")
            })
        };
        let trigger = || {
            let trigger = tree.children(at, "trigger").next()?;
            tree.name(trigger)
                .or_else(|| tree.name(tree.target(trigger, "event")?))
        };
        let location = || tree.name(tree.target(at, "extensionLocation")?);
        let association = || {
            (of_type == "InstanceSpecification")
                .then(|| tree.name(tree.target(at, "classifier")?))
                .flatten()
        };
        let visibility = || {
            (of_type == "PackageImport")
                .then(|| tree.attr(at, "visibility"))
                .flatten()
        };
        let kind = || (!own).then(|| tree.attr(at, "kind")).flatten();
        let interrupting =
            keep.attr("interrupting") == Some("true") || self.interrupts(tree.id(at).unwrap_or(""));
        said.maybe(
            "extensionPoint",
            tree.put(keep.attr("extensionPoint").or_else(location)),
        )
        .maybe("trigger", tree.put(keep.attr("trigger").or_else(trigger)))
        .maybe("guard", tree.put(keep.attr("guard").or_else(guard)))
        .maybe(
            "effect",
            tree.put(
                keep.attr("effect")
                    .or_else(|| tree.value_text(tree.child(at, "effect"))),
            ),
        )
        .maybe("interrupting", interrupting.then_some(true))
        .maybe(
            "visibility",
            tree.put(keep.attr("visibility").or_else(visibility)),
        )
        .maybe(
            "association",
            tree.put(keep.attr("association").or_else(association)),
        )
        .maybe("kind", tree.put(keep.attr("kind").or_else(kind)))
        .done()
    }

    /// `associationEnds`: the source's first, as Drillgram writes them; their diamonds the other
    /// end's aggregation.
    fn association_ends(&self, at: Node, own: bool) -> [Option<Value>; 2] {
        let tree = self.tree;
        let ends = member_ends(at, tree);
        let navigable: HashSet<&str> = tree.refs(at, "navigableOwnedEnd").collect();
        let is_attribute = |at: Node| tree.local(at) == "ownedAttribute";
        let end = |one: Option<&Node>, other: Option<&Node>| {
            let one = *one?;
            let keep = if own { tree.kept(one) } else { Kept::NONE };
            let is_navigable = navigable.contains(tree.id(one).unwrap_or(""))
                || (!own && (is_attribute(one) || tree.parent(one).is_some_and(is_attribute)));
            let aggregation = other
                .and_then(|other| tree.attr(*other, "aggregation"))
                .filter(|said| matches!(*said, "shared" | "composite"));
            let multiplicity = keep.attr("multiplicity").map(|said| tree.said(said));
            let said = Fields::default()
                .maybe(
                    "multiplicity",
                    multiplicity.or_else(|| bounds_of(one, tree)),
                )
                .maybe("role", tree.put(tree.name(one)))
                .maybe(
                    "navigable",
                    if keep.attr("navigable") == Some("false") {
                        Some(false)
                    } else {
                        is_navigable.then_some(true)
                    },
                )
                .maybe("aggregation", aggregation);
            (!said.0.is_empty()).then(|| said.done())
        };
        [
            end(ends.first(), ends.get(1)),
            end(ends.get(1), ends.first()),
        ]
    }
}

fn holds(id: Option<&str>, part: &str) -> bool {
    id.is_some_and(|id| id.to_ascii_lowercase().contains(part))
}

/// `memberEnds`: an association's member ends, the source's first: Enterprise Architect writes its
/// destination's first.
pub(super) fn member_ends(at: Node, tree: &Tree) -> Vec<Node> {
    let mut ends: Vec<Node> = tree
        .refs(at, "memberEnd")
        .filter_map(|id| tree.by_id(Some(id)))
        .collect();
    if ends.len() == 2 && holds(tree.id(ends[0]), "dst") && holds(tree.id(ends[1]), "src") {
        ends.reverse();
    }
    ends
}
