//! `uml/xmiProfile.ts`: the profiles of the diagram, each a `uml:Profile` beside the model and applied to it: its
//! stereotypes, the metaclasses it imports, their extensions; and the stereotypes the boxes have as instances of
//! them at the root of the file, with their tagged values.

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use super::class::classifier;
use super::context::{CLASSIFIERS_ONLY, Context, LineAt, ends, name, uml_is, uml_list};
use super::node::{Id, element, node, xml_name};
use super::parts::{flag, has_only, line_has_only};
use crate::export::words::{id, list, metaclass, text};
use crate::js::{self, trim};
use crate::session::diagram::{is_uml_metaclass, specializes};
use crate::session::read::LOOSE_PROFILE_ID;

const PROFILE_URI: &str = "https://github.com/mafigit/drillgram/xmi/profile/";
const LOOSE_URI: &str = "https://github.com/mafigit/drillgram/xmi/stereotypes";
const LOOSE_NAME: &str = "Stereotypes";
/// The prefixes the file has already.
const TAKEN: &[&str] = &["xmi", "uml", "C4", "stereotypes", "umldi", "dc", "di"];

/// A profile as the diagram gives it, or made of what is drawn.
struct Given {
    id: String,
    name: String,
    stereotypes: Vec<GivenStereotype>,
    /// The boxes of its metaclasses, with their names.
    metaclasses: Vec<(String, String)>,
}

struct GivenStereotype {
    id: String,
    name: String,
    tags: Value,
    /// Each metaclass it extends, by its name and its box.
    extends: Vec<(String, String)>,
}

struct Extended {
    metaclass: String,
    /// The id of its property `base_<Metaclass>`, and that property's name.
    base: String,
    base_name: String,
    extension: String,
    label: Option<String>,
}

struct Planned {
    id: String,
    name: String,
    given: Option<String>,
    element: Value,
    extends: Vec<Extended>,
    /// Given as free text: extends Element, its ids made by the file.
    free: bool,
}

impl Planned {
    fn called(&self) -> &str {
        self.given.as_deref().unwrap_or(&self.name)
    }
}

struct Import {
    id: String,
    metaclass: String,
    alias: Option<String>,
}

struct PlannedProfile {
    id: String,
    name: String,
    uri: String,
    prefix: String,
    has_box: bool,
    applied: bool,
    imports: Vec<Import>,
    stereotypes: Vec<Planned>,
    used: bool,
}

pub(super) struct Plan {
    /// The lines whose elements are the profiles': extensions.
    pub lines: HashSet<LineAt>,
    profiles: Vec<PlannedProfile>,
    free: usize,
}

/// The profile of the file's own among those given, made when there is none.
fn loose(given: &mut Vec<Given>) -> &mut Given {
    let found = given.iter().position(|one| one.id == LOOSE_PROFILE_ID);
    let at = found.unwrap_or_else(|| {
        given.push(Given {
            id: LOOSE_PROFILE_ID.to_string(),
            name: LOOSE_NAME.to_string(),
            stereotypes: Vec::new(),
            metaclasses: Vec::new(),
        });
        given.len() - 1
    });
    &mut given[at]
}

fn given_of(diagram: &Value) -> Vec<Given> {
    let owned = |of: &Value, key: &str| text(of, key).unwrap_or_default().to_string();
    let stereotype = |one: &Value| GivenStereotype {
        id: owned(one, "id"),
        name: owned(one, "name"),
        tags: one.get("tags").cloned().unwrap_or_else(|| json!([])),
        extends: (list(one, "extends").iter())
            .map(|one| (owned(one, "metaclass"), owned(one, "reference")))
            .collect(),
    };
    let profile = |one: &Value| Given {
        id: owned(one, "id"),
        name: owned(one, "name"),
        stereotypes: list(one, "stereotypes").iter().map(stereotype).collect(),
        metaclasses: (list(one, "metaclasses").iter())
            .map(|one| (owned(one, "id"), owned(one, "name")))
            .collect(),
    };
    list(diagram, "profiles").iter().map(profile).collect()
}

