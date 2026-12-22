//! What the names written in SysML data mean (`nameResolver`, `ownersOf` of `sysml/hintParts.ts`),
//! and the hints about them (`sysml/hints.ts`): a name nothing has, a usage typed by what types it
//! not, a multiplicity, a redefinition of what is not inherited, a cycle of specializations.

use std::collections::HashMap;

use super::parts::{Element, Hint, Layer, Up, ancestry, list, name_of, ring, text, through};
use super::sysml::{called, say_of};
use super::sysml_library::{library_imports_of, library_package_of};
use crate::inherited::segments_of;
use crate::js;
use crate::model::ModelObject;
use crate::session::Fault;
use crate::sysml_data::is_usage;

/// The boxes of SysML with what owns each, to look names up in.
pub(super) struct Names<'l, 'w> {
    pub layer: &'l Layer<'w>,
    owners: HashMap<&'w str, &'w ModelObject>,
}

/// What a name resolves to: boxes of the workspace, a package of the standard library, or nothing.
pub(super) enum Resolved<'l, 'w> {
    Boxes(Vec<&'l Element<'w>>),
    Library(&'static str),
    Missing,
}

/// `isCalled`: whether a box has a name, or a short name.
pub(super) fn is_called(object: &ModelObject, name: &str) -> bool {
    let short = object.sysml.as_ref().and_then(|s| text(s, "shortName"));
    object.name == name || short == Some(name)
}

impl<'l, 'w> Names<'l, 'w> {
    /// `ownersOf`: the box each stands in, or, where the owner is not drawn around it, the box at
    /// the owner's end of its line of feature membership.
    pub(super) fn of(layer: &'l Layer<'w>) -> Names<'l, 'w> {
        let mut owners: HashMap<&str, &ModelObject> = HashMap::new();
        for l in &layer.lines {
            if l.metaclass == "FeatureMembership" {
                owners.entry(l.to.id()).or_insert(l.from.object);
            }
        }
        for object in &layer.ws.model.objects {
            let parent = object.parent.as_deref();
            if let Some(parent) = parent.and_then(|parent| layer.by_id.get(parent)) {
                owners.insert(&object.id, parent);
            }
        }
        Names { layer, owners }
    }

    pub(super) fn owner(&self, id: &str) -> Option<&'w ModelObject> {
        self.owners.get(id).copied()
    }

    /// Whether what owns a box, going out, has the names of a path from its last on.
    fn within(&self, object: &ModelObject, path: &[String]) -> bool {
        let mut at = object;
        path.iter()
            .rev()
            .all(|name| match self.owners.get(at.id.as_str()) {
                Some(owner) if is_called(owner, name) => {
                    at = owner;
                    true
                }
                _ => false,
            })
    }

    /// `nameResolver`: what a name written in SysML data means.
    pub(super) fn resolve(&self, name: &str) -> Resolved<'l, 'w> {
        let segments = segments_of(name);
        let Some((last, path)) = segments.split_last() else {
            return Resolved::Missing;
        };
        let objects = self.layer.objects.iter();
        let found: Vec<&Element> = objects
            .filter(|o| is_called(o.object, last) && self.within(o.object, path))
            .collect();
        if !found.is_empty() {
            return Resolved::Boxes(found);
        }
        library_package_of(&segments).map_or(Resolved::Missing, Resolved::Library)
    }

    /// The boxes a name means; none where it is no box's.
    pub(super) fn boxes(&self, name: &str) -> Option<Vec<&'l Element<'w>>> {
        match self.resolve(name) {
            Resolved::Boxes(found) => Some(found),
            _ => None,
        }
    }
}

/// Something written in SysML data that names a definition (`Typed`).
struct Typed<'l, 'w> {
    /// Who says it: `Part 'engine'`, `Attribute 'mass' of Part def 'Vehicle'`.
    who: String,
    /// What it is: a box's metaclass, or a feature of a compartment.
    what: &'w str,
    named: &'w str,
    owner: &'l Element<'w>,
}

/// `Attribute 'mass' of Part def 'Vehicle'`.
fn feature_called(what: &str, name: &str, owner: &Element) -> String {
    format!("{what} '{name}' of {}", called(owner))
}

/// The compartments of features, as the hints name what is in them.
const COMPARTMENTS: [(&str, &str); 2] = [("attributes", "Attribute"), ("ports", "Port")];