/// Stereotypes, metaclasses and profiles drawn on the view but known to no profile of the workspace: those of
/// the file's own.
fn drawn_too(context: &Context, given: &mut Vec<Given>) {
    let known = |given: &[Given], id: &str| {
        given.iter().any(|profile| {
            profile.id == id
                || profile.stereotypes.iter().any(|one| one.id == id)
                || profile.metaclasses.iter().any(|one| one.0 == id)
        })
    };
    for one in context.boxes {
        if known(given, id(one)) {
            continue;
        }
        match metaclass(one) {
            Some("Profile") => {
                let last = given.last().is_some_and(|one| one.id == LOOSE_PROFILE_ID);
                given.insert(
                    given.len() - usize::from(last),
                    Given {
                        id: id(one).to_string(),
                        name: name(one).to_string(),
                        stereotypes: Vec::new(),
                        metaclasses: Vec::new(),
                    },
                );
            }
            Some("Metaclass") => {
                let made = (id(one).to_string(), name(one).to_string());
                loose(given).metaclasses.push(made);
            }
            Some("Stereotype") => {
                let mut extended: Vec<(String, String)> = Vec::new();
                for line in context
                    .lines
                    .iter()
                    .filter(|line| metaclass(line) == Some("Extension"))
                {
                    let (from, to) = ends(line);
                    let to = context.box_of(to).filter(|_| from == id(one));
                    let Some(to) = to.filter(|to| metaclass(to) == Some("Metaclass")) else {
                        continue;
                    };
                    if !extended.iter().any(|other| other.0 == trim(name(to))) {
                        extended.push((trim(name(to)).to_string(), id(to).to_string()));
                    }
                }
                for (_, reference) in &extended {
                    if !known(given, reference) {
                        let named = context.box_of(reference).map(name).unwrap_or_default();
                        let made = (reference.clone(), named.to_string());
                        loose(given).metaclasses.push(made);
                    }
                }
                loose(given).stereotypes.push(GivenStereotype {
                    id: id(one).to_string(),
                    name: trim(name(one)).to_string(),
                    tags: json!(uml_list(one, "attributes")),
                    extends: extended,
                });
            }
            _ => {}
        }
    }
}

/// `encodeURIComponent`.
fn encoded(text: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// The name, or with the first number from 2 on that makes it one not taken.
fn unlike(base: &str, taken: impl Fn(&str) -> bool) -> String {
    let mut name = base.to_string();
    let mut n = 2;
    while taken(&name) {
        name = format!("{base}_{n}");
        n += 1;
    }
    name
}

/// `planProfiles`: what the profiles of a diagram write, and which of its boxes (`Context::claimed`) and lines.
pub(super) fn plan(context: &Context) -> Plan {
    let mut given = given_of(context.diagram);
    drawn_too(context, &mut given);

    // Which lines are extensions the profiles write: from a stereotype to a metaclass, the first for each.
    let mut touching: HashMap<&str, Vec<LineAt>> = HashMap::new();
    let mut between: HashMap<(&str, &str), Vec<LineAt>> = HashMap::new();
    for (at, line) in context.lines.iter().enumerate() {
        let (from, to) = ends(line);
        touching.entry(from).or_default().push(at);
        touching.entry(to).or_default().push(at);
        if metaclass(line) == Some("Extension") && line_has_only(line) {
            between.entry((from, to)).or_default().push(at);
        }
    }
    let mut lines: HashSet<LineAt> = HashSet::new();
    let mut line_for: HashMap<(&str, &str), LineAt> = HashMap::new();
    let extensions = given.iter().flat_map(|profile| &profile.stereotypes);
    for (one, (_, reference)) in
        extensions.flat_map(|one| one.extends.iter().map(move |to| (one, to)))
    {
        let ends = (one.id.as_str(), reference.as_str());
        let free = between
            .get(&ends)
            .and_then(|all| all.iter().find(|at| !lines.contains(at)));
        if let Some(at) = free.copied() {
            lines.insert(at);
            line_for.insert(ends, at);
        }
    }

    // And which boxes: a profile no line touches that it cannot have, a metaclass only its extensions touch.
    let all = |id: &str, can: &dyn Fn(LineAt) -> bool| {
        touching
            .get(id)
            .is_none_or(|lines| lines.iter().all(|at| can(*at)))
    };
    let package_can = |at: LineAt| {
        lines.contains(&at)
            || !metaclass(&context.lines[at]).is_some_and(|of| CLASSIFIERS_ONLY.contains(&of))
    };
    let only = |id: &str, parts: &[&str]| {
        context
            .box_of(id)
            .is_some_and(|one| has_only(one, &[parts]))
    };
    let mut claimed = HashSet::new();
    for profile in &given {
        if all(&profile.id, &package_can)
            && only(&profile.id, &["stereotypes", "taggedValues", "applied"])
        {
            claimed.insert(profile.id.clone());
        }
        for one in &profile.stereotypes {
            if context.box_of(&one.id).is_some() {
                claimed.insert(one.id.clone());
            }
        }
        for (id, _) in &profile.metaclasses {
            if all(id, &|at| lines.contains(&at)) && only(id, &["stereotypes", "taggedValues"]) {
                claimed.insert(id.clone());
            }
        }
    }

    // Ids, names and prefixes.
    let line_ids: HashSet<&str> = context.line_ids.iter().map(String::as_str).collect();
    let mut prefixes: HashSet<String> = TAKEN.iter().map(|one| one.to_string()).collect();
    let mut imported: HashSet<&str> = HashSet::new();
    let mut profiles = Vec::new();
    for profile in &given {
        let own = profile.id == LOOSE_PROFILE_ID;
        let one = context.box_of(&profile.id);
        let id = if own || claimed.contains(&profile.id) || one.is_none() {
            profile.id.clone()
        } else {
            format!("{}-profile", profile.id)
        };
        let mut imports: Vec<Import> = Vec::new();
        for (of, called) in &profile.metaclasses {
            let first = imported.insert(of);
            let known = is_uml_metaclass(trim(called));
            imports.push(Import {
                id: if first && claimed.contains(of) {
                    of.clone()
                } else {
                    format!("{id}-import-{of}")
                },
                metaclass: if known { trim(called) } else { "Element" }.to_string(),
                alias: (!known).then(|| called.clone()),
            });
        }
        let mut names: HashSet<String> = HashSet::new();
        let mut stereotypes = Vec::new();
        for one in &profile.stereotypes {
            let name = unlike(&xml_name(&one.name), |name| names.contains(name));
            names.insert(name.clone());
            let mut bases: HashMap<&str, usize> = HashMap::new();
            let mut extends = Vec::new();
            for (_, reference) in &one.extends {
                let import = profile.metaclasses.iter().position(|of| of.0 == *reference);
                let of = import.map_or("Element", |at| imports[at].metaclass.as_str());
                let count = bases.entry(of).or_default();
                *count += 1;
                let base_name = match *count {
                    1 => format!("base_{of}"),
                    count => format!("base_{of}_{count}"),
                };
                let line = line_for.get(&(one.id.as_str(), reference.as_str()));
                let plain = format!("{}.to.{reference}", one.id);
                extends.push(Extended {
                    metaclass: of.to_string(),
                    base: format!("{}-{base_name}", one.id),
                    base_name,
                    extension: match line {
                        Some(at) => context.line_ids[*at].clone(),
                        None if line_ids.contains(plain.as_str()) => format!("{plain}-extension"),
                        None => plain,
                    },
                    label: line
                        .and_then(|at| text(&context.lines[*at], "label"))
                        .map(str::to_string),
                });
            }
            let made = || {
                json!({
                    "id": one.id,
                    "kind": "box",
                    "name": one.name,
                    "uml": { "metaclass": "Stereotype", "attributes": one.tags },
                })
            };
            stereotypes.push(Planned {
                id: one.id.clone(),
                given: (name != one.name).then(|| one.name.clone()),
                name,
                element: context.box_of(&one.id).cloned().unwrap_or_else(made),
                extends,
                free: false,
            });
        }
        let prefix = if own {
            "stereotypes".to_string()
        } else {
            let mut base = xml_name(&profile.name);
            if base
                .get(..3)
                .is_some_and(|start| start.eq_ignore_ascii_case("xml"))
            {
                base.insert(0, '_');
            }
            unlike(&base, |prefix| prefixes.contains(prefix))
        };
        prefixes.insert(prefix.clone());
        profiles.push(PlannedProfile {
            applied: one.is_some_and(|one| id == profile.id && uml_is(one, "applied")),
            id,
            name: profile.name.clone(),
            uri: if own {
                LOOSE_URI.to_string()
            } else {
                format!("{PROFILE_URI}{}", encoded(&profile.id))
            },
            prefix,
            has_box: one.is_some(),
            imports,
            stereotypes,
            used: false,
        });
    }
    *context.claimed.borrow_mut() = claimed;
    Plan {
        lines,
        profiles,
        free: 0,
    }
}

/// Whether a tag of a stereotype can carry a value in XMI.
fn fits(tags: &[Value], tag: &str, value: &str) -> bool {
    let mut named = tag.chars();
    let is_name = named
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && named.all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'));
    // A map of the tags by name: the last of a name is what it is.
    let Some(found) = tags.iter().rev().find(|one| text(one, "name") == Some(tag)) else {
        return false;
    };
    let digits = value.strip_prefix('-').unwrap_or(value);
    is_name
        && !tag.starts_with("base_")
        && match text(found, "type") {
            Some("Boolean") => matches!(value, "true" | "false"),
            Some("Integer") => !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()),
            _ => true,
        }
}