/// `typesWritten`: a usage's own type, then its attributes', then its ports'.
fn types_written<'l, 'w>(layer: &'l Layer<'w>) -> Vec<Typed<'l, 'w>> {
    let mut found = Vec::new();
    for owner in &layer.objects {
        if let Some(named) = text(owner.data, "type") {
            found.push(Typed {
                who: called(owner),
                what: owner.metaclass,
                named,
                owner,
            });
        }
        for (key, what) in COMPARTMENTS {
            for feature in list(owner.data, key) {
                if let Some(named) = text(feature, "type") {
                    found.push(Typed {
                        who: feature_called(what, name_of(feature), owner),
                        what,
                        named,
                        owner,
                    });
                }
            }
        }
    }
    found
}

/// 1. A name that resolves to nothing in the workspace; a name of the standard library gets a
///    quiet word that it is not checked.
pub(super) fn unresolved_name(names: &Names) -> Result<Vec<Hint>, Fault> {
    let mut hints = Vec::new();
    for one in types_written(names.layer) {
        let (who, named) = (&one.who, one.named);
        let resolved = names.resolve(named);
        let libraries = match resolved {
            Resolved::Boxes(_) => continue,
            Resolved::Library(library) => vec![library],
            // A plain name the workspace does not have may be one an owner imports from the library.
            Resolved::Missing if segments_of(named).len() == 1 => {
                library_imports_of(names, one.owner, named).ok_or_else(|| {
                    Fault::Unported("a type of a box whose owners run round, which the reference looks for without end".into())
                })?
            }
            Resolved::Missing => Vec::new(),
        };
        let id = one.owner.id();
        hints.push(if libraries.is_empty() {
            let said = format!("{who} is typed by '{named}', which is not found: nothing in the workspace has that name");
            Hint::on_box("sysml.name-not-found", id, said)
        } else {
            let libraries = libraries.join(" or ");
            let said = format!("{who} is typed by '{named}', from the standard library ({libraries}), not checked");
            Hint::on_box("sysml.library-name", id, said).info()
        });
    }
    Ok(hints)
}

/// `TYPED_BY`: what a usage or a feature is typed by, and how a hint says it.
fn typed_by(what: &str) -> Option<(&'static [&'static str], &'static str)> {
    Some(match what {
        "PartUsage" => (&["PartDefinition"], "a part by a part definition"),
        // A part is an item: an item is typed by an item def or a part def.
        "ItemUsage" => (
            &["ItemDefinition", "PartDefinition"],
            "an item by an item or part definition",
        ),
        "PortUsage" | "Port" => (&["PortDefinition"], "a port by a port definition"),
        "AttributeUsage" | "Attribute" => (
            &["AttributeDefinition"],
            "an attribute by an attribute definition",
        ),
        _ => return None,
    })
}

/// `typingProblem`: what is wrong with typing a usage of this kind by that box.
fn typing_problem(who: &str, what: &str, by: &Element) -> Option<String> {
    let (wanted, says) = typed_by(what)?;
    if wanted.contains(&by.metaclass) {
        return None;
    }
    let by_it = format!("{who} is typed by {}", called(by));
    Some(if is_usage(Some(by.metaclass)) {
        format!("{by_it}, a usage: SysML types a usage by a definition")
    } else {
        format!("{by_it}: SysML types {says}")
    })
}

/// 2. A usage typed by a usage, or by a definition of the wrong kind, by name or by a line of
///    feature typing. A name two boxes have is taken as the one that fits.
pub(super) fn typing_kind(names: &Names) -> Vec<Hint> {
    let rule = "sysml.typing-kind";
    let mut hints = Vec::new();
    for one in types_written(names.layer) {
        let found = names.boxes(one.named).unwrap_or_default();
        let problems: Option<Vec<String>> = found
            .iter()
            .map(|by| typing_problem(&one.who, one.what, by))
            .collect();
        if let Some(problem) = problems.and_then(|all| all.into_iter().next()) {
            hints.push(Hint::on_box(rule, one.owner.id(), problem));
        }
    }
    for l in &names.layer.lines {
        if l.metaclass == "FeatureTyping"
            && let Some(problem) = typing_problem(&called(&l.from), l.from.metaclass, &l.to)
        {
            hints.push(Hint::on_line(rule, &l.line.id, problem));
        }
    }
    hints
}