impl Plan {
    /// The place of a free stereotype of that name in the file's own profile, made when it is met.
    fn free_named(&mut self, name: &str) -> usize {
        let found = self
            .profiles
            .iter()
            .position(|one| one.id == LOOSE_PROFILE_ID);
        let at = found.unwrap_or_else(|| {
            self.profiles.push(PlannedProfile {
                id: LOOSE_PROFILE_ID.to_string(),
                name: LOOSE_NAME.to_string(),
                uri: LOOSE_URI.to_string(),
                prefix: "stereotypes".to_string(),
                has_box: false,
                applied: false,
                imports: Vec::new(),
                stereotypes: Vec::new(),
                used: false,
            });
            self.profiles.len() - 1
        });
        let own = &mut self.profiles[at];
        own.used = true;
        let found = own
            .stereotypes
            .iter()
            .position(|one| one.free && one.called() == name);
        if let Some(found) = found {
            return found;
        }
        let tag = unlike(&xml_name(name), |tag| {
            own.stereotypes.iter().any(|one| one.name == tag)
        });
        self.free += 1;
        let id = format!("drillgram-stereotype-{}", self.free);
        let import = format!("{LOOSE_PROFILE_ID}-Element");
        if !own.imports.iter().any(|one| one.id == import) {
            let element = Import {
                id: import,
                metaclass: "Element".into(),
                alias: None,
            };
            own.imports.insert(0, element);
        }
        own.stereotypes.push(Planned {
            given: (tag != name).then(|| name.to_string()),
            element: json!({ "id": id, "kind": "box", "name": tag, "uml": { "metaclass": "Stereotype" } }),
            name: tag,
            extends: vec![Extended {
                metaclass: "Element".into(),
                base: format!("{id}-base_Element"),
                base_name: "base_Element".into(),
                extension: format!("{id}-extension"),
                label: None,
            }],
            id,
            free: true,
        });
        own.stereotypes.len() - 1
    }

    /// `applicationsOf`: the instances of the stereotypes a box has, with their tagged values.
    pub(super) fn applications_of(
        &mut self,
        context: &Context,
        one: &Value,
        written: &str,
    ) -> Vec<Id> {
        let mut made = Vec::new();
        for (at, name) in uml_list(one, "stereotypes").iter().enumerate() {
            let name = name.as_str().unwrap_or_default();
            let of = format!("{}.stereotype.{}", id(one), at + 1);
            let values = one
                .get("uml")
                .and_then(|uml| uml.get("taggedValues")?.get(name));
            let values: Vec<(&str, &str)> =
                values
                    .and_then(Value::as_object)
                    .map_or_else(Vec::new, |all| {
                        let keys = js::keys(all).into_iter();
                        keys.map(|key| (key.as_str(), all[key].as_str().unwrap_or_default()))
                            .collect()
                    });
            let kept = |(tag, value): &(&str, &str)| {
                context.add(node("tag").with("name", *tag).with("value", *value))
            };
            // The stereotype a name means: of a profile, one that extends what the box is written as.
            let meant = self.profiles.iter_mut().find_map(|profile| {
                let mut all = profile.stereotypes.iter();
                let (stereotype, base) = all.find_map(|one| {
                    let meant = !one.free && one.called() == name;
                    let mut extends = one.extends.iter().filter(|_| meant);
                    Some((
                        one,
                        extends.find(|base| specializes(written, &base.metaclass))?,
                    ))
                })?;
                profile.used = true;
                Some((&profile.prefix, stereotype, base))
            });
            if let Some((prefix, stereotype, base)) = meant {
                let tags = uml_list(&stereotype.element, "attributes");
                let mut one = node(&format!("{prefix}:{}", stereotype.name))
                    .with("xmi:id", of)
                    .with(&base.base_name, id(one));
                for (tag, value) in &values {
                    if fits(tags, tag, value) {
                        one = one.with(tag, *value);
                    } else {
                        one = one.parts([kept(&(tag, value))]);
                    }
                }
                made.push(context.add(one));
                continue;
            }
            // A free stereotype, or one applied where it does not extend what the box is.
            let free = self.free_named(name);
            let own = self.profiles.iter().find(|one| one.id == LOOSE_PROFILE_ID);
            let tag = own.map_or("", |own| &own.stereotypes[free].name);
            made.push(
                context.add(
                    node(&format!("stereotypes:{tag}"))
                        .with("xmi:id", of)
                        .with("base_Element", id(one))
                        .parts(values.iter().map(kept)),
                ),
            );
        }
        made
    }

    /// `written`: the profiles to write beside the model, each with its id, its prefix and its URI.
    pub(super) fn written<'p>(&'p self, context: &Context) -> Vec<(Id, &'p str, &'p str, &'p str)> {
        let shown = self.profiles.iter().filter(|one| {
            one.used || one.has_box || !one.stereotypes.is_empty() || !one.imports.is_empty()
        });
        shown
            .map(|one| {
                let made = profile_node(context, one);
                (made, one.id.as_str(), one.prefix.as_str(), one.uri.as_str())
            })
            .collect()
    }
}

fn profile_node(context: &Context, profile: &PlannedProfile) -> Id {
    let mut children = Vec::new();
    for one in &profile.imports {
        let href = context.metaclass_href("importedElement", &one.metaclass);
        children.push(
            context.add(
                element("metaclassReference", "ElementImport", &one.id)
                    .with("alias", one.alias.as_ref())
                    .holding([href]),
            ),
        );
    }
    for one in &profile.stereotypes {
        // Its features first, as they may name types: those are made in that order.
        let mut made = classifier(context, &one.element, "Stereotype")
            .with("name", one.name.as_str())
            .keeping("name", one.given.as_ref());
        let mut bases = Vec::new();
        let mut extensions = Vec::new();
        for extended in &one.extends {
            let href = context.metaclass_href("type", &extended.metaclass);
            bases.push(
                context.add(
                    element("ownedAttribute", "Property", &extended.base)
                        .with("name", extended.base_name.as_str())
                        .with("association", extended.extension.as_str())
                        .holding([href]),
                ),
            );
            extensions.push(extension_node(context, one, extended));
        }
        bases.append(&mut made.children);
        made.children = bases;
        children.push(context.add(made));
        children.extend(extensions);
    }
    context.add(
        node("uml:Profile")
            .with("xmi:id", profile.id.as_str())
            .with("name", profile.name.as_str())
            .with("URI", profile.uri.as_str())
            .keeping("applied", flag(profile.applied))
            .holding(children),
    )
}