/// `sysmlMultiplicityProblem`: what is wrong with a multiplicity as written. A bound that is a name
/// or an expression is SysML too, and not checked.
fn multiplicity_problem(said: &str) -> Option<&'static str> {
    if said.contains(|c: char| c.is_ascii_alphabetic() || matches!(c, '_' | '(')) {
        return None;
    }
    let bare: String = said.chars().filter(|c| !js::is_space(*c)).collect();
    // /^(?:(\d+)\.\.)?(\d+|\*)$/, each bound a number as JavaScript reads it.
    let number = |part: &str| {
        let digits = !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
        digits.then(|| part.parse::<f64>().unwrap_or(f64::INFINITY))
    };
    let unreadable = Some("which SysML cannot read: it writes one as 4, *, 0..1 or 1..*");
    let (lower, upper) = match bare.split_once("..") {
        Some((lower, upper)) => (number(lower), upper),
        None => (Some(0.0), bare.as_str()),
    };
    let upper = if upper == "*" {
        None
    } else {
        Some(number(upper))
    };
    match (lower, upper) {
        (None, _) | (_, Some(None)) => unreadable,
        (Some(lower), Some(Some(upper))) if upper < lower => {
            Some("which makes no sense: SysML wants a lower bound no greater than the upper one")
        }
        _ => None,
    }
}

/// 3. A multiplicity that does not parse, or makes no sense, on a usage or a feature.
pub(super) fn multiplicity(sysml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in &sysml.objects {
        let mut hint = |who: String, said: Option<&str>| {
            if let Some((said, problem)) = said.and_then(|s| Some((s, multiplicity_problem(s)?))) {
                let message = format!("{who} has the multiplicity '{said}', {problem}");
                hints.push(Hint::on_box("sysml.multiplicity", o.id(), message));
            }
        };
        hint(called(o), text(o.data, "multiplicity"));
        for (key, what) in COMPARTMENTS {
            for feature in list(o.data, key) {
                let who = feature_called(what, name_of(feature), o);
                hint(who, text(feature, "multiplicity"));
            }
        }
    }
    hints
}

/// The relationships along which a box gets the features of another (`INHERITING`, `HAVING`).
pub(super) const INHERITING: [&str; 4] = [
    "Specialization",
    "Subsetting",
    "Redefinition",
    "FeatureTyping",
];

/// 4. A redefinition of a feature the owner does not inherit: the redefined usage's owner must be
///    one the redefining usage's owner specializes or is typed by, however far up.
pub(super) fn redefinition(names: &Names) -> Vec<Hint> {
    let sysml = names.layer;
    let mut up: Up = sysml.along(&INHERITING);
    // A usage typed by name inherits from its type as from a line of feature typing.
    for o in &sysml.objects {
        for by in text(o.data, "type")
            .and_then(|t| names.boxes(t))
            .into_iter()
            .flatten()
        {
            up.entry(o.id()).or_default().push(by.id());
        }
    }
    let of_owner = |id: &str| match names.owner(id) {
        Some(owner) => format!(" of {}", say_of(owner)),
        None => String::new(),
    };
    let mut hints = Vec::new();
    for l in &sysml.lines {
        let usages = is_usage(Some(l.from.metaclass)) && is_usage(Some(l.to.metaclass));
        if l.metaclass != "Redefinition" || !usages {
            continue;
        }
        let redefined = names.owner(l.to.id());
        let how = match names.owner(l.from.id()) {
            None => ", but has no owner to inherit it".to_string(),
            Some(owner) => {
                let inherits = |one: &ModelObject| {
                    one.id != owner.id && ancestry(&up, &owner.id).contains(&one.id.as_str())
                };
                if redefined.is_some_and(inherits) {
                    continue;
                }
                format!(", which {} does not inherit", say_of(owner))
            }
        };
        let said = format!(
            "{}{} redefines {}{}{how}: SysML redefines a feature of what the owner specializes",
            called(&l.from),
            of_owner(l.from.id()),
            called(&l.to),
            of_owner(l.to.id())
        );
        hints.push(Hint::on_line("sysml.redefinition", &l.line.id, said));
    }
    hints
}

/// 5. A cycle of specializations, subsettings and redefinitions among them, said on every element
///    in it with the shortest way round.
pub(super) fn specialization_cycle(sysml: &Layer) -> Vec<Hint> {
    let general = sysml.along(&["Specialization", "Subsetting", "Redefinition"]);
    let mut hints = Vec::new();
    for o in &sysml.objects {
        if let Some(way) = ring(&general, o.id()) {
            let said = format!(
                "{} specializes itself{}: SysML allows no cycle of specializations",
                called(o),
                through(sysml, &way)
            );
            hints.push(Hint::on_box("sysml.specialization-cycle", o.id(), said));
        }
    }
    hints
}