fn extension_node(context: &Context, one: &Planned, extended: &Extended) -> Id {
    let extension = extended.extension.as_str();
    let end = format!("{extension}-end");
    let owned = element("ownedEnd", "ExtensionEnd", &end)
        .with("name", format!("extension_{}", one.name))
        .with("type", one.id.as_str())
        .with("aggregation", "composite")
        .with("association", extension)
        .holding([context.optional(&end)]);
    context.add(
        element("packagedElement", "Extension", extension)
            .with("name", format!("E_{}_{}", one.name, extended.metaclass))
            .with("memberEnd", format!("{} {end}", extended.base))
            .holding([context.add(owned)])
            .keeping("label", extended.label.as_ref()),
    )
}

/// The kinds of C4 that are stereotypes, a plain box none.
pub(super) fn c4_stereotype(kind: &str) -> Option<&'static str> {
    C4.iter()
        .find(|(one, _)| *one == kind)
        .map(|(_, name)| *name)
}

const C4: &[(&str, &str)] = &[
    ("person", "Person"),
    ("softwareSystem", "SoftwareSystem"),
    ("container", "Container"),
    ("component", "Component"),
    ("code", "Code"),
    ("infrastructureNode", "InfrastructureNode"),
    ("deploymentNode", "DeploymentNode"),
    ("relationship", "Relationship"),
];

pub(super) const C4_URI: &str = "https://github.com/mafigit/drillgram/xmi/C4";

/// `C4_PROFILE`: the profile of C4's kinds and of a relationship's technology.
pub(super) fn c4_profile(context: &Context) -> Id {
    let mut children = vec![
        context.add(
            element(
                "metaclassReference",
                "ElementImport",
                "drillgram-C4-Element",
            )
            .holding([context.metaclass_href("importedElement", "Element")]),
        ),
    ];
    for (_, name) in C4 {
        let of = format!("drillgram-C4-{name}");
        let [base, extension, end] =
            ["base_Element", "extension", "extension-end"].map(|part| format!("{of}-{part}"));
        let mut held = vec![
            context.add(
                element("ownedAttribute", "Property", &base)
                    .with("name", "base_Element")
                    .with("association", extension.as_str())
                    .holding([context.metaclass_href("type", "Element")]),
            ),
        ];
        let tags = [
            ("technology", "String"),
            ("external", "Boolean"),
            ("instances", "String"),
        ];
        let count = if *name == "Relationship" {
            1
        } else {
            tags.len()
        };
        for (tag, typed) in &tags[..count] {
            let id = format!("{of}-{tag}");
            let typed = context.primitive(typed);
            held.push(
                context.add(
                    element("ownedAttribute", "Property", &id)
                        .with("name", *tag)
                        .holding([typed, context.optional(&id)]),
                ),
            );
        }
        children.push(
            context.add(
                element("packagedElement", "Stereotype", &of)
                    .with("name", *name)
                    .holding(held),
            ),
        );
        let owned = element("ownedEnd", "ExtensionEnd", &end)
            .with("name", format!("extension_{name}"))
            .with("type", of)
            .with("aggregation", "composite")
            .with("association", extension.as_str())
            .holding([context.optional(&end)]);
        children.push(
            context.add(
                element("packagedElement", "Extension", &extension)
                    .with("name", format!("E_{name}_Element"))
                    .with("memberEnd", format!("{base} {end}"))
                    .holding([context.add(owned)]),
            ),
        );
    }
    context.add(
        node("uml:Profile")
            .with("xmi:id", "drillgram-C4")
            .with("name", "C4")
            .with("URI", C4_URI)
            .holding(children),
    )
}
